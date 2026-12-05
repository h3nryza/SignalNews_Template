// Listen: one queue mixing podcast audio and articles read aloud (Web Speech API),
// mini player (dock on phones, rail footer elsewhere), Media Session controls.

import { html, raw, icon, render, $, $$, toast, announce } from './dom.js';
import { store } from './store.js';
import { getItem, findItem, loadContent, outletOf } from './data.js';
import { rankVoices, bestVoice, chunkText, voiceLabel, estimateSeconds, langBase } from './lib/voices.js';
import { formatDuration } from './lib/dates.js';

let app;
const audio = new Audio();
audio.preload = 'none';
const synth = window.speechSynthesis || null;
let voices = [];
const p = {
  playing: false, loading: false, kind: null, item: null,
  chunks: [], chunk: 0, utter: null, error: null,
};

const queue = () => store.local.queue || [];
const idx = () => Math.min(store.local.listenIndex || 0, Math.max(0, queue().length - 1));
const uiLang = () => (navigator.language || 'en').toLowerCase();

export function initListen(appRef) {
  app = appRef;
  if (synth) {
    const load = () => { voices = synth.getVoices() || []; if (app.ui.route?.kind === 'listen') renderVoiceControls(); };
    load();
    synth.addEventListener?.('voiceschanged', load);
  }
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('ended', () => next({ auto: true }));
  audio.addEventListener('play', () => { p.playing = true; p.loading = false; renderMini(); });
  audio.addEventListener('pause', () => { if (p.kind === 'audio') { p.playing = false; renderMini(); } });
  audio.addEventListener('waiting', () => { p.loading = true; renderMini(); });
  audio.addEventListener('playing', () => { p.loading = false; renderMini(); });
  audio.addEventListener('error', () => {
    if (p.kind !== 'audio') return;
    p.playing = false; p.loading = false; p.error = 'This episode could not be played. Skipping.';
    toast(p.error, { tone: 'error' });
    renderMini();
    setTimeout(() => next({ auto: true }), 1200);
  });
  for (const slot of [$('#mini-slot-rail'), $('#mini-slot-dock')]) slot.addEventListener('click', onClick);
  $('#list-body').addEventListener('click', (e) => { if (e.target.closest('.listen-page')) onClick(e); });
  $('#list-body').addEventListener('input', onInput);
  $('#list-body').addEventListener('change', onInput);
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* unsupported */ } };
    set('play', () => play());
    set('pause', () => pause());
    set('stop', () => stop());
    set('nexttrack', () => next());
    set('previoustrack', () => prev());
    set('seekbackward', (d) => seek(-(d?.seekOffset || 15)));
    set('seekforward', (d) => seek(d?.seekOffset || 30));
  }
  renderMini();
}

export const queueLength = () => queue().length;

function modeFor(item) {
  return item?.media?.kind === 'audio' && item.media.url ? 'audio' : 'tts';
}

export function enqueue(items, { playNow = false, replace = false } = {}) {
  const list = replace ? [] : [...queue()];
  let added = 0;
  for (const it of items) {
    if (!it || list.some((q) => q.id === it.id)) continue;
    list.push({ id: it.id, mode: modeFor(it), day: it._day });
    store.hintDay(it.id, it._day);
    added++;
  }
  store.setLocal({ queue: list, listenIndex: replace ? 0 : store.local.listenIndex || 0 });
  if (playNow) {
    const first = items[0];
    const i = list.findIndex((q) => q.id === first?.id);
    startAt(i >= 0 ? i : 0);
  }
  renderMini();
  app.onQueueChange();
  return added;
}

export function listenNow(item) {
  if (!item) return;
  const list = [...queue()];
  let i = list.findIndex((q) => q.id === item.id);
  if (i === -1) { list.splice(Math.min(idx() + (p.item ? 1 : 0), list.length), 0, { id: item.id, mode: modeFor(item), day: item._day }); i = list.findIndex((q) => q.id === item.id); }
  store.setLocal({ queue: list });
  store.hintDay(item.id, item._day);
  startAt(i);
  app.onQueueChange();
}

async function startAt(i) {
  stopEngines();
  const list = queue();
  if (!list.length || i < 0 || i >= list.length) { p.item = null; p.playing = false; renderMini(); return; }
  store.setLocal({ listenIndex: i });
  const entry = list[i];
  const item = getItem(entry.id) || await findItem(entry.id);
  if (!item) {
    toast('A queued story is no longer in the archive. Skipping it.');
    removeAt(i, { silent: true });
    return startAt(Math.min(i, queue().length - 1));
  }
  p.item = item; p.kind = entry.mode; p.error = null; p.loading = true;
  setMediaSession(item);
  renderMini();
  if (entry.mode === 'audio') {
    audio.src = item.media.url;
    audio.playbackRate = store.prefs().audioRate || 1;
    try { await audio.play(); } catch (e) { p.loading = false; p.playing = false; renderMini(); if (e?.name !== 'AbortError') toast('Tap play to start the episode.'); }
  } else {
    await speakItem(item);
  }
  if (app.ui.route?.kind === 'listen') app.renderListen();
}

async function speakItem(item) {
  if (!synth) {
    p.loading = false; p.playing = false;
    toast('Read-aloud is not supported in this browser.', { tone: 'error' });
    renderMini();
    return;
  }
  let text = item.summary || '';
  if (item.hasContent) {
    try { const c = await loadContent(item); text = c?.text || text; } catch { /* summary fallback */ }
  }
  const intro = `${item.title}. From ${outletOf(item).name}.`;
  p.chunks = [intro, ...chunkText(text)];
  p.chunk = 0;
  p.loading = false;
  speakChunk();
}

function speakChunk() {
  if (!synth || !p.item) return;
  if (p.chunk >= p.chunks.length) { next({ auto: true }); return; }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(p.chunks[p.chunk]);
  const prefs = store.prefs();
  const v = bestVoice(voices, p.item.lang || uiLang(), uiLang(), prefs.voice);
  if (v) { u.voice = v; u.lang = v.lang; } else if (p.item.lang) u.lang = p.item.lang;
  u.rate = Math.min(2, Math.max(0.75, Number(prefs.rate) || 1));
  const token = {};
  p.utter = token;
  u.onend = () => { if (p.utter !== token || !p.playing) return; p.chunk++; updateProgress(); speakChunk(); };
  u.onerror = (e) => {
    if (p.utter !== token) return;
    if (e.error === 'interrupted' || e.error === 'canceled') return;
    p.playing = false; renderMini();
    toast('The voice stopped unexpectedly. Press play to continue.', { tone: 'error' });
  };
  p.playing = true;
  // Chrome needs a tick between cancel() and speak()
  setTimeout(() => { if (p.utter === token) synth.speak(u); }, 40);
  renderMini();
}

function stopEngines() {
  p.utter = null;
  try { synth?.cancel(); } catch { /* ignore */ }
  try { audio.pause(); } catch { /* ignore */ }
  p.playing = false;
}

export function play() {
  if (!p.item) { if (queue().length) startAt(idx()); return; }
  if (p.kind === 'audio') { audio.play().catch(() => {}); return; }
  p.playing = true; speakChunk();
}
export function pause() {
  if (p.kind === 'audio') audio.pause();
  else { p.utter = null; try { synth?.cancel(); } catch { /* ignore */ } p.playing = false; }
  renderMini();
}
export function toggle() { if (p.playing) pause(); else play(); }
export function stop() { stopEngines(); p.item = null; renderMini(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none'; }
export function next({ auto = false } = {}) {
  const i = idx() + 1;
  if (i >= queue().length) {
    stopEngines(); p.item = null; store.setLocal({ listenIndex: 0 });
    if (auto) { toast('Queue finished'); announce('Listen queue finished'); }
    renderMini(); if (app.ui.route?.kind === 'listen') app.renderListen();
    return;
  }
  startAt(i);
}
export function prev() {
  if (p.kind === 'tts' && p.chunk > 1) { p.chunk = Math.max(0, p.chunk - 2); speakChunk(); return; }
  if (p.kind === 'audio' && audio.currentTime > 5) { audio.currentTime = 0; return; }
  startAt(Math.max(0, idx() - 1));
}
function seek(sec) {
  if (p.kind === 'audio') { audio.currentTime = Math.max(0, Math.min((audio.duration || 0), audio.currentTime + sec)); return; }
  if (p.kind === 'tts') { p.chunk = Math.max(0, Math.min(p.chunks.length - 1, p.chunk + (sec > 0 ? 1 : -1))); speakChunk(); }
}

function removeAt(i, { silent = false } = {}) {
  const list = [...queue()];
  const [gone] = list.splice(i, 1);
  let li = idx();
  if (i < li) li--;
  if (gone && p.item?.id === gone.id) { stopEngines(); p.item = null; }
  store.setLocal({ queue: list, listenIndex: Math.max(0, Math.min(li, list.length - 1)) });
  if (!silent) renderMini();
  app.onQueueChange();
}

function move(i, d) {
  const list = [...queue()];
  const j = i + d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  let li = idx();
  if (li === i) li = j; else if (li === j) li = i;
  store.setLocal({ queue: list, listenIndex: li });
  app.renderListen();
  $(`.queue [data-qi="${j}"] [data-action="q-${d < 0 ? 'up' : 'down'}"]`)?.focus();
}

function progress() {
  if (!p.item) return 0;
  if (p.kind === 'audio') return audio.duration ? audio.currentTime / audio.duration : 0;
  return p.chunks.length ? p.chunk / p.chunks.length : 0;
}
function positionText() {
  if (p.kind === 'audio') return audio.duration ? `${formatDuration(audio.currentTime)} / ${formatDuration(audio.duration)}` : (p.item?.media?.duration ? formatDuration(p.item.media.duration) : '');
  if (p.kind === 'tts' && p.chunks.length) return `Part ${Math.min(p.chunk + 1, p.chunks.length)} of ${p.chunks.length}`;
  return '';
}

function updateProgress() {
  const pc = Math.round(progress() * 1000) / 10;
  for (const el of $$('.mini__bar-fill, .np__bar-fill')) el.style.width = `${pc}%`;
  for (const el of $$('.np__pos, .mini__pos')) el.textContent = positionText();
  if (p.kind === 'audio' && 'mediaSession' in navigator && audio.duration && navigator.mediaSession.setPositionState) {
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: audio.currentTime }); } catch { /* ignore */ }
  }
}

function setMediaSession(item) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.title, artist: outletOf(item).name, album: 'SignalNews',
      artwork: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }],
    });
  } catch { /* ignore */ }
}

export function renderMini() {
  const it = p.item;
  const has = !!it || queue().length > 0;
  document.documentElement.classList.toggle('has-mini', !!it);
  const markup = it ? html`<div class="mini" role="region" aria-label="Now playing">
    <div class="mini__bar" aria-hidden="true"><span class="mini__bar-fill" style="width:${progress() * 100}%"></span></div>
    <button class="icon-btn mini__play" type="button" data-action="l-toggle" aria-label="${p.playing ? 'Pause' : 'Play'}">${p.loading ? html`<span class="spinner" aria-hidden="true"></span>` : icon(p.playing ? 'i-pause' : 'i-play')}</button>
    <a class="mini__text" href="#/listen">
      <span class="mini__title">${it.title}</span>
      <span class="mini__sub">${p.kind === 'audio' ? icon('i-podcast', 'icon--xs') : icon('i-volume', 'icon--xs')}<span>${outletOf(it).name}</span><span class="mini__pos num">${positionText()}</span></span>
    </a>
    <button class="icon-btn mini__next" type="button" data-action="l-next" aria-label="Next in queue">${icon('i-next')}</button>
    <button class="icon-btn mini__close" type="button" data-action="l-stop" aria-label="Stop and close player">${icon('i-x', 'icon--sm')}</button>
  </div>` : '';
  render($('#mini-slot-rail'), markup);
  render($('#mini-slot-dock'), markup);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = it ? (p.playing ? 'playing' : 'paused') : 'none';
  const badge = $('#listen-badge');
  if (badge) { badge.hidden = !queue().length; badge.textContent = queue().length; }
  for (const el of $$('[data-np]')) el.outerHTML = String(nowPlaying());
  void has;
}

function nowPlaying() {
  const it = p.item;
  if (!it) {
    return html`<div class="np np--idle" data-np>
      <p class="np__idle">${queue().length ? 'Press play to start the queue.' : 'Nothing playing.'}</p>
      ${queue().length ? html`<button class="btn btn--primary" type="button" data-action="l-toggle">${icon('i-play')}Play queue</button>` : ''}
    </div>`;
  }
  return html`<div class="np" data-np>
    <p class="np__kind">${p.kind === 'audio' ? html`${icon('i-podcast', 'icon--xs')}Podcast episode` : html`${icon('i-volume', 'icon--xs')}Read aloud`}</p>
    <a class="np__title" href="#/item/${it.id}">${it.title}</a>
    <p class="np__src">${outletOf(it).name}</p>
    <div class="np__bar" aria-hidden="true"><span class="np__bar-fill" style="width:${progress() * 100}%"></span></div>
    <p class="np__pos num">${positionText()}</p>
    <div class="np__controls">
      <button class="icon-btn" type="button" data-action="l-prev" aria-label="Previous">${icon('i-prev')}</button>
      <button class="icon-btn" type="button" data-action="l-back" aria-label="${p.kind === 'audio' ? 'Back 15 seconds' : 'Previous sentence'}">${icon('i-back15')}</button>
      <button class="icon-btn np__play" type="button" data-action="l-toggle" aria-label="${p.playing ? 'Pause' : 'Play'}">${icon(p.playing ? 'i-pause' : 'i-play')}</button>
      <button class="icon-btn" type="button" data-action="l-fwd" aria-label="${p.kind === 'audio' ? 'Forward 30 seconds' : 'Next sentence'}">${icon('i-fwd30')}</button>
      <button class="icon-btn" type="button" data-action="l-next" aria-label="Next">${icon('i-next')}</button>
    </div>
  </div>`;
}

function voiceControls() {
  if (!synth) return html`<p class="hint">${icon('i-info', 'icon--xs')} This browser can't read articles aloud. Podcasts still play.</p>`;
  const prefs = store.prefs();
  const lang = uiLang();
  const ranked = rankVoices(voices, lang, lang).filter((v) => langBase(v.lang) === langBase(lang));
  const others = rankVoices(voices, lang, lang).filter((v) => langBase(v.lang) !== langBase(lang));
  const best = ranked[0];
  const rate = Number(prefs.rate) || 1;
  return html`<div class="voice" id="voice-controls">
    <div class="field">
      <label class="label" for="voice-select">Voice</label>
      <select class="select" id="voice-select" data-input="voice">
        <option value="">Best available${best ? ` (${voiceLabel(best)})` : ''}</option>
        ${ranked.length ? html`<optgroup label="Your language">${ranked.map((v) => html`<option value="${v.name}" ${prefs.voice === v.name ? raw('selected') : ''}>${voiceLabel(v)}</option>`)}</optgroup>` : ''}
        ${others.length ? html`<optgroup label="Other languages">${others.map((v) => html`<option value="${v.name}" ${prefs.voice === v.name ? raw('selected') : ''}>${voiceLabel(v)}</option>`)}</optgroup>` : ''}
      </select>
      <p class="hint">Voices come from your device. Names with Natural, Neural, Enhanced or Premium sound best; on iPhone add them in Settings › Accessibility › Spoken Content.</p>
    </div>
    <div class="field">
      <label class="label" for="voice-rate">Speed <output class="num" id="rate-out" for="voice-rate">${rate.toFixed(2)}×</output></label>
      <input class="range" id="voice-rate" type="range" min="0.75" max="2" step="0.05" value="${rate}" data-input="rate">
    </div>
    <button class="btn btn--sm" type="button" data-action="l-test">${icon('i-volume', 'icon--sm')}Test voice</button>
  </div>`;
}
function renderVoiceControls() {
  const el = $('#voice-controls');
  if (el) el.outerHTML = String(voiceControls());
}

/** The Listen page (rendered into the list pane). */
export function listenPageHTML() {
  const list = queue();
  const cur = idx();
  return html`<div class="listen-page">
    ${nowPlaying()}
    <div class="listen-actions">
      <button class="btn btn--primary" type="button" data-action="l-briefing">${icon('i-briefing')}Listen to Briefing</button>
      ${list.length ? html`<button class="btn btn--ghost" type="button" data-action="l-clear">${icon('i-trash', 'icon--sm')}Clear queue</button>` : ''}
    </div>
    <section aria-labelledby="queue-h" class="queue-sec">
      <h2 class="section__title" id="queue-h">Up next <span class="section__sub num">${list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : ''}</span></h2>
      ${list.length ? html`<ol class="queue">${list.map((q, i) => {
        const it = getItem(q.id);
        const playingThis = p.item?.id === q.id;
        const est = it ? (q.mode === 'audio' ? (it.media?.duration ? `${Math.round(it.media.duration / 60)} min` : 'Episode') : `~${Math.max(1, Math.round(estimateSeconds(it.summary || it.title, store.prefs().rate) / 60) || 1)} min`) : '';
        return html`<li class="queue__item ${playingThis ? 'is-current' : ''} ${i === cur && !p.item ? 'is-next' : ''}" data-qi="${i}">
          <span class="queue__icon" title="${q.mode === 'audio' ? 'Podcast audio' : 'Read aloud'}">${icon(q.mode === 'audio' ? 'i-podcast' : 'i-volume', 'icon--sm')}</span>
          <button class="queue__main" type="button" data-action="q-play">
            <span class="queue__title">${it?.title || 'Loading…'}</span>
            <span class="queue__sub">${it ? outletOf(it).name : ''}${est ? html` · <span class="num">${est}</span>` : ''}${playingThis ? html` · <strong>${p.playing ? 'Playing' : 'Paused'}</strong>` : ''}</span>
          </button>
          <span class="queue__tools">
            <button class="icon-btn icon-btn--sm" type="button" data-action="q-up" aria-label="Move up" ${i === 0 ? raw('disabled') : ''}>${icon('i-arrow-up', 'icon--sm')}</button>
            <button class="icon-btn icon-btn--sm" type="button" data-action="q-down" aria-label="Move down" ${i === list.length - 1 ? raw('disabled') : ''}>${icon('i-arrow-down', 'icon--sm')}</button>
            <button class="icon-btn icon-btn--sm" type="button" data-action="q-remove" aria-label="Remove from queue">${icon('i-x', 'icon--sm')}</button>
          </span>
        </li>`;
      })}</ol>` : html`<div class="empty empty--inline">
        <p class="empty__title">Your queue is empty</p>
        <p class="empty__text">Add stories with ${icon('i-queue-add', 'icon--xs')} on any story, or press <strong>Listen to Briefing</strong> to hear today's top stories. Podcasts play their audio; articles are read aloud.</p>
      </div>`}
    </section>
    <section aria-labelledby="voice-h" class="voice-sec">
      <h2 class="section__title" id="voice-h">Read-aloud voice</h2>
      ${voiceControls()}
    </section>
  </div>`;
}

async function ensureQueueItems() {
  const missing = queue().filter((q) => !getItem(q.id));
  if (!missing.length) return;
  for (const q of missing) await findItem(q.id);
  if (app.ui.route?.kind === 'listen') app.renderListen();
}
export function afterListenRender() { ensureQueueItems(); }

function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (!a.startsWith('l-') && !a.startsWith('q-')) return;
  e.preventDefault();
  const qi = Number(b.closest('[data-qi]')?.dataset.qi);
  switch (a) {
    case 'l-toggle': toggle(); break;
    case 'l-next': next(); break;
    case 'l-prev': prev(); break;
    case 'l-back': seek(-15); break;
    case 'l-fwd': seek(30); break;
    case 'l-stop': stop(); break;
    case 'l-briefing': {
      const items = app.briefingItems();
      if (!items.length) { toast('No briefing stories in this time range yet.'); break; }
      enqueue(items, { replace: true, playNow: true });
      toast(`Playing ${items.length} briefing stories`);
      app.renderListen();
      break;
    }
    case 'l-clear': {
      const prevQ = queue(); const prevI = idx();
      stop(); store.setLocal({ queue: [], listenIndex: 0 }); app.onQueueChange(); app.renderListen();
      toast('Queue cleared', { action: 'Undo', onAction: () => { store.setLocal({ queue: prevQ, listenIndex: prevI }); app.onQueueChange(); app.renderListen(); } });
      break;
    }
    case 'l-test': {
      if (!synth) break;
      synth.cancel();
      const u = new SpeechSynthesisUtterance('This is how SignalNews will read your stories.');
      const v = bestVoice(voices, uiLang(), uiLang(), store.prefs().voice);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = Number(store.prefs().rate) || 1;
      synth.speak(u);
      break;
    }
    case 'q-play': startAt(qi); break;
    case 'q-up': move(qi, -1); break;
    case 'q-down': move(qi, 1); break;
    case 'q-remove': removeAt(qi); app.renderListen(); break;
    default: break;
  }
  if (a.startsWith('l-') && app.ui.route?.kind === 'listen' && a !== 'l-briefing' && a !== 'l-clear') setTimeout(() => app.renderListen(), 60);
}

function onInput(e) {
  const t = e.target;
  if (t.dataset.input === 'rate') {
    const r = Number(t.value);
    $('#rate-out').textContent = `${r.toFixed(2)}×`;
    if (e.type === 'change') { store.setPrefs({ rate: r }); if (p.kind === 'tts' && p.playing) speakChunk(); }
  } else if (t.dataset.input === 'voice' && e.type === 'change') {
    store.setPrefs({ voice: t.value || null });
    if (p.kind === 'tts' && p.playing) speakChunk();
  }
}

export const isPlaying = () => p.playing;
