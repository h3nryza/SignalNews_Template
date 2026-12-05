// SignalNews builder: visual editor that produces feeds.yaml.
// State lives in one model object (see lib/yaml-model.js); every edit goes through
// ctx.commit (structural, re-renders) or ctx.touch + ctx.changed (field edits).

import { h, icon, toast, debounce, timeAgo, plural } from './builder-dom.js';
import * as M from './lib/yaml-model.js';
import { renderSourcesPanel, openSourceSheet, openFolderSheet } from './builder-sources.js';
import { renderRulesPanel, renderTrustPanel, renderSettingsPanel, compileRule } from './builder-panels.js';
import { createOutput } from './builder-output.js';
import { openStart, importText, readFile, looksLikeTakeout } from './builder-start.js';
import { loadCollection } from './builder-assess.js';
import { promptSheet } from './builder-dom.js';
import { mountThemeToggle } from './theme.js';

const DRAFT_KEY = 'signaldesk:builder:draft:v1';

// Validation: Han Solo's schema when present, otherwise a small local check.
let validateConfig = null;
try { ({ validateConfig } = await import('./lib/config-schema.js')); } catch { validateConfig = null; }

function fallbackValidate(obj) {
  const errors = []; const warnings = [];
  (obj.rules || []).forEach((r, i) => { const c = compileRule(r.match); if (c.error) errors.push({ path: `rules[${i}].match`, message: c.error }); });
  const walk = (list, base) => list.forEach((f, i) => {
    const p = `${base}[${i}]`;
    (f.sources || []).forEach((s, j) => { if (!s.url && !['channel', 'playlist', 'search', 'show', 'subreddit', 'repo', 'handle', 'query'].some((k) => s[k])) errors.push({ path: `${p}.sources[${j}]`, message: 'needs a url or a type-specific field' }); });
    walk(f.folders || [], `${p}.folders`);
  });
  walk(obj.folders || [], 'folders');
  return { errors, warnings };
}

const state = {
  config: M.emptyConfig(),
  baseline: M.emptyConfig(),
  ui: { tab: 'sources', filter: '', selectMode: false, selected: new Set(), collapsed: new Set(), lastFolderId: null, sample: '' },
};

const $ = (s) => document.querySelector(s);
const panelsEl = $('#panels'); const tabsEl = $('#tabs');

// ------------------------------------------------------------ undo / redo

const undoStack = []; const redoStack = [];
let lastTouchKey = null; let lastTouchAt = 0;
const snap = () => JSON.stringify(state.config);
function pushUndo() { undoStack.push(snap()); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; }

// ------------------------------------------------------------ context shared with panels

const subscribers = new Set();
const ctx = {
  state,
  validation: { errors: [], warnings: [] },
  issues: new Map(),
  diff: { count: 0, changes: [] },
  loadedFrom: '',
  container: false,
  collection: null,
  baselineYaml: '',
  toast,
  tags: () => M.allTags(state.config).map((t) => t.tag),
  subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
  touch(key) {
    const now = Date.now();
    if (key !== lastTouchKey || now - lastTouchAt > 1500) pushUndo();
    lastTouchKey = key; lastTouchAt = now;
  },
  changed() { scheduleRefresh(); },
  commit(fn, { render = true, focus } = {}) {
    pushUndo(); lastTouchKey = null;
    fn();
    refresh();
    if (render) ctx.rerender(focus);
  },
  rerender(focus) {
    renderPanel();
    if (focus) requestAnimationFrame(() => $(focus)?.focus({ preventScroll: false }));
  },
  renderTabs,
  undo() { stepHistory(undoStack, redoStack); },
  redo() { stepHistory(redoStack, undoStack); },
  goto(tab, selector) {
    output.closePreview(false);
    state.ui.tab = tab; renderTabs(); renderPanel();
    if (selector) ctx.focusSelector(selector);
  },
  focusSelector(sel) {
    requestAnimationFrame(() => { const el = $(sel); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }); } });
  },
  flash(id) {
    requestAnimationFrame(() => {
      const el = $(`[data-source-id="${id}"]`) || $(`[data-folder-id="${id}"] > .folder__head`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2000);
    });
  },
  issueList(id) { return issueIndex.get(id) || []; },
  jump(path) {
    const r = M.resolvePath(state.config, path);
    output.closePreview(false);
    if (!r) return;
    if (r.kind === 'source') { state.ui.tab = 'sources'; renderTabs(); renderPanel(); openSourceSheet(ctx, r.id, { focus: r.field }); }
    else if (r.kind === 'folder' || r.kind === 'folders') { state.ui.tab = 'sources'; renderTabs(); renderPanel(); if (r.id) openFolderSheet(ctx, r.id); }
    else if (r.kind === 'rule' || r.kind === 'rules') ctx.goto('rules', r.id ? `[data-rule-id="${r.id}"] [data-field="${['name', 'match', 'add_tags'].includes(r.field) ? r.field : 'match'}"]` : null);
    else if (r.kind === 'settings') ctx.goto('settings', `#set-${r.field || 'title'}`);
    else if (r.kind === 'credibility') ctx.goto('trust', `[data-cred="${r.field || 'trusted'}"] input`);
  },
  openStart: (mode, extra) => openStart(ctx, mode, extra),
  async addFolderPrompt() {
    const name = await promptSheet({ title: 'New folder', label: 'Folder name', confirmLabel: 'Create folder' });
    if (name) { let f; ctx.commit(() => { f = M.addFolder(state.config, { name }); }); ctx.flash(f._id); }
  },
  markSaved() { exportedYaml = yamlText; updateDirty(); },
};

function stepHistory(from, to) {
  if (!from.length) return;
  to.push(snap());
  state.config = JSON.parse(from.pop());
  lastTouchKey = null;
  refresh(); renderPanel();
}

// ------------------------------------------------------------ panels + tabs

const TABS = [
  { id: 'sources', label: 'Sources', icon: 'rss', count: () => M.allSources(state.config).length },
  { id: 'rules', label: 'Rules', icon: 'funnel', count: () => state.config.rules.length },
  { id: 'trust', label: 'Trust', icon: 'shield', count: () => ['trusted', 'untrusted', 'satire'].reduce((n, k) => n + (state.config.credibility[k] || []).length, 0) },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];

function renderTabs() {
  tabsEl.replaceChildren(...TABS.map((t) => {
    const sel = state.ui.tab === t.id;
    const c = t.count?.();
    const issues = tabIssues[t.id];
    return h('button', { class: 'tab', type: 'button', role: 'tab', id: `tab-${t.id}`, 'aria-selected': String(sel), 'aria-controls': `panel-${t.id}`, tabindex: sel ? '0' : '-1', onclick: () => { state.ui.tab = t.id; renderTabs(); renderPanel(); } },
      icon(t.icon, 'icon--sm'), h('span', null, t.label), c !== undefined ? h('span', { class: 'tab__count num' }, String(c)) : null,
      issues ? h('span', { class: 'dot dot--bad', role: 'img', 'aria-label': 'has problems' }) : null);
  }));
}
tabsEl.addEventListener('keydown', (e) => {
  const i = TABS.findIndex((t) => t.id === state.ui.tab);
  const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'Home' ? -i : e.key === 'End' ? TABS.length - 1 - i : 0;
  if (!d) return;
  e.preventDefault();
  state.ui.tab = TABS[(i + d + TABS.length) % TABS.length].id;
  renderTabs(); renderPanel(); $(`#tab-${state.ui.tab}`).focus();
});

function renderPanel() {
  const id = state.ui.tab;
  let el = panelsEl.firstElementChild;
  if (!el || el.id !== `panel-${id}`) {
    el = h('section', { class: 'panel', id: `panel-${id}`, role: 'tabpanel', 'aria-labelledby': `tab-${id}`, tabindex: '-1' });
    panelsEl.replaceChildren(el);
  }
  if (id === 'sources') renderSourcesPanel(el, ctx);
  else if (id === 'rules') renderRulesPanel(el, ctx);
  else if (id === 'trust') renderTrustPanel(el, ctx);
  else renderSettingsPanel(el, ctx);
}

// ------------------------------------------------------------ refresh pipeline

let yamlText = ''; let exportedYaml = ''; let baselineYamlText = '';
let issueIndex = new Map();
const tabIssues = {};
let refreshTimer = 0;
const output = createOutput(ctx, { asideEl: $('#output'), barEl: $('#actionbar') });

function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 90); }

function refresh() {
  clearTimeout(refreshTimer);
  const clean = M.cleanConfig(state.config);
  yamlText = M.toYaml(state.config);
  let res;
  try { res = (validateConfig || fallbackValidate)(clean); } catch (e) { res = { errors: [{ path: '', message: `Validator failed: ${e.message}` }], warnings: [] }; }
  ctx.validation = { errors: res.errors || [], warnings: res.warnings || [] };
  issueIndex = new Map(); ctx.issues = new Map();
  for (const k of Object.keys(tabIssues)) delete tabIssues[k];
  for (const [level, list] of [['error', ctx.validation.errors], ['warning', ctx.validation.warnings]]) {
    for (const it of list) {
      const r = M.resolvePath(state.config, it.path);
      if (!r) continue;
      if (level === 'error') tabIssues[r.kind === 'rule' || r.kind === 'rules' ? 'rules' : r.kind === 'settings' ? 'settings' : r.kind === 'credibility' ? 'trust' : 'sources'] = true;
      if (!r.id) continue;
      if (!issueIndex.has(r.id)) issueIndex.set(r.id, []);
      issueIndex.get(r.id).push({ level, message: it.message, path: it.path });
    }
  }
  for (const [id, list] of issueIndex) ctx.issues.set(id, { count: list.length, errors: list.filter((x) => x.level === 'error').length, messages: list.map((x) => x.message) });
  ctx.diff = M.diffConfigs(state.baseline, state.config);
  output.update({ yaml: yamlText, baselineYaml: baselineYamlText });
  renderTabs();
  $('#undo').disabled = !undoStack.length; $('#redo').disabled = !redoStack.length;
  updateDirty();
  saveDraft();
  subscribers.forEach((fn) => fn());
}

let dirty = false;
function updateDirty() { dirty = ctx.diff.count > 0 && yamlText !== exportedYaml; document.title = `${dirty ? '* ' : ''}Builder - SignalNews`; }
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

let draftLocked = true;
const saveDraft = debounce(() => {
  if (draftLocked) return;
  try {
    if (ctx.diff.count > 0) localStorage.setItem(DRAFT_KEY, JSON.stringify({ t: Date.now(), yaml: yamlText }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* storage unavailable */ }
}, 600);

// ------------------------------------------------------------ boot

$('#undo').addEventListener('click', () => ctx.undo());
$('#redo').addEventListener('click', () => ctx.redo());
$('#start-btn').addEventListener('click', () => openStart(ctx));
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z' && !typing && !document.querySelector('dialog[open]')) { e.preventDefault(); if (e.shiftKey) ctx.redo(); else ctx.undo(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); ctx.redo(); }
  else if (e.key === '/' && !typing && !document.querySelector('dialog[open]') && state.ui.tab === 'sources') { e.preventDefault(); ctx.addBox?.focus(); }
});

// Drag and drop a file anywhere.
let dragDepth = 0;
const dz = $('#dropzone');
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; dz.hidden = false; } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; dz.hidden = true; } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; dz.hidden = true;
  const f = e.dataTransfer.files[0]; if (!f) return;
  try {
    const text = await readFile(f);
    if (ctx.startSheet && /<opml|<outline/i.test(text)) ctx.startSheet.summary(text, f.name); else if (ctx.startSheet && looksLikeTakeout(text)) ctx.startSheet.youtube(text, f.name); else { ctx.startSheet?.close(); importText(ctx, text, f.name); }
  } catch { toast('Could not read that file.', { tone: 'bad' }); }
});

const bannerSlot = $('#banner-slot');
function banner({ tone = 'info', title, text, actions = [] }) {
  const el = h('div', { class: `banner banner--${tone}`, role: 'region', 'aria-label': title },
    icon(tone === 'warn' ? 'alert' : 'info'),
    h('div', { class: 'banner__text' }, h('strong', null, title), text ? h('span', null, ` ${text}`) : null),
    h('div', { class: 'banner__actions' }, ...actions.map((a) => h('button', { class: `btn ${a.primary ? 'btn--primary' : ''}`, type: 'button', onclick: () => { el.remove(); a.run?.(); } }, a.label))));
  bannerSlot.append(el);
  return el;
}

async function fetchText(url, ms = 4000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); if (!r.ok) throw new Error(String(r.status)); return await r.text(); } finally { clearTimeout(t); }
}

async function boot() {
  mountThemeToggle();
  renderTabs(); renderPanel(); refresh();
  // container mode?
  let container = false;
  try { if (/github\.io$/.test(location.hostname)) throw new Error('static host'); const j = JSON.parse(await fetchText('api/health', 1500)); container = j?.mode === 'container' && j.ok !== false; } catch { container = false; }
  output.setContainer(container); ctx.container = container;
  loadCollection().then((idx) => { if (idx) { ctx.collection = { index: idx }; renderPanel(); } });

  let text = null; let from = '';
  if (container) { try { text = await fetchText('api/config'); from = 'from this server'; } catch { /* fall back to the static copy */ } }
  if (text === null) { try { text = await fetchText('feeds.yaml'); from = 'from this site'; } catch { text = null; } }

  let loaded = false;
  if (text !== null) {
    const r = M.fromYaml(text);
    if (r.config) {
      state.baseline = r.config; baselineYamlText = M.toYaml(r.config); ctx.baselineYaml = text; ctx.loadedFrom = from;
      state.config = JSON.parse(JSON.stringify(r.config));
      exportedYaml = M.toYaml(state.config); loaded = true;
      undoStack.length = 0; redoStack.length = 0;
      const n = M.allSources(r.config).length;
      toast(`Loaded feeds.yaml ${from}: ${plural(n, 'source')} in ${plural(M.flatFolders(r.config).length, 'folder')}.`, { timeout: 4000 });
    } else {
      banner({ tone: 'warn', title: 'feeds.yaml has a YAML error.', text: `${r.error.line ? `Line ${r.error.line}: ` : ''}${r.error.message}. Starting blank; you can paste it to see the problem.`, actions: [{ label: 'Paste YAML', run: () => openStart(ctx, 'paste', { text }) }] });
    }
  } else {
    banner({ title: 'No feeds.yaml found next to this page.', text: 'Start blank, paste YAML or import OPML from Feedly or Inoreader.', actions: [{ label: 'Choose how to start', primary: true, run: () => openStart(ctx) }] });
  }
  if (!loaded) { state.baseline = M.emptyConfig(); baselineYamlText = M.toYaml(state.baseline); state.config = M.emptyConfig(); exportedYaml = yamlText; }
  baselineYamlText = M.toYaml(state.baseline);
  refresh(); renderPanel();

  // draft from a previous visit
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (d?.yaml && d.yaml !== yamlText) {
      const r = M.fromYaml(d.yaml);
      if (r.config) {
        banner({ tone: 'info', title: 'Restore your draft?', text: `You have unsaved edits from ${timeAgo(d.t)}.`, actions: [
          { label: 'Restore draft', primary: true, run: () => { draftLocked = false; ctx.commit(() => { state.config = r.config; }); toast('Draft restored.', { action: { label: 'Undo', run: () => ctx.undo() } }); } },
          { label: 'Discard', run: () => { draftLocked = false; try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } } }] });
        return;
      }
    }
  } catch { /* ignore */ }
  draftLocked = false;
}

boot();
window.__builder = { state, ctx };
