// SignalNews reader: routing, view assembly, actions, keyboard, refresh.

import { html, raw, icon, render, $, $$, toast, announce, openDialog, sheetHead, isPhone, isSplit, isWide, LAYOUT_QUERIES, debounce, prefersReducedMotion, copyText } from './dom.js';
import { store } from './store.js';
import {
  loadIndex, getIndex, ensureDays, ensureIds, loadedItems, getItem, findItem, sourcesById, folderOfSource, findFolder, DataError,
} from './data.js';
import { resolveRange, shardsForRange, inRange, itemTime, RANGE_LABELS, agoPhrase } from './lib/dates.js';
import { parseQuery, matchItem, isEmptyQuery } from './lib/query.js';
import { groupClusters, sortRows, selectBriefing, topFolder, isVideo, briefingTopCount } from './lib/views.js';
import { initList, renderList, refreshRows, setActive, setCursor, cursorId, orderedIds, allRows, rowForItem } from './list.js';
import { initReader, showItem, clearReader, refreshBar, currentItem } from './reader.js';
import { initRail, renderRail, markCurrent, VIEW_LABELS, SHORTCUTS } from './rail.js';
import { initFilters, renderTimebar, renderSort, renderFilterCount, openBuilder, saveCurrentSearch } from './filters.js';
import { openShare } from './share-ui.js';
import { initListen, enqueue, listenNow, queueLength, listenPageHTML, afterListenRender, renderMini } from './listen.js';
import { initSync } from './sync.js';
import { initSettings, openSettings } from './settings.js';
import { applyTheme, mountThemeToggle } from './theme.js';

const SAVED_VIEWS = new Set(['starred', 'later']);
const DEFAULT_SORT = { trending: 'trending', mostread: 'mostread', briefing: 'importance', videos: 'newest' };

const ui = {
  route: null,        // current route (may be an item)
  listRoute: null,    // last list route
  itemId: null,
  rangeItems: [],     // items within the active range (for counts)
  listItems: [],      // items in the current list (after route + query filter)
  cameFromList: false,
  loadError: null,
  renderSeq: 0,
  openedThisSession: new Set(),
  focusMode: false,   // full-screen reading: rail and list hidden, the story fills the window
  autoplay: null,     // item id to start playing when it opens (Videos tiles)
  briefCols: 1,       // grid columns the briefing's Top stories were laid out for
};

// ---------- routing ----------
function parseHash(hash = location.hash) {
  const h = String(hash || '').replace(/^#\/?/, '');
  const [pathPart, qs = ''] = h.split('?');
  const q = new URLSearchParams(qs).get('q') || '';
  const parts = pathPart.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const [kind, ...rest] = parts;
  switch (kind) {
    case 'view': return { kind: 'view', value: VIEW_LABELS[rest[0]] ? rest[0] : 'briefing', q };
    case 'folder': return { kind: 'folder', value: rest.join('/'), q };
    case 'tag': return { kind: 'tag', value: rest[0] || '', q };
    case 'source': return { kind: 'source', value: rest[0] || '', q };
    case 'saved': return { kind: 'saved', value: rest[0] || '', q };
    case 'item': return { kind: 'item', value: rest[0] || '', q };
    case 'search': return { kind: 'search', value: '', q };
    case 'feeds': return { kind: 'feeds', value: '', q };
    case 'listen': return { kind: 'listen', value: '', q };
    default: return { kind: 'view', value: 'briefing', q };
  }
}

export function routeHash(r, q = r?.q) {
  if (!r) return '#/view/briefing';
  const enc = (s) => encodeURIComponent(s);
  let p;
  switch (r.kind) {
    case 'folder': p = `#/folder/${r.value.split('/').map(enc).join('/')}`; break;
    case 'tag': case 'source': case 'saved': case 'item': p = `#/${r.kind}/${enc(r.value)}`; break;
    case 'search': case 'feeds': case 'listen': p = `#/${r.kind}`; break;
    default: p = `#/view/${r.value}`;
  }
  return q ? `${p}?q=${encodeURIComponent(q)}` : p;
}

const sameList = (a, b) => a && b && a.kind === b.kind && a.value === b.value && (a.q || '') === (b.q || '');

async function onRoute() {
  const r = parseHash();
  const prev = ui.route;
  ui.route = r;
  document.getElementById('app').dataset.route = r.kind === 'view' ? r.value : r.kind;
  if (r.kind === 'feeds' && !isPhone()) { location.replace('#/view/briefing'); return; }
  if (r.kind === 'item') {
    ui.cameFromList = !!(prev && prev.kind !== 'item');
    if (!ui.listRoute) {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem('signaldesk:listRoute') || 'null'); } catch { /* ignore */ }
      ui.listRoute = saved && saved.kind ? saved : { kind: 'view', value: 'all', q: '' };
      await renderView();
    }
    await openItem(r.value);
    return;
  }
  const listChanged = !sameList(r, ui.listRoute) || ui.loadError;
  ui.listRoute = r;
  try { sessionStorage.setItem('signaldesk:listRoute', JSON.stringify(r)); } catch { /* ignore */ }
  if (ui.itemId) closeReaderUI();
  updateTabs();
  if (listChanged) {
    await renderView();
    if (prev?.kind !== 'item' || !isSplit()) $('#list')?.scrollTo?.(0, 0);
    if (prev && prev.kind !== 'item' && isPhone()) window.scrollTo(0, 0);
  } else if (prev?.kind === 'item') {
    const cid = prev.value;
    setActive(null);
    if (cid) setCursor(cid, { focus: !isSplit() });
  }
}

function updateTabs() {
  const r = ui.route;
  const lr = ui.listRoute;
  let tab = 'feeds';
  const k = r?.kind === 'item' ? lr : r;
  if (!k) tab = 'briefing';
  else if (k.kind === 'view' && k.value === 'briefing') tab = 'briefing';
  else if (k.kind === 'view' && SAVED_VIEWS.has(k.value)) tab = 'saved';
  else if (k.kind === 'search') tab = 'search';
  else if (k.kind === 'listen') tab = 'listen';
  for (const a of $$('.tabbar__tab')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  markCurrent();
}

// ---------- ranges / sort / query ----------
function rangeSlot() { return ui.listRoute?.kind === 'view' && SAVED_VIEWS.has(ui.listRoute.value) ? 'savedRange' : 'range'; }
function currentRangeSpec() { return store.local[rangeSlot()] || (rangeSlot() === 'savedRange' ? 'all' : '7d'); }
function currentRange() { return resolveRange(currentRangeSpec(), new Date(), { retentionDays: getIndex()?.retentionDays || 30 }); }
function sortKey() { const r = ui.listRoute; return r?.kind === 'view' ? r.value : r?.kind || 'all'; }
function currentSort() { return store.local.sorts?.[sortKey()] || DEFAULT_SORT[sortKey()] || 'newest'; }
function currentQuery() { return ui.listRoute?.q || ''; }

function setRange(spec) {
  store.setLocal({ [rangeSlot()]: spec });
  renderView();
}
function setSort(v, { silent = false } = {}) {
  store.setLocal({ sorts: { ...(store.local.sorts || {}), [sortKey()]: v } });
  if (!silent) renderView();
}
function setQuery(q) {
  const r = ui.listRoute || { kind: 'view', value: 'all' };
  const base = r.kind === 'view' && r.value === 'briefing' && q ? { kind: 'view', value: 'all' } : r;
  const target = routeHash({ ...base, q });
  if (location.hash !== target) location.replace(target);
}

// ---------- item filtering ----------
function queryCtx() {
  const prev = store.local.prevVisit || 0;
  return { now: new Date(), state: store.state, sourcesById, isNew: (it) => prev > 0 && Date.parse(it.fetched || it.published) > prev };
}

function routeFilter(r) {
  switch (r.kind) {
    case 'folder': return (it) => { const f = folderOfSource.get(it.sourceId) || ''; return f === r.value || f.startsWith(`${r.value}/`); };
    case 'tag': { const t = r.value.toLowerCase(); return (it) => it.tags.includes(t) || store.userTags(it.id).includes(t); }
    case 'source': return (it) => it.sourceId === r.value;
    case 'view':
      if (r.value === 'unread') return (it) => !store.isRead(it.id);
      if (r.value === 'starred') return (it) => store.isStarred(it.id);
      if (r.value === 'later') return (it) => store.isLater(it.id);
      if (r.value === 'videos') return isVideo;
      return () => true;
    default: return () => true;
  }
}

function savedSearchQuery(r) {
  if (r.kind !== 'saved') return '';
  return store.savedSearches().find((s) => s.id === r.value)?.query || '';
}

// ---------- counts for rail ----------
function counts() {
  // Count unread STORIES with the same rule as the list header: group each bucket's items into
  // cluster rows and count rows whose lead is unread. So a folder badge equals the "N unread"
  // shown when you open that folder.
  const buckets = { all: [], folders: new Map(), sources: new Map(), tags: new Map() };
  const push = (map, k, it) => { const l = map.get(k); if (l) l.push(it); else map.set(k, [it]); };
  for (const it of ui.rangeItems) {
    buckets.all.push(it);
    push(buckets.sources, it.sourceId, it);
    const f = folderOfSource.get(it.sourceId);
    if (f) { const parts = f.split('/'); for (let i = 1; i <= parts.length; i++) push(buckets.folders, parts.slice(0, i).join('/'), it); }
    for (const t of it.tags) push(buckets.tags, t, it);
  }
  const unreadStories = (items) => groupClusters(items).reduce((n, row) => n + (store.isRead(row.lead.id) ? 0 : 1), 0);
  const tally = (map) => new Map([...map].map(([k, items]) => [k, unreadStories(items)]));
  const c = { views: { unread: unreadStories(buckets.all), starred: 0, later: 0, videos: 0 }, folders: tally(buckets.folders), sources: tally(buckets.sources), tags: tally(buckets.tags) };
  c.views.videos = ui.rangeItems.filter((it) => isVideo(it) && !store.isRead(it.id)).length;
  c.views.starred = store.flaggedIds('starred').length;
  c.views.later = store.flaggedIds('later').length;
  return c;
}
const rerenderRail = debounce(() => renderRail(), 120);
const rerenderView = debounce(() => renderView(), 150);

// ---------- header ----------
function viewTitle(r) {
  switch (r.kind) {
    case 'view': return VIEW_LABELS[r.value] || 'Stories';
    case 'folder': return r.value.split('/').pop();
    case 'tag': return `#${r.value}`;
    case 'source': return sourcesById.get(r.value)?.name || 'Source';
    case 'saved': return store.savedSearches().find((s) => s.id === r.value)?.name || 'Saved search';
    case 'search': return 'Search';
    case 'listen': return 'Listen';
    case 'feeds': return 'Feeds';
    default: return 'Stories';
  }
}
function setHeader(r, sub = '') {
  const title = viewTitle(r);
  $('#view-title').textContent = title;
  const crumb = $('#view-crumb');
  if (r.kind === 'folder' && r.value.includes('/')) { crumb.hidden = false; crumb.textContent = r.value.split('/').slice(0, -1).join(' / '); }
  else if (r.kind === 'source') { crumb.hidden = false; crumb.textContent = sourcesById.get(r.value)?.folder?.replace(/\//g, ' / ') || ''; }
  else if (r.kind === 'saved') { crumb.hidden = false; crumb.textContent = 'Saved search'; }
  else crumb.hidden = true;
  $('#view-sub').textContent = sub;
  document.title = `${title} · ${getIndex()?.title || 'SignalNews'}`;
}

function setSub(text) { $('#view-sub').textContent = text; }

// ---------- empty / error states ----------
function emptyState({ title, text, actions = [], iconId = 'i-briefing', tone = '' }) {
  return html`<div class="empty ${tone ? `empty--${tone}` : ''}">
    <span class="empty__icon">${icon(iconId)}</span>
    <h2 class="empty__title">${title}</h2>
    <p class="empty__text">${text}</p>
    ${actions.length ? html`<div class="empty__actions">${actions}</div>` : ''}
  </div>`;
}

function noDataState(err) {
  const offline = err?.kind === 'offline' || !navigator.onLine;
  if (offline) {
    return emptyState({ iconId: 'i-offline', title: "You're offline", text: 'SignalNews could not reach the stories and has no saved copy yet. Connect once and the latest collection is kept for offline reading.',
      actions: [html`<button class="btn btn--primary" type="button" data-action="retry">${icon('i-refresh')}Try again</button>`] });
  }
  if (err?.kind === 'missing') {
    return emptyState({ iconId: 'i-rss', title: 'No collection yet', text: raw(`The first daily run happens at 04:00 UTC (or run <code>npm run collect</code> / trigger the Collect workflow). Add or check your sources in the Builder.`),
      actions: [html`<a class="btn btn--primary" href="builder.html">${icon('i-builder')}Open Builder</a>`, html`<button class="btn" type="button" data-action="retry">${icon('i-refresh')}Check again</button>`] });
  }
  return emptyState({ iconId: 'i-alert', tone: 'bad', title: "The stories couldn't be loaded", text: `${err?.message || 'Unknown error'}. The collector may still be publishing; try again in a minute.`,
    actions: [html`<button class="btn btn--primary" type="button" data-action="retry">${icon('i-refresh')}Try again</button>`] });
}

function onboardingCard() {
  if (store.local.onboarded) return '';
  return html`<aside class="welcome" aria-labelledby="welcome-h">
    <div class="welcome__text">
      <h2 class="welcome__h" id="welcome-h">Your desk is ready</h2>
      <ul class="welcome__tips">
        <li>${icon('i-layers', 'icon--sm')}<span><strong>Coverage strips</strong> show every outlet that ran a story. Tap one to compare versions.</span></li>
        <li>${icon('i-shield-check', 'icon--sm')}<span><strong>Trust signals</strong> explain credibility in plain reasons, never just a score.</span></li>
        <li class="only-touch">${icon('i-hand', 'icon--sm')}<span><strong>Swipe</strong> a story left to mark it read, right to save it for later.</span></li>
        <li class="only-pointer">${icon('i-keyboard', 'icon--sm')}<span><strong>Keyboard</strong>: <span class="kbd">j</span> <span class="kbd">k</span> to move, <span class="kbd">/</span> to search, <span class="kbd">?</span> for the rest.</span></li>
      </ul>
    </div>
    <button class="btn btn--sm" type="button" data-action="dismiss-welcome">Got it</button>
  </aside>`;
}

function emptyForView(r, q) {
  const rangeLabel = currentRange().label.toLowerCase();
  const wider = currentRangeSpec() !== 'all' ? html`<button class="btn" type="button" data-action="range-all">${icon('i-calendar')}Search all ${getIndex()?.retentionDays || 30} days</button>` : '';
  if (q) {
    return emptyState({ iconId: 'i-search', title: 'No stories match', text: html`Nothing matches <code>${q}</code> in ${rangeLabel}. Try fewer terms, or widen the time range.`,
      actions: [html`<button class="btn btn--primary" type="button" data-action="clear-query">${icon('i-x')}Clear search</button>`, wider] });
  }
  if (r.kind === 'view') {
    switch (r.value) {
      case 'starred': return emptyState({ iconId: 'i-star', title: 'No starred stories', text: html`Star stories worth keeping with ${icon('i-star', 'icon--xs')}<span class="only-pointer"> or <span class="kbd">s</span></span>. They stay here across devices once sync is on.` });
      case 'later': return emptyState({ iconId: 'i-later', title: 'Nothing saved for later', text: html`<span class="only-touch">Swipe a story right</span><span class="only-pointer">Press <span class="kbd">l</span> on a story</span> to keep it here until you have time.` });
      case 'unread': return emptyState({ iconId: 'i-check', title: 'All caught up', text: html`You've read everything in ${rangeLabel}. New stories arrive with the next daily collection.`, actions: [wider] });
      case 'videos': return emptyState({ iconId: 'i-video', title: `No new videos in ${rangeLabel}`, text: 'Clips from every YouTube channel you follow land here, newest first. Follow more channels in the Builder.',
        actions: [wider, html`<a class="btn" href="builder.html">${icon('i-builder')}Open Builder</a>`] });
      default: break;
    }
  }
  return emptyState({ iconId: 'i-calendar', title: `Nothing in ${rangeLabel}`, text: 'There are no stories here for this time range yet. The collector runs once a day.', actions: [wider] });
}

// ---------- main render ----------
async function renderView() {
  const seq = ++ui.renderSeq;
  const r = ui.listRoute || parseHash();
  updateTabs();
  renderTimebar();
  renderSort(currentSort());
  const q = r.q || '';
  const qInput = $('#q');
  if (document.activeElement !== qInput) qInput.value = q;
  renderFilterCount(q);

  if (r.kind === 'listen') { setHeader(r, `${queueLength()} in queue`); renderListen(); return; }

  setHeader(r, '');
  let idx = getIndex();
  if (!idx) {
    try { ({ index: idx } = await loadIndex()); } catch (e) {
      ui.loadError = e;
      setHeader(r, '');
      renderList({ rows: [], empty: noDataState(e) });
      renderRail();
      return;
    }
  }
  ui.loadError = null;
  if (seq !== ui.renderSeq) return;

  const range = currentRange();
  const days = shardsForRange(range, idx.days);
  const needIds = r.kind === 'view' && SAVED_VIEWS.has(r.value) ? store.flaggedIds(r.value === 'starred' ? 'starred' : 'later') : [];
  let failed = 0;
  const onProgress = (done, total) => { if (seq === ui.renderSeq && total > 3) setSub(`Loading ${done} of ${total} days…`); };
  const onError = () => { failed++; };
  $('#list-body').setAttribute('aria-busy', 'true');
  await ensureDays(days, { onProgress, onError });
  if (needIds.length) await ensureIds(needIds, { onProgress, onError });
  if (seq !== ui.renderSeq) return;
  const banner = $('#banner');
  if (failed) { banner.hidden = false; render(banner, html`${icon('i-alert', 'icon--sm')}<span>${failed} day${failed === 1 ? '' : 's'} could not be loaded.</span><button class="link-btn" type="button" data-action="retry">Retry</button>`); }
  else if (!navigator.onLine) { banner.hidden = false; render(banner, html`${icon('i-offline', 'icon--sm')}<span>Offline. Showing the last saved collection.</span>`); }
  else banner.hidden = true;

  const all = loadedItems();
  const rangeItems = all.filter((it) => inRange(range, it.published || it.fetched));
  ui.rangeItems = rangeItems;
  rerenderRail();

  if (r.kind === 'feeds') { setHeader(r, ''); $('#list-body').setAttribute('aria-busy', 'false'); return; }

  const ctx = queryCtx();
  const ast = parseQuery([savedSearchQuery(r), q].filter(Boolean).join(' '));
  const base = SAVED_VIEWS.has(r.value) && r.kind === 'view' ? all.filter((it) => inRange(range, it.published || it.fetched)) : rangeItems;
  const rf = routeFilter(r);
  const items = base.filter((it) => rf(it) && (isEmptyQuery(ast) || matchItem(ast, it, ctx)));
  ui.listItems = items;
  const rangeLabel = range.label;

  if (r.kind === 'search' && !q) {
    setHeader(r, '');
    renderList({ rows: [], empty: searchHome() });
    return;
  }

  if (r.kind === 'view' && r.value === 'briefing' && !q) {
    const b = selectBriefing(items, { now: Date.now(), folderOf: (id) => folderOfSource.get(id), topCount: briefingTopCount(ui.briefCols), perFolder: 3, folderOrder: idx.folders.map((f) => f.name) });
    const d = new Date();
    setHeader(r, `${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · ${rangeLabel}`);
    const sections = [{ title: 'Top stories', sub: 'Important and corroborated first', rows: b.top, lead: true, top: true, action: b.top.length ? html`<button class="btn btn--ghost btn--sm section__act" type="button" data-action="listen-briefing">${icon('i-headphones', 'icon--sm')}Listen</button>` : '' },
      ...b.folders.map((f) => ({ title: f.name, rows: f.rows, column: true, href: routeHash({ kind: 'folder', value: f.name }) }))];
    renderList({
      head: onboardingCard(),
      sections,
      empty: emptyForView(r, ''),
      footer: b.top.length ? html`<p class="list-end">${icon('i-check', 'icon--sm')}That's the briefing. <a href="#/view/all">See every story</a> or <a href="#/view/unread">just the unread</a>.</p>` : '',
    });
    afterRender();
    // the Top stories grid fills whole rows: if the pane fits a different number of columns, lay it out again
    const cols = topGridColumns();
    if (cols !== ui.briefCols && briefingTopCount(cols) !== briefingTopCount(ui.briefCols)) { ui.briefCols = cols; if (seq === ui.renderSeq) renderView(); } else ui.briefCols = cols;
    return;
  }

  if (r.kind === 'view' && r.value === 'videos') {
    const sort = currentSort();
    const rows = sortRows(groupClusters(items, { collapse: false }), sort, { now: Date.now(), opens: store.state.opens });
    const unread = rows.filter((x) => !store.isRead(x.lead.id)).length;
    const channels = new Set(rows.map((x) => x.lead.sourceId)).size;
    setHeader(r, `${rows.length} ${rows.length === 1 ? 'video' : 'videos'}${channels > 1 ? ` from ${channels} channels` : ''}${unread ? ` · ${unread} unwatched` : ''} · ${rangeLabel}`);
    const moreRange = { today: '7d', yesterday: '7d', '7d': '30d', '30d': 'all' }[typeof currentRangeSpec() === 'string' ? currentRangeSpec() : ''];
    renderList({
      rows,
      variant: 'videos',
      empty: emptyForView(r, q),
      footer: moreRange ? html`<div class="list-end"><span>End of ${rangeLabel.toLowerCase()}.</span><button class="btn btn--sm" type="button" data-action="range-more" data-range="${moreRange}">${icon('i-calendar', 'icon--sm')}Show ${RANGE_LABELS[moreRange].toLowerCase()}</button></div>` : '',
    });
    afterRender();
    return;
  }

  const sort = currentSort();
  let rows = groupClusters(items, { collapse: store.prefs().collapse !== false });
  rows = sortRows(rows, sort, { now: Date.now(), opens: store.state.opens });
  let newCount = 0;
  const prevVisit = store.local.prevVisit || 0;
  if (sort === 'newest' && prevVisit && !q) {
    const isNew = (row) => row.members.some((m) => Date.parse(m.fetched || m.published) > prevVisit);
    const fresh = rows.filter(isNew); const old = rows.filter((x) => !isNew(x));
    if (fresh.length && old.length) { rows = [...fresh, ...old]; newCount = fresh.length; }
  }
  const storyWord = rows.length === 1 ? 'story' : 'stories';
  const unreadRows = rows.filter((x) => !store.isRead(x.lead.id)).length;
  setHeader(r, `${rows.length} ${storyWord}${unreadRows ? ` · ${unreadRows} unread` : ''} · ${rangeLabel}`);
  const head = r.kind === 'view' && SAVED_VIEWS.has(r.value) ? savedSwitch(r.value) : (r.kind === 'view' && r.value === 'mostread' ? html`<p class="view-note">${icon('i-info', 'icon--xs')}Ranked by how often you opened stories (on every synced device), then by points and views.</p>` : '');
  const moreRange = { today: '7d', yesterday: '7d', '7d': '30d', '30d': 'all' }[typeof currentRangeSpec() === 'string' ? currentRangeSpec() : ''];
  renderList({
    head,
    rows,
    newCount,
    empty: emptyForView(r, q),
    footer: moreRange ? html`<div class="list-end"><span>End of ${rangeLabel.toLowerCase()}.</span><button class="btn btn--sm" type="button" data-action="range-more" data-range="${moreRange}">${icon('i-calendar', 'icon--sm')}Show ${RANGE_LABELS[moreRange].toLowerCase()}</button></div>` : html`<p class="list-end">${icon('i-check', 'icon--sm')}That's everything kept on file.</p>`,
  });
  afterRender();
}

function afterRender() {
  if (ui.itemId) setActive(ui.itemId);
  $('#list-body').setAttribute('aria-busy', 'false');
}

function savedSwitch(v) {
  return html`<div class="segmented segmented--page only-phone" role="tablist" aria-label="Saved">
    <a class="segmented__btn" role="tab" href="#/view/starred" aria-selected="${v === 'starred'}">${icon('i-star', 'icon--sm')}Starred</a>
    <a class="segmented__btn" role="tab" href="#/view/later" aria-selected="${v === 'later'}">${icon('i-later', 'icon--sm')}Read later</a>
  </div>`;
}

function searchHome() {
  const recent = store.local.recentQueries || [];
  const saved = store.savedSearches();
  const examples = [['is:unread cred>70', 'Unread and credible'], ['type:video is:unread', 'Videos you have not watched'], ['size>3', 'Covered by 4+ outlets'], ['date:today -tag:markets', 'Today, no markets'], ['type:podcast', 'Podcast episodes']];
  return html`<div class="search-home">
    ${recent.length ? html`<section><h2 class="section__title">Recent</h2><ul class="qlist">${recent.map((q) => html`<li><a class="qlist__item" href="${routeHash({ kind: 'search', value: '' }, q)}">${icon('i-clock', 'icon--sm')}<code>${q}</code></a></li>`)}</ul></section>` : ''}
    ${saved.length ? html`<section><h2 class="section__title">Saved searches</h2><ul class="qlist">${saved.map((s) => html`<li><a class="qlist__item" href="#/saved/${encodeURIComponent(s.id)}">${icon('i-pin', 'icon--sm')}<span>${s.name}</span><code>${s.query}</code></a></li>`)}</ul></section>` : ''}
    <section><h2 class="section__title">Try</h2><ul class="qlist">${examples.map(([q, l]) => html`<li><a class="qlist__item" href="${routeHash({ kind: 'search', value: '' }, q)}">${icon('i-search', 'icon--sm')}<span>${l}</span><code>${q}</code></a></li>`)}</ul></section>
    <button class="btn" type="button" data-action="filters">${icon('i-filter')}Build a filter</button>
  </div>`;
}

function renderListen() {
  const body = $('#list-body');
  const focused = document.activeElement;
  const fAction = body.contains(focused) ? focused.dataset.action : null;
  const fQi = focused?.closest?.('[data-qi]')?.dataset.qi;
  setHeader({ kind: 'listen' }, `${queueLength()} in queue`);
  render(body, listenPageHTML());
  body.setAttribute('aria-busy', 'false');
  if (fAction) {
    const sel = fQi != null ? `[data-qi="${fQi}"] [data-action="${fAction}"]` : `[data-action="${fAction}"]`;
    (body.querySelector(sel) || body.querySelector(`[data-action="${fAction}"]`))?.focus({ preventScroll: true });
  }
  afterListenRender();
}

// ---------- reader ----------
async function openItem(id) {
  let item = getItem(id);
  if (!item) {
    if (!getIndex()) { try { await loadIndex(); } catch { /* handled by view */ } }
    item = await findItem(id);
  }
  if (!item) {
    toast('That story is no longer in the archive.');
    location.replace(routeHash(ui.listRoute));
    return;
  }
  ui.itemId = id;
  store.hintDay(id, item._day);
  if (!ui.openedThisSession.has(id)) { ui.openedThisSession.add(id); store.open(id); }
  if (store.prefs().markOnOpen !== false && !store.isRead(id)) { store.setFlag('read', id, true); refreshRows([id]); rerenderRail(); }
  const appEl = $('#app');
  const wasOpen = appEl.dataset.reader === 'open';
  appEl.dataset.reader = 'open';
  document.documentElement.classList.toggle('reader-open', !isSplit());
  const autoplay = ui.autoplay === id;
  ui.autoplay = null;
  await showItem(item, { focus: (!isSplit() && !wasOpen) || (ui.focusMode && !autoplay), autoplay });
  setActive(id);
  const row = rowForItem(id);
  if (row && isSplit()) setCursor(row.lead.id, { focus: false });
}

function closeReaderUI() {
  ui.itemId = null;
  ui.autoplay = null;
  const focusInReader = !!document.activeElement?.closest?.('#reader');
  if (ui.focusMode) setFocusMode(false, { silent: true });
  const appEl = $('#app');
  appEl.dataset.reader = 'closed';
  document.documentElement.classList.remove('reader-open');
  setActive(null);
  // on wide screens the reader column disappears: hand focus back to the list instead of losing it
  if (focusInReader && isSplit()) $('#list')?.focus({ preventScroll: true });
  const delay = isSplit() || prefersReducedMotion() ? 0 : 230;
  setTimeout(() => { if (!ui.itemId) clearReader(); }, delay);
}

// ---------- full-screen reading ----------
function setFocusMode(on, { silent = false } = {}) {
  const next = !!on && !!ui.itemId;
  if (next === ui.focusMode) return;
  ui.focusMode = next;
  const appEl = $('#app');
  appEl.dataset.focus = next ? 'on' : 'off';
  for (const el of [$('#rail'), $('#list')]) el.toggleAttribute('inert', next);
  refreshBar();
  if (silent) return;
  if (next) { $('#story-title')?.focus({ preventScroll: true }); announce('Full-screen reading. Press Escape or f to leave.'); }
  else { $('#reader-view [data-action="focus-mode"]')?.focus({ preventScroll: true }); announce('Left full-screen reading'); }
}

// ---------- layout: rail mode, split vs overlay, live resizing ----------
// the sidebar choice is per device (a laptop and a 27" monitor want different things), so it lives in local UI memory
function railMini() { return !isPhone() && (!isWide() || !!store.local.railCollapsed); }

function setDrawer(open, { restoreFocus = true } = {}) {
  const root = document.documentElement;
  const want = !!open && railMini() && !isWide();
  const was = root.classList.contains('rail-drawer');
  if (want === was) { updateRailToggle(); return; }
  root.classList.toggle('rail-drawer', want);
  $('#rail-scrim').hidden = !want;
  for (const el of [$('#list'), $('#reader')]) el.toggleAttribute('inert', want || (ui.focusMode && el.id === 'list'));
  hideTip();
  updateRailToggle();
  if (want) ($('#rail-scroll a[aria-current="page"]') || $('#rail-scroll a'))?.focus({ preventScroll: true });
  else if (restoreFocus && document.activeElement?.closest?.('#rail')) $('#rail-toggle')?.focus({ preventScroll: true });
}

function toggleRail() {
  if (isPhone() || ui.focusMode) return;
  if (isWide()) {
    store.setLocal({ railCollapsed: !store.local.railCollapsed });
    syncLayout();
    announce(store.local.railCollapsed ? 'Sidebar collapsed' : 'Sidebar expanded');
  } else setDrawer(!document.documentElement.classList.contains('rail-drawer'));
}

function updateRailToggle() {
  const b = $('#rail-toggle');
  if (!b) return;
  const root = document.documentElement;
  const drawer = root.classList.contains('rail-drawer');
  const mini = root.classList.contains('rail-mini');
  const label = isWide() ? (mini ? 'Expand sidebar' : 'Collapse sidebar') : (drawer ? 'Close feeds panel' : 'Show folders, tags and saved searches');
  b.setAttribute('aria-label', label);
  b.dataset.tip = `${label} ([)`;
  b.setAttribute('aria-expanded', String(isWide() ? !mini : drawer));
}

/** Re-derive every layout class from the viewport. Runs on boot and whenever a breakpoint is crossed. */
function syncLayout() {
  const root = document.documentElement;
  const phone = isPhone();
  const split = isSplit();
  root.classList.toggle('rail-mini', railMini());
  if (phone || isWide()) setDrawer(false, { restoreFocus: false });
  root.classList.toggle('reader-open', !!ui.itemId && !split);
  if (!phone) root.classList.remove('head-hidden');
  // overlay reader on a narrower window: keep keyboard focus out of the covered list
  if (ui.itemId && !split && document.activeElement?.closest?.('#list')) $('#story-title')?.focus({ preventScroll: true });
  if (ui.route?.kind === 'feeds' && !phone) location.replace('#/view/briefing');
  updateRailToggle();
  hideTip();
}

// tooltips for the icon-only rail (labels stay in the accessible name; the tip is visual only)
let tipFor = null;
function showTip(el) {
  const root = document.documentElement;
  if (!root.classList.contains('rail-mini') || root.classList.contains('rail-drawer') || !el.dataset.tip) return;
  const tip = $('#tip');
  const r = el.getBoundingClientRect();
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  tip.style.left = `${Math.round(r.right + 10)}px`;
  tip.style.top = `${Math.round(r.top + r.height / 2)}px`;
  tipFor = el;
}
function hideTip() { const t = $('#tip'); if (t) t.hidden = true; tipFor = null; }
function initTips() {
  const rail = $('#rail');
  rail.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-tip]'); if (el && el !== tipFor) showTip(el); });
  rail.addEventListener('pointerleave', hideTip);
  rail.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) showTip(el); else hideTip(); });
  rail.addEventListener('focusout', hideTip);
  rail.addEventListener('click', hideTip);
  $('#rail-scroll').addEventListener('scroll', hideTip, { passive: true });
}

/** Columns the Top stories grid currently has (1 when the list is a single column). */
function topGridColumns() {
  const ol = $('#list-body .rows--top');
  if (!ol) return ui.briefCols;
  const cs = getComputedStyle(ol);
  if (cs.display !== 'grid') return 1;
  return cs.gridTemplateColumns.split(' ').filter((x) => x && x !== 'none').length || 1;
}

function closeReader() {
  if (ui.route?.kind !== 'item') { closeReaderUI(); return; }
  if (ui.cameFromList && history.length > 1) history.back();
  else location.replace(routeHash(ui.listRoute));
}

function neighbors(id) {
  const ids = orderedIds();
  let i = ids.indexOf(id);
  if (i === -1) { const row = rowForItem(id); if (row) i = ids.indexOf(row.lead.id); }
  if (i === -1) return { prev: null, next: null };
  return { prev: ids[i - 1] || null, next: ids[i + 1] || null };
}

function openNeighbor(dir) {
  const id = ui.itemId || cursorId();
  if (!id) { const first = orderedIds()[0]; if (first) go(first); return; }
  const n = neighbors(id)[dir];
  if (n) go(n);
  else announce(dir === 'next' ? 'Last story in the list' : 'First story in the list');
}
function go(id) {
  const target = `#/item/${encodeURIComponent(id)}`;
  if (ui.route?.kind === 'item') location.replace(target); else location.hash = target;
}

// ---------- actions ----------
function flagAction(map, item, { undo = false } = {}) {
  const ids = [item.id];
  const prev = store.snapshotFlags(map, ids);
  const on = store.toggle(map, item.id);
  if (on) store.hintDay(item.id, item._day);
  refreshRows(ids);
  refreshBar();
  rerenderRail();
  const msgs = { read: on ? 'Marked read' : 'Marked unread', starred: on ? 'Starred' : 'Removed star', later: on ? 'Saved for later' : 'Removed from Read later' };
  if (undo) toast(msgs[map], { action: 'Undo', onAction: () => { store.restoreFlags(map, prev); refreshRows(ids); refreshBar(); rerenderRail(); } });
  else announce(msgs[map]);
}

function markAllRead() {
  const ids = [...new Set(allRows().flatMap((r) => r.members.map((m) => m.id)))].filter((id) => !store.isRead(id));
  if (!ids.length) { toast('Everything here is already read.'); return; }
  const doIt = () => {
    const prev = store.snapshotFlags('read', ids);
    store.setFlag('read', ids, true);
    refreshRows(); refreshBar(); rerenderRail();
    renderHeaderCounts();
    toast(`Marked ${ids.length} ${ids.length === 1 ? 'story' : 'stories'} as read`, { action: 'Undo', timeout: 7000, onAction: () => { store.restoreFlags('read', prev); refreshRows(); refreshBar(); rerenderRail(); renderHeaderCounts(); } });
  };
  if (store.prefs().confirmMarkAll && ids.length >= 50 && !confirm(`Mark ${ids.length} stories as read?`)) return;
  doIt();
}

function renderHeaderCounts() {
  const r = ui.listRoute;
  if (!r || (r.kind === 'view' && r.value === 'briefing') || r.kind === 'listen' || r.kind === 'feeds' || (r.kind === 'search' && !r.q)) return;
  const rows = allRows();
  const unread = rows.filter((x) => !store.isRead(x.lead.id)).length;
  if (r.kind === 'view' && r.value === 'videos') {
    const channels = new Set(rows.map((x) => x.lead.sourceId)).size;
    setSub(`${rows.length} ${rows.length === 1 ? 'video' : 'videos'}${channels > 1 ? ` from ${channels} channels` : ''}${unread ? ` · ${unread} unwatched` : ''} · ${currentRange().label}`);
    return;
  }
  setSub(`${rows.length} ${rows.length === 1 ? 'story' : 'stories'}${unread ? ` · ${unread} unread` : ''} · ${currentRange().label}`);
}

async function refreshData({ quiet = false } = {}) {
  const btns = $$('[data-action="refresh"]');
  btns.forEach((b) => b.setAttribute('aria-busy', 'true'));
  try {
    const before = getIndex()?.generatedAt;
    const { index, changed } = await loadIndex({ fresh: true });
    if (changed && before) {
      toast(`New collection from ${agoPhrase(index.generatedAt)}`);
      await renderView();
    } else if (!before) {
      await renderView();
    } else if (!quiet) toast(`Up to date. Next collection runs daily; last one ${agoPhrase(index.generatedAt)}.`);
  } catch (e) {
    if (!quiet) toast(e?.kind === 'offline' ? "You're offline. Showing the saved copy." : "Couldn't check for new stories.", { tone: 'error' });
  } finally {
    btns.forEach((b) => b.removeAttribute('aria-busy'));
  }
}

function action(name, item, el, opts = {}) {
  switch (name) {
    case 'toggle-read': if (item) flagAction('read', item, opts); break;
    case 'toggle-star': if (item) flagAction('starred', item, opts); break;
    case 'toggle-later': if (item) flagAction('later', item, opts); break;
    case 'queue': if (item) {
      const n = enqueue([item]);
      toast(n ? 'Added to Listen queue' : 'Already in your Listen queue', { action: 'Play now', onAction: () => listenNow(item) });
    } break;
    case 'listen-now': if (item) { listenNow(item); toast(item.media?.kind === 'audio' ? 'Playing episode' : 'Reading aloud', { action: 'Open queue', onAction: () => { location.hash = '#/listen'; } }); } break;
    case 'copy-link': if (item) copyText(item.url).then((ok) => toast(ok ? 'Link copied' : 'Could not copy. Open the story and copy its link.', { tone: ok ? undefined : 'error' })); break;
    case 'share': if (item) openShare(item); break;
    case 'close-reader': closeReader(); break;
    case 'focus-mode': setFocusMode(!ui.focusMode); break;
    case 'rail-toggle': toggleRail(); break;
    case 'rail-close': setDrawer(false); break;
    case 'next': openNeighbor('next'); break;
    case 'prev': openNeighbor('prev'); break;
    case 'mark-all-read': markAllRead(); break;
    case 'refresh': refreshData(); break;
    case 'retry': getIndex() ? renderView() : loadIndex({ fresh: true }).then(() => renderView(), () => renderView()); break;
    case 'settings': openSettings(); break;
    case 'filters': openBuilder(); break;
    case 'save-search': saveCurrentSearch(); break;
    case 'delete-search': {
      const id = el?.dataset.id;
      const s = store.savedSearches().find((x) => x.id === id);
      if (!s) break;
      store.deleteSearch(id);
      renderRail();
      toast(`Deleted "${s.name}"`, { action: 'Undo', onAction: () => { store.saveSearch({ ...s }); renderRail(); } });
      if (ui.listRoute?.kind === 'saved' && ui.listRoute.value === id) location.hash = routeHash({ kind: 'search', value: '' }, s.query);
    } break;
    case 'shortcuts': openShortcuts(); break;
    case 'listen-briefing': {
      const items = app.briefingItems();
      if (!items.length) { toast('No briefing stories in this time range yet.'); break; }
      enqueue(items, { replace: true, playNow: true });
      toast(`Playing ${items.length} top stories`, { action: 'Open queue', onAction: () => { location.hash = '#/listen'; } });
    } break;
    case 'clear-query': setQuery(''); break;
    case 'range-all': setRange('all'); break;
    case 'range-more': setRange(el?.dataset.range || 'all'); break;
    case 'dismiss-welcome': store.setLocal({ onboarded: true }); $('.welcome')?.remove(); $('#list')?.focus(); break;
    default: break;
  }
}

// ---------- keyboard ----------
const KEYS = [
  ['j', 'Next story'], ['k', 'Previous story'], ['o / Enter', 'Open story'], ['Esc', 'Close story, panel or dialog'],
  ['f', 'Full-screen reading (story open)'], ['[', 'Collapse or expand the sidebar'],
  ['m', 'Mark read / unread'], ['s', 'Star'], ['l', 'Read later'], ['v', 'Open original'], ['c', 'Show coverage (other outlets)'],
  ['p', 'Add to Listen queue'], ['Shift + A', 'Mark all as read'], ['r', 'Check for new stories'],
  ['/', 'Search'], ['Shift + F', 'Filters'], ['g then b', 'Go to Briefing'], ['g then a', 'Go to All'], ['g then i', 'Go to Unread'],
  ['g then v', 'Go to Videos'], ['g then t', 'Go to Trending'], ['g then s', 'Go to Starred'], ['g then l', 'Go to Read later'],
  ['g then u', 'Open the Builder'], ['g then n', 'Open News'], ['?', 'This list'],
];
function openShortcuts() {
  const dlg = $('#dlg-keys');
  render(dlg, html`${sheetHead('dlg-keys-title', 'Keyboard shortcuts')}<div class="sheet__body"><dl class="keys">${KEYS.map(([k, d]) => html`<div class="keys__row"><dt>${k.split(' ').map((p) => (['then', '/', '+'].includes(p) && k !== '/' ? html`<span class="keys__sep">${p}</span>` : html`<span class="kbd">${p}</span>`))}</dt><dd>${d}</dd></div>`)}</dl></div>`);
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  openDialog(dlg);
}

let gPending = 0;
function onKey(e) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  const typing = t.closest?.('input, textarea, select, [contenteditable="true"]');
  if (document.querySelector('dialog[open]')) return; // dialogs handle their own keys (Esc)
  if (typing) {
    if (e.key === 'Escape' && t.id === 'q') { t.blur(); if (!t.value) return; t.value = ''; setQuery(''); }
    return;
  }
  const k = e.key;
  if (gPending && Date.now() - gPending < 1200) {
    gPending = 0;
    const map = { b: 'briefing', a: 'all', i: 'unread', v: 'videos', t: 'trending', s: 'starred', l: 'later', m: 'mostread' };
    const pages = Object.fromEntries(SHORTCUTS.map(([href, , , keys]) => [keys.split(' ').pop(), href]));
    if (map[k]) { e.preventDefault(); location.hash = `#/view/${map[k]}`; }
    else if (pages[k]) { e.preventDefault(); location.href = pages[k]; }
    return;
  }
  const item = ui.itemId ? (currentItem() || getItem(ui.itemId)) : getItem(cursorId());
  switch (k) {
    case 'j': case 'k': {
      e.preventDefault();
      const dir = k === 'j' ? 'next' : 'prev';
      if (ui.itemId && (isSplit() || ui.route?.kind === 'item')) { openNeighbor(dir); return; }
      const ids = orderedIds();
      const cur = cursorId();
      const i = cur ? ids.indexOf(cur) : -1;
      const nextId = ids[dir === 'next' ? i + 1 : Math.max(0, i - 1)] ?? ids[0];
      if (nextId) setCursor(nextId);
      return;
    }
    case 'o': case 'Enter': {
      if (k === 'Enter' && t.closest?.('a, button')) return;
      const id = cursorId();
      if (id) {
        e.preventDefault();
        if (document.querySelector(`#list-body .row--video[data-id="${CSS.escape(id)}"]`)) ui.autoplay = id;
        go(id);
      }
      return;
    }
    case 'Escape':
      if (document.documentElement.classList.contains('rail-drawer')) { e.preventDefault(); setDrawer(false); return; }
      if (ui.focusMode) { e.preventDefault(); setFocusMode(false); return; }
      if (ui.itemId) { e.preventDefault(); closeReader(); }
      return;
    case '[': e.preventDefault(); toggleRail(); return;
    case 'm': if (item) { e.preventDefault(); action('toggle-read', item); } return;
    case 's': if (item) { e.preventDefault(); action('toggle-star', item); } return;
    case 'l': if (item) { e.preventDefault(); action('toggle-later', item); } return;
    case 'p': if (item) { e.preventDefault(); action('queue', item); } return;
    case 'v': if (item) { e.preventDefault(); window.open(item.url, '_blank', 'noopener,noreferrer'); } return;
    case 'c': {
      const li = document.querySelector('.row.is-cursor') || document.querySelector('.row.is-active');
      li?.querySelector('.coverage')?.click();
      return;
    }
    case 'A': e.preventDefault(); markAllRead(); return;
    case 'r': e.preventDefault(); refreshData(); return;
    case '/': e.preventDefault(); focusSearch(); return;
    case 'f': e.preventDefault(); if (ui.itemId) setFocusMode(!ui.focusMode); else openBuilder(); return;
    case 'F': e.preventDefault(); openBuilder(); return;
    case '?': e.preventDefault(); openShortcuts(); return;
    case 'g': gPending = Date.now(); return;
    default: break;
  }
}

function focusSearch() {
  if (isPhone() && ui.route?.kind !== 'search') { location.hash = routeHash({ kind: 'search', value: '' }, currentQuery()); setTimeout(() => $('#q')?.focus(), 50); return; }
  const q = $('#q'); q.focus(); q.select();
}

// ---------- search box ----------
function initSearch() {
  const q = $('#q');
  const apply = debounce(() => setQuery(q.value.trim()), 280);
  q.addEventListener('input', apply);
  $('#searchbox').addEventListener('submit', (e) => {
    e.preventDefault();
    apply.flush();
    const v = q.value.trim();
    if (v) {
      const recent = [v, ...(store.local.recentQueries || []).filter((x) => x !== v)].slice(0, 8);
      store.setLocal({ recentQueries: recent });
    }
    if (isPhone()) q.blur();
  });
}

// ---------- pull to refresh (touch) ----------
function initPullToRefresh() {
  const ptr = $('#ptr'); const label = $('#ptr-label');
  const list = $('#list');
  let s = null;
  const atTop = () => (isPhone() ? window.scrollY <= 0 : list.scrollTop <= 0);
  list.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || !atTop() || ui.itemId && !isSplit() || document.querySelector('dialog[open]')) { s = null; return; }
    s = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0, active: false };
  }, { passive: true });
  list.addEventListener('touchmove', (e) => {
    if (!s) return;
    const dy = e.touches[0].clientY - s.y; const dx = e.touches[0].clientX - s.x;
    if (!s.active) { if (dy > 8 && dy > Math.abs(dx) * 1.5 && atTop()) s.active = true; else if (Math.abs(dx) > 8 || dy < 0) { s = null; return; } else return; }
    s.d = Math.min(110, dy * 0.5);
    ptr.style.setProperty('--pull', `${s.d}px`);
    ptr.classList.add('is-pulling');
    ptr.classList.toggle('is-armed', s.d >= 64);
    label.textContent = s.d >= 64 ? 'Release to refresh' : 'Pull to refresh';
  }, { passive: true });
  const end = async () => {
    if (!s) return;
    const armed = s.active && s.d >= 64; s = null;
    ptr.classList.remove('is-pulling', 'is-armed');
    if (!armed) { ptr.style.setProperty('--pull', '0px'); return; }
    ptr.classList.add('is-loading'); label.textContent = 'Checking for new stories…';
    ptr.style.setProperty('--pull', '56px');
    await refreshData();
    ptr.classList.remove('is-loading');
    ptr.style.setProperty('--pull', '0px');
  };
  list.addEventListener('touchend', end);
  list.addEventListener('touchcancel', () => { s = null; ptr.classList.remove('is-pulling', 'is-armed'); ptr.style.setProperty('--pull', '0px'); });
}

// ---------- phone: hide the list header while scrolling down ----------
function initHeadHide() {
  let lastY = window.scrollY; let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = window.scrollY;
      const root = document.documentElement;
      if (!isPhone() || y < 120) root.classList.remove('head-hidden');
      else if (y > lastY + 6) root.classList.add('head-hidden');
      else if (y < lastY - 6) root.classList.remove('head-hidden');
      lastY = y;
    });
  }, { passive: true });
  document.addEventListener('focusin', (e) => { if (e.target.closest?.('.list-head')) document.documentElement.classList.remove('head-hidden'); });
}

// ---------- prefs ----------
function applyPrefs() {
  const p = store.prefs();
  const root = document.documentElement;
  applyTheme(p.theme);
  if (p.density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;
  themeToggle?.render();
}
let themeToggle = null;

// ---------- app object for modules ----------
const app = {
  ui, action, counts, neighbors, closeReader, applyPrefs,
  currentRange, currentRangeSpec, currentSort, currentQuery, setRange, setSort, setQuery,
  refresh: () => renderView(),
  renderListen,
  focusSearch,
  queueLength,
  onQueueChange: () => { rerenderRail(); if (ui.route?.kind === 'listen') { renderListen(); } },
  briefingItems: () => {
    const b = selectBriefing(ui.rangeItems.length ? ui.rangeItems : loadedItems(), { now: Date.now(), folderOf: (id) => folderOfSource.get(id), topCount: 8, perFolder: 0 });
    const leads = b.top.map((r) => r.lead);
    const unread = leads.filter((it) => !store.isRead(it.id));
    return (unread.length >= 3 ? unread : leads).slice(0, 8);
  },
};

// ---------- boot ----------
async function boot() {
  themeToggle = mountThemeToggle({ prefs: { get: () => store.prefs().theme, set: (theme) => store.setPrefs({ theme }) } });
  applyPrefs();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyPrefs);
  initList(app); initReader(app); initRail(app); initFilters(app); initListen(app); initSettings(app); initSearch(); initPullToRefresh(); initHeadHide();
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    // (a control re-rendered by its own handler is detached by now: its module already acted on it)
    if (!b || !b.isConnected || b.closest('#list-body, #reader-view, #rail-scroll, .mini-slot, dialog')) return;
    action(b.dataset.action, null, b);
  });
  $('#list-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (b && !b.closest('.row, .listen-page')) { e.preventDefault(); action(b.dataset.action, null, b); }
  }, true);
  window.addEventListener('hashchange', onRoute);
  window.addEventListener('online', () => { $('#banner').hidden = true; refreshData({ quiet: true }); });
  window.addEventListener('offline', () => { const b = $('#banner'); b.hidden = false; render(b, html`${icon('i-offline', 'icon--sm')}<span>Offline. Showing the last saved collection.</span>`); });
  // layout changes (resize / rotate): every breakpoint re-derives the layout state, so a live resize
  // from 2560px down to 320px never leaves a stale reader-open class, drawer or focus behind
  for (const q of LAYOUT_QUERIES) matchMedia(q).addEventListener?.('change', syncLayout);
  syncLayout();
  initTips();
  window.addEventListener('hashchange', () => setDrawer(false, { restoreFocus: false }));
  // wide Briefing: re-flow Top stories when the pane gains or loses a grid column
  // (not while a story is open beside it: the list keeps its stories until the reader closes)
  new ResizeObserver(debounce(async () => {
    const r = ui.listRoute;
    if (!r || r.kind !== 'view' || r.value !== 'briefing' || r.q || ui.itemId) return;
    const cols = topGridColumns();
    if (briefingTopCount(cols) === briefingTopCount(ui.briefCols)) { ui.briefCols = cols; return; }
    ui.briefCols = cols;
    const cid = cursorId();
    const hadFocus = !!document.activeElement?.closest?.('#list-body');
    await renderView();
    if (cid) setCursor(cid, { focus: hadFocus });
  }, 160)).observe($('#list'));
  store.subscribe((kind) => {
    if (kind === 'merge') {
      const r = ui.listRoute;
      const stateful = r && ((r.kind === 'view' && ['starred', 'later', 'unread', 'mostread'].includes(r.value)) || r.kind === 'saved' || /\bis:|\btag:|opens/.test(r.q || ''));
      if (stateful && ui.route?.kind !== 'listen') rerenderView(); else { refreshRows(); refreshBar(); renderHeaderCounts(); rerenderRail(); }
    }
    if (kind === 'prefs' || kind === 'merge') applyPrefs();
  });

  try { await loadIndex(); } catch (e) { ui.loadError = e; }
  renderRail();
  // #/settings is a link target (the privacy notice uses it): land on the briefing and open Settings
  const wantsSettings = location.hash === '#/settings';
  if (!location.hash || wantsSettings) history.replaceState(null, '', '#/view/briefing');
  await onRoute();
  if (wantsSettings) openSettings();
  initSync();
  renderMini();

  // keep relative times fresh, check for a new collection every 30 minutes
  setInterval(() => { if (document.visibilityState === 'visible') refreshData({ quiet: true }); }, 30 * 60000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

export { app, DataError, topFolder };
