// The source editor form (used by the "add" card and the edit sheet), the folder
// picker and the folder chooser sheet.

import { h, icon, TYPE_ICON, uid, field, chipInput, switchInput, sheet } from './builder-dom.js';
import { SOURCE_TYPES, feedUrlFor, detectSource } from './lib/source-detect.js';
import { flatFolders, findFolder } from './lib/yaml-model.js';

export const TEXT_KEYS = ['channel', 'playlist', 'search', 'show', 'subreddit', 'repo', 'handle', 'query'];
const SELECTOR_KEYS = ['item', 'title', 'link', 'summary', 'date', 'image'];

const FIELD_DEFS = {
  url: { label: 'URL', placeholder: 'https://example.com/feed.xml', input: 'url', hint: 'A feed address, or a website address when the site has a feed to discover.' },
  channel: { label: 'Channel', placeholder: '@veritasium', hint: 'A @handle, a channel id (UC...) or a channel URL.' },
  playlist: { label: 'Playlist id', placeholder: 'PLxxxxxxxx', hint: 'Use this instead of a channel to follow one playlist.' },
  search: { label: 'Podcast search term', placeholder: 'The Daily New York Times', hint: 'Looked up in the free iTunes directory when the collector runs.' },
  show: { label: 'Spotify show id', placeholder: '4rOoJ6Egrf8K2IrywzwOMk', hint: 'The part after /show/ in the Spotify link. Needs Spotify keys on the collector, otherwise it is skipped.' },
  subreddit: { label: 'Subreddit', placeholder: 'technology', hint: 'Without the r/ prefix.' },
  repo: { label: 'Repository', placeholder: 'owner/name', hint: 'Follows its releases.' },
  handle: { label: 'Handle', placeholder: '@user@mastodon.social', hint: 'Mastodon: @user@instance. Bluesky: name.bsky.social.' },
  query: { label: 'Search or feed', placeholder: 'climate policy', hint: 'Google News: any search. Hacker News: frontpage, newest, best, ask, show, jobs or a search.' },
};

export const typeLabel = (t) => (t === 'auto' || !t ? 'Auto-detect' : SOURCE_TYPES[t]?.label || t);

/** Best guess of what a stored source is, for icons and labels (auto sources look at their url). */
export function displayType(src) {
  if (src.type && src.type !== 'auto') return src.type;
  const d = src.url ? detectSource(src.url) : null;
  return d?.type === 'rss' || d?.type === 'website' ? d.type : (d?.type || 'auto');
}

export function feedLineFor(src) {
  const t = src.type || 'auto';
  const url = feedUrlFor({ ...src, type: t });
  if (url) return { url, text: url };
  if (t === 'auto' && src.url) return { url: null, text: 'Resolved during collection: the URL is read as a feed, or the site is searched for one.' };
  if (t === 'website') return { url: null, text: 'Resolved during collection: the site is searched for a feed, then scraped.' };
  if (t === 'podcast' && src.search && !src.url) return { url: null, text: `Resolved during collection: searches the podcast directory for "${src.search}".` };
  if (t === 'youtube' && src.channel) return { url: null, text: 'Resolved during collection: the @handle is looked up to find the channel id.' };
  if (t === 'spotify') return { url: null, text: 'Resolved during collection through the Spotify API.' };
  if (t === 'podcast' && src.url) return { url: null, text: 'Resolved during collection: the podcast page is turned into its feed.' };
  return { url: null, text: 'Fill in the fields above to see the feed address.' };
}

export function typeBadge(type, { compact = false } = {}) {
  return h('span', { class: `typebadge${compact ? ' typebadge--compact' : ''}` }, icon(TYPE_ICON[type] || 'rss', 'icon--sm'), h('span', null, typeLabel(type)));
}

/**
 * sourceForm(src, { before, onChange, onType, tags, inherited, idPrefix }) -> { el, refresh(), focusField(name) }
 * Mutates `src` in place. `before(key)` runs just before each mutation (undo snapshot).
 */
export function sourceForm(src, { before, onChange, onType, tags = () => [], inherited = () => [], defaults = {}, idPrefix = uid('sf'), compact = false, slot = null } = {}) {
  const root = h('div', { class: 'sform' });
  const id = (k) => `${idPrefix}-${k}`;
  const feedLine = h('p', { class: 'feedline' });

  const set = (key, val) => {
    before?.(key);
    if (val === '' || val === undefined || val === null || (typeof val === 'number' && Number.isNaN(val))) delete src[key]; else src[key] = val;
    updateFeed(); onChange?.(key);
  };
  const text = (key, def, extra = {}) => {
    const inp = h('input', { class: 'input', id: id(key), type: def.input || 'text', value: src[key] ?? '', placeholder: def.placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', dataset: { field: key }, 'aria-describedby': `${id(key)}-hint`, ...extra });
    inp.addEventListener('input', () => set(key, inp.value.trim() === '' ? '' : inp.value));
    inp.addEventListener('blur', () => { if (inp.value !== inp.value.trim()) { inp.value = inp.value.trim(); set(key, inp.value); } });
    return field(def.label, inp, { id: id(key), hint: def.hint });
  };

  // name + type
  const nameInp = h('input', { class: 'input', id: id('name'), type: 'text', value: src.name ?? '', placeholder: 'Shown in your reader', autocomplete: 'off', dataset: { field: 'name' } });
  nameInp.addEventListener('input', () => set('name', nameInp.value));
  const typeSel = h('select', { class: 'select', id: id('type'), dataset: { field: 'type' } },
    h('option', { value: 'auto' }, 'Auto-detect (plain feeds and sites)'),
    ...Object.entries(SOURCE_TYPES).map(([k, v]) => h('option', { value: k }, v.label)));
  typeSel.value = src.type || 'auto';
  typeSel.addEventListener('change', () => {
    before?.('type');
    const t = typeSel.value;
    const old = TEXT_KEYS.map((k) => src[k]).find(Boolean);
    TEXT_KEYS.forEach((k) => delete src[k]);
    if (t === 'auto') delete src.type; else src.type = t;
    if (t !== 'website') delete src.selectors;
    const first = (SOURCE_TYPES[t]?.keys || []).find((k) => TEXT_KEYS.includes(k));
    if (first && old) src[first] = old;
    renderTypeFields(); renderAdvanced(); updateFeed(); onChange?.('type'); onType?.(t);
  });

  const typeFields = h('div', { class: 'sform__typefields' });
  function renderTypeFields() {
    const t = src.type || 'auto';
    const keys = t === 'auto' ? ['url'] : (SOURCE_TYPES[t]?.keys || ['url']);
    typeFields.replaceChildren();
    for (const k of keys) {
      if (k === 'selectors') continue;
      const def = { ...FIELD_DEFS[k] };
      if (t === 'google-news' && k === 'query') { def.label = 'Search query'; def.hint = 'Any Google News search, for example: JSE OR rand OR SARB.'; }
      if (t === 'hackernews' && k === 'query') { def.label = 'Front page or search'; def.placeholder = 'frontpage'; }
      if (t === 'mastodon') def.placeholder = '@user@mastodon.social';
      if (t === 'bluesky') def.placeholder = 'name.bsky.social';
      if ((t === 'podcast' || t === 'reddit') && k === 'url') def.hint = t === 'podcast' ? 'A podcast feed address or an Apple Podcasts link. Use this or a search term.' : 'Only needed for user pages; otherwise just the subreddit.';
      if (t === 'youtube') def.hint = k === 'channel' ? 'A @handle, a channel id (UC...) or a channel URL. Fill this or the playlist.' : def.hint;
      if (t === 'github') def.hint = 'Follows its releases. Paste the owner/name part of the GitHub link.';
      typeFields.append(text(k, def));
    }
    if (t === 'website') {
      const sel = src.selectors || {};
      const det = h('details', { class: 'adv' }, h('summary', null, 'Scrape with CSS selectors', h('span', { class: 'hint adv__sub' }, 'only when the site has no feed')),
        h('div', { class: 'adv__grid' }, ...SELECTOR_KEYS.map((k) => {
          const inp = h('input', { class: 'input', id: id(`sel-${k}`), type: 'text', value: sel[k] ?? '', placeholder: k === 'item' ? 'article.post' : k === 'title' ? 'h2 a' : k === 'link' ? 'h2 a' : '', autocomplete: 'off', spellcheck: 'false', dataset: { field: `selectors.${k}` } });
          inp.addEventListener('input', () => {
            before?.(`selectors.${k}`);
            src.selectors = { ...(src.selectors || {}) };
            if (inp.value.trim()) src.selectors[k] = inp.value.trim(); else delete src.selectors[k];
            if (!Object.keys(src.selectors).length) delete src.selectors;
            onChange?.('selectors');
          });
          return field(k === 'item' ? 'Item (required)' : k[0].toUpperCase() + k.slice(1), inp, { id: id(`sel-${k}`) });
        })));
      if (src.selectors) det.open = true;
      typeFields.append(det);
    }
  }

  const tagCtl = chipInput({
    id: id('tags'), value: src.tags || [], suggestions: tags, noun: 'tag',
    onChange: (list) => { before?.('tags'); if (list.length) src.tags = list; else delete src.tags; updateInherited(); onChange?.('tags'); },
  });
  tagCtl.input.dataset.field = 'tags';
  const inheritedNote = h('p', { class: 'hint' });
  function updateInherited() {
    const inh = inherited().filter((t) => !(src.tags || []).includes(t));
    inheritedNote.textContent = inh.length ? `Also gets ${inh.join(', ')} from its folder.` : 'Tags help you filter in the reader. Folders can add their own.';
  }

  // advanced
  const adv = compact ? h('div', { class: 'adv adv--flat' }) : h('details', { class: 'adv' });
  function renderAdvanced() {
    const t = src.type || 'auto';
    const num = (key, label, attrs, hint) => {
      const inp = h('input', { class: 'input', id: id(key), type: 'number', inputmode: 'decimal', value: src[key] ?? '', dataset: { field: key }, ...attrs });
      inp.addEventListener('input', () => { const v = inp.value === '' ? '' : Number(inp.value); set(key, v); });
      return field(label, inp, { id: id(key), hint });
    };
    const tri = (key, label, hint) => {
      const sel = h('select', { class: 'select', id: id(key), dataset: { field: key } },
        h('option', { value: '' }, 'Use the global setting'), h('option', { value: 'true' }, 'On for this source'), h('option', { value: 'false' }, 'Off for this source'));
      sel.value = src[key] === true ? 'true' : src[key] === false ? 'false' : '';
      sel.addEventListener('change', () => set(key, sel.value === '' ? '' : sel.value === 'true'));
      return field(label, sel, { id: id(key), hint });
    };
    const idInp = h('input', { class: 'input', id: id('id'), type: 'text', value: src.id ?? '', placeholder: 'generated from the name', autocomplete: 'off', spellcheck: 'false', dataset: { field: 'id' } });
    idInp.addEventListener('input', () => set('id', idInp.value.trim()));
    const wasOpen = adv.open;
    adv.replaceChildren(
      compact ? null : h('summary', null, 'More options', h('span', { class: 'hint adv__sub' }, 'weight, limits, pause')),
      h('div', { class: 'adv__grid' },
        switchInput({ id: id('enabled'), label: 'Collect this source', hint: 'Turn off to keep it listed without fetching.', checked: src.enabled !== false, onChange: (v) => set('enabled', v ? '' : false) }),
        num('max_items', 'Max items per run', { min: 1, max: 500, step: 1, placeholder: String(defaults.max_items_per_source ?? 40) }, 'Overrides the global limit.'),
        num('weight', 'Importance weight', { min: 0.5, max: 3, step: 0.1, placeholder: '1' }, '0.5 to 3. Higher floats its stories up.'),
        num('credibility', 'Credibility override', { min: 0, max: 100, step: 1, placeholder: 'automatic' }, '0 to 100. Leave empty to let SignalNews estimate.'),
        tri('full_text', 'Fetch full article text', 'Slower, but readable offline.'),
        t === 'youtube' ? tri('transcripts', 'Transcripts', 'Best effort.') : null,
        field('Stable id', idInp, { id: id('id'), hint: 'Keeps read state if you rename the source.' })));
    if (!compact) adv.open = wasOpen;
  }

  const updateFeed = () => {
    const f = feedLineFor(src);
    feedLine.replaceChildren(h('span', { class: 'feedline__k' }, 'Feed address'), f.url ? h('code', { class: 'feedline__v' }, f.url) : h('span', { class: 'feedline__resolve' }, icon('info', 'icon--sm'), f.text));
  };

  renderTypeFields(); renderAdvanced(); updateFeed(); updateInherited();
  const nameField = field('Name', nameInp, { id: id('name') });
  const typeField = field('Type', typeSel, { id: id('type'), hint: 'Detected from what you pasted. Change it if we guessed wrong.' });
  const tagField = field('Tags', tagCtl.el, { id: id('tags') });
  if (compact) {
    const more = h('details', { class: 'adv' },
      h('summary', null, 'Type, address and more options', h('span', { class: 'hint adv__sub' }, 'detected from what you pasted')),
      h('div', { class: 'adv__body' }, typeField, typeFields, adv));
    root.append(nameField, slot, tagField, inheritedNote, more);
  } else root.append(nameField, typeField, typeFields, feedLine, tagField, inheritedNote, adv);
  return {
    el: root,
    refresh() { nameInp.value = src.name ?? ''; typeSel.value = src.type || 'auto'; renderTypeFields(); renderAdvanced(); tagCtl.set(src.tags || []); updateFeed(); updateInherited(); },
    focusField(name) {
      const el = root.querySelector(`[data-field="${name}"]`) || root.querySelector('[data-field="name"]');
      for (let d = el?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
      el?.focus();
    },
    updateInherited,
  };
}

/** <select> of folders (indented). value = folder id. */
export function folderSelect(ctx, { value, onChange, allowNew = false, id = uid('fs'), exclude } = {}) {
  const sel = h('select', { class: 'select', id });
  const fill = (v) => {
    sel.replaceChildren();
    for (const f of flatFolders(ctx.state.config, { exclude })) sel.append(h('option', { value: f.id }, `${'  '.repeat(f.depth)}${f.depth ? '↳ ' : ''}${f.name}`));
    if (allowNew) sel.append(h('option', { value: '__new' }, '+ New folder...'));
    sel.value = [...sel.options].some((o) => o.value === v) ? v : (sel.options[0]?.value ?? '');
  };
  fill(value);
  sel.addEventListener('change', () => onChange?.(sel.value));
  return { el: sel, fill, get value() { return sel.value; } };
}

/** Sheet with the folder tree as buttons. Resolves to a folder id, '__top', or undefined if dismissed. */
export function chooseFolder(ctx, { title, exclude, allowTop = false, current }) {
  return new Promise((resolve) => {
    let result;
    const list = h('div', { class: 'picklist', role: 'list' });
    const item = (label, val, depth, ic = 'folder') => h('button', {
      class: `picklist__item${val === current ? ' is-current' : ''}`, type: 'button', style: `--depth:${depth}`,
      onclick: () => { result = val; s.close(); },
    }, icon(ic, 'icon--sm'), h('span', null, label), val === current ? h('span', { class: 'badge' }, 'current') : null);
    if (allowTop) list.append(item('Top level', '__top', 0, 'list'));
    const flat = flatFolders(ctx.state.config, { exclude });
    // Hide descendants of the excluded folder as well.
    const bad = new Set();
    if (exclude) { const f = findFolder(ctx.state.config, exclude)?.folder; const walk = (x) => { bad.add(x._id); (x.folders || []).forEach(walk); }; if (f) walk(f); }
    for (const f of flat) if (!bad.has(f.id)) list.append(item(f.name, f.id, f.depth));
    if (!list.children.length) list.append(h('p', { class: 'hint' }, 'No folders yet. Create one first.'));
    const s = sheet({ title, body: list, onClose: () => resolve(result) });
    list.querySelector('button')?.focus();
  });
}
