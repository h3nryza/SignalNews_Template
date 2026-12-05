// Story list: rows, story clusters with the coverage strip, sections, incremental
// rendering, swipe actions and in-place state updates.
// Layout is container-driven (app.css): one column in a narrow pane, a ruled grid of story tiles when
// the list has the whole width; the Videos view is always a 16:9 thumbnail grid.

import { html, raw, icon, render, $, $$, prefersReducedMotion } from './dom.js';
import { store } from './store.js';
import { getItem, outletOf } from './data.js';
import { itemMark, rowBadges, typeMarker, timeEl, coverageStrip, coverageList } from './parts.js';
import { formatDuration } from './lib/dates.js';

const BATCH = 40;
let app;
let body;
let observer;
let pending = [];      // rows not yet rendered
let renderedRows = []; // rows in DOM order
let rowByKey = new Map();
let newCut = -1;       // index in rows where "earlier" begins (new-since-last-visit divider)
let variant = 'tiles'; // 'tiles' (stories) or 'videos'
let now = new Date();
const expanded = new Set();

export function initList(appRef) {
  app = appRef;
  body = $('#list-body');
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) appendBatch();
  }, { root: null, rootMargin: '800px 0px' });

  body.addEventListener('click', onClick);
  body.addEventListener('error', (e) => {
    const t = e.target;
    if (t.matches?.('.mark__img')) t.remove();
    else if (t.matches?.('.row__thumb img')) t.closest('.row__thumb')?.remove();
  }, true);
  body.addEventListener('load', (e) => {
    const t = e.target;
    if (t.matches?.('.mark__img')) t.closest('.mark')?.classList.add('has-img');
  }, true);
  initSwipe();
}

// ---------- rendering ----------

function videoThumb(it, thumb) {
  const d = it.media?.duration;
  return html`<div class="row__thumb row__thumb--video">
    ${thumb ? html`<img src="${thumb}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
    <span class="vplay" aria-hidden="true">${icon('i-play')}</span>
    ${d ? html`<span class="vdur num" aria-hidden="true">${formatDuration(d)}</span>` : ''}
  </div>`;
}

function rowHTML(row, { lead = false, index = 0, level = 2, video = false } = {}) {
  if (video) return videoRowHTML(row, { index, level });
  const it = row.lead;
  const o = outletOf(it);
  const read = store.isRead(it.id);
  const starred = store.isStarred(it.id);
  const later = store.isLater(it.id);
  const thumb = it.image || it.media?.thumbnail;
  const covId = `cov-${row.key.replace(/[^a-z0-9-]/gi, '')}`;
  const isExp = expanded.has(row.key);
  const active = app.ui.itemId && row.members.some((m) => m.id === app.ui.itemId);
  return html`<li class="row ${read ? '' : 'is-unread'} ${lead ? 'row--lead' : ''} ${thumb ? 'has-thumb' : ''} ${active ? 'is-active' : ''}" data-id="${it.id}" data-key="${row.key}" style="--i:${index}">
    <div class="row__under" aria-hidden="true">
      <span class="row__under-l">${icon('i-later')}<span>${later ? 'Remove' : 'Read later'}</span></span>
      <span class="row__under-r"><span>${read ? 'Unread' : 'Read'}</span>${icon(read ? 'i-unread' : 'i-check')}</span>
    </div>
    <article class="row__card" aria-labelledby="t-${it.id}">
      <div class="row__meta">
        ${itemMark(it)}
        <span class="row__source">${o.name}${o.via ? html`<span class="row__via"> via ${o.via}</span>` : ''}</span>
        ${timeEl(it, now)}
        ${typeMarker(it)}
        <span class="row__state">${starred ? html`<span class="row__flag" title="Starred">${icon('i-star', 'icon--xs is-filled')}<span class="visually-hidden">Starred</span></span>` : ''}${later ? html`<span class="row__flag" title="Read later">${icon('i-later', 'icon--xs is-filled')}<span class="visually-hidden">Saved for later</span></span>` : ''}</span>
      </div>
      <h${raw(String(level))} class="row__title" id="t-${it.id}">${read ? '' : html`<span class="row__dot" aria-hidden="true"></span><span class="visually-hidden">Unread: </span>`}<a class="row__link" href="#/item/${it.id}" data-open="${it.id}">${it.title}</a></h${raw(String(level))}>
      ${it.summary ? html`<p class="row__summary">${it.summary}</p>` : ''}
      ${thumb ? html`<div class="row__thumb">${it.type === 'video' ? html`<span class="row__play">${icon('i-play', 'icon--sm')}</span>` : ''}<img src="${thumb}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>` : ''}
      <div class="row__foot">
        ${coverageStrip(row, { expanded: isExp, id: covId })}
        <span class="row__badges">${rowBadges(it)}</span>
        <div class="row__actions" role="group" aria-label="Actions for this story">
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-read" aria-pressed="${read}" title="${read ? 'Mark unread' : 'Mark read'} (m)">${icon(read ? 'i-unread' : 'i-check')}<span class="visually-hidden">${read ? 'Mark unread' : 'Mark read'}</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-star" aria-pressed="${starred}" title="Star (s)">${icon('i-star')}<span class="visually-hidden">Star</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-later" aria-pressed="${later}" title="Read later (l)">${icon('i-later')}<span class="visually-hidden">Read later</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="queue" title="Add to Listen queue">${icon('i-queue-add')}<span class="visually-hidden">Add to Listen queue</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="copy-link" title="Copy link">${icon('i-link')}<span class="visually-hidden">Copy link</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="share" title="Share">${icon('i-share')}<span class="visually-hidden">Share</span></button>
        </div>
      </div>
    </article>
    ${row.members.length > 1 || (row.lead.cluster?.size || 1) > 1 ? html`<div class="coverage-panel" id="${covId}" ${isExp ? '' : raw('hidden')}>${isExp ? coverageList(row, { now, activeId: app.ui.itemId }) : ''}</div>` : ''}
  </li>`;
}

/** Videos view tile: 16:9 thumbnail, channel, age, duration, unread dot. Opening it plays the clip. */
function videoRowHTML(row, { index = 0, level = 2 } = {}) {
  const it = row.lead;
  const o = outletOf(it);
  const read = store.isRead(it.id);
  const starred = store.isStarred(it.id);
  const later = store.isLater(it.id);
  const thumb = it.media?.thumbnail || it.image;
  const active = app.ui.itemId === it.id;
  const d = it.media?.duration;
  return html`<li class="row row--video has-thumb ${read ? '' : 'is-unread'} ${active ? 'is-active' : ''}" data-id="${it.id}" data-key="${row.key}" style="--i:${index}">
    <div class="row__under" aria-hidden="true">
      <span class="row__under-l">${icon('i-later')}<span>${later ? 'Remove' : 'Watch later'}</span></span>
      <span class="row__under-r"><span>${read ? 'Unwatched' : 'Watched'}</span>${icon(read ? 'i-unread' : 'i-check')}</span>
    </div>
    <article class="row__card" aria-labelledby="t-${it.id}">
      ${videoThumb(it, thumb)}
      <h${raw(String(level))} class="row__title" id="t-${it.id}">${read ? '' : html`<span class="row__dot" aria-hidden="true"></span><span class="visually-hidden">Unwatched: </span>`}<a class="row__link" href="#/item/${it.id}" data-open="${it.id}" data-play="${it.id}">${it.title}</a></h${raw(String(level))}>
      <div class="row__meta">
        ${itemMark(it)}
        <span class="row__source">${o.name}</span>
        ${timeEl(it, now)}
        ${d ? html`<span class="visually-hidden">, ${formatDuration(d)} long</span>` : ''}
        <span class="row__state">${starred ? html`<span class="row__flag" title="Starred">${icon('i-star', 'icon--xs is-filled')}<span class="visually-hidden">Starred</span></span>` : ''}${later ? html`<span class="row__flag" title="Watch later">${icon('i-later', 'icon--xs is-filled')}<span class="visually-hidden">Saved for later</span></span>` : ''}</span>
      </div>
      <div class="row__foot">
        <div class="row__actions" role="group" aria-label="Actions for this video">
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-read" aria-pressed="${read}" title="${read ? 'Mark unwatched' : 'Mark watched'} (m)">${icon(read ? 'i-unread' : 'i-check')}<span class="visually-hidden">${read ? 'Mark unwatched' : 'Mark watched'}</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-star" aria-pressed="${starred}" title="Star (s)">${icon('i-star')}<span class="visually-hidden">Star</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="toggle-later" aria-pressed="${later}" title="Watch later (l)">${icon('i-later')}<span class="visually-hidden">Watch later</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="copy-link" title="Copy link">${icon('i-link')}<span class="visually-hidden">Copy link</span></button>
          <button class="icon-btn icon-btn--sm" type="button" data-action="share" title="Share">${icon('i-share')}<span class="visually-hidden">Share</span></button>
        </div>
      </div>
    </article>
  </li>`;
}

function dividerHTML() {
  return html`<li class="divider" role="presentation"><span>Earlier</span></li>`;
}

/**
 * Render a list model.
 * model: { rows, sections?: [{ title, sub, href, rows, lead }], empty?: html, newCount?: number, footer?: html, head?: html }
 */
export function renderList(model) {
  now = new Date();
  observer.disconnect();
  pending = []; renderedRows = []; rowByKey = new Map();
  body.setAttribute('aria-busy', 'false');
  const parts = [];
  if (model.head) parts.push(model.head);
  if (model.sections) {
    let idx = 0;
    let column = null; // consecutive column sections share one responsive grid (folder columns on wide screens)
    const flush = () => { if (column) { parts.push(html`<div class="section-grid">${column}</div>`); column = null; } };
    for (const sec of model.sections) {
      const markup = html`<section class="section ${sec.top ? 'section--top' : ''} ${sec.column ? 'section--column' : ''}" aria-labelledby="sec-${idx}">
        <header class="section__head"><h2 class="section__title" id="sec-${idx}">${sec.title}</h2>${sec.sub ? html`<span class="section__sub">${sec.sub}</span>` : ''}${sec.action || ''}${sec.href ? html`<a class="section__more" href="${sec.href}">See all<span class="visually-hidden"> ${sec.title}</span>${icon('i-chevron-right', 'icon--xs')}</a>` : ''}</header>
        <ol class="rows ${sec.top ? 'rows--tiles rows--top' : ''}" role="list">${sec.rows.map((r, i) => { renderedRows.push(r); rowByKey.set(r.key, r); return rowHTML(r, { lead: sec.lead && i === 0, index: i, level: 3 }); })}</ol>
      </section>`;
      if (sec.column) { column = column || []; column.push(markup); } else { flush(); parts.push(markup); }
      idx++;
    }
    flush();
    if (!model.sections.some((s) => s.rows.length) && model.empty) parts.push(model.empty);
    if (model.footer) parts.push(model.footer);
    render(body, parts);
    return;
  }
  const rows = model.rows || [];
  if (!rows.length) {
    parts.push(model.empty || '');
    render(body, parts);
    return;
  }
  variant = model.variant || 'tiles';
  newCut = model.newCount > 0 && model.newCount < rows.length ? model.newCount : -1;
  const first = rows.slice(0, BATCH);
  pending = rows.slice(BATCH);
  const list = [];
  first.forEach((r, i) => {
    if (i === newCut) list.push(dividerHTML());
    renderedRows.push(r); rowByKey.set(r.key, r);
    list.push(rowHTML(r, { index: i, video: variant === 'videos' }));
  });
  if (model.newCount > 0 && newCut !== -1) {
    parts.push(html`<p class="new-note">${icon('i-sparkle', 'icon--xs')}<span><span class="num">${model.newCount}</span> new since your last visit</span></p>`);
  }
  parts.push(html`<ol class="rows rows--${variant}" role="list" id="rows">${list}</ol>`);
  parts.push(html`<div class="list-sentinel" id="sentinel" ${pending.length ? '' : raw('hidden')}><div class="skeleton" style="height:14px;width:40%"></div></div>`);
  if (model.footer) parts.push(html`<div class="list-footer" id="list-footer" ${pending.length ? raw('hidden') : ''}>${model.footer}</div>`);
  render(body, parts);
  if (pending.length) observer.observe($('#sentinel'));
}

function appendBatch() {
  if (!pending.length) return;
  const ol = $('#rows');
  if (!ol) return;
  const next = pending.splice(0, BATCH);
  const start = renderedRows.length;
  const list = [];
  next.forEach((r, i) => {
    if (start + i === newCut) list.push(dividerHTML());
    renderedRows.push(r); rowByKey.set(r.key, r);
    list.push(rowHTML(r, { index: i, video: variant === 'videos' }));
  });
  ol.insertAdjacentHTML('beforeend', String(html`${list}`));
  if (!pending.length) {
    observer.disconnect();
    $('#sentinel')?.setAttribute('hidden', '');
    $('#list-footer')?.removeAttribute('hidden');
  }
}

/** Ensure the row containing this item is rendered (for keyboard nav / deep links). */
export function ensureRendered(id) {
  let guard = 0;
  while (!body.querySelector(`.row[data-id="${CSS.escape(id)}"]`) && pending.length && guard++ < 100) {
    if (!pending.some((r) => r.members.some((m) => m.id === id)) && !renderedRows.some((r) => r.members.some((m) => m.id === id))) return;
    appendBatch();
  }
}

/** Visible rows in order (ids of leads) - for j/k and next/prev. */
export function orderedIds() {
  return [...renderedRows, ...pending].map((r) => r.lead.id);
}
export function allRows() { return [...renderedRows, ...pending]; }
export function rowForItem(id) {
  return allRows().find((r) => r.members.some((m) => m.id === id)) || null;
}

/** Update read/star/later presentation for given ids without re-rendering the list. */
export function refreshRows(ids) {
  const set = ids ? new Set(ids) : null;
  for (const li of $$('.row', body)) {
    const row = rowByKey.get(li.dataset.key);
    if (!row) continue;
    if (set && !row.members.some((m) => set.has(m.id))) continue;
    const it = row.lead;
    const tmp = document.createElement('template');
    const wasFocused = li.contains(document.activeElement) ? document.activeElement.dataset.action || 'link' : null;
    tmp.innerHTML = String(rowHTML(row, { lead: li.classList.contains('row--lead'), index: 0, level: li.closest('.section') ? 3 : 2, video: li.classList.contains('row--video') }));
    const fresh = tmp.content.firstElementChild;
    fresh.style.cssText = li.style.cssText;
    fresh.classList.toggle('is-cursor', li.classList.contains('is-cursor'));
    li.replaceWith(fresh);
    if (wasFocused) {
      const target = wasFocused === 'link' ? fresh.querySelector('.row__link') : fresh.querySelector(`[data-action="${wasFocused}"]`);
      target?.focus({ preventScroll: true });
    }
    void it;
  }
}

export function setActive(id) {
  for (const li of $$('.row.is-active', body)) li.classList.remove('is-active');
  if (!id) return;
  const row = rowForItem(id);
  const li = row && body.querySelector(`.row[data-key="${CSS.escape(row.key)}"]`);
  li?.classList.add('is-active');
}

export function setCursor(id, { focus = true } = {}) {
  for (const li of $$('.row.is-cursor', body)) li.classList.remove('is-cursor');
  if (!id) return null;
  ensureRendered(id);
  const li = body.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
  if (!li) return null;
  li.classList.add('is-cursor');
  if (focus) li.querySelector('.row__link')?.focus({ preventScroll: true });
  li.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  return li;
}

export function cursorId() {
  const li = body.querySelector('.row.is-cursor') || document.activeElement?.closest?.('.row');
  return li?.dataset.id || null;
}

// ---------- events ----------

function onClick(e) {
  const btn = e.target.closest('[data-action]');
  const li = e.target.closest('.row');
  if (btn && body.contains(btn)) {
    const action = btn.dataset.action;
    if (action === 'coverage') { toggleCoverage(li, btn); return; }
    const id = li?.dataset.id;
    if (!id) return; // non-row actions are handled by app.js
    e.preventDefault();
    app.action(action, getItem(id), btn);
    return;
  }
  const link = e.target.closest('[data-open]');
  if (link && suppressClick) { e.preventDefault(); return; }
  if (link) {
    // a Videos tile plays as soon as the reader opens (the click is the consent to load YouTube)
    app.ui.autoplay = link.dataset.play || null;
    // let the hash change open it; remember cursor
    if (li) { for (const x of $$('.row.is-cursor', body)) x.classList.remove('is-cursor'); li.classList.add('is-cursor'); }
  }
}

function toggleCoverage(li, btn) {
  const row = rowByKey.get(li.dataset.key);
  const panel = li.querySelector('.coverage-panel');
  if (!row || !panel) return;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(open));
  if (open) {
    expanded.add(row.key);
    render(panel, coverageList(row, { now, activeId: app.ui.itemId }));
    panel.hidden = false;
  } else {
    expanded.delete(row.key);
    panel.hidden = true;
  }
}

// ---------- swipe (touch): left = read/unread, right = read later ----------
let suppressClick = false;

function initSwipe() {
  let start = null;
  const THRESH = 88;
  body.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.isPrimary === false) return;
    const li = e.target.closest('.row');
    if (!li || e.target.closest('.coverage-panel, .row__actions')) return;
    start = { x: e.clientX, y: e.clientY, li, card: li.querySelector('.row__card'), id: e.pointerId, active: false, dx: 0 };
  }, { passive: true });
  body.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x; const dy = e.clientY - start.y;
    if (!start.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        start.active = true;
        start.li.classList.add('is-swiping');
        try { start.li.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      } else return;
    }
    const w = start.li.offsetWidth;
    const lim = Math.min(w * 0.6, 220);
    start.dx = Math.max(-lim, Math.min(lim, dx));
    start.card.style.transform = `translateX(${start.dx}px)`;
    start.li.dataset.swipe = start.dx > 0 ? 'right' : 'left';
    start.li.classList.toggle('is-armed', Math.abs(start.dx) >= THRESH);
  }, { passive: true });
  const end = (e) => {
    if (!start || (e && e.pointerId !== start.id)) return;
    const s = start; start = null;
    if (!s.active) return;
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 350);
    s.li.classList.remove('is-swiping', 'is-armed');
    s.card.style.transition = 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
    s.card.style.transform = '';
    setTimeout(() => { s.card.style.transition = ''; delete s.li.dataset.swipe; }, 220);
    if (!e || e.type === 'pointercancel' || Math.abs(s.dx) < THRESH) return;
    const it = getItem(s.li.dataset.id);
    if (!it) return;
    if (navigator.vibrate) try { navigator.vibrate(8); } catch { /* ignore */ }
    app.action(s.dx < 0 ? 'toggle-read' : 'toggle-later', it, null, { undo: true });
  };
  body.addEventListener('pointerup', end);
  body.addEventListener('pointercancel', end);
  window.addEventListener('blur', () => end(null));
}
