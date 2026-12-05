// Output panel: live YAML preview with highlighting, validation list, diff summary,
// and the actions (copy, download, GitHub, OPML, save to server). Also the phone action bar.

import { h, icon, toast, plural } from './builder-dom.js';
import { toOpmlWithStats } from './lib/opml.js';
import * as M from './lib/yaml-model.js';

// ------------------------------------------------------------ highlighting

const span = (cls, text) => h('span', { class: cls }, text);

function splitComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\' && q === '"') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return [s.slice(0, i), s.slice(i)];
  }
  return [s, ''];
}

function valueNodes(v) {
  if (!v) return [];
  if (/^["']/.test(v)) return [span('y-s', v)];
  if (/^(true|false|null|-?\d+(\.\d+)?)$/.test(v)) return [span('y-n', v)];
  if (v.startsWith('[') && v.endsWith(']')) {
    const items = v.slice(1, -1).split(/,\s*/);
    const out = [span('y-p', '[')];
    items.forEach((it, i) => { if (i) out.push(span('y-p', ', ')); out.push(...valueNodes(it)); });
    out.push(span('y-p', ']'));
    return out;
  }
  if (v === '[]' || v === '{}') return [span('y-p', v)];
  return [span('y-v', v)];
}

export function highlightLine(line) {
  const t = line.trim();
  if (t.startsWith('#')) return [span('y-c', line)];
  const [code, comment] = splitComment(line);
  const m = code.match(/^(\s*)((?:-\s+)*)(?:("[^"]*"|'[^']*'|[^\s:#"'\[\]{}][^:]*?)(:)(?=\s|$))?(\s*)(.*?)(\s*)$/);
  const out = [];
  if (m) {
    const [, ind, dash, key, colon, gap, val, trail] = m;
    out.push(ind);
    if (dash) out.push(span('y-p', dash));
    if (key) { out.push(span('y-k', key), span('y-p', colon), gap); out.push(...valueNodes(val)); } else out.push(...valueNodes(val));
    out.push(trail);
  } else out.push(code);
  if (comment) out.push(span('y-c', comment));
  return out;
}

// ------------------------------------------------------------ clipboard + files

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  try {
    const ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0;top:0' }, text);
    ta.value = text;
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

export function downloadFile(name, text, type = 'text/yaml') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ------------------------------------------------------------ the panel

export function createOutput(ctx, { asideEl, barEl }) {
  const st = { yaml: '', lines: [], baselineLines: new Set(), open: false, changesOpen: false, container: false, saving: false };
  let tokenValue = '';
  try { tokenValue = sessionStorage.getItem('signaldesk:admin-token') || ''; } catch { /* private mode */ }

  // --- actions
  const copy = async () => {
    const ok = await copyText(st.yaml);
    ctx.markSaved();
    toast(ok ? 'YAML copied. Paste it over feeds.yaml in your repo and commit.' : 'Could not copy automatically. Select the preview text and copy it by hand.', { tone: ok ? undefined : 'bad' });
    return ok;
  };
  const download = () => { downloadFile('feeds.yaml', st.yaml); ctx.markSaved(); toast('Downloaded feeds.yaml. Replace the file in your repo and commit.'); };
  const github = async () => {
    const repo = (ctx.state.config.settings.repo || '').trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      toast('Add your GitHub repository (owner/name) in Settings first.', { action: { label: 'Open Settings', run: () => ctx.goto('settings', '#set-repo') } });
      return;
    }
    if (st.open) closePreview(false);
    window.open(`https://github.com/${repo}/edit/main/feeds.yaml`, '_blank', 'noopener');
    const ok = await copyText(st.yaml);
    ctx.markSaved();
    toast(ok ? 'YAML copied. In the GitHub editor, select all, paste, then Commit changes.' : 'Could not copy automatically. Use Copy YAML, then paste it in the GitHub editor.', { timeout: 10000 });
  };
  const opml = () => {
    const { xml, exported, skipped } = toOpmlWithStats(M.cleanConfig(ctx.state.config));
    downloadFile('signalnews-subscriptions.opml', xml, 'text/x-opml');
    toast(`Exported ${plural(exported, 'feed')} as OPML${skipped ? `; ${plural(skipped, 'source')} skipped because they need a search to find the feed` : ''}.`);
  };
  async function saveServer(tokenInput, statusEl, btn) {
    const token = tokenInput.value.trim();
    if (!token) { tokenInput.focus(); statusEl.textContent = 'Enter the admin token first.'; statusEl.className = 'field-error'; return; }
    try { sessionStorage.setItem('signaldesk:admin-token', token); } catch { /* ignore */ }
    btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
    try {
      const res = await fetch('api/config', { method: 'PUT', headers: { 'Content-Type': 'text/yaml', Authorization: `Bearer ${token}` }, body: st.yaml });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        statusEl.textContent = 'Saved. The next collection uses it.'; statusEl.className = 'hint hint--ok';
        toast('Saved to the server.');
        ctx.markSaved();
      } else {
        const msg = data.error || data.errors?.map((e) => e.message).join('; ') || `Server said ${res.status}`;
        statusEl.textContent = res.status === 401 ? 'Wrong or missing admin token.' : res.status === 403 ? 'Saving is disabled: set ADMIN_TOKEN on the server.' : `Not saved: ${msg}`;
        statusEl.className = 'field-error';
      }
    } catch (e) {
      statusEl.textContent = 'Could not reach the server.'; statusEl.className = 'field-error';
    } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
  }

  // --- panel DOM
  const codeEl = h('div', { class: 'code', role: 'region', 'aria-label': 'feeds.yaml preview', tabindex: '0' });
  const lineCount = h('span', { class: 'hint num' });
  const statusBadge = h('button', { class: 'badge', type: 'button', onclick: () => issuesEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) });
  const diffBtn = h('button', { class: 'badge badge--info', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'changes-list', onclick: () => { st.changesOpen = !st.changesOpen; renderChanges(); } });
  const changesEl = h('div', { class: 'changes', id: 'changes-list', hidden: true });
  const issuesEl = h('div', { class: 'issuelist', id: 'issues' });
  const closeBtn = h('button', { class: 'icon-btn output__close', type: 'button', 'aria-label': 'Close preview', onclick: () => closePreview() }, icon('close'));
  const btn = (label, ic, fn, cls = 'btn') => h('button', { class: cls, type: 'button', onclick: fn }, icon(ic), h('span', null, label));
  const serverBox = h('div', { class: 'server', hidden: true });
  const actions = h('div', { class: 'output__actions' },
    btn('Copy YAML', 'copy', copy, 'btn btn--primary'),
    btn('Download feeds.yaml', 'download', download),
    btn('Open in GitHub', 'external', github),
    btn('Export OPML', 'upload', opml, 'btn btn--ghost'));
  asideEl.replaceChildren(
    h('div', { class: 'output__head' },
      h('div', { class: 'output__title' }, h('h2', null, 'feeds.yaml'), lineCount), closeBtn,
      h('div', { class: 'output__badges' }, statusBadge, diffBtn)),
    changesEl, codeEl, issuesEl, actions, serverBox);

  function renderServer() {
    serverBox.hidden = !st.container;
    if (!st.container) return;
    const tokenInput = h('input', { class: 'input', id: 'admin-token', type: 'password', autocomplete: 'off', value: tokenValue, placeholder: 'Admin token', 'aria-describedby': 'server-status' });
    const status = h('p', { class: 'hint', id: 'server-status', role: 'status' }, 'Replaces feeds.yaml on this server. The token stays in this browser tab only.');
    const go = h('button', { class: 'btn', type: 'button' }, icon('server'), h('span', null, 'Save to server'));
    go.addEventListener('click', () => saveServer(tokenInput, status, go));
    tokenInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
    serverBox.replaceChildren(h('label', { class: 'label', for: 'admin-token' }, 'Save to this server'), h('div', { class: 'server__row' }, tokenInput, go), status);
  }

  function renderChanges() {
    const d = ctx.diff;
    diffBtn.hidden = false;
    diffBtn.textContent = d.count ? plural(d.count, 'change') : 'No changes';
    diffBtn.className = `badge ${d.count ? 'badge--info' : ''}`;
    diffBtn.setAttribute('aria-expanded', String(st.changesOpen && d.count > 0));
    changesEl.hidden = !(st.changesOpen && d.count);
    if (!changesEl.hidden) {
      changesEl.replaceChildren(h('p', { class: 'hint' }, 'Compared with the file you loaded.'), h('ul', null, ...d.changes.slice(0, 60).map((c) => h('li', null, h('span', { class: `badge ${c.kind === 'added' ? 'badge--ok' : c.kind === 'removed' ? 'badge--bad' : 'badge--warn'}` }, c.kind), ' ', c.label))), ...(d.changes.length > 60 ? [h('p', { class: 'hint' }, `and ${d.changes.length - 60} more`)] : []));
    }
  }

  function renderIssues() {
    const v = ctx.validation;
    const errors = v.errors; const warnings = v.warnings;
    statusBadge.className = `badge ${errors.length ? 'badge--bad' : warnings.length ? 'badge--warn' : 'badge--ok'}`;
    statusBadge.replaceChildren(icon(errors.length ? 'alert' : 'check', 'icon--sm'), errors.length ? plural(errors.length, 'error') : warnings.length ? plural(warnings.length, 'warning') : 'Valid');
    statusBadge.setAttribute('aria-label', `Validation: ${errors.length ? plural(errors.length, 'error') : warnings.length ? plural(warnings.length, 'warning') : 'valid'}. Show details.`);
    const items = [...errors.map((e) => ({ ...e, level: 'error' })), ...warnings.map((w) => ({ ...w, level: 'warning' }))];
    if (v.yamlError) items.unshift({ level: 'error', path: '', message: v.yamlError });
    if (!items.length) { issuesEl.replaceChildren(h('p', { class: 'issue issue--ok' }, icon('check', 'icon--sm'), h('span', null, 'No problems found. Ready to commit.'))); return; }
    issuesEl.replaceChildren(...items.slice(0, 80).map((i) => h('button', { class: `issue issue--${i.level}`, type: 'button', onclick: () => ctx.jump(i.path) },
      icon('alert', 'icon--sm'), h('span', null, i.path ? h('code', null, i.path) : null, i.path ? ' ' : null, i.message))));
  }

  function renderCode() {
    const lines = st.yaml.replace(/\n$/, '').split('\n');
    lineCount.textContent = `${lines.length} lines`;
    const frag = document.createDocumentFragment();
    const hasBase = st.baselineLines.size > 0;
    lines.forEach((l, i) => {
      const changed = hasBase && l.trim() && !l.trim().startsWith('#') && !st.baselineLines.has(l);
      frag.append(h('div', { class: `code__line${changed ? ' is-changed' : ''}` }, h('span', { class: 'code__n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'code__t' }, ...highlightLine(l))));
    });
    codeEl.replaceChildren(frag);
  }

  function renderBar() {
    const v = ctx.validation;
    const bad = v.errors.length;
    barEl.replaceChildren(
      btn('Copy', 'copy', copy, 'btn btn--primary'),
      btn('Download', 'download', download),
      btn('GitHub', 'external', github),
      h('button', { class: 'btn actionbar__preview', type: 'button', onclick: () => openPreview(), 'aria-haspopup': 'dialog' }, icon('code'), h('span', null, 'Preview'),
        h('span', { class: `dot ${bad ? 'dot--bad' : v.warnings.length ? 'dot--warn' : 'dot--ok'}`, role: 'img', 'aria-label': bad ? `${plural(bad, 'error')}` : v.warnings.length ? `${plural(v.warnings.length, 'warning')}` : 'valid' })));
  }

  let returnFocus = null;
  function openPreview() {
    st.open = true; returnFocus = document.activeElement;
    asideEl.classList.add('is-open');
    asideEl.setAttribute('role', 'dialog'); asideEl.setAttribute('aria-modal', 'true');
    document.querySelector('.editor').inert = true; document.querySelector('.topbar').inert = true; barEl.inert = true;
    document.body.classList.add('no-scroll');
    closeBtn.focus();
  }
  function closePreview(restore = true) {
    if (!st.open) return;
    st.open = false;
    asideEl.classList.remove('is-open'); asideEl.removeAttribute('role'); asideEl.removeAttribute('aria-modal');
    document.querySelector('.editor').inert = false; document.querySelector('.topbar').inert = false; barEl.inert = false;
    document.body.classList.remove('no-scroll');
    if (restore) returnFocus?.focus?.();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.open) closePreview(); });
  matchMedia('(min-width: 700px)').addEventListener('change', (e) => { if (e.matches) closePreview(false); });

  return {
    update({ yaml, baselineYaml }) {
      st.yaml = yaml;
      st.baselineLines = new Set((baselineYaml || '').split('\n'));
      renderCode(); renderIssues(); renderChanges(); renderBar();
    },
    renderStatus() { renderIssues(); renderChanges(); renderBar(); },
    setContainer(on) { st.container = on; renderServer(); },
    copy, download, github, opml, openPreview, closePreview,
    get yaml() { return st.yaml; },
  };
}
