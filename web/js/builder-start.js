// "Start or import" sheet: reload the site's file, start blank, paste YAML, import OPML.

import { h, icon, sheet, toast, plural, uid } from './builder-dom.js';
import { parseOpml } from './lib/opml.js';
import * as M from './lib/yaml-model.js';
import { parseTakeoutSubscriptions, dedupeChannels } from './lib/youtube-takeout.js';
import { folderSelect } from './builder-source-form.js';

const looksLikeOpml = (t) => /<opml[\s>]|<outline[\s>]/i.test(t);
export const looksLikeTakeout = (t) => !looksLikeOpml(t) && /^\uFEFF?[^\n]*,[^\n]*,/.test(t) && parseTakeoutSubscriptions(t).channels.length > 0;

export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

function countFolders(list) { return list.reduce((n, f) => n + 1 + countFolders(f.folders || []), 0); }
function flatten(list, depth = 0, out = []) { for (const f of list) { out.push({ f, depth }); flatten(f.folders || [], depth + 1, out); } return out; }
const srcCount = (f) => f.sources.length + (f.folders || []).reduce((n, x) => n + srcCount(x), 0);

/** Open the sheet. mode: undefined (home) | 'paste' | 'opml'. extra: { text } to prefill. */
export function openStart(ctx, mode, extra = {}) {
  const body = h('div', { class: 'start' });
  const s = sheet({ title: 'Start or import', body, wide: true });

  const back = () => h('button', { class: 'btn btn--ghost', type: 'button', onclick: home }, icon('chevron', 'icon--flip'), 'Back');

  function option(ic, title, desc, run) {
    return h('button', { class: 'startopt', type: 'button', onclick: run }, h('span', { class: 'startopt__icon' }, icon(ic)), h('span', { class: 'startopt__text' }, h('strong', null, title), h('span', null, desc)));
  }

  function replaceWith(config, message) {
    ctx.commit(() => { ctx.state.config = config; ctx.state.ui.selected.clear(); ctx.state.ui.collapsed.clear(); ctx.state.ui.filter = ''; });
    ctx.state.ui.tab = 'sources'; ctx.rerender(); ctx.renderTabs();
    s.close();
    toast(message, { action: { label: 'Undo', run: () => ctx.undo() } });
  }

  function home() {
    body.replaceChildren(
      h('p', { class: 'sheet__lead' }, 'Pick where your subscriptions come from. Nothing is saved anywhere until you copy or download the YAML.'),
      h('div', { class: 'startopts' },
        ctx.loadedFrom ? option('rss', 'Reload the site file', `Discard changes and load feeds.yaml again (${ctx.loadedFrom}).`, () => { const r = M.fromYaml(ctx.baselineYaml); if (r.config) replaceWith(r.config, 'Reloaded feeds.yaml.'); }) : null,
        option('file', 'Start blank', 'An empty desk with sensible settings.', () => replaceWith(M.emptyConfig(), 'Started a blank desk.')),
        option('code', 'Paste YAML', 'Paste the contents of an existing feeds.yaml.', () => pasteView()),
        option('upload', 'Import OPML', 'Bring over subscriptions from Feedly, Inoreader, NetNewsWire and others.', () => opmlView()),
        option('play', 'Import YouTube subscriptions', 'Follow the channels you subscribe to, from a Google Takeout file.', () => youtubeView())));
  }

  function pasteView(text = '', error = '') {
    const id = uid('paste');
    const ta = h('textarea', { class: 'textarea textarea--mono', id, rows: 12, spellcheck: 'false', placeholder: 'settings:\n  title: My desk\nfolders:\n  - name: News\n    sources:\n      - name: BBC\n        url: https://feeds.bbci.co.uk/news/rss.xml' });
    ta.value = text;
    const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
    const load = h('button', { class: 'btn btn--primary', type: 'button', disabled: true }, 'Load YAML');
    const check = () => {
      if (!ta.value.trim()) { status.textContent = 'Paste YAML above.'; status.className = 'hint'; load.disabled = true; ta.removeAttribute('aria-invalid'); return null; }
      if (looksLikeOpml(ta.value)) { status.textContent = 'This looks like OPML, not YAML. Use Import OPML instead.'; status.className = 'field-error'; load.disabled = true; return null; }
      const r = M.fromYaml(ta.value);
      if (r.error) { status.textContent = `${r.error.line ? `Line ${r.error.line}: ` : ''}${r.error.message}`; status.className = 'field-error'; ta.setAttribute('aria-invalid', 'true'); load.disabled = true; return null; }
      ta.removeAttribute('aria-invalid');
      const n = M.allSources(r.config).length;
      status.textContent = `Looks good: ${plural(n, 'source')} in ${plural(countFolders(r.config.folders), 'folder')}.`; status.className = 'hint hint--ok'; load.disabled = false;
      return r.config;
    };
    ta.addEventListener('input', check);
    load.addEventListener('click', () => { const c = check(); if (c) replaceWith(c, `Loaded ${plural(M.allSources(c).length, 'source')} from pasted YAML.`); });
    body.replaceChildren(
      h('div', { class: 'field' }, h('label', { class: 'label', for: id }, 'feeds.yaml contents'), ta, status),
      h('div', { class: 'start__actions' }, back(), load));
    if (error) { status.textContent = error; status.className = 'field-error'; }
    else check();
    ta.focus();
  }

  function opmlView(error = '') {
    const input = h('input', { class: 'visually-hidden', type: 'file', id: 'opml-file', accept: '.opml,.xml,.txt,text/xml,application/xml,text/x-opml' });
    const zone = h('label', { class: 'dropbox', for: 'opml-file' }, icon('upload'), h('strong', null, 'Choose an OPML file'), h('span', null, 'or drag it anywhere onto this page'),
      h('span', { class: 'hint' }, 'Feedly: Organize sources, OPML export. Inoreader: Preferences, Import / Export.'));
    const err = h('p', { class: 'field-error', role: 'alert', hidden: !error }, error);
    input.addEventListener('change', async () => {
      const f = input.files?.[0]; if (!f) return;
      try { summary(await readFile(f), f.name); } catch { err.textContent = 'Could not read that file.'; err.hidden = false; }
    });
    body.replaceChildren(zone, input, err, h('div', { class: 'start__actions' }, back()));
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    zone.tabIndex = 0;
    zone.focus();
  }

  function youtubeView(error = '') {
    const input = h('input', { class: 'visually-hidden', type: 'file', id: 'yt-file', accept: '.csv,.txt,text/csv,text/plain' });
    const zone = h('label', { class: 'dropbox', for: 'yt-file' }, icon('upload'), h('strong', null, 'Choose subscriptions.csv'), h('span', null, 'or drag it anywhere onto this page'));
    const err = h('p', { class: 'field-error', role: 'alert', hidden: !error }, error);
    input.addEventListener('change', async () => {
      const f = input.files?.[0]; if (!f) return;
      try { youtubeSummary(await readFile(f), f.name); } catch { err.textContent = 'Could not read that file.'; err.hidden = false; }
    });
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    zone.tabIndex = 0;
    body.replaceChildren(
      h('ol', { class: 'steps' },
        h('li', null, 'Open ', h('a', { href: 'https://takeout.google.com', target: '_blank', rel: 'noopener noreferrer' }, 'takeout.google.com'), '.'),
        h('li', null, 'Choose "Deselect all", then tick only ', h('strong', null, 'YouTube and YouTube Music'), '. Under "All YouTube data included" keep only ', h('strong', null, 'subscriptions'), '.'),
        h('li', null, 'Export once, download the ZIP and unzip it. The file is ', h('code', null, 'Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv'), '.')),
      zone, input, err,
      h('p', { class: 'hint' }, 'Only have a few channels? Paste their links or @handles into the add box, one per line.'),
      h('div', { class: 'start__actions' }, back()));
    zone.focus();
  }

  function youtubeSummary(text, name = 'subscriptions.csv') {
    const parsed = parseTakeoutSubscriptions(text);
    if (parsed.error) { youtubeView(`${name}: ${parsed.error}`); return; }
    const { fresh, dupes } = dedupeChannels(parsed.channels, M.allSources(ctx.state.config).map((x) => x.source.channel));
    const sel = new Set(fresh.map((c) => c.id));
    let q = '';
    const folders = M.flatFolders(ctx.state.config);
    const existing = folders.find((f) => f.name.trim().toLowerCase() === 'video');
    const st = { folderId: existing?.id || '__new', newName: 'Video' };
    const list = h('ul', { class: 'ytlist', role: 'list' });
    const count = h('p', { class: 'ytsum__count num', role: 'status', 'aria-live': 'polite' });
    const go = h('button', { class: 'btn btn--primary', type: 'button' });
    const newInp = h('input', { class: 'input', id: 'yt-newfolder', type: 'text', value: st.newName, autocomplete: 'off', 'aria-label': 'New folder name' });
    const newWrap = h('div', { class: 'field', hidden: st.folderId !== '__new' }, h('label', { class: 'label', for: 'yt-newfolder' }, 'New folder name'), newInp);
    const fsel = folderSelect(ctx, { value: st.folderId, allowNew: true, id: 'yt-folder', onChange: (v) => { st.folderId = v; newWrap.hidden = v !== '__new'; sync(); } });
    if (!folders.length) { fsel.fill('__new'); st.folderId = '__new'; newWrap.hidden = false; }
    else fsel.fill(st.folderId);
    newInp.addEventListener('input', () => { st.newName = newInp.value; sync(); });
    const visible = () => fresh.filter((c) => !q || `${c.title} ${c.id}`.toLowerCase().includes(q));
    function sync() {
      const n = sel.size;
      count.textContent = `${n} of ${fresh.length} selected`;
      const target = st.folderId === '__new' ? (st.newName.trim() || 'a new folder') : M.findFolder(ctx.state.config, st.folderId)?.folder.name;
      go.replaceChildren(icon('plus'), h('span', null, `Add ${plural(n, 'channel')} to ${target}`));
      go.disabled = !n || (st.folderId === '__new' && !st.newName.trim());
    }
    function draw() {
      const v = visible();
      list.replaceChildren(...v.map((c) => h('li', null, h('label', { class: 'ytrow' },
        h('input', { type: 'checkbox', class: 'check', checked: sel.has(c.id), 'aria-label': c.title, onchange: (e) => { if (e.target.checked) sel.add(c.id); else sel.delete(c.id); sync(); } }),
        h('span', { class: 'ytrow__t' }, c.title), h('span', { class: 'ytrow__id' }, c.id)))));
      if (!v.length) list.append(h('li', { class: 'hint' }, fresh.length ? `No channels match "${q}".` : 'Every channel in this file is already in your list.'));
      sync();
    }
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search channels', 'aria-label': 'Search channels', autocomplete: 'off' });
    search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); draw(); });
    go.addEventListener('click', () => {
      const chosen = fresh.filter((c) => sel.has(c.id));
      let fid; let folderName = '';
      ctx.commit(() => {
        const cfg = ctx.state.config;
        fid = st.folderId;
        if (fid === '__new' || !M.findFolder(cfg, fid)) fid = M.addFolder(cfg, { name: st.newName.trim() || 'Video' })._id;
        folderName = M.findFolder(cfg, fid).folder.name;
        for (const c of chosen) M.addSource(cfg, fid, { type: 'youtube', channel: c.id, name: c.title });
      }, { render: false });
      ctx.state.ui.lastFolderId = fid; ctx.state.ui.collapsed.delete(fid); ctx.state.ui.tab = 'sources'; ctx.state.ui.filter = '';
      ctx.rerender(); ctx.renderTabs();
      s.close();
      toast(`Following ${plural(chosen.length, 'YouTube channel')} in ${folderName}.`, { action: { label: 'Undo', run: () => ctx.undo() } });
    });
    body.replaceChildren(
      h('div', { class: 'ytsum' },
        h('p', { class: 'opmlsum__big' }, h('strong', { class: 'num' }, String(fresh.length)), ` new ${fresh.length === 1 ? 'channel' : 'channels'}`),
        h('p', { class: 'hint' }, `From ${name}.${dupes.length ? ` ${plural(dupes.length, 'channel')} you already follow ${dupes.length === 1 ? 'is' : 'are'} left out.` : ''}${parsed.skipped ? ` ${plural(parsed.skipped, 'row')} could not be read.` : ''}`),
        h('div', { class: 'ytsum__tools' }, search,
          h('button', { class: 'btn', type: 'button', onclick: () => { visible().forEach((c) => sel.add(c.id)); draw(); } }, 'Select all'),
          h('button', { class: 'btn', type: 'button', onclick: () => { visible().forEach((c) => sel.delete(c.id)); draw(); } }, 'Select none')),
        count, list,
        h('div', { class: 'ytsum__dest' }, h('div', { class: 'field' }, h('label', { class: 'label', for: 'yt-folder' }, 'Folder'), fsel.el), newWrap)),
      h('div', { class: 'start__actions' }, h('button', { class: 'btn btn--ghost', type: 'button', onclick: youtubeView }, icon('chevron', 'icon--flip'), 'Back'), go));
    draw();
  }

  function summary(text, name = 'OPML file') {
    if (!looksLikeOpml(text)) {
      const r = M.fromYaml(text);
      if (r.config && M.allSources(r.config).length) { pasteView(text); return; }
      opmlView(`${name} does not look like OPML. Export "OPML" from your reader and try again.`); return;
    }
    const parsed = parseOpml(text);
    if (parsed.error || !parsed.folders.length) { opmlView(parsed.error || 'No subscriptions found in that file.'); return; }
    const trial = M.mergeFolders(structuredClone(ctx.state.config), parsed.folders);
    const list = flatten(parsed.folders);
    body.replaceChildren(
      h('div', { class: 'opmlsum' },
        h('p', { class: 'opmlsum__big' }, h('strong', { class: 'num' }, String(trial.added)), ` new ${trial.added === 1 ? 'feed' : 'feeds'} in `, h('strong', { class: 'num' }, String(countFolders(parsed.folders))), ` ${countFolders(parsed.folders) === 1 ? 'folder' : 'folders'}`),
        trial.skipped ? h('p', { class: 'hint' }, `${plural(trial.skipped, 'feed')} already in your list will be skipped.`) : null,
        h('p', { class: 'hint' }, `From ${name}${parsed.title ? ` (${parsed.title})` : ''}. Folders become SignalNews folders; feeds at the top level go into "Imported". They are added to your current list, nothing is replaced.`),
        h('ul', { class: 'opmlsum__list' }, ...list.slice(0, 14).map(({ f, depth }) => h('li', { style: `--depth:${depth}` }, icon('folder', 'icon--sm'), h('span', null, f.name), h('span', { class: 'badge num' }, String(srcCount(f))))),
          list.length > 14 ? h('li', { class: 'hint' }, `and ${list.length - 14} more folders`) : null)),
      h('div', { class: 'start__actions' }, back(), h('button', { class: 'btn btn--primary', type: 'button', disabled: !trial.added, onclick: () => {
        let res;
        ctx.commit(() => { res = M.mergeFolders(ctx.state.config, parsed.folders); });
        ctx.state.ui.tab = 'sources'; ctx.rerender(); ctx.renderTabs();
        s.close();
        toast(`Imported ${plural(res.added, 'feed')}${res.skipped ? `, skipped ${res.skipped} duplicates` : ''}.`, { action: { label: 'Undo', run: () => ctx.undo() } });
      } }, icon('check'), `Import ${plural(trial.added, 'feed')}`)));
  }

  ctx.startSheet = { summary, youtube: youtubeSummary, close: () => s.close() };
  s.el.addEventListener('close', () => { ctx.startSheet = null; });
  if (mode === 'paste') pasteView(extra.text || '');
  else if (mode === 'opml') { if (extra.text) summary(extra.text, extra.name); else opmlView(); }
  else if (mode === 'youtube') { if (extra.text) youtubeSummary(extra.text, extra.name); else youtubeView(); }
  else home();
}

/** Route dropped / picked text to the right flow. */
export function importText(ctx, text, name) {
  if (looksLikeOpml(text)) openStart(ctx, 'opml', { text, name });
  else if (looksLikeTakeout(text)) openStart(ctx, 'youtube', { text, name });
  else openStart(ctx, 'paste', { text });
}
