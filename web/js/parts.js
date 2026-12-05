// Shared render parts: source marks, badges, type markers, coverage strip.

import { html, raw, icon, esc } from './dom.js';
import { sourcesById, outletOf, getItem } from './data.js';
import { store } from './store.js';
import { relativeTime, longDateTime, formatDuration } from './lib/dates.js';
import { rowSize } from './lib/views.js';

const MARK_HUES = 8;
export function hueIndex(key) {
  let h = 0;
  for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % MARK_HUES) + 1;
}

export function initials(name) {
  const s = String(name || '?').replace(/^r\//i, 'R ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  const acronym = s.match(/\b[A-Z]{2,4}\b/);
  if (acronym) return acronym[0].slice(0, 3);
  const words = s.split(/\s+/).filter((w) => !/^(the|a|an|of|and|news)$/i.test(w));
  const w = words.length ? words : s.split(/\s+/);
  if (w.length === 1) return w[0].slice(0, 2).replace(/^./, (c) => c.toUpperCase());
  return (w[0][0] + w[1][0]).toUpperCase();
}

/** Monogram mark for a source or outlet; the site icon (if any) loads on top. */
export function mark(name, key, iconUrl, size = '') {
  const showIcons = store.prefs().siteIcons !== false;
  const ini = initials(name);
  return html`<span class="mark ${size ? `mark--${size}` : ''}" data-hue="${hueIndex(key || name)}" data-len="${ini.length}" aria-hidden="true"><span class="mark__txt">${ini}</span>${showIcons && iconUrl ? html`<img class="mark__img" src="${iconUrl}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
}

export function itemMark(item, size = '') {
  const o = outletOf(item);
  const s = sourcesById.get(item.sourceId);
  const iconUrl = o.via
    ? (item.origin?.domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(item.origin.domain)}&sz=64` : null)
    : s?.icon;
  return mark(o.name, o.key, iconUrl, size);
}

export function sourceMark(src, size = '') {
  return mark(src?.name || '?', `s:${src?.id}`, src?.icon, size);
}

// ---------- trust ----------
export function credInfo(item) {
  const c = item?.scores?.credibility;
  const flags = item?.scores?.flags || [];
  if (flags.includes('satire')) return { level: 'satire', label: 'Satire', tone: 'bad', icon: 'i-shield-alert' };
  if (typeof c !== 'number') return { level: 'unknown', label: 'Not rated', tone: '', icon: 'i-shield' };
  if (c >= 75) return { level: 'high', label: 'High credibility', short: 'Credible', tone: 'ok', icon: 'i-shield-check' };
  if (c >= 55) return { level: 'moderate', label: 'Moderate credibility', short: 'Moderate', tone: '', icon: 'i-shield' };
  if (c >= 40) return { level: 'caution', label: 'Caution', short: 'Caution', tone: 'warn', icon: 'i-shield-alert' };
  return { level: 'doubtful', label: 'Doubtful', short: 'Doubtful', tone: 'bad', icon: 'i-shield-alert' };
}

export function importanceInfo(item) {
  const v = item?.scores?.importance ?? 0;
  if (v >= 75) return { level: 'high', label: 'High importance' };
  if (v >= 50) return { level: 'medium', label: 'Medium importance' };
  return { level: 'low', label: 'Low importance' };
}

export const FLAG_LABELS = {
  corroborated: ['Corroborated', 'ok'], 'single-source': ['Single source', ''], 'trusted-source': ['Trusted source', 'ok'],
  'low-credibility-source': ['Low-credibility source', 'bad'], satire: ['Satire', 'bad'], clickbait: ['Clickbait headline', 'warn'],
  sensational: ['Sensational wording', 'warn'], opinion: ['Opinion', 'info'], breaking: ['Breaking', 'info'],
  'unverified-claim': ['Unverified claim', 'warn'], 'old-news': ['Old news resurfacing', 'warn'],
};

/** Row badges: importance, credibility caution, flags that matter, user tags. */
export function rowBadges(item, { max = 3 } = {}) {
  const out = [];
  const flags = item.scores?.flags || [];
  if (item.highlight) out.push(html`<span class="badge badge--accent">${icon('i-bolt', 'icon--xs')}Breaking</span>`);
  const cred = credInfo(item);
  if (cred.level === 'satire') out.push(html`<span class="badge badge--bad">${icon('i-shield-alert', 'icon--xs')}Satire</span>`);
  else if (cred.level === 'doubtful' || cred.level === 'caution') {
    out.push(html`<span class="badge badge--${cred.tone}" title="Credibility ${item.scores.credibility}/100">${icon('i-shield-alert', 'icon--xs')}${cred.short}</span>`);
  }
  if (flags.includes('clickbait') && cred.level !== 'satire') out.push(html`<span class="badge badge--warn">Clickbait</span>`);
  if ((item.scores?.importance ?? 0) >= 75 && !item.highlight) out.push(html`<span class="badge badge--info">${icon('i-bolt', 'icon--xs')}Important</span>`);
  const tags = store.userTags(item.id);
  const shown = out.slice(0, max);
  for (const t of tags.slice(0, 3)) shown.push(html`<span class="badge badge--tag">${icon('i-tag', 'icon--xs')}${t}</span>`);
  return shown;
}

export function typeMarker(item) {
  const m = item.media;
  switch (item.type) {
    case 'video': return html`<span class="tmark">${icon('i-video', 'icon--xs')}<span>Video${m?.duration ? html` · <span class="num">${formatDuration(m.duration)}</span>` : ''}</span></span>`;
    case 'podcast': return html`<span class="tmark">${icon('i-podcast', 'icon--xs')}<span>Podcast${m?.duration ? html` · <span class="num">${Math.round(m.duration / 60)} min</span>` : ''}</span></span>`;
    case 'discussion': return html`<span class="tmark">${icon('i-discussion', 'icon--xs')}<span>${item.popularity?.label ? html`<span class="num">${item.popularity.label.split(' · ')[0]}</span>` : 'Discussion'}</span></span>`;
    case 'post': return html`<span class="tmark">${icon('i-discussion', 'icon--xs')}<span>${item.popularity?.label ? html`<span class="num">${item.popularity.label}</span>` : 'Post'}</span></span>`;
    case 'release': return html`<span class="tmark">${icon('i-release', 'icon--xs')}<span>Release</span></span>`;
    default: return '';
  }
}

export function timeEl(item, now = new Date()) {
  const iso = item.published || item.fetched;
  return html`<time datetime="${iso}" title="${longDateTime(iso)}">${relativeTime(iso, now)}</time>`;
}

/** Distinct outlets in a row (loaded versions first, then cluster sources not loaded). */
export function rowOutlets(row) {
  const seen = new Set(); const out = [];
  for (const m of row.members) {
    const o = outletOf(m);
    if (seen.has(o.key)) continue;
    seen.add(o.key); out.push({ ...o, item: m });
  }
  for (const id of row.lead.cluster?.sources || []) {
    const key = `s:${id}`;
    if (seen.has(key) || row.members.some((m) => m.sourceId === id)) continue;
    const s = sourcesById.get(id);
    seen.add(key); out.push({ name: s?.name || id, via: null, key, item: null, sourceId: id });
  }
  return out;
}

/** The signature move: who else ran it. */
export function coverageStrip(row, { expanded = false, id } = {}) {
  const size = rowSize(row);
  if (size < 2) return '';
  const outlets = rowOutlets(row);
  const marks = outlets.slice(0, 5).map((o) => {
    const s = o.item ? sourcesById.get(o.item.sourceId) : sourcesById.get(o.sourceId);
    const iconUrl = o.via ? (o.item?.origin?.domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(o.item.origin.domain)}&sz=64` : null) : s?.icon;
    return mark(o.name, o.key, iconUrl, 'xs');
  });
  const names = outlets.slice(0, 3).map((o) => o.name).join(', ');
  return html`<button class="coverage" type="button" data-action="coverage" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${id}" title="${names}${outlets.length > 3 ? ' and others' : ''}">
    <span class="coverage__marks">${marks}</span>
    <span class="coverage__count"><span class="num">${size}</span> outlets</span>
    ${icon('i-chevron-down', 'icon--xs coverage__chev')}
  </button>`;
}

export function coverageList(row, { now = new Date(), activeId = null } = {}) {
  const outlets = rowOutlets(row);
  return html`<ul class="versions">${outlets.map((o) => {
    if (!o.item) {
      return html`<li class="version version--missing">${mark(o.name, o.key, sourcesById.get(o.sourceId)?.icon, 'xs')}<span class="version__src">${o.name}</span><span class="version__note">Version outside the loaded days</span></li>`;
    }
    const it = o.item; const cred = credInfo(it);
    const read = store.isRead(it.id);
    return html`<li class="version ${it.id === activeId ? 'is-active' : ''} ${read ? 'is-read' : ''}">
      ${mark(o.name, o.key, null, 'xs')}
      <span class="version__src">${o.name}${o.via ? html` <span class="version__via">via ${o.via}</span>` : ''}</span>
      <span class="version__time">${timeEl(it, now)}</span>
      <a class="version__title" href="#/item/${it.id}" data-open="${it.id}">${it.title}</a>
      ${cred.tone === 'warn' || cred.tone === 'bad' ? html`<span class="badge badge--${cred.tone}">${cred.short || cred.label}</span>` : ''}
    </li>`;
  })}</ul>`;
}

/** Transcript fetching is off (YouTube blocks it from CI), so caption warnings are not worth showing anyone. */
export const isTranscriptNoise = (msg) => /transcript|caption/i.test(String(msg || ''));

export function itemFromEl(el) {
  const id = el?.closest?.('[data-id]')?.dataset.id;
  return id ? getItem(id) : null;
}

export { esc, raw };
