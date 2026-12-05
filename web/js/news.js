// What's new: release notes and the weekly digest, rendered from news.json.
// news.json is built from docs/log.md by scripts/build.mjs and holds public fields only.
// Routes: #updates, #updates/<category>, #<entry-id>, #digest, #digest/<YYYY-Www>.

import { mountThemeToggle } from './theme.js';

const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const cats = $('#cats');
const state = { news: null, category: null };
const PAGE_TITLE = 'What’s new · SignalNews';

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v; // build-time HTML from mdInlineToHtml (escaped there)
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(kid));
  return n;
}

function svg(d, cls = 'icon icon--sm') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const CHEVRON_RIGHT = 'M9 6l6 6-6 6';
const CHEVRON_LEFT = 'M15 6l-6 6 6 6';
const CHEVRON_DOWN = 'M6 9l6 6 6-6';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function fmtDate(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : (s || 'Undated');
}
function fmtRange(a, b) {
  const x = String(a).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const y = String(b).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!x || !y || x[1] !== y[1]) return `${fmtDate(a)} to ${fmtDate(b)}`;
  return x[2] === y[2] ? `${+x[3]} to ${fmtDate(b)}` : `${+x[3]} ${MONTHS[+x[2] - 1]} to ${fmtDate(b)}`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const weekName = (w) => `Week of ${fmtDate(w.start)}`;

// ---------- category filter ----------
function renderCats() {
  const { categories, entries } = state.news;
  const chip = (key, label, count) => {
    const b = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.category === key) },
      label, el('span', { class: 'count' }, String(count)));
    b.addEventListener('click', () => { location.hash = key ? `updates/${key}` : 'updates'; });
    return b;
  };
  cats.replaceChildren(chip(null, 'All', entries.length), ...categories.map((c) => chip(c.key, c.label, c.count)));
}

// ---------- updates ----------
function note(e) {
  const art = el('article', { class: 'note', id: e.id, tabindex: '-1', 'aria-labelledby': `${e.id}-h` },
    el('h3', { class: 'note__title', id: `${e.id}-h` }, el('a', { href: `#${e.id}` }, e.headline)),
    el('p', { class: 'note__meta' }, el('span', { class: 'badge' }, e.category)),
    e.summaryHtml ? el('div', { class: 'note__summary prose', html: e.summaryHtml }) : null);
  if (e.detailHtml) {
    const label = el('span', {}, 'More detail');
    const d = el('details', { class: 'note__more' },
      el('summary', {}, label, svg(CHEVRON_DOWN)),
      el('div', { class: 'note__detail prose', html: e.detailHtml }));
    d.addEventListener('toggle', () => { label.textContent = d.open ? 'Less detail' : 'More detail'; });
    art.append(d);
  }
  return art;
}

function renderUpdates(targetId = null) {
  const all = state.news.entries;
  const shown = state.category ? all.filter((e) => e.area === state.category) : all;
  main.replaceChildren(el('h2', { class: 'visually-hidden' }, 'Updates'));
  if (!all.length) {
    main.append(el('div', { class: 'empty' }, el('h2', {}, 'No updates yet'),
      el('p', {}, 'Release notes appear here as SignalNews changes. Subscribe via RSS to hear about the first one.')));
    return;
  }
  if (!shown.length) {
    main.append(el('div', { class: 'empty' }, el('h2', {}, 'No updates in this category'),
      el('p', {}, el('a', { class: 'btn', href: '#updates' }, 'Show all updates'))));
    return;
  }
  const byDate = new Map();
  for (const e of shown) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  for (const [date, items] of byDate) {
    const hid = `d-${date || 'undated'}`;
    main.append(el('section', { class: 'day', 'aria-labelledby': hid },
      el('div', { class: 'day__head' },
        el('h2', { class: 'day__date', id: hid }, el('time', { datetime: date }, fmtDate(date))),
        el('p', { class: 'day__count' }, plural(items.length, 'update', 'updates'))),
      el('ol', { class: 'day__list' }, items.map((e) => el('li', {}, note(e))))));
  }
  if (targetId) {
    const t = document.getElementById(targetId);
    if (t) {
      const d = t.querySelector('details');
      if (d) d.open = true;
      t.classList.add('is-target');
      t.scrollIntoView({ block: 'start' });
      t.focus({ preventScroll: true });
    }
  }
}

// ---------- weekly digest ----------
function renderDigestList() {
  const { weeks } = state.news;
  main.replaceChildren(
    el('div', { class: 'view-head' },
      el('h2', { class: 'view-title' }, 'Weekly digest'),
      el('p', { class: 'view-desc' }, 'A short summary of each week’s updates, grouped by area.')));
  if (!weeks.length) {
    main.append(el('p', { class: 'status' }, 'The first digest is written after the first week of updates.'));
    return;
  }
  main.append(el('ol', { class: 'digest-list' }, weeks.map((w) => {
    const labels = w.categories.map((c) => c.label);
    const shownLabels = labels.length > 4 ? `${labels.slice(0, 3).join(', ')} and ${labels.length - 3} more` : list(labels);
    return el('li', {}, el('a', { class: 'digest-row', href: `#digest/${w.key}` },
      el('span', { class: 'digest-row__text' },
        el('span', { class: 'digest-row__title' }, weekName(w)),
        el('span', { class: 'digest-row__meta' }, `${plural(w.count, 'update', 'updates')} · ${shownLabels}`)),
      svg(CHEVRON_RIGHT, 'icon digest-row__go')));
  })));
}

function renderDigest(key) {
  const { weeks, entries } = state.news;
  const w = weeks.find((x) => x.key === key);
  if (!w) {
    main.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'That digest isn’t available'),
      el('p', {}, el('a', { class: 'btn', href: '#digest' }, 'See all weekly digests'))));
    return;
  }
  document.title = `${weekName(w)} · SignalNews`;
  const items = w.entryIds.map((id) => entries.find((e) => e.id === id)).filter(Boolean);
  const i = weeks.indexOf(w);
  const newer = weeks[i - 1];
  const older = weeks[i + 1];
  const issue = el('article', { class: 'issue', 'aria-labelledby': 'issue-h' },
    el('p', { class: 'back' }, el('a', { href: '#digest' }, svg(CHEVRON_LEFT), 'All weekly digests')),
    el('h2', { class: 'view-title', id: 'issue-h' }, weekName(w)),
    el('p', { class: 'issue__range' }, el('time', { datetime: w.start }, fmtRange(w.start, w.end))),
    el('p', { class: 'issue__intro' }, `${plural(w.count, 'update', 'updates')} shipped this week, covering ${list(w.categories.map((c) => c.label))}.`));
  for (const c of w.categories) {
    const inCat = items.filter((e) => e.area === c.key);
    if (!inCat.length) continue;
    issue.append(el('section', { class: 'issue__cat', 'aria-labelledby': `cat-${c.key}` },
      el('h3', { class: 'issue__cat-title', id: `cat-${c.key}` }, c.label),
      el('ul', { class: 'issue__list' }, inCat.map((e) => el('li', { class: 'issue__item' },
        el('h4', { class: 'issue__headline' }, el('a', { href: `#${e.id}` }, e.headline)),
        e.summaryHtml ? el('div', { class: 'prose', html: e.summaryHtml }) : null)))));
  }
  if (newer || older) {
    issue.append(el('nav', { class: 'pager', 'aria-label': 'Other digests' },
      newer ? el('a', { href: `#digest/${newer.key}` }, el('span', { class: 'pager__dir' }, 'Newer'), weekName(newer)) : el('span'),
      older ? el('a', { href: `#digest/${older.key}`, class: 'pager__older' }, el('span', { class: 'pager__dir' }, 'Older'), weekName(older)) : el('span')));
  }
  main.replaceChildren(issue);
}

// ---------- routing ----------
function route(fromNav = false) {
  if (!state.news) return;
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  document.title = PAGE_TITLE;
  let view = 'updates';
  let target = null;
  if (h === 'digest') { view = 'digest'; renderDigestList(); }
  else if (h.startsWith('digest/')) { view = 'digest'; renderDigest(h.slice(7)); }
  else {
    if (h.startsWith('updates/')) state.category = state.news.categories.some((c) => c.key === h.slice(8)) ? h.slice(8) : null;
    else if (h && h !== 'updates' && state.news.entries.some((e) => e.id === h)) { state.category = null; target = h; }
    else state.category = null;
    renderUpdates(target);
  }
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  cats.hidden = view !== 'updates' || !state.news.entries.length;
  if (!cats.hidden) renderCats();
  if (fromNav && !target) {
    const top = document.querySelector('.tabs').getBoundingClientRect().top + window.scrollY - 8;
    if (window.scrollY > top) window.scrollTo(0, top);
    main.focus({ preventScroll: true });
  }
}

async function init() {
  try {
    const res = await fetch('news.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`news.json returned ${res.status}`);
    state.news = await res.json();
    state.news.categories ||= [];
    state.news.weeks ||= [];
    state.news.entries ||= [];
  } catch {
    main.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'Updates couldn’t be loaded'),
      el('p', {}, 'Check your connection and try again. Running SignalNews locally? Build the site first with npm run build.'),
      el('p', {}, el('button', { class: 'btn', type: 'button', id: 'retry' }, 'Try again'))));
    $('#retry').addEventListener('click', () => location.reload());
    return;
  }
  route();
  window.addEventListener('hashchange', () => route(true));
}
mountThemeToggle();
init();
