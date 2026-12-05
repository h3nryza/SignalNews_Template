// Time range bar, visual filter builder (writes the query string), sort, saved searches.

import { html, raw, icon, render, $, $$, openDialog, closeDialog, sheetHead, promptDialog, toast } from './dom.js';
import { store } from './store.js';
import { getIndex, walkFolders, loadedItems } from './data.js';
import { RANGE_LABELS, localDayKey, addLocalDays } from './lib/dates.js';
import { emptyModel, modelToQuery, queryToModel, activeCount } from './lib/filter-model.js';
import { SORTS } from './lib/views.js';

let app;
const SHORT = { today: 'Today', yesterday: 'Yesterday', '7d': '7 days', '30d': '30 days', all: 'All', custom: 'Custom' };

export function initFilters(appRef) {
  app = appRef;
  const bar = $('#timebar');
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-range]');
    if (!b) return;
    if (b.dataset.range === 'custom') { customRange(); return; }
    app.setRange(b.dataset.range);
  });
  bar.addEventListener('keydown', (e) => {
    const radios = $$('[role="radio"]', bar);
    const i = radios.indexOf(document.activeElement);
    if (i === -1) return;
    let n = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % radios.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + radios.length) % radios.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = radios.length - 1;
    if (n === null) return;
    e.preventDefault();
    radios[n].focus();
    if (radios[n].dataset.range !== 'custom') radios[n].click();
  });
  $('#sort').addEventListener('change', (e) => app.setSort(e.target.value));
}

export function renderTimebar() {
  const spec = app.currentRangeSpec();
  const key = typeof spec === 'object' ? spec.key : spec;
  const label = app.currentRange().label;
  const keys = ['today', 'yesterday', '7d', '30d', 'all', 'custom'];
  render($('#timebar'), keys.map((k) => {
    const on = k === key;
    const text = k === 'custom' && on ? label : SHORT[k];
    return html`<button class="chip timebar__chip" type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-range="${k}" title="${RANGE_LABELS[k]}">${k === 'custom' ? icon('i-calendar', 'icon--xs') : ''}${text}</button>`;
  }));
  // keep the selected range visible when the bar scrolls horizontally
  const bar = $('#timebar');
  const sel = bar.querySelector('[aria-checked="true"]');
  if (sel && bar.scrollWidth > bar.clientWidth) {
    const left = sel.offsetLeft - bar.offsetLeft; const right = left + sel.offsetWidth;
    if (right > bar.scrollLeft + bar.clientWidth - 28) bar.scrollLeft = right - bar.clientWidth + 36;
    else if (left < bar.scrollLeft) bar.scrollLeft = Math.max(0, left - 16);
  }
}

export function renderSort(value) {
  const sel = $('#sort');
  if (sel.value !== value) sel.value = value;
}

export function renderFilterCount(query) {
  const n = activeCount(queryToModel(query));
  const el = $('#filter-count');
  el.hidden = !n;
  el.textContent = n;
  $('#btn-filters').setAttribute('aria-label', n ? `Filters, ${n} active` : 'Filters');
}

async function customRange() {
  const spec = app.currentRangeSpec();
  const today = localDayKey(new Date());
  const from = typeof spec === 'object' ? spec.from : localDayKey(addLocalDays(new Date(), -6));
  const to = typeof spec === 'object' ? spec.to : today;
  const dlg = $('#dlg-prompt');
  const retention = getIndex()?.retentionDays || 30;
  const min = localDayKey(addLocalDays(new Date(), -retention));
  render(dlg, html`<form method="dialog" class="prompt">
    ${sheetHead('dlg-prompt-title', 'Custom range', { sub: `Stories are kept for ${retention} days.` })}
    <div class="sheet__body range-form">
      <div><label class="label" for="rng-from">From</label><input class="input" id="rng-from" type="date" value="${from}" min="${min}" max="${today}" required></div>
      <div><label class="label" for="rng-to">To</label><input class="input" id="rng-to" type="date" value="${to}" min="${min}" max="${today}" required></div>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--ghost" type="button" data-close>Cancel</button>
      <button class="btn btn--primary" type="submit" value="ok">Show stories</button>
    </footer>
  </form>`);
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.querySelector('form').addEventListener('submit', () => {
    const f = dlg.querySelector('#rng-from').value; const t = dlg.querySelector('#rng-to').value;
    if (f && t) app.setRange({ key: 'custom', from: f, to: t });
  }, { once: true });
  openDialog(dlg, { focus: '#rng-from' });
}

// ---------- filter builder ----------
let model = emptyModel();

function chipGroup(name, options, selected, { multi = true, labelOf = (x) => x } = {}) {
  return html`<div class="chipset" role="group" aria-label="${name}">${options.map((o) => {
    const on = multi ? selected.includes(o) : selected === o;
    return html`<button class="chip" type="button" aria-pressed="${on}" data-val="${o}">${on && multi ? icon('i-check', 'icon--xs') : ''}${labelOf(o)}</button>`;
  })}</div>`;
}

function levelGroup(key, levels, value, fmt) {
  return html`<div class="segmented" role="radiogroup" aria-label="${key}">${levels.map((l) => html`<button class="segmented__btn" type="button" role="radio" aria-checked="${value === l}" data-level="${l}">${fmt(l)}</button>`)}</div>`;
}

function builderHTML() {
  const idx = getIndex();
  const folders = [];
  walkFolders((f, depth) => folders.push({ path: f.path, name: f.name, depth }));
  const tags = [...new Set([...store.allUserTags(), ...(idx?.tags || []).map((t) => t.tag)])].slice(0, 40);
  const sources = (idx?.sources || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const sort = app.currentSort();
  const query = modelToQuery(model);
  return html`<form class="builder" id="builder-form">
    ${sheetHead('dlg-filters-title', 'Filter stories', { sub: 'Everything here writes the same query you can type in the search box.' })}
    <div class="sheet__body builder__body">
      <div class="field">
        <label class="label" for="fb-text">Words</label>
        <input class="input" id="fb-text" name="text" value="${model.text}" placeholder='climate, "rate cut"' autocomplete="off" spellcheck="false">
      </div>
      <div class="field"><span class="label" id="fb-read-l">Show</span>
        ${levelGroup('Read state', ['any', 'unread', 'read'], model.read, (l) => ({ any: 'All', unread: 'Unread only', read: 'Read only' }[l]))}
        <div class="chipset" role="group" aria-label="Saved state">
          <button class="chip" type="button" data-flag="starred" aria-pressed="${model.starred}">${icon('i-star', 'icon--xs')}Starred</button>
          <button class="chip" type="button" data-flag="later" aria-pressed="${model.later}">${icon('i-later', 'icon--xs')}Read later</button>
          <button class="chip" type="button" data-flag="hasMedia" aria-pressed="${model.hasMedia}">${icon('i-video', 'icon--xs')}Has media</button>
          ${model.hasTranscript || loadedItems().some((it) => it.hasTranscript) ? html`<button class="chip" type="button" data-flag="hasTranscript" aria-pressed="${model.hasTranscript}">${icon('i-captions', 'icon--xs')}Has transcript</button>` : ''}
        </div>
      </div>
      <div class="field" data-multi="types"><span class="label">Type</span>
        ${chipGroup('Type', ['article', 'video', 'podcast', 'discussion', 'post', 'release'], model.types, { labelOf: (t) => t[0].toUpperCase() + t.slice(1) })}
      </div>
      <div class="field"><span class="label">Credibility at least</span>
        <div data-level-key="cred">${levelGroup('Credibility at least', [0, 40, 60, 80], model.cred, (l) => (l ? `${l}+` : 'Any'))}</div>
      </div>
      <div class="field"><span class="label">Importance at least</span>
        <div data-level-key="imp">${levelGroup('Importance at least', [0, 50, 70, 85], model.imp, (l) => (l ? `${l}+` : 'Any'))}</div>
      </div>
      <div class="field"><span class="label">Coverage at least</span>
        <div data-level-key="size">${levelGroup('Coverage at least', [0, 2, 3, 5], model.size, (l) => (l ? `${l} outlets` : 'Any'))}</div>
      </div>
      <div class="field" data-multi="tags"><span class="label">Tags <span class="label__sub">any of</span></span>
        ${chipGroup('Tags', tags, model.tags)}
      </div>
      <div class="field" data-multi="notTags"><span class="label">Hide tags</span>
        ${chipGroup('Hide tags', tags, model.notTags, { labelOf: (t) => html`${icon('i-minus', 'icon--xs')}${t}` })}
      </div>
      <div class="field">
        <label class="label" for="fb-folder">Folder</label>
        <select class="select" id="fb-folder" data-select="folders">
          <option value="">Any folder</option>
          ${folders.map((f) => html`<option value="${f.path}" ${model.folders[0] === f.path ? raw('selected') : ''}>${' '.repeat(f.depth)}${f.name}</option>`)}
        </select>
      </div>
      <div class="field">
        <label class="label" for="fb-source">Source</label>
        <select class="select" id="fb-source" data-select="sources">
          <option value="">Any source</option>
          ${sources.map((s) => html`<option value="${s.id}" ${model.sources[0] === s.id ? raw('selected') : ''}>${s.name}</option>`)}
        </select>
      </div>
      ${model.rest ? html`<div class="field"><label class="label" for="fb-rest">Other terms</label><input class="input" id="fb-rest" name="rest" value="${model.rest}" spellcheck="false"><p class="hint">Advanced query parts the builder can't show as controls.</p></div>` : ''}
      <div class="field">
        <label class="label" for="fb-sort">Sort</label>
        <select class="select" id="fb-sort">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${k === sort ? raw('selected') : ''}>${v}</option>`)}</select>
      </div>
      <div class="builder__query">
        <span class="label">Query</span>
        <code class="builder__code" id="fb-query">${query || 'No filters'}</code>
      </div>
      <details class="syntax">
        <summary>Query syntax</summary>
        <dl class="syntax__list">
          <div><dt><code>tag:ai -tag:crypto</code></dt><dd>has tag, without tag</dd></div>
          <div><dt><code>source:bbc folder:"World News"</code></dt><dd>source or folder</dd></div>
          <div><dt><code>type:video has:media</code></dt><dd>media type and features</dd></div>
          <div><dt><code>is:unread is:starred is:later</code></dt><dd>your state</dd></div>
          <div><dt><code>cred&gt;60 imp&gt;70 size&gt;2</code></dt><dd>credibility, importance, outlets</dd></div>
          <div><dt><code>after:2026-12-01 before:7d date:today</code></dt><dd>dates</dd></div>
          <div><dt><code>"exact phrase" title:budget a OR b</code></dt><dd>text</dd></div>
        </dl>
      </details>
    </div>
    <footer class="sheet__foot">
      <button class="btn btn--ghost" type="button" data-fb="clear">Clear</button>
      <span class="sheet__spacer"></span>
      <button class="btn" type="button" data-fb="save" title="Save this search and pin it to the rail">${icon('i-pin', 'icon--sm')}Save</button>
      <button class="btn btn--primary" type="submit">Show results</button>
    </footer>
  </form>`;
}

function syncQueryPreview(dlg) {
  const q = modelToQuery(model);
  $('#fb-query', dlg).textContent = q || 'No filters';
}

export function openBuilder() {
  const dlg = $('#dlg-filters');
  model = queryToModel(app.currentQuery());
  render(dlg, builderHTML());
  if (!dlg.dataset.bound) {
    dlg.dataset.bound = '1';
    dlg.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-close]')) { dlg.close(); return; }
      const fb = t.closest('[data-fb]');
      if (fb?.dataset.fb === 'clear') { model = emptyModel(); render(dlg, builderHTML()); $('#fb-text', dlg)?.focus(); return; }
      if (fb?.dataset.fb === 'save') { apply(dlg); dlg.close(); app.action('save-search'); return; }
      const flag = t.closest('[data-flag]');
      if (flag) { model[flag.dataset.flag] = !model[flag.dataset.flag]; flag.setAttribute('aria-pressed', String(model[flag.dataset.flag])); syncQueryPreview(dlg); return; }
      const lvl = t.closest('[data-level]');
      if (lvl) {
        const group = lvl.closest('[role="radiogroup"]');
        const holder = lvl.closest('[data-level-key]');
        const v = lvl.dataset.level;
        if (holder) model[holder.dataset.levelKey] = Number(v);
        else model.read = v;
        for (const b of $$('[role="radio"]', group)) b.setAttribute('aria-checked', String(b === lvl));
        syncQueryPreview(dlg);
        return;
      }
      const chip = t.closest('[data-multi] .chip');
      if (chip) {
        const key = chip.closest('[data-multi]').dataset.multi;
        const v = chip.dataset.val;
        const set = new Set(model[key]);
        if (set.has(v)) set.delete(v); else set.add(v);
        model[key] = [...set];
        if (key === 'tags') model.notTags = model.notTags.filter((x) => !set.has(x));
        if (key === 'notTags') model.tags = model.tags.filter((x) => !set.has(x));
        const scroll = dlg.querySelector('.sheet__body').scrollTop;
        const focusSel = `[data-multi="${key}"] .chip[data-val="${CSS.escape(v)}"]`;
        render(dlg, builderHTML());
        dlg.querySelector('.sheet__body').scrollTop = scroll;
        dlg.querySelector(focusSel)?.focus();
      }
    });
    dlg.addEventListener('input', (e) => {
      if (e.target.id === 'fb-text') { model.text = e.target.value; syncQueryPreview(dlg); }
      if (e.target.id === 'fb-rest') { model.rest = e.target.value; syncQueryPreview(dlg); }
    });
    dlg.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-select]');
      if (sel) { model[sel.dataset.select] = sel.value ? [sel.value] : []; syncQueryPreview(dlg); }
    });
    dlg.addEventListener('submit', (e) => {
      e.preventDefault();
      apply(dlg);
      dlg.close();
    });
  }
  openDialog(dlg, { focus: '#fb-text' });
}

function apply(dlg) {
  const sort = $('#fb-sort', dlg)?.value;
  if (sort && sort !== app.currentSort()) app.setSort(sort, { silent: true });
  app.setQuery(modelToQuery(model));
}

export async function saveCurrentSearch() {
  const q = app.currentQuery();
  const route = app.ui.listRoute;
  // a folder/tag/source view saves as an equivalent query
  const scope = route?.kind === 'folder' ? `folder:"${route.value}"` : route?.kind === 'tag' ? `tag:${route.value}` : route?.kind === 'source' ? `source:${route.value}` : '';
  const query = [scope, q].filter(Boolean).join(' ').trim();
  if (!query) {
    toast('Type a search or pick filters first, then save it.', { timeout: 4000 });
    app.focusSearch();
    return;
  }
  const name = await promptDialog({
    title: 'Save search', label: 'Name', value: q.length < 30 && q ? q : '', placeholder: 'e.g. AI, no crypto',
    hint: `Query: ${query}`, confirm: 'Save and pin',
    validate: (v) => (v ? null : 'Give it a short name.'),
  });
  if (!name) return;
  const id = `s${Date.now().toString(36)}`;
  store.saveSearch({ id, name, query, pinned: true });
  toast(`Saved "${name}" to the rail`);
  location.hash = `#/saved/${id}`;
}

export { closeDialog };
