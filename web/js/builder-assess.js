// Reachability UI: the inline assessment card, the last-collection status for list rows,
// the "Test now" probe (container mode) and one-click source swaps.

import { h, icon, toast } from './builder-dom.js';
import { assessSource, assessCollected } from './lib/reachability.js';
import { slugify, feedUrlFor } from './lib/source-detect.js';

const ICON = { ok: 'check', warn: 'info', blocked: 'alert', unsupported: 'ban' };
const LABEL = { ok: 'Looks good', warn: 'Works with limits', blocked: 'Likely blocked on GitHub', unsupported: 'Not supported' };
export const STATUS_LABEL = LABEL;

const SOURCE_KEYS = ['url', 'channel', 'playlist', 'search', 'show', 'subreddit', 'repo', 'handle', 'query', 'selectors'];

// ------------------------------------------------------------ last collection (data/index.json)

/** Load the site's last collection index, or null when there is none (404, offline, still pending). */
export async function loadCollection() {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch('data/index.json', { cache: 'no-store', signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return null;
    const j = await r.json();
    return j && Array.isArray(j.sources) && !j.pending ? j : null;
  } catch { return null; }
}

/** Map builder source _id -> index.json entry (explicit id, then folder path + name, then feed URL). */
export function matchCollection(config, index) {
  const out = new Map();
  if (!index) return out;
  const byId = new Map(index.sources.map((s) => [s.id, s]));
  const walk = (folders, trail) => {
    for (const f of folders) {
      const path = [...trail, f.name].join('/');
      for (const s of f.sources || []) {
        const name = s.name || s.channel || s.query || s.repo || s.subreddit || s.handle || s.search || s.show || '';
        let hit = (s.id && byId.get(slugify(s.id))) || byId.get(slugify(`${path} ${name}`));
        if (!hit) {
          const feed = s.url || feedUrlFor(s);
          hit = index.sources.find((x) => x.folder === path && x.type === (s.type || 'rss') && feed && x.url === feed);
        }
        if (hit) out.set(s._id, hit);
      }
      walk(f.folders || [], [...trail, f.name]);
    }
  };
  walk(config.folders || [], []);
  return out;
}

export function ago(iso) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Subtle one-liner for a healthy row; null when we know nothing. */
export function okLine(entry) {
  const a = assessCollected(entry);
  if (!a || a.level !== 'ok') return null;
  return `${a.items} ${a.items === 1 ? 'item' : 'items'}${a.when ? ` · collected ${ago(a.when)}` : ''}`;
}

export function isProblem(entry) { return Boolean(entry) && entry.status !== 'ok'; }

// ------------------------------------------------------------ swapping to the suggested alternative

/** Replace a source's feed fields with the suggestion, keeping its tags, folder and id. */
export function swapSource(src, alt) {
  for (const k of SOURCE_KEYS) delete src[k];
  delete src.type; delete src.max_items;
  Object.assign(src, alt);
  return src;
}

// ------------------------------------------------------------ assessment card

/**
 * Inline card. opts.onSuggest(suggestion) is called from the suggestion button.
 * Returns an element (hidden when the source looks fine).
 */
export function assessCard(a, { onSuggest, extra } = {}) {
  const el = h('div', { class: `assess assess--${a.level}`, role: 'group', 'aria-label': a.title });
  if (a.level === 'ok') { el.hidden = true; return el; }
  const acts = [];
  if (a.suggestion && onSuggest) acts.push(h('button', { class: 'btn btn--primary', type: 'button', onclick: () => onSuggest(a.suggestion) }, icon('news'), a.suggestion.label));
  if (extra) acts.push(extra);
  el.append(
    h('span', { class: 'assess__icon' }, icon(ICON[a.level] || 'info')),
    h('div', { class: 'assess__body' },
      h('p', { class: 'assess__title' }, a.title),
      h('p', { class: 'assess__msg' }, a.message),
      acts.length ? h('div', { class: 'assess__actions' }, ...acts) : null));
  return el;
}

export function assessFor(ctx, src) { return assessSource(src, { observed: ctx.collection?.index }); }

// ------------------------------------------------------------ Test now (container mode)

const TOKEN_KEY = 'signaldesk:admin-token';
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const setToken = (t) => { try { sessionStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } };

/** A "Test now" button plus a result area. getSource() returns the draft source to probe. */
export function probeControl(getSource) {
  const out = h('div', { class: 'probe', role: 'status', 'aria-live': 'polite', hidden: true });
  const btn = h('button', { class: 'btn', type: 'button' }, icon('flask'), h('span', null, 'Test now'));
  async function run(token) {
    btn.disabled = true; out.hidden = false; out.className = 'probe';
    out.replaceChildren(h('p', { class: 'probe__line' }, icon('info', 'icon--sm'), 'Testing with the real collector (up to 20 seconds)...'));
    try {
      const { name, ...src } = getSource();
      const res = await fetch('api/probe', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ source: { ...src, name } }) });
      const j = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) return ask(res.status === 403 ? 'Testing is switched off: set ADMIN_TOKEN on the server.' : 'Wrong admin token. Try again.', res.status === 401);
      if (!res.ok) { show({ ok: false, error: j.error || `The server said ${res.status}.` }); return; }
      show(j);
    } catch { show({ ok: false, error: 'Could not reach the server.' }); } finally { btn.disabled = false; }
  }
  function show(j) {
    out.className = `probe probe--${j.ok ? 'ok' : 'bad'}`;
    out.replaceChildren(
      h('p', { class: 'probe__line' }, icon(j.ok ? 'check' : 'alert', 'icon--sm'),
        h('strong', null, j.ok ? `Works: ${j.count ?? j.items.length} ${(j.count ?? j.items.length) === 1 ? 'item' : 'items'} found` : 'Could not read it'), j.ms ? h('span', { class: 'probe__ms' }, `${(j.ms / 1000).toFixed(1)}s`) : null),
      j.ok ? h('ul', { class: 'probe__items' }, ...j.items.map((t) => h('li', null, t))) : h('p', { class: 'probe__err' }, j.error),
      j.feedUrl ? h('p', { class: 'probe__feed' }, h('code', null, j.feedUrl)) : null);
  }
  function ask(msg, bad) {
    const inp = h('input', { class: 'input', type: 'password', id: 'probe-token', autocomplete: 'off', placeholder: 'Admin token', 'aria-label': 'Admin token' });
    const go = h('button', { class: 'btn btn--primary', type: 'button', onclick: () => { if (inp.value.trim()) { setToken(inp.value.trim()); run(inp.value.trim()); } else inp.focus(); } }, 'Test');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    out.hidden = false; out.className = 'probe probe--ask';
    out.replaceChildren(h('p', { class: bad ? 'probe__err' : 'probe__line' }, msg), h('div', { class: 'probe__token' }, inp, go));
    inp.focus();
  }
  btn.addEventListener('click', () => { const t = getToken(); if (t) run(t); else ask('Testing needs the server\'s admin token. It stays in this browser tab only.', false); });
  return { el: h('div', { class: 'probe-wrap' }, btn), btn, out, reset() { out.hidden = true; out.replaceChildren(); } };
}

export { toast };
