// Rail navigation: views, Builder / News shortcuts, saved searches, folder tree (with sources), tags.
// The rail is full width on wide screens, icon-only on tablets (expandable as a drawer) and can be
// collapsed on desktop; layout state lives in app.js (syncLayout), tooltips for the icon rail here.

import { html, raw, icon, render, $, $$ } from './dom.js';
import { store } from './store.js';
import { getIndex } from './data.js';
import { sourceMark, isTranscriptNoise } from './parts.js';

let app;
const VIEWS = [
  ['briefing', 'Briefing', 'i-briefing'],
  ['all', 'All stories', 'i-all'],
  ['unread', 'Unread', 'i-unread'],
  ['trending', 'Trending', 'i-trending'],
  ['mostread', 'Most read', 'i-eye'],
  ['videos', 'Videos', 'i-video'],
  ['starred', 'Starred', 'i-star'],
  ['later', 'Read later', 'i-later'],
];
export const VIEW_LABELS = Object.fromEntries(VIEWS.map(([k, l]) => [k, l]));
VIEW_LABELS.all = 'All stories';
/** Pages outside the reader, first-class in the rail (and as tiles on the phone Feeds page). */
export const SHORTCUTS = [
  ['builder.html', 'Builder', 'i-builder', 'g u'],
  ['news.html', 'News', 'i-sparkle', 'g n'],
];

export function initRail(appRef) {
  app = appRef;
  const scroll = $('#rail-scroll');
  scroll.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'tree-toggle') {
      const li = t.closest('li');
      const open = t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(open));
      li.querySelector(':scope > ul')?.toggleAttribute('hidden', !open);
      const collapsed = { ...(store.local.collapsed || {}) };
      collapsed[t.dataset.path] = !open;
      store.setLocal({ collapsed });
    } else if (a === 'tags-more') {
      const ul = $('#rail-tags');
      const more = ul.classList.toggle('is-all');
      t.setAttribute('aria-expanded', String(more));
      t.querySelector('span').textContent = more ? 'Fewer tags' : 'All tags';
    } else if (a === 'save-search') {
      app.action('save-search');
    } else if (a === 'delete-search') {
      e.preventDefault();
      app.action('delete-search', null, t);
    }
  });
}

// Unread counts follow the active time range; the Folders heading says which one.
const count = (n) => (n ? html`<span class="nav__count num">${n > 999 ? '999+' : n}<span class="visually-hidden"> unread</span></span>` : '');

function isCurrent(kind, value) {
  const r = app.ui.listRoute;
  return r && r.kind === kind && (value === undefined || r.value === value);
}
const cur = (b) => (b ? raw('aria-current="page"') : '');

function folderNode(f, counts, depth) {
  const collapsed = store.local.collapsed?.[f.path] ?? true;
  const hasKids = (f.children?.length || 0) + (f.sources?.length || 0) > 0;
  const idx = getIndex();
  const srcs = (f.sources || []).map((id) => idx.sources.find((s) => s.id === id)).filter(Boolean);
  return html`<li class="tree__item">
    <div class="tree__row">
      ${hasKids ? html`<button class="tree__toggle" type="button" data-action="tree-toggle" data-path="${f.path}" aria-expanded="${!collapsed}" aria-label="${collapsed ? 'Expand' : 'Collapse'} ${f.name}">${icon('i-chevron-right', 'icon--xs')}</button>` : html`<span class="tree__toggle tree__toggle--none"></span>`}
      <a class="nav__link" href="#/folder/${f.path.split('/').map(encodeURIComponent).join('/')}" ${cur(isCurrent('folder', f.path))}>${icon('i-folder', 'icon--sm')}<span class="nav__label">${f.name}</span>${count(counts.folders.get(f.path))}</a>
    </div>
    ${hasKids ? html`<ul class="tree" ${collapsed ? raw('hidden') : ''}>
      ${(f.children || []).map((c) => folderNode(c, counts, depth + 1))}
      ${srcs.map((s) => html`<li class="tree__item tree__item--src"><div class="tree__row"><span class="tree__toggle tree__toggle--none"></span>
        <a class="nav__link nav__link--src" href="#/source/${encodeURIComponent(s.id)}" ${cur(isCurrent('source', s.id))}>${sourceMark(s, 'xs')}<span class="nav__label">${s.name}</span>${s.status === 'error' && !isTranscriptNoise(s.error) ? html`<span class="nav__warn" title="Last collection failed: ${s.error || 'error'}">${icon('i-alert', 'icon--xs')}<span class="visually-hidden">Collection error</span></span>` : ''}${count(counts.sources.get(s.id))}</a></div></li>`)}
    </ul>` : ''}
  </li>`;
}

function viewsNav(counts) {
  const queueLen = app.queueLength();
  const views = counts?.views || {};
  return html`<ul class="nav nav--views" aria-label="Views">
      ${VIEWS.map(([k, label, ic]) => {
        const n = views[k] || 0;
        const showN = k === 'unread' || k === 'starred' || k === 'later' || k === 'videos';
        return html`<li><a class="nav__link" href="#/view/${k}" data-tip="${label}" ${cur(isCurrent('view', k))}>${icon(ic, 'icon--sm')}<span class="nav__label">${label}</span>${showN && n ? html`<span class="nav__count num">${n}<span class="visually-hidden">${k === 'unread' || k === 'videos' ? ' unread' : ''}</span></span>` : ''}</a></li>`;
      })}
      <li class="only-rail-listen"><a class="nav__link" href="#/listen" data-tip="Listen" ${cur(app.ui.route?.kind === 'listen')}>${icon('i-headphones', 'icon--sm')}<span class="nav__label">Listen</span>${queueLen ? html`<span class="nav__count num">${queueLen}<span class="visually-hidden"> in queue</span></span>` : ''}</a></li>
    </ul>
    <ul class="nav nav--shortcuts" aria-label="Shortcuts">
      ${SHORTCUTS.map(([href, label, ic, keys]) => html`<li><a class="nav__link nav__link--page" href="${href}" data-tip="${label} (${keys})">${icon(ic, 'icon--sm')}<span class="nav__label">${label}</span><span class="nav__keys" aria-hidden="true">${keys}</span></a></li>`)}
    </ul>`;
}

export function renderRail() {
  const idx = getIndex();
  const scroll = $('#rail-scroll');
  if (!idx) {
    render(scroll, html`${viewsNav(null)}<p class="rail__empty">No collection yet.</p>`);
    return;
  }
  $('#app-title').textContent = idx.title || 'SignalNews';
  const counts = app.counts();
  const saved = store.savedSearches().filter((s) => s.pinned !== false);
  const tags = idx.tags.slice(0, 40);
  const userTags = store.allUserTags();
  render(scroll, html`
    ${viewsNav(counts)}

    <section class="rail__sec" aria-labelledby="rail-saved-h">
      <div class="rail__sechead"><h2 class="rail__h" id="rail-saved-h">Saved searches</h2><button class="rail__add" type="button" data-action="save-search" aria-label="Save current search">${icon('i-plus', 'icon--xs')}</button></div>
      ${saved.length ? html`<ul class="nav">${saved.map((s) => html`<li class="nav__item--del"><a class="nav__link" href="#/saved/${encodeURIComponent(s.id)}" ${cur(isCurrent('saved', s.id))} title="${s.query}">${icon('i-search', 'icon--sm')}<span class="nav__label">${s.name}</span></a><button class="nav__del" type="button" data-action="delete-search" data-id="${s.id}" aria-label="Delete saved search ${s.name}">${icon('i-x', 'icon--xs')}</button></li>`)}</ul>`
        : html`<p class="rail__hint">Search or filter, then press + to pin it here.</p>`}
    </section>

    <section class="rail__sec" aria-labelledby="rail-folders-h">
      <div class="rail__sechead"><h2 class="rail__h" id="rail-folders-h">Folders</h2><span class="rail__scope" title="Counts show unread stories in the selected time range">Unread · ${app.currentRange?.()?.label || ''}</span></div>
      ${idx.folders.length ? html`<ul class="tree tree--root">${idx.folders.map((f) => folderNode(f, counts, 0))}</ul>` : html`<p class="rail__hint">No folders yet. <a href="builder.html">Add sources</a>.</p>`}
    </section>

    <section class="rail__sec" aria-labelledby="rail-tags-h">
      <div class="rail__sechead"><h2 class="rail__h" id="rail-tags-h">Tags</h2></div>
      <ul class="tagcloud" id="rail-tags">
        ${userTags.map((t) => html`<li><a class="tagpill tagpill--user" href="#/tag/${encodeURIComponent(t)}" ${cur(isCurrent('tag', t))}>${icon('i-tag', 'icon--xs')}${t}</a></li>`)}
        ${tags.map((t, i) => html`<li class="${i >= 14 ? 'is-extra' : ''}"><a class="tagpill" href="#/tag/${encodeURIComponent(t.tag)}" ${cur(isCurrent('tag', t.tag))}>${t.tag}${counts.tags.get(t.tag) ? html`<span class="tagpill__n num">${counts.tags.get(t.tag)}</span>` : ''}</a></li>`)}
      </ul>
      ${tags.length > 14 ? html`<button class="rail__more" type="button" data-action="tags-more" aria-expanded="false" aria-controls="rail-tags"><span>All tags</span>${icon('i-chevron-down', 'icon--xs')}</button>` : ''}
    </section>
  `);
}

/** Update aria-current without re-rendering. */
export function markCurrent() {
  for (const a of $$('#rail-scroll a.nav__link, #rail-scroll a.tagpill')) a.removeAttribute('aria-current');
  const r = app.ui.listRoute; if (!r) return;
  let href = null;
  if (app.ui.route?.kind === 'listen') href = '#/listen';
  else if (r.kind === 'view') href = `#/view/${r.value}`;
  else if (r.kind === 'folder') href = `#/folder/${r.value.split('/').map(encodeURIComponent).join('/')}`;
  else if (r.kind === 'tag') href = `#/tag/${encodeURIComponent(r.value)}`;
  else if (r.kind === 'source') href = `#/source/${encodeURIComponent(r.value)}`;
  else if (r.kind === 'saved') href = `#/saved/${encodeURIComponent(r.value)}`;
  if (!href) return;
  const a = [...$$('#rail-scroll a')].find((x) => x.getAttribute('href') === href);
  a?.setAttribute('aria-current', 'page');
}
