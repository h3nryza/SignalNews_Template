// Sources tab: "add anything" box with detection, search + bulk select, folder tree,
// source edit sheet, folder sheet, drag and drop (fine pointers).

import { h, icon, TYPE_ICON, uid, debounce, toast, openMenu, sheet, confirmSheet, promptSheet, chipInput, plural, field } from './builder-dom.js';
import { detectSource, feedUrlFor } from './lib/source-detect.js';
import * as M from './lib/yaml-model.js';
import { sourceForm, folderSelect, chooseFolder, typeBadge, typeLabel, displayType, feedLineFor } from './builder-source-form.js';
import { assessCard, assessFor, probeControl, swapSource, matchCollection, okLine, isProblem, ago } from './builder-assess.js';
import { assessCollected } from './lib/reachability.js';

const hostOf = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, ''); } catch { return ''; } };

function nameFor(src) {
  if (src.name) return src.name;
  const key = src.channel || src.playlist || src.search || src.show || src.subreddit || src.repo || src.handle || src.query;
  if (key) return String(key).replace(/^@/, '');
  return hostOf(src.url) || 'New source';
}

function suggestFolder(type, folders) {
  const rx = { youtube: /video|youtube|watch/i, podcast: /podcast|audio|listen/i, spotify: /podcast|audio|listen/i, github: /dev|code|engineer|tech/i, reddit: /tech|communit|social/i, hackernews: /tech/i, 'google-news': /news/i, mastodon: /social/i, bluesky: /social/i }[type];
  return rx ? folders.find((f) => rx.test(f.name))?.id : undefined;
}

// ================================================================= add box

const YT_TOKEN = /^(@[\w.-]{3,}|UC[\w-]{22}|(https?:\/\/)?((www|m|music)\.)?youtube\.com\/\S+|(https?:\/\/)?youtu\.be\/\S+)$/i;
/** One entry per line; a single line of several YouTube @handles / channel links also splits (spaces or commas). */
export function splitInput(raw) {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1) {
    const toks = lines[0].split(/[\s,]+/).filter(Boolean);
    if (toks.length > 1 && toks.every((t) => YT_TOKEN.test(t))) return toks;
  }
  return lines;
}

function buildAddBox(ctx) {
  const st = { shownFor: null, draft: null, alts: [], altIndex: 0, bulk: null, folderId: null, newFolderName: '', assess: null, swappedFrom: null };
  const root = h('section', { class: 'addbox', 'aria-labelledby': 'add-title' });
  const input = h('textarea', {
    class: 'input addbox__input', id: 'add-input', rows: '1', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go',
    placeholder: 'Paste a link, @handle, r/subreddit, owner/repo or a search term', 'aria-label': 'Paste a link, @handle, r/subreddit, owner/repo or a search term', 'aria-describedby': 'add-hint',
  });
  const addBtn = h('button', { class: 'btn btn--primary addbox__go', type: 'button' }, icon('plus'), h('span', null, 'Add'));
  const card = h('div', { class: 'addcard', hidden: true, 'aria-live': 'polite' });
  const examples = h('p', { class: 'hint', id: 'add-hint' }, 'Try ', ...['https://www.theverge.com', '@veritasium', 'r/technology', 'anthropics/claude-code', 'climate policy'].flatMap((x, i, a) => [
    h('button', { class: 'linklike', type: 'button', onclick: () => { input.value = x; analyze(); input.focus(); } }, x), i < a.length - 1 ? ', ' : '.']));
  root.append(h('h2', { class: 'addbox__title', id: 'add-title' }, 'Add a subscription'), h('div', { class: 'addbox__row' }, input, addBtn), examples, card);

  const folders = () => M.flatFolders(ctx.state.config);
  const defaultFolder = (type) => {
    const fs = folders();
    return suggestFolder(type, fs) || (fs.some((f) => f.id === ctx.state.ui.lastFolderId) ? ctx.state.ui.lastFolderId : fs[0]?.id) || '__new';
  };

  function reset() {
    st.shownFor = null; st.draft = null; st.bulk = null; st.alts = []; st.altIndex = 0; st.assess = null; st.swappedFrom = null;
    card.hidden = true; card.replaceChildren();
    if (typeof grow === 'function') grow();
  }

  function makeDraft(p) {
    const { alternatives, ...rest } = p;
    const d = { ...rest };
    d.name = nameFor(d);
    return d;
  }

  function analyze() {
    const raw = input.value.trim();
    if (!raw) { reset(); return; }
    const lines = splitInput(raw);
    st.shownFor = raw;
    if (lines.length > 1) {
      st.bulk = lines.map((l) => detectSource(l)).filter(Boolean).map(makeDraft);
      st.draft = null;
      st.folderId = defaultFolder(st.bulk.length && st.bulk.every((d) => d.type === 'youtube') ? 'youtube' : 'rss');
      renderBulk();
      return;
    }
    const p = detectSource(raw);
    st.bulk = null;
    st.draft = makeDraft(p);
    st.alts = [p, ...(p.alternatives || []).map((a) => ({ ...a }))];
    st.altIndex = 0; st.swappedFrom = null;
    st.folderId = defaultFolder(st.draft.type);
    renderCard();
  }

  function folderControls(idp) {
    const fs = folders();
    const sel = folderSelect(ctx, { value: st.folderId, allowNew: true, id: `${idp}-folder`, onChange: (v) => { st.folderId = v; newWrap.hidden = v !== '__new'; if (v !== '__new') ctx.state.ui.lastFolderId = v; updateBtn(); } });
    if (!fs.length) sel.fill('__new');
    if (!fs.length) st.folderId = '__new';
    sel.fill(st.folderId);
    const newInp = h('input', { class: 'input', id: `${idp}-newfolder`, type: 'text', value: st.newFolderName || (fs.length ? '' : 'Inbox'), placeholder: 'Folder name', autocomplete: 'off' });
    st.newFolderName = newInp.value;
    newInp.addEventListener('input', () => { st.newFolderName = newInp.value; updateBtn(); });
    const newWrap = h('div', { class: 'field', hidden: st.folderId !== '__new' }, h('label', { class: 'label', for: `${idp}-newfolder` }, 'New folder name'), newInp);
    return { wrap: h('div', null, field('Folder', sel.el, { id: `${idp}-folder`, hint: 'Folders group sources in your reader and can share tags.' }), newWrap), sel, newInp };
  }

  let primary;
  function updateBtn() {
    if (!primary) return;
    const n = st.bulk ? st.bulk.length : 1;
    const target = st.folderId === '__new' ? (st.newFolderName.trim() || 'a new folder') : (M.findFolder(ctx.state.config, st.folderId)?.folder.name ?? 'folder');
    const risky = !st.bulk && st.assess && (st.assess.level === 'blocked' || st.assess.level === 'unsupported');
    primary.replaceChildren(icon('plus'), h('span', null, st.bulk ? `Add ${plural(n, 'source')} to ${target}` : `${risky ? 'Add anyway to' : 'Add to'} ${target}`));
    primary.className = `btn ${risky ? '' : 'btn--primary'}`.trim();
    primary.disabled = st.folderId === '__new' && !st.newFolderName.trim();
  }

  function renderCard() {
    const d = st.draft;
    card.hidden = false;
    const feed = h('div', { class: 'addcard__detect' });
    const refreshHead = () => {
      const t = d.type || 'auto';
      const f = feedLineFor(d);
      feed.replaceChildren(
        h('span', { class: 'addcard__icon', 'data-type': t }, icon(TYPE_ICON[t] || 'rss')),
        h('div', { class: 'addcard__meta' },
          h('p', { class: 'addcard__type' }, typeLabel(t), h('span', { class: 'badge badge--ok' }, icon('check', 'icon--sm'), 'Detected')),
          f.url ? h('p', { class: 'addcard__feed' }, h('code', null, f.url)) : h('p', { class: 'addcard__feed addcard__feed--wait' }, icon('info', 'icon--sm'), f.text)));
    };
    const assessSlot = h('div', { class: 'assess-slot' });
    const swap = (alt) => { st.swappedFrom = { ...d }; st.draft = makeDraft({ ...alt.source }); st.alts = [alt.source]; st.altIndex = 0; st.folderId = defaultFolder(st.draft.type); renderCard(); };
    const refreshAssess = () => {
      st.assess = assessFor(ctx, st.draft);
      const back = st.swappedFrom ? h('p', { class: 'hint assess__swapped' }, icon('check', 'icon--sm'), h('span', null, `Swapped from ${st.swappedFrom.name || 'your link'}. `, h('button', { class: 'linklike', type: 'button', onclick: () => { const o = st.swappedFrom; st.swappedFrom = null; st.draft = makeDraft(o); st.alts = [o]; st.altIndex = 0; renderCard(); } }, 'Use the original instead'))) : null;
      assessSlot.replaceChildren(...[assessCard(st.assess, { onSuggest: swap }), back].filter(Boolean));
      updateBtn();
    };
    refreshHead(); refreshAssess();
    const fc = folderControls('add');
    const form = sourceForm(d, {
      idPrefix: 'add', compact: true, slot: fc.wrap, tags: () => ctx.tags(), defaults: ctx.state.config.settings,
      inherited: () => (st.folderId && st.folderId !== '__new' ? folderTags(ctx.state.config, st.folderId) : []),
      onChange: () => { refreshHead(); refreshAssess(); }, onType: () => { refreshHead(); refreshAssess(); },
    });
    fc.sel.el.addEventListener('change', () => form.updateInherited());
    primary = h('button', { class: 'btn btn--primary', type: 'button', onclick: add }, icon('plus'), h('span', null, 'Add'));
    const alts = st.alts.length > 1 ? h('div', { class: 'addcard__alts', role: 'group', 'aria-label': 'Other ways to read this' },
      h('span', { class: 'hint' }, 'Could also be:'),
      ...st.alts.map((a, i) => h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(i === st.altIndex),
        onclick: () => { st.altIndex = i; st.draft = makeDraft(a); renderCard(); },
      }, icon(TYPE_ICON[a.type] || 'rss', 'icon--sm'), typeLabel(a.type)))) : null;
    const probe = ctx.container ? probeControl(() => finalize(st.draft)) : null;
    card.replaceChildren(...[feed, assessSlot, alts, h('div', { class: 'addcard__form' }, form.el), probe?.out,
      h('div', { class: 'addcard__actions' }, h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { input.value = ''; reset(); input.focus(); } }, 'Clear'), probe?.el, primary)].filter(Boolean));
    updateBtn();
  }

  function renderBulk() {
    card.hidden = false;
    const fc = folderControls('bulk');
    const assess = st.bulk.map((d) => assessFor(ctx, d));
    const flagged = assess.filter((a) => a.level !== 'ok').length;
    const bulkNote = flagged ? h('p', { class: 'hint assess__bulk' }, icon('alert', 'icon--sm'), `${plural(flagged, 'link')} may not work on GitHub (marked below). You can still add them.`) : null;
    primary = h('button', { class: 'btn btn--primary', type: 'button', onclick: add }, 'Add');
    card.replaceChildren(
      h('p', { class: 'addcard__type' }, `Found ${plural(st.bulk.length, 'link')}`),
      bulkNote,
      h('ul', { class: 'bulklist' }, ...st.bulk.map((d, i) => { const a = assess[i]; return h('li', null, typeBadge(d.type || 'auto', { compact: true }), h('span', { class: 'bulklist__name' }, d.name), a.level === 'ok' ? null : h('span', { class: `badge badge--${a.level === 'warn' ? 'warn' : 'bad'}`, title: a.message }, icon(a.level === 'unsupported' ? 'ban' : 'alert', 'icon--sm'), a.level === 'warn' ? 'Limits' : a.level === 'unsupported' ? 'Not supported' : 'Likely blocked')); })),
      fc.wrap,
      h('div', { class: 'addcard__actions' }, h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { input.value = ''; reset(); input.focus(); } }, 'Clear'), primary));
    updateBtn();
  }

  function finalize(d) {
    const s = { ...d };
    if (s.type === 'rss' || s.type === 'auto') delete s.type;
    if (s.type === 'website' && !s.selectors) delete s.type;
    return s;
  }

  function add() {
    if (!st.draft && !st.bulk) { analyze(); return; }
    let newIds = [];
    let folderName = '';
    ctx.commit(() => {
      const cfg = ctx.state.config;
      let fid = st.folderId;
      if (fid === '__new' || !M.findFolder(cfg, fid)) fid = M.addFolder(cfg, { name: st.newFolderName.trim() || 'Inbox' })._id;
      ctx.state.ui.lastFolderId = fid;
      ctx.state.ui.collapsed.delete(fid);
      folderName = M.findFolder(cfg, fid).folder.name;
      for (const d of st.bulk || [st.draft]) newIds.push(M.addSource(cfg, fid, finalize(d))._id);
    }, { render: false });
    const count = newIds.length;
    input.value = ''; reset();
    ctx.state.ui.filter = '';
    ctx.rerender();
    ctx.flash(newIds[newIds.length - 1]);
    toast(count === 1 ? `Added to ${folderName}` : `Added ${count} sources to ${folderName}`, { action: { label: 'Undo', run: () => ctx.undo() } });
    input.focus({ preventScroll: true });
  }

  function grow() { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight + 2, 168)}px`; }
  input.addEventListener('input', grow);
  input.addEventListener('input', debounce(analyze, 220));
  input.addEventListener('paste', () => setTimeout(() => { grow(); analyze(); }, 0));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const raw = input.value.trim();
      if (!raw) return;
      if (st.shownFor === raw && (st.draft || st.bulk) && !(primary?.disabled)) add(); else analyze();
    } else if (e.key === 'Escape' && input.value) { input.value = ''; reset(); }
  });
  addBtn.addEventListener('click', () => {
    const raw = input.value.trim();
    if (!raw) { input.focus(); toast('Paste a link, @handle, r/subreddit or owner/repo first.'); return; }
    if (st.shownFor === raw && (st.draft || st.bulk) && !(primary?.disabled)) add(); else { analyze(); card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
  return {
    el: root,
    refresh() { if (st.draft || st.bulk) { const keep = st.folderId; st.folderId = M.findFolder(ctx.state.config, keep)?.folder ? keep : defaultFolder(st.draft?.type); } },
    setFolder(id) { ctx.state.ui.lastFolderId = id; if (st.draft || st.bulk) { st.folderId = id; st.draft ? renderCard() : renderBulk(); } },
    focus() { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
    setInput(v) { input.value = v; analyze(); },
  };
}

export function folderTags(cfg, folderId) {
  const out = [];
  const walk = (list, trail) => {
    for (const f of list) {
      const t = [...trail, ...(f.tags || [])];
      if (f._id === folderId) { out.push(...t); return true; }
      if (walk(f.folders || [], t)) return true;
    }
    return false;
  };
  walk(cfg.folders, []);
  return [...new Set(out)];
}

// ================================================================= tree

const PROBLEMS = '\u0001';   // sentinel query: "only sources that failed last time"
let problemIds = new Set();
function matchSource(s, q) {
  if (q?.includes(PROBLEMS) && !problemIds.has(s._id)) return false;
  q = (q || '').replace(PROBLEMS, '').trim();
  if (!q) return true;
  const hay = [s.name, s.url, s.channel, s.playlist, s.search, s.subreddit, s.repo, s.handle, s.query, s.type, ...(s.tags || [])].filter(Boolean).join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function sourceSub(s) {
  const f = feedLineFor(s);
  const key = s.channel || s.playlist || s.search || s.show || (s.subreddit && `r/${s.subreddit}`) || s.repo || s.handle || s.query;
  if (key) return `${typeLabel(displayType(s))}: ${key}`;
  if (s.url) return s.url.replace(/^https?:\/\/(www\.)?/, '');
  return f.url || typeLabel(displayType(s));
}

export function renderSourcesPanel(root, ctx) {
  const ui = ctx.state.ui;
  if (!ctx.addBox) ctx.addBox = buildAddBox(ctx);
  ctx.addBox.refresh();
  root.replaceChildren();
  root.append(ctx.addBox.el);

  const cfg = ctx.state.config;
  const all = M.allSources(cfg);
  const typed = () => ui.filter.trim();
  const queryNow = () => typed() + (ui.onlyProblems ? PROBLEMS : '');
  const q = queryNow();
  const matches = ctx.collection ? matchCollection(cfg, ctx.collection.index) : new Map();
  problemIds = new Set([...matches].filter(([, e]) => isProblem(e)).map(([id]) => id));
  if (!problemIds.size) ui.onlyProblems = false;

  // toolbar
  const search = h('input', { class: 'input toolbar__search', type: 'search', id: 'filter', placeholder: 'Filter sources', value: ui.filter, 'aria-label': 'Filter sources', autocomplete: 'off' });
  const run = debounce(() => { ui.filter = search.value; renderTree(); }, 120);
  search.addEventListener('input', run);
  const selectBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(ui.selectMode), onclick: () => { ui.selectMode = !ui.selectMode; ui.selected.clear(); ctx.rerender(); } }, icon('check'), h('span', null, ui.selectMode ? 'Done' : 'Select'));
  const newFolder = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const name = await promptSheet({ title: 'New folder', label: 'Folder name', confirmLabel: 'Create folder' });
    if (name) { let f; ctx.commit(() => { f = M.addFolder(ctx.state.config, { name }); }); ctx.flash(f._id, 'folder'); }
  } }, icon('folder-plus'), h('span', null, 'New folder'));
  const collapseAll = h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => {
    const walk = (l) => l.forEach((f) => { ui.collapsed.add(f._id); walk(f.folders); });
    const anyOpen = cfg.folders.some((f) => !ui.collapsed.has(f._id));
    if (anyOpen) walk(cfg.folders); else ui.collapsed.clear();
    renderTree();
  } }, icon('list'));
  collapseAll.setAttribute('aria-label', 'Collapse or expand all folders'); collapseAll.title = 'Collapse or expand all folders';
  const head = h('div', { class: 'toolbar' },
    h('div', { class: 'toolbar__title' }, h('h2', null, 'Your subscriptions'), h('span', { class: 'badge num' }, plural(all.length, 'source'))),
    h('div', { class: 'toolbar__row' }, h('div', { class: 'toolbar__searchwrap' }, icon('search', 'icon--sm'), search), h('div', { class: 'toolbar__btns' }, selectBtn, newFolder, collapseAll)));
  root.append(head);
  if (problemIds.size) {
    const bad = [...matches.values()].filter((e) => e.status === 'error').length;
    const skipped = problemIds.size - bad;
    const head1 = bad ? `${plural(bad, 'source')} failed in the last collection` : `${plural(skipped, 'source')} skipped in the last collection`;
    root.append(h('div', { class: 'collectnote', role: 'status' }, icon('alert'),
      h('p', null, h('strong', null, head1), bad && skipped ? ` and ${skipped} skipped` : '', ' (', ago(ctx.collection.index.generatedAt), '). Review them, swap blocked sites for Google News, or leave them as they are.'),
      h('button', { class: 'btn', type: 'button', 'aria-pressed': String(Boolean(ui.onlyProblems)), onclick: () => { ui.onlyProblems = !ui.onlyProblems; ctx.rerender(); } }, ui.onlyProblems ? 'Show all' : 'Review')));
  }
  const bulk = h('div', { class: 'bulkbar', hidden: true, role: 'region', 'aria-label': 'Bulk actions' });
  const treeEl = h('div', { class: 'tree', id: 'tree' });
  root.append(bulk, treeEl);

  function renderBulkBar() {
    const n = ui.selected.size;
    bulk.hidden = !ui.selectMode;
    if (!ui.selectMode) return;
    const ids = [...ui.selected];
    const dis = n === 0;
    bulk.replaceChildren(
      h('strong', { class: 'num' }, n ? `${n} selected` : 'Select sources'),
      h('div', { class: 'bulkbar__btns' },
        h('button', { class: 'btn', type: 'button', onclick: () => { M.allSources(cfg).forEach((x) => { if (matchSource(x.source, queryNow())) ui.selected.add(x.source._id); }); ctx.rerender(); } }, 'All shown'),
        h('button', { class: 'btn', type: 'button', disabled: dis, onclick: async () => {
          const dest = await chooseFolder(ctx, { title: `Move ${plural(n, 'source')} to...` });
          if (dest && dest !== '__top') { ctx.commit(() => ids.forEach((id) => M.moveSourceTo(ctx.state.config, id, dest))); toast(`Moved ${plural(n, 'source')}`, { action: { label: 'Undo', run: () => ctx.undo() } }); }
        } }, icon('folder'), h('span', null, 'Move')),
        h('button', { class: 'btn', type: 'button', disabled: dis, onclick: () => bulkTagSheet(ctx, ids) }, icon('tag'), h('span', null, 'Tag')),
        h('button', { class: 'btn btn--danger', type: 'button', disabled: dis, onclick: () => {
          const removed = ids.length;
          ctx.commit(() => ids.forEach((id) => M.removeSource(ctx.state.config, id)));
          ui.selected.clear(); ctx.rerender();
          toast(`Removed ${plural(removed, 'source')}`, { action: { label: 'Undo', run: () => ctx.undo() } });
        } }, icon('trash'), h('span', null, 'Delete'))));
  }

  function renderTree() {
    const query = queryNow();
    const shownQuery = typed();
    treeEl.replaceChildren();
    renderBulkBar();
    const shown = (f) => !query || f.name.toLowerCase().includes(query.replace(PROBLEMS, '').toLowerCase()) && !query.includes(PROBLEMS) || f.sources.some((s) => matchSource(s, query)) || (f.folders || []).some(shown);
    const list = cfg.folders.filter(shown);
    if (!cfg.folders.length) {
      treeEl.append(h('div', { class: 'empty' },
        icon('folder-plus', 'empty__icon'),
        h('h3', null, 'Nothing here yet'),
        h('p', null, 'Paste a link above and press Enter. Or bring everything over from Feedly or Inoreader with an OPML file.'),
        h('div', { class: 'empty__actions' }, h('button', { class: 'btn btn--primary', type: 'button', onclick: () => ctx.openStart('opml') }, icon('upload'), 'Import OPML'),
          h('button', { class: 'btn', type: 'button', onclick: () => ctx.addFolderPrompt() }, icon('folder-plus'), 'Create a folder first'))));
      return;
    }
    if (!list.length) {
      treeEl.append(h('div', { class: 'empty empty--small' }, h('p', null, shownQuery ? `Nothing matches "${shownQuery}".` : 'Nothing to review.'), h('button', { class: 'btn', type: 'button', onclick: () => { ui.filter = ''; ui.onlyProblems = false; search.value = ''; ctx.rerender(); } }, 'Clear filter')));
      return;
    }
    const frag = document.createDocumentFragment();
    list.forEach((f, i) => frag.append(folderNode(f, 0, query, [], cfg.folders, i)));
    treeEl.append(frag);
  }

  function folderNode(folder, depth, query, inheritedTags, siblings, index) {
    const own = folder.tags || [];
    const collapsed = ui.collapsed.has(folder._id) && !query;
    const folderMatches = !query || (folder.name.toLowerCase().includes(query.toLowerCase()) && !query.includes(PROBLEMS));
    const sources = folder.sources.filter((s) => folderMatches || matchSource(s, query));
    const total = M.countSources(folder);
    const body = h('div', { class: 'folder__body', id: `fb-${folder._id}`, hidden: collapsed });
    const headId = `fh-${folder._id}`;
    const toggle = h('button', { class: 'folder__toggle', type: 'button', 'aria-expanded': String(!collapsed), 'aria-controls': body.id, id: headId, onclick: () => { if (ui.collapsed.has(folder._id)) ui.collapsed.delete(folder._id); else ui.collapsed.add(folder._id); renderTree(); document.getElementById(headId)?.focus(); } },
      icon('chevron', 'folder__chev'), icon('folder', 'folder__icon'), h('span', { class: 'folder__name' }, folder.name),
      h('span', { class: 'badge num', 'aria-label': plural(total, 'source') }, String(total)));
    const issues = ctx.issues.get(folder._id);
    const tagsEl = own.length ? h('span', { class: 'folder__tags', title: 'These tags are added to every source in this folder and its subfolders.' }, icon('tag', 'icon--sm'), ...own.map((t) => h('span', { class: 'tagchip tagchip--static' }, t))) : null;
    const selAll = ui.selectMode ? (() => {
      const ids = M.allSources({ folders: [folder] }).map((x) => x.source._id);
      const n = ids.filter((id) => ui.selected.has(id)).length;
      const cb = h('input', { type: 'checkbox', class: 'check', 'aria-label': `Select all in ${folder.name}`, checked: n > 0 && n === ids.length });
      cb.indeterminate = n > 0 && n < ids.length;
      cb.addEventListener('change', () => { ids.forEach((id) => (cb.checked ? ui.selected.add(id) : ui.selected.delete(id))); renderTree(); });
      return h('label', { class: 'folder__check' }, cb);
    })() : null;
    const moreBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Folder actions for ${folder.name}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('more'));
    moreBtn.addEventListener('click', () => openMenu(moreBtn, [
      { label: 'Rename and tags...', icon: 'edit', run: () => openFolderSheet(ctx, folder._id) },
      { label: 'Add subfolder...', icon: 'folder-plus', run: async () => { const name = await promptSheet({ title: `New folder in ${folder.name}`, label: 'Folder name', confirmLabel: 'Create folder' }); if (name) { let f; ctx.commit(() => { f = M.addFolder(ctx.state.config, { name, parentId: folder._id }); ui.collapsed.delete(folder._id); }); ctx.flash(f._id, 'folder'); } } },
      { divider: true },
      { label: 'Move up', icon: 'up', disabled: index === 0 || !!query, run: () => ctx.commit(() => M.moveFolder(ctx.state.config, folder._id, -1), { focus: `#${headId}` }) },
      { label: 'Move down', icon: 'down', disabled: index >= siblings.length - 1 || !!query, run: () => ctx.commit(() => M.moveFolder(ctx.state.config, folder._id, 1), { focus: `#${headId}` }) },
      { label: 'Move into another folder...', icon: 'folder', run: async () => { const d = await chooseFolder(ctx, { title: `Move ${folder.name} into...`, exclude: folder._id, allowTop: true }); if (d) ctx.commit(() => M.reparentFolder(ctx.state.config, folder._id, d === '__top' ? null : d)); } },
      { divider: true },
      { label: 'Delete folder', icon: 'trash', danger: true, run: () => deleteFolder(ctx, folder) },
    ], { label: `${folder.name} actions` }));
    const addHere = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Add a source to ${folder.name}`, title: 'Add a source here', onclick: () => ctx.addBox.setFolder(folder._id) || ctx.addBox.focus() }, icon('plus'));
    const headEl = h('div', { class: 'folder__head', dataset: { dropFolder: folder._id } }, selAll, toggle, tagsEl, issues ? h('span', { class: 'badge badge--warn', title: issues.messages.join('\n') }, icon('alert', 'icon--sm'), String(issues.count)) : null, addHere, moreBtn);
    const inh = [...inheritedTags, ...own];
    sources.forEach((s, i) => body.append(sourceRow(s, folder, i, folder.sources, inh, query)));
    const subs = (folder.folders || []).filter((f) => !query || f.name.toLowerCase().includes(query.replace(PROBLEMS, '').toLowerCase()) && !query.includes(PROBLEMS) || f.sources.some((s) => matchSource(s, query)) || (f.folders || []).length);
    subs.forEach((f, i) => body.append(folderNode(f, depth + 1, query, inh, folder.folders, i)));
    if (!sources.length && !subs.length && !query) body.append(h('p', { class: 'folder__empty' }, 'Empty folder. Use the + button to add a source here, or drag one in.'));
    return h('section', { class: `folder${depth ? ' folder--nested' : ''}`, dataset: { folderId: folder._id }, 'aria-labelledby': headId }, headEl, body);
  }

  function sourceRow(s, folder, i, list, inherited, query) {
    const type = displayType(s);
    const sel = ui.selected.has(s._id);
    const issues = ctx.issues.get(s._id);
    const entry = matches.get(s._id);
    const col = entry ? assessCollected(entry) : null;
    const good = entry && okLine(entry);
    const statusLine = !entry ? null : good
      ? h('span', { class: 'srow__status' }, icon('check', 'icon--sm'), good)
      : h('span', { class: `srow__status srow__status--${col.level === 'blocked' ? 'bad' : 'warn'}` }, icon('alert', 'icon--sm'), entry.status === 'skipped' ? 'Skipped last time' : 'Failed last time');
    const main = h('button', { class: 'srow__main', type: 'button', onclick: () => (ui.selectMode ? toggleSel() : openSourceSheet(ctx, s._id)), 'aria-label': ui.selectMode ? `${sel ? 'Deselect' : 'Select'} ${nameFor(s)}` : `Edit ${nameFor(s)}` },
      h('span', { class: 'srow__icon', dataset: { type } }, icon(TYPE_ICON[type] || 'rss')),
      h('span', { class: 'srow__text' },
        h('span', { class: 'srow__name' }, nameFor(s), s.enabled === false ? h('span', { class: 'badge' }, 'Paused') : null, issues ? h('span', { class: `badge ${issues.errors ? 'badge--bad' : 'badge--warn'}`, title: issues.messages.join('\n') }, icon('alert', 'icon--sm'), issues.errors ? 'Fix' : 'Check') : null),
        h('span', { class: 'srow__sub' }, sourceSub(s)),
        statusLine));
    function toggleSel() { if (ui.selected.has(s._id)) ui.selected.delete(s._id); else ui.selected.add(s._id); renderTree(); }
    const tags = [...(s.tags || []).map((t) => h('span', { class: 'tagchip tagchip--static' }, t)), ...inherited.filter((t) => !(s.tags || []).includes(t)).map((t) => h('span', { class: 'tagchip tagchip--inherited', title: 'Inherited from its folder' }, t))];
    const more = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `More actions for ${nameFor(s)}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('more'));
    const rowFocus = () => `[data-source-id="${s._id}"] .srow__main`;
    more.addEventListener('click', () => openMenu(more, [
      { label: 'Edit...', icon: 'edit', run: () => openSourceSheet(ctx, s._id) },
      { label: 'Move up', icon: 'up', disabled: i === 0 || !!query, run: () => ctx.commit(() => M.moveSource(ctx.state.config, s._id, -1), { focus: rowFocus() }) },
      { label: 'Move down', icon: 'down', disabled: i >= list.length - 1 || !!query, run: () => ctx.commit(() => M.moveSource(ctx.state.config, s._id, 1), { focus: rowFocus() }) },
      { label: 'Move to folder...', icon: 'folder', run: async () => { const d = await chooseFolder(ctx, { title: `Move ${nameFor(s)} to...`, current: folder._id }); if (d && d !== '__top') ctx.commit(() => M.moveSourceTo(ctx.state.config, s._id, d)); } },
      { label: 'Duplicate', icon: 'copy', run: () => ctx.commit(() => M.duplicateSource(ctx.state.config, s._id)) },
      { label: s.enabled === false ? 'Resume collecting' : 'Pause collecting', icon: 'close', run: () => ctx.commit(() => { if (s.enabled === false) delete s.enabled; else s.enabled = false; }) },
      { divider: true },
      { label: 'Delete', icon: 'trash', danger: true, run: () => deleteSource(ctx, s) },
    ], { label: `${nameFor(s)} actions` }));
    const fine = matchMedia('(pointer: fine)').matches;
    const inline = h('div', { class: 'srow__reorder' },
      h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': `Move ${nameFor(s)} up`, disabled: i === 0 || !!query, onclick: () => ctx.commit(() => M.moveSource(ctx.state.config, s._id, -1), { focus: `[data-source-id="${s._id}"] .srow__reorder button:first-child` }) }, icon('up', 'icon--sm')),
      h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': `Move ${nameFor(s)} down`, disabled: i >= list.length - 1 || !!query, onclick: () => ctx.commit(() => M.moveSource(ctx.state.config, s._id, 1), { focus: `[data-source-id="${s._id}"] .srow__reorder button:last-child` }) }, icon('down', 'icon--sm')));
    const row = h('div', { class: `srow${sel ? ' is-selected' : ''}`, dataset: { sourceId: s._id, folderId: folder._id }, draggable: fine && !ui.selectMode && !query ? 'true' : null },
      ui.selectMode ? h('label', { class: 'srow__check' }, h('input', { type: 'checkbox', class: 'check', checked: sel, 'aria-label': `Select ${nameFor(s)}`, onchange: toggleSel })) : (fine && !query ? h('span', { class: 'srow__grip', 'aria-hidden': 'true', title: 'Drag to reorder' }, icon('grip', 'icon--sm')) : null),
      main, tags.length ? h('div', { class: 'srow__tags' }, ...tags) : null, ui.selectMode ? null : inline, ui.selectMode ? null : more);
    if (!entry || good) return row;
    const sug = col.suggestion;
    const problem = h('div', { class: `srow__problem srow__problem--${col.level === 'blocked' ? 'bad' : 'warn'}`, role: 'group', 'aria-label': `${nameFor(s)}: ${col.title}` },
      h('p', { class: 'srow__problem-msg' }, h('strong', null, `${col.title}. `), String(col.message).replace(/\s*\(https?:[^)]*\)\s*$/, '')),
      sug ? h('button', { class: 'btn', type: 'button', onclick: () => {
        ctx.commit(() => swapSource(s, sug.source));
        toast(`${nameFor(s)} now follows Google News`, { action: { label: 'Undo', run: () => ctx.undo() } });
      } }, icon('news'), sug.label) : null);
    const frag = document.createDocumentFragment(); frag.append(row, problem);
    return frag;
  }

  // drag and drop (fine pointers)
  let dragId = null;
  const clearDrop = () => treeEl.querySelectorAll('.drop-before,.drop-after,.drop-into,.is-dragging').forEach((e) => e.classList.remove('drop-before', 'drop-after', 'drop-into', 'is-dragging'));
  treeEl.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('[data-source-id]');
    if (!row) return;
    dragId = row.dataset.sourceId;
    e.dataTransfer.setData('text/plain', dragId);
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('is-dragging');
  });
  treeEl.addEventListener('dragover', (e) => {
    if (!dragId) return;
    const row = e.target.closest('[data-source-id]');
    const folderEl = e.target.closest('[data-folder-id]');
    if (!row && !folderEl) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    clearDrop(); treeEl.querySelector(`[data-source-id="${dragId}"]`)?.classList.add('is-dragging');
    if (row && row.dataset.sourceId !== dragId) {
      const r = row.getBoundingClientRect();
      row.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
    } else if (folderEl) (e.target.closest('.folder__head') || folderEl.querySelector(':scope > .folder__head')).classList.add('drop-into');
  });
  treeEl.addEventListener('drop', (e) => {
    if (!dragId) return;
    const row = e.target.closest('[data-source-id]');
    const folderEl = e.target.closest('[data-folder-id]');
    e.preventDefault();
    const id = dragId; dragId = null;
    let dest; let index;
    if (row && row.dataset.sourceId !== id) {
      dest = row.dataset.folderId;
      const f = M.findFolder(ctx.state.config, dest)?.folder;
      const at = f.sources.findIndex((x) => x._id === row.dataset.sourceId);
      const r = row.getBoundingClientRect();
      index = at + (e.clientY < r.top + r.height / 2 ? 0 : 1);
    } else if (folderEl) dest = folderEl.dataset.folderId;
    clearDrop();
    if (dest) ctx.commit(() => M.moveSourceTo(ctx.state.config, id, dest, index), { focus: `[data-source-id="${id}"] .srow__main` });
  });
  treeEl.addEventListener('dragend', () => { dragId = null; clearDrop(); });

  renderTree();
}

// ================================================================= actions

function deleteSource(ctx, s) {
  const name = nameFor(s);
  ctx.commit(() => M.removeSource(ctx.state.config, s._id));
  toast(`Removed ${name}`, { action: { label: 'Undo', run: () => ctx.undo() } });
}

async function deleteFolder(ctx, folder) {
  const n = M.countSources(folder);
  if (n > 0) {
    const ok = await confirmSheet({ title: `Delete ${folder.name}?`, message: `This removes the folder and the ${plural(n, 'source')} inside it. You can undo right after.`, confirmLabel: 'Delete folder', danger: true });
    if (!ok) return;
  }
  ctx.commit(() => M.removeFolder(ctx.state.config, folder._id));
  toast(`Deleted folder ${folder.name}`, { action: { label: 'Undo', run: () => ctx.undo() } });
}

function bulkTagSheet(ctx, ids) {
  let tags = [];
  const chips = chipInput({ id: 'bulk-tags', value: [], suggestions: () => ctx.tags(), onChange: (l) => { tags = l; } });
  const s = sheet({
    title: `Tag ${plural(ids.length, 'source')}`,
    body: h('div', null, field('Tags to add', chips.el, { id: 'bulk-tags', hint: 'Added to each selected source; existing tags stay.' })),
    footer: [h('button', { class: 'btn', type: 'button', onclick: () => s.close() }, 'Cancel'),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => { chips.input.blur(); if (tags.length) { ctx.commit(() => M.bulkTag(ctx.state.config, ids, tags)); toast(`Tagged ${plural(ids.length, 'source')}`, { action: { label: 'Undo', run: () => ctx.undo() } }); } s.close(); } }, 'Add tags')],
  });
  chips.input.focus();
}

export function openFolderSheet(ctx, folderId) {
  const found = M.findFolder(ctx.state.config, folderId);
  if (!found) return;
  const f = found.folder;
  const nameInp = h('input', { class: 'input', id: 'fs-name', type: 'text', value: f.name, autocomplete: 'off' });
  nameInp.addEventListener('input', () => { ctx.touch(`fname-${folderId}`); f.name = nameInp.value; ctx.changed(); });
  const chips = chipInput({ id: 'fs-tags', value: f.tags || [], suggestions: () => ctx.tags(), onChange: (l) => { ctx.touch(`ftags-${folderId}`); f.tags = l; ctx.changed(); } });
  const s = sheet({
    title: 'Folder',
    body: h('div', null,
      field('Name', nameInp, { id: 'fs-name' }),
      field('Folder tags', chips.el, { id: 'fs-tags', hint: 'Inherited: every source in this folder and its subfolders gets these tags automatically, so you do not have to tag each one.' })),
    footer: [h('button', { class: 'btn btn--primary', type: 'button', onclick: () => s.close() }, 'Done')],
    onClose: () => { if (!f.name.trim()) f.name = 'Untitled folder'; ctx.rerender(); },
  });
  nameInp.focus(); nameInp.select();
}

export function openSourceSheet(ctx, id, { focus } = {}) {
  const found = M.findSource(ctx.state.config, id);
  if (!found) return;
  const src = found.source;
  const issuesEl = h('div', { class: 'issues', 'aria-live': 'polite' });
  const refreshIssues = () => {
    const list = ctx.issueList(id);
    issuesEl.replaceChildren(...list.map((i) => h('p', { class: `issue issue--${i.level}` }, icon('alert', 'icon--sm'), h('span', null, i.message))));
  };
  const unsub = ctx.subscribe(refreshIssues);
  const folderTagsNow = () => folderTags(ctx.state.config, M.findSource(ctx.state.config, id)?.folder._id);
  const form = sourceForm(src, {
    idPrefix: 'edit', tags: () => ctx.tags(), inherited: folderTagsNow, defaults: ctx.state.config.settings,
    before: (k) => ctx.touch(`src-${id}-${k}`), onChange: () => { ctx.changed(); titleEl.textContent = nameFor(src); },
  });
  const fsel = folderSelect(ctx, { value: found.folder._id, id: 'edit-folder', onChange: (v) => { ctx.commit(() => M.moveSourceTo(ctx.state.config, id, v), { render: false }); form.updateInherited(); } });
  const assessEl = h('div', { class: 'assess-slot' });
  const entry0 = ctx.collection ? matchCollection(ctx.state.config, ctx.collection.index).get(id) : null;
  const renderAssess = () => {
    const a = assessFor(ctx, src);
    const last = entry0 ? assessCollected(entry0) : null;
    const nodes = [];
    const swap = (alt) => { s.close(); ctx.commit(() => swapSource(src, alt.source)); toast(`${nameFor(src)} now follows Google News`, { action: { label: 'Undo', run: () => ctx.undo() } }); };
    if (a.level !== 'ok') nodes.push(assessCard(a, { onSuggest: swap }));
    if (last && last.level !== 'ok') nodes.push(assessCard({ ...last, title: `Last collection: ${last.title}`, level: last.level === 'blocked' ? 'blocked' : 'warn', suggestion: a.level !== 'ok' ? null : last.suggestion }, { onSuggest: swap }));
    else if (last) nodes.push(h('p', { class: 'hint assess__last' }, icon('check', 'icon--sm'), `Last collection: ${okLine(entry0)}.`));
    assessEl.replaceChildren(...nodes);
  };
  const body = h('div', null, issuesEl, assessEl, form.el, field('Folder', fsel.el, { id: 'edit-folder' }));
  const titleEl = h('span', null, nameFor(src));
  const s = sheet({
    title: 'Edit source', body, wide: true,
    footer: [
      h('button', { class: 'btn btn--danger btn--left', type: 'button', onclick: () => { s.close(); deleteSource(ctx, src); } }, icon('trash'), 'Delete'),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Move up', onclick: () => { ctx.commit(() => M.moveSource(ctx.state.config, id, -1), { render: false }); } }, icon('up')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Move down', onclick: () => { ctx.commit(() => M.moveSource(ctx.state.config, id, 1), { render: false }); } }, icon('down')),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => s.close() }, 'Done')],
    onClose: () => { unsub(); ctx.rerender(); },
  });
  refreshIssues(); renderAssess();
  if (focus) form.focusField(focus); else form.focusField('name');
}
