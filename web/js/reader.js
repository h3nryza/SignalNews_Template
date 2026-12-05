// Reader: story view with trust panel, media (YouTube facade, Spotify, podcast audio),
// transcript (only when one was collected), user tags, share/listen actions, next/previous
// and the full-screen reading toggle.

import { html, raw, icon, render, $, $$, esc, isSplit, isPhone, announce, prefersReducedMotion } from './dom.js';
import { store } from './store.js';
import { loadContent, sourceOf, outletOf, getIndex, getItem } from './data.js';
import { itemMark, credInfo, importanceInfo, FLAG_LABELS, coverageList, typeMarker, rowOutlets } from './parts.js';
import { relativeTime, longDateTime, formatDuration, readingMinutes } from './lib/dates.js';
import { groupClusters, rowSize } from './lib/views.js';
import { loadedItems } from './data.js';
import { sanitizeHtml, textToFragment } from './sanitize.js';

let app;
let root;      // #reader
let view;      // #reader-view
let current = null;
let loadToken = 0;

export function initReader(appRef) {
  app = appRef;
  root = $('#reader');
  view = $('#reader-view');
  view.addEventListener('click', onClick);
  view.addEventListener('submit', onSubmit);
  view.addEventListener('input', onInput);
  view.addEventListener('error', (e) => {
    if (e.target.matches?.('.mark__img')) e.target.remove();
    else if (e.target.matches?.('.story__hero img')) e.target.closest('.story__hero')?.remove();
    else if (e.target.matches?.('.facade img')) e.target.remove();
  }, true);
  view.addEventListener('load', (e) => { if (e.target.matches?.('.mark__img')) e.target.closest('.mark')?.classList.add('has-img'); }, true);
  initSwipeBack();
}

export const currentItem = () => current;

function clusterRowFor(item) {
  if (!item.cluster || (item.cluster.size || 1) < 2) return { key: `i:${item.id}`, lead: item, members: [item] };
  const members = loadedItems().filter((m) => m.cluster?.id === item.cluster.id);
  const rows = groupClusters(members.length ? members : [item]);
  const row = rows[0] || { key: `i:${item.id}`, lead: item, members: [item] };
  return { ...row, lead: item };
}

function meter(value, tone, label) {
  const v = Math.max(0, Math.min(100, Math.round(value ?? 0)));
  return html`<span class="meter meter--${tone || 'neutral'}" role="img" aria-label="${label}: ${v} out of 100"><span class="meter__fill" style="width:${v}%"></span></span>`;
}

function trustPanel(item, row) {
  const cred = credInfo(item);
  const imp = importanceInfo(item);
  const flags = (item.scores?.flags || []).filter((f) => FLAG_LABELS[f]);
  const reasons = item.scores?.reasons || [];
  const size = rowSize(row);
  const caution = cred.tone === 'warn' || cred.tone === 'bad';
  const others = rowOutlets(row).length;
  return html`<details class="trust ${caution ? 'trust--caution' : ''}" ${caution || !isPhone() ? raw('open') : ''}>
    <summary class="trust__summary">
      <span class="trust__sumicon trust__sumicon--${cred.tone || 'neutral'}">${icon(cred.icon)}</span>
      <span class="trust__sumtext"><strong>${cred.label}</strong><span class="trust__sumsub">${size > 1 ? `Reported by ${size} outlets` : 'Single source so far'} · ${imp.label.toLowerCase()}</span></span>
      ${icon('i-chevron-down', 'icon--sm trust__chev')}
    </summary>
    <div class="trust__body">
      <dl class="trust__metrics">
        <div class="trust__metric"><dt>Credibility</dt><dd>${meter(item.scores?.credibility, cred.tone, 'Credibility')}<span class="trust__num num">${item.scores?.credibility ?? '–'}</span><span class="trust__lvl">${cred.short || cred.label}</span></dd></div>
        <div class="trust__metric"><dt>Importance</dt><dd>${meter(item.scores?.importance, 'info', 'Importance')}<span class="trust__num num">${item.scores?.importance ?? '–'}</span><span class="trust__lvl">${imp.level[0].toUpperCase() + imp.level.slice(1)}</span></dd></div>
      </dl>
      ${flags.length ? html`<ul class="trust__flags" aria-label="Signals">${flags.map((f) => html`<li class="badge ${FLAG_LABELS[f][1] ? `badge--${FLAG_LABELS[f][1]}` : ''}">${FLAG_LABELS[f][0]}</li>`)}</ul>` : ''}
      ${reasons.length ? html`<div class="trust__why"><h3 class="trust__h">Why</h3><ul class="trust__reasons">${reasons.map((r) => html`<li>${r}</li>`)}</ul></div>` : ''}
      ${others > 1 ? html`<div class="trust__cov"><h3 class="trust__h">Coverage <span class="trust__hsub">${size} outlets</span></h3>${coverageList(row, { activeId: item.id })}</div>` : ''}
      <p class="trust__note">${icon('i-info', 'icon--xs')}Signals are automated heuristics, not a verdict.</p>
    </div>
  </details>`;
}

function youtubeId(item) {
  const u = item.media?.embedUrl || item.media?.url || item.url || '';
  const m = /(?:embed\/|v=|youtu\.be\/|shorts\/)([\w-]{6,})/.exec(u);
  return m ? m[1] : null;
}

function mediaBlock(item) {
  const m = item.media;
  if (m?.kind === 'youtube') {
    const id = youtubeId(item);
    const thumb = m.thumbnail || item.image || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null);
    return html`<div class="story__media">
      <button class="facade" type="button" data-action="load-embed" data-kind="youtube" data-vid="${id || ''}" aria-label="Play video: ${item.title}">
        ${thumb ? html`<img src="${thumb}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <span class="facade__play">${icon('i-play')}</span>
        <span class="facade__note">Plays from youtube-nocookie.com${m.duration ? html` · <span class="num">${formatDuration(m.duration)}</span>` : ''}</span>
      </button>
    </div>`;
  }
  if (m?.kind === 'spotify' && m.embedUrl) {
    return html`<div class="story__media">
      <button class="facade facade--audio" type="button" data-action="load-embed" data-kind="spotify" data-src="${m.embedUrl}">
        <span class="facade__play">${icon('i-play')}</span>
        <span class="facade__note">Load the Spotify player (connects to open.spotify.com)</span>
      </button>
    </div>`;
  }
  if (m?.kind === 'audio' && m.url) {
    const rate = store.prefs().audioRate || 1;
    return html`<div class="story__media audio-card">
      <audio class="audio-card__el" controls preload="none" src="${m.url}" data-rate="${rate}"></audio>
      <div class="audio-card__tools">
        <div class="speed" role="group" aria-label="Playback speed">
          ${[1, 1.25, 1.5, 2].map((r) => html`<button class="chip speed__btn" type="button" data-action="audio-rate" data-rate="${r}" aria-pressed="${r === rate}"><span class="num">${r}×</span></button>`)}
        </div>
        <button class="btn btn--ghost btn--sm" type="button" data-action="queue">${icon('i-queue-add')}Add to Listen queue</button>
      </div>
    </div>`;
  }
  if (m?.kind === 'video' && m.url) {
    return html`<div class="story__media"><video class="story__video" controls preload="none" src="${m.url}" ${m.thumbnail ? raw(`poster="${esc(m.thumbnail)}"`) : ''}></video></div>`;
  }
  if (item.image) return html`<figure class="story__hero"><img src="${item.image}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>`;
  return '';
}

function tagsEditor(item) {
  const tags = store.userTags(item.id);
  const known = new Set([...(getIndex()?.tags || []).map((t) => t.tag), ...store.allUserTags()]);
  return html`<section class="tags-ed" aria-labelledby="tags-ed-h">
    <h2 class="tags-ed__h" id="tags-ed-h">${icon('i-tag', 'icon--sm')}Your tags</h2>
    <ul class="tags-ed__list">${tags.map((t) => html`<li><span class="chip chip--tag">${t}<button class="chip__x" type="button" data-action="tag-remove" data-tag="${t}" aria-label="Remove tag ${t}">${icon('i-x', 'icon--xs')}</button></span></li>`)}</ul>
    <form class="tags-ed__form" data-form="tag-add">
      <label class="visually-hidden" for="tag-input">Add a tag</label>
      <input class="input input--sm" id="tag-input" name="tag" list="tag-options" placeholder="${tags.length ? 'Add another tag' : 'Add a tag, e.g. follow-up'}" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40">
      <datalist id="tag-options">${[...known].sort().map((t) => html`<option value="${t}"></option>`)}</datalist>
      <button class="btn btn--sm" type="submit">${icon('i-plus', 'icon--sm')}Add</button>
    </form>
    <p class="hint">Tags sync with your other devices and work in search: <code>tag:follow-up</code></p>
  </section>`;
}

function barHTML(item) {
  const read = store.isRead(item.id); const starred = store.isStarred(item.id); const later = store.isLater(item.id);
  const { prev, next } = app.neighbors(item.id);
  return html`<div class="reader__bar" role="toolbar" aria-label="Story actions">
    <button class="icon-btn reader__back" type="button" data-action="close-reader" aria-label="${isPhone() ? 'Back to list' : 'Close story'}" title="${isPhone() ? 'Back to list' : 'Close story (Esc)'}">${icon(isPhone() ? 'i-arrow-left' : 'i-x')}</button>
    <div class="reader__nav">
      <button class="icon-btn" type="button" data-action="prev" ${prev ? '' : raw('disabled')} aria-label="Previous story (k)" title="Previous (k)">${icon('i-chevron-up')}</button>
      <button class="icon-btn" type="button" data-action="next" ${next ? '' : raw('disabled')} aria-label="Next story (j)" title="Next (j)">${icon('i-chevron-down')}</button>
    </div>
    <span class="reader__spacer"></span>
    <button class="icon-btn reader__full" type="button" data-action="focus-mode" aria-pressed="${String(!!app.ui.focusMode)}" title="${app.ui.focusMode ? 'Exit full-screen reading (f or Esc)' : 'Full-screen reading (f)'}">${icon(app.ui.focusMode ? 'i-minimize' : 'i-maximize')}<span class="visually-hidden">Full-screen reading</span></button>
    <button class="icon-btn" type="button" data-action="toggle-read" aria-pressed="${read}" title="${read ? 'Mark unread' : 'Mark read'} (m)">${icon(read ? 'i-unread' : 'i-check')}<span class="visually-hidden">${read ? 'Mark unread' : 'Mark read'}</span></button>
    <button class="icon-btn" type="button" data-action="toggle-star" aria-pressed="${starred}" title="Star (s)">${icon('i-star')}<span class="visually-hidden">Star</span></button>
    <button class="icon-btn" type="button" data-action="toggle-later" aria-pressed="${later}" title="Read later (l)">${icon('i-later')}<span class="visually-hidden">Read later</span></button>
    <button class="icon-btn" type="button" data-action="listen-now" title="Listen">${icon('i-headphones')}<span class="visually-hidden">Listen to this story</span></button>
    <button class="icon-btn" type="button" data-action="copy-link" title="Copy link">${icon('i-link')}<span class="visually-hidden">Copy link</span></button>
    <button class="icon-btn" type="button" data-action="share" title="Share">${icon('i-share')}<span class="visually-hidden">Share</span></button>
    <a class="icon-btn" href="${item.url}" target="_blank" rel="noopener noreferrer" title="Open original (v)" data-action-link="original">${icon('i-external')}<span class="visually-hidden">Open original</span></a>
  </div>`;
}

function storyHTML(item, row) {
  const o = outletOf(item);
  const src = sourceOf(item);
  const iso = item.published || item.fetched;
  const tags = (item.tags || []).slice(0, 6);
  return html`${barHTML(item)}
  <article class="story" lang="${item.lang || ''}">
    <header class="story__head">
      <p class="story__source">
        ${itemMark(item, 'sm')}
        <a class="story__srcname" href="#/source/${encodeURIComponent(item.sourceId)}">${o.via ? o.name : (src?.name || o.name)}</a>
        ${o.via ? html`<span class="story__via">via <a href="#/source/${encodeURIComponent(item.sourceId)}">${o.via}</a></span>` : ''}
        <span class="story__dot" aria-hidden="true"></span>
        <time datetime="${iso}" title="${longDateTime(iso)}">${relativeTime(iso)}</time>
      </p>
      <h1 class="story__title" id="story-title" tabindex="-1">${item.title}</h1>
      <p class="story__byline">${item.author ? html`<span>By ${item.author}</span>` : ''}<span>${longDateTime(iso)}</span><span id="story-readtime"></span>${typeMarker(item)}${item.popularity?.label && item.type !== 'discussion' && item.type !== 'post' ? html`<span class="num">${item.popularity.label}</span>` : ''}</p>
      ${tags.length ? html`<p class="story__tags">${tags.map((t) => html`<a class="badge badge--tag" href="#/tag/${encodeURIComponent(t)}">${t}</a>`)}</p>` : ''}
    </header>
    ${mediaBlock(item)}
    ${trustPanel(item, row)}
    <div class="story__body prose" id="story-body">
      ${item.hasContent ? html`<div class="story__loading" aria-hidden="true"><div class="skeleton" style="height:16px;width:96%"></div><div class="skeleton" style="height:16px;width:90%"></div><div class="skeleton" style="height:16px;width:72%"></div></div>`
        : item.summary ? html`<p>${item.summary}</p>` : ''}
    </div>
    <div id="story-transcript"></div>
    ${!item.hasContent ? html`<p class="story__partial">${icon('i-info', 'icon--sm')}<span>Only a summary was collected for this ${item.type === 'video' ? 'video' : 'story'}. The full ${item.type === 'video' ? 'video' : 'text'} is on ${o.name}.</span></p>` : ''}
    <div class="story__cta">
      <a class="btn btn--primary" href="${item.url}" target="_blank" rel="noopener noreferrer">${icon('i-external')}Open original</a>
      <button class="btn" type="button" data-action="copy-link">${icon('i-link')}Copy link</button>
      <button class="btn" type="button" data-action="share">${icon('i-share')}Share</button>
      <button class="btn" type="button" data-action="queue">${icon('i-queue-add')}Add to Listen</button>
    </div>
    ${tagsEditor(item)}
    ${nextCard(item)}
  </article>`;
}

function nextCard(item) {
  const { next } = app.neighbors(item.id);
  const n = next && getItem(next);
  if (!n) return html`<p class="story__end">${icon('i-check')}You've reached the end of this list.</p>`;
  return html`<a class="next-card" href="#/item/${n.id}" data-open="${n.id}">
    <span class="next-card__label">Next story ${icon('i-arrow-down', 'icon--xs')}</span>
    <span class="next-card__title">${n.title}</span>
    <span class="next-card__src">${outletOf(n).name}</span>
  </a>`;
}

function transcriptHTML(text) {
  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return html`<details class="transcript" ${isPhone() ? '' : raw('open')}>
    <summary class="transcript__summary">${icon('i-captions')}<span>Transcript</span><span class="transcript__meta num">${lines.length} lines</span>${icon('i-chevron-down', 'icon--sm trust__chev')}</summary>
    <div class="transcript__tools">
      <label class="visually-hidden" for="tr-search">Search transcript</label>
      <input class="input input--sm" id="tr-search" type="search" placeholder="Search transcript" autocomplete="off" data-input="transcript">
      <span class="transcript__count num" id="tr-count" aria-live="polite"></span>
    </div>
    <div class="transcript__lines" id="tr-lines" tabindex="0" aria-label="Transcript text">${lines.map((l) => {
      const m = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/.exec(l);
      return m ? html`<p><span class="transcript__ts num">${m[1]}</span><span class="transcript__t">${m[2]}</span></p>` : html`<p><span class="transcript__t">${l}</span></p>`;
    })}</div>
  </details>`;
}

/** Open (render) an item in the reader. */
export async function showItem(item, { focus = false, autoplay = false } = {}) {
  current = item;
  const token = ++loadToken;
  const row = clusterRowFor(item);
  view.hidden = false;
  render(view, storyHTML(item, row));
  root.scrollTop = 0;
  view.scrollTop = 0;
  const audio = view.querySelector('audio');
  if (audio) audio.playbackRate = Number(audio.dataset.rate) || 1;
  if (focus) $('#story-title')?.focus({ preventScroll: true });
  announce(`Opened: ${item.title}`);
  // opened from a Videos tile: the click was the request to play, so load the player straight away
  const facade = autoplay ? view.querySelector('.facade[data-kind="youtube"]') : null;
  if (facade) loadEmbed(facade);

  if (item.hasContent || item.hasTranscript) {
    try {
      const c = await loadContent(item);
      if (token !== loadToken) return;
      const bodyEl = $('#story-body');
      if (item.hasContent) {
        bodyEl.replaceChildren();
        if (c?.html) bodyEl.append(sanitizeHtml(c.html, item.url));
        else if (c?.text) bodyEl.append(textToFragment(c.text));
        else if (item.summary) bodyEl.append(textToFragment(item.summary));
        dropDuplicateHero(bodyEl);
        const words = c?.text || bodyEl.textContent;
        const rt = $('#story-readtime');
        if (rt && words && item.type !== 'video' && item.type !== 'podcast') rt.textContent = `${readingMinutes(words)} min read`;
      }
      // transcripts are optional (YouTube blocks caption downloads from CI): show the panel only when one exists, never a notice
      if (item.hasTranscript && c?.transcript) render($('#story-transcript'), transcriptHTML(c.transcript));
    } catch {
      if (token !== loadToken) return;
      render($('#story-body'), html`${item.summary ? html`<p>${item.summary}</p>` : ''}<p class="story__partial">${icon('i-offline', 'icon--sm')}<span>The full text couldn't be loaded${navigator.onLine ? '' : ' while offline'}. <a href="${item.url}" target="_blank" rel="noopener noreferrer">Read it on the original site</a>.</span></p>`);
    }
  }
}

/** Many feeds repeat their lead picture as the first image of the article: show it once. */
function dropDuplicateHero(bodyEl) {
  const hero = view.querySelector('.story__hero img');
  const first = bodyEl.querySelector('img');
  if (!hero || !first) return;
  const key = (u) => { try { const p = new URL(u, location.href).pathname; return p.split('/').pop().replace(/\.(jpe?g|png|webp|avif|gif)$/i, '').toLowerCase(); } catch { return ''; } };
  const a = key(hero.getAttribute('src')); const b = key(first.getAttribute('src'));
  if (a && a === b) view.querySelector('.story__hero')?.remove();
}

export function refreshBar() {
  if (!current || view.hidden) return;
  const bar = view.querySelector('.reader__bar');
  if (!bar) return;
  const tmp = document.createElement('template');
  tmp.innerHTML = String(barHTML(current));
  const focusedAction = bar.contains(document.activeElement) ? document.activeElement.dataset.action : null;
  bar.replaceWith(tmp.content.firstElementChild);
  if (focusedAction) view.querySelector(`.reader__bar [data-action="${focusedAction}"]`)?.focus();
}

export function refreshTags() {
  if (!current) return;
  const sec = view.querySelector('.tags-ed');
  if (!sec) return;
  const tmp = document.createElement('template');
  tmp.innerHTML = String(tagsEditor(current));
  sec.replaceWith(tmp.content.firstElementChild);
}

export function clearReader() {
  current = null;
  loadToken++;
  view.querySelectorAll('audio, video').forEach((m) => { try { m.pause(); } catch { /* ignore */ } });
  view.replaceChildren();
  view.hidden = true;
}

// ---------- events ----------
function onClick(e) {
  const t = e.target.closest('[data-action]');
  if (!t || !current) return;
  const a = t.dataset.action;
  switch (a) {
    case 'load-embed': return loadEmbed(t);
    case 'audio-rate': {
      const r = Number(t.dataset.rate) || 1;
      const audio = view.querySelector('audio');
      if (audio) audio.playbackRate = r;
      for (const b of $$('.speed__btn', view)) b.setAttribute('aria-pressed', String(b === t));
      store.setPrefs({ audioRate: r });
      return;
    }
    case 'tag-remove': {
      const tags = store.userTags(current.id).filter((x) => x !== t.dataset.tag);
      store.setTags(current.id, tags);
      refreshTags();
      announce(`Removed tag ${t.dataset.tag}`);
      view.querySelector('#tag-input')?.focus();
      return;
    }
    default:
      e.preventDefault();
      app.action(a, current, t);
  }
}

function onSubmit(e) {
  const form = e.target.closest('[data-form="tag-add"]');
  if (!form || !current) return;
  e.preventDefault();
  const input = form.querySelector('input');
  const raw = input.value.split(',').map((s) => s.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
  if (!raw.length) return;
  const tags = [...new Set([...store.userTags(current.id), ...raw])];
  store.setTags(current.id, tags);
  refreshTags();
  announce(`Added tag ${raw.join(', ')}`);
  view.querySelector('#tag-input')?.focus();
}

function onInput(e) {
  if (e.target.dataset.input !== 'transcript') return;
  const q = e.target.value.trim().toLowerCase();
  const lines = $$('#tr-lines p', view);
  let hits = 0; let first = null;
  for (const p of lines) {
    const t = p.querySelector('.transcript__t');
    const text = t.textContent;
    if (!q) { t.textContent = text; p.hidden = false; continue; }
    const i = text.toLowerCase().indexOf(q);
    if (i === -1) { t.textContent = text; p.classList.remove('is-hit'); continue; }
    hits++; first ||= p;
    t.replaceChildren(text.slice(0, i), Object.assign(document.createElement('mark'), { textContent: text.slice(i, i + q.length) }), text.slice(i + q.length));
  }
  $('#tr-count', view).textContent = q ? `${hits} match${hits === 1 ? '' : 'es'}` : '';
  first?.scrollIntoView({ block: 'nearest' });
}

function loadEmbed(btn) {
  const kind = btn.dataset.kind;
  const iframe = document.createElement('iframe');
  iframe.loading = 'lazy';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.setAttribute('allowfullscreen', '');
  if (kind === 'youtube') {
    const id = btn.dataset.vid;
    if (!id) return;
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.title = `Video: ${current?.title || ''}`;
    iframe.className = 'embed embed--video';
  } else {
    const src = btn.dataset.src;
    try { if (new URL(src).hostname !== 'open.spotify.com') return; } catch { return; }
    iframe.src = src;
    iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    iframe.title = `Spotify player: ${current?.title || ''}`;
    iframe.className = 'embed embed--audio';
  }
  btn.replaceWith(iframe);
  iframe.focus();
}

// ---------- phone: swipe right to go back ----------
function initSwipeBack() {
  let s = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || isSplit() || document.getElementById('app').dataset.reader !== 'open') return;
    if (e.target.closest('input, textarea, audio, video, iframe, .transcript__lines, .table-wrap, pre')) return;
    s = { x: e.clientX, y: e.clientY, id: e.pointerId, active: false, dx: 0 };
  }, { passive: true });
  root.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x; const dy = e.clientY - s.y;
    if (!s.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
      if (dx > 16 && dx > Math.abs(dy) * 1.8) { s.active = true; root.classList.add('is-dragging'); }
      else return;
    }
    s.dx = Math.max(0, dx);
    root.style.transform = `translateX(${s.dx}px)`;
  }, { passive: true });
  const end = (e) => {
    if (!s || (e && e.pointerId !== s.id)) return;
    const st = s; s = null;
    if (!st.active) return;
    root.classList.remove('is-dragging');
    const commit = e && e.type !== 'pointercancel' && st.dx > Math.min(120, root.offsetWidth * 0.28);
    root.style.transition = prefersReducedMotion() ? 'none' : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
    root.style.transform = commit ? 'translateX(100%)' : '';
    setTimeout(() => {
      if (commit) { root.classList.add('no-anim'); app.closeReader(); }
      root.style.transition = ''; root.style.transform = '';
      requestAnimationFrame(() => root.classList.remove('no-anim'));
    }, commit ? 190 : 210);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}
