// Pure model operations for the builder page: parse feeds.yaml into an editable
// tree (every folder and source gets a runtime `_id`), edit it, and write it back
// as tidy YAML. No DOM, no network, safe to import from Node tests.
//
// The model is the same shape as feeds.yaml plus `_id` on folders, sources and rules.
// `cleanConfig()` strips the ids and empty values; `toYaml()` writes that.

import yaml from '../../vendor/js-yaml.mjs';

export const DEFAULT_SETTINGS = {
  title: 'SignalNews',
  retention_days: 30,
  collect_time: '04:00',
  max_items_per_source: 40,
  transcripts: true,
  full_text: false,
  site_url: '',
  repo: '',
};

export const HEADER = [
  'SignalNews subscriptions',
  '------------------------------------------------------------------',
  'This is the only file you need to edit. Every change you push to',
  'main rebuilds the site; new items are collected once a day.',
  'Build this file visually at <your site>/builder.html',
  'Full reference: docs/architecture.md (section 2)',
];

const SETTINGS_ORDER = ['title', 'retention_days', 'collect_time', 'max_items_per_source', 'transcripts', 'full_text', 'site_url', 'repo', 'gtm_id'];
const SETTINGS_NOTES = {
  retention_days: 'keep 30 or 90 days of items',
  collect_time: 'UTC, used by the self-hosted container',
  transcripts: 'best-effort YouTube transcripts',
  gtm_id: "Google Tag Manager (GTM-…) or GA4 (G-…) id; loads only on site_url's host",
};
const SOURCE_ORDER = ['name', 'id', 'type', 'url', 'channel', 'playlist', 'search', 'show', 'subreddit', 'repo', 'handle', 'query', 'selectors',
  'tags', 'enabled', 'max_items', 'weight', 'credibility', 'full_text', 'transcripts'];
const RULE_ORDER = ['name', 'match', 'in', 'action', 'add_tags'];
const SELECTOR_ORDER = ['item', 'title', 'link', 'summary', 'date', 'image'];

let counter = 0;
export function newId(prefix = 'n') {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const clone = (v) => JSON.parse(JSON.stringify(v));

export function emptyConfig() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    rules: [],
    credibility: { trusted: [], untrusted: [], satire: [] },
    folders: [],
  };
}

/** Parsed YAML object -> editable model (adds ids, tolerates junk). */
export function parseConfigObject(obj) {
  const o = isObj(obj) ? obj : {};
  const cfg = {
    settings: isObj(o.settings) ? { ...o.settings } : {},
    rules: asList(o.rules).filter(isObj).map((r) => ({ ...r, _id: newId('r'), add_tags: asList(r.add_tags).map(String) })),
    credibility: { trusted: [], untrusted: [], satire: [] },
    folders: [],
  };
  if (isObj(o.credibility)) {
    for (const [k, v] of Object.entries(o.credibility)) cfg.credibility[k] = asList(v).map(String);
  }
  const walk = (list) => asList(list).filter(isObj).map((f) => {
    const { sources, folders, ...rest } = f;
    return {
      ...rest,
      name: String(f.name ?? 'Untitled folder'),
      tags: asList(f.tags).map(String),
      _id: newId('f'),
      sources: asList(sources).filter(isObj).map((s) => ({ ...s, tags: asList(s.tags).map(String), _id: newId('s') })),
      folders: walk(folders),
    };
  });
  cfg.folders = walk(o.folders);
  // Preserve unknown top-level keys so nothing is silently lost.
  for (const k of Object.keys(o)) if (!(k in cfg)) cfg[k] = clone(o[k]);
  return cfg;
}

/** YAML text -> { config, error }. Never throws. */
export function fromYaml(text) {
  try {
    const obj = yaml.load(String(text ?? ''));
    if (obj != null && !isObj(obj)) {
      return { config: null, error: { message: 'The top level of the file must be a mapping (settings:, rules:, folders: ...)', line: 1 } };
    }
    return { config: parseConfigObject(obj ?? {}), error: null };
  } catch (e) {
    return { config: null, error: { message: String(e.reason || e.message || e).split('\n')[0], line: e.mark ? e.mark.line + 1 : null } };
  }
}

// ---------------------------------------------------------------- cleaning

const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);

function ordered(obj, order) {
  const out = {};
  for (const k of order) if (k in obj) out[k] = obj[k];
  for (const k of Object.keys(obj)) if (!(k in out)) out[k] = obj[k];
  return out;
}

function cleanValue(v) {
  if (Array.isArray(v)) return v.map(cleanValue);
  if (isObj(v)) {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k.startsWith('_')) continue;
      const c = cleanValue(x);
      if (!isEmpty(c)) out[k] = c;
    }
    return out;
  }
  if (typeof v === 'string') return v.trim() === v ? v : v.trim();
  return v;
}

function cleanSource(s) {
  const o = {};
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith('_')) continue;
    if (k === 'selectors') {
      const sel = ordered(cleanValue(v) || {}, SELECTOR_ORDER);
      if (Object.keys(sel).length) o.selectors = sel;
      continue;
    }
    if (k === 'enabled' && v !== false) continue;
    if (typeof v === 'number' && Number.isNaN(v)) continue;
    const c = cleanValue(v);
    if (typeof c === 'boolean' || typeof c === 'number' || !isEmpty(c)) o[k] = c;
  }
  return ordered(o, SOURCE_ORDER);
}

function cleanFolder(f) {
  const o = { name: String(f.name ?? '').trim() || 'Untitled folder' };
  for (const [k, v] of Object.entries(f)) {
    if (k.startsWith('_') || ['name', 'sources', 'folders', 'tags'].includes(k)) continue;
    const c = cleanValue(v);
    if (!isEmpty(c)) o[k] = c;
  }
  const tags = asList(f.tags).filter(Boolean);
  if (tags.length) o.tags = tags;
  o.sources = asList(f.sources).map(cleanSource);
  const sub = asList(f.folders).map(cleanFolder);
  if (sub.length) o.folders = sub;
  return o;
}

/** Model -> plain object that matches feeds.yaml (no ids, no empty values, tidy key order). */
export function cleanConfig(config) {
  const c = config || emptyConfig();
  const settings = {};
  for (const [k, v] of Object.entries(c.settings || {})) {
    if (k.startsWith('_') || v === undefined || v === null || v === '') continue;
    if (typeof v === 'number' && Number.isNaN(v)) continue;
    settings[k] = v;
  }
  const out = { settings: ordered(settings, SETTINGS_ORDER) };
  out.rules = asList(c.rules).map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      if (k.startsWith('_')) continue;
      if (k === 'action' && (v === 'tag' || !v)) continue;
      if (k === 'in' && (v === 'all' || !v)) continue;
      const cv = cleanValue(v);
      if (!isEmpty(cv)) o[k] = cv;
    }
    return ordered(o, RULE_ORDER);
  });
  out.credibility = {};
  for (const k of ['trusted', 'untrusted', 'satire']) out.credibility[k] = asList(c.credibility?.[k]).filter(Boolean);
  for (const k of Object.keys(c.credibility || {})) if (!(k in out.credibility)) out.credibility[k] = asList(c.credibility[k]);
  out.folders = asList(c.folders).map(cleanFolder);
  for (const k of Object.keys(c)) if (!(k in out) && !k.startsWith('_')) out[k] = cleanValue(c[k]);
  return out;
}

// ---------------------------------------------------------------- YAML writer

function scalar(v, key) {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === null || v === undefined) return 'null';
  const s = String(v);
  if (key === 'collect_time' || /^[\d:.+-]+$/.test(s) || /^0[xob]/i.test(s)) return JSON.stringify(s);
  let out = yaml.dump(s, { lineWidth: -1, quotingType: '"', forceQuotes: false }).replace(/\n$/, '');
  if (out.includes('\n')) out = JSON.stringify(s);
  return out;
}
const flowItem = (v) => {
  const s = scalar(v);
  return !s.startsWith('"') && /[,\[\]{}]/.test(s) ? JSON.stringify(String(v)) : s;
};
const keyText = (k) => (/^[A-Za-z_][\w.-]*$/.test(k) ? k : JSON.stringify(k));
const isScalarList = (a) => a.every((x) => x === null || typeof x !== 'object');

function emit(value, indent, lines, notes = {}) {
  const pad = ' '.repeat(indent);
  for (const [k, v] of Object.entries(value)) {
    const note = notes[k] ? `          # ${notes[k]}` : '';
    if (Array.isArray(v)) {
      if (!v.length) lines.push(`${pad}${keyText(k)}: []${note}`);
      else if (isScalarList(v)) lines.push(`${pad}${keyText(k)}: [${v.map(flowItem).join(', ')}]${note}`);
      else {
        lines.push(`${pad}${keyText(k)}:`);
        emitList(v, indent + 2, lines);
      }
    } else if (isObj(v)) {
      if (!Object.keys(v).length) lines.push(`${pad}${keyText(k)}: {}${note}`);
      else { lines.push(`${pad}${keyText(k)}:`); emit(v, indent + 2, lines); }
    } else lines.push(`${pad}${keyText(k)}: ${scalar(v, k)}${note}`);
  }
}

function emitList(list, indent, lines) {
  const pad = ' '.repeat(indent);
  for (const item of list) {
    if (isObj(item)) {
      const sub = [];
      emit(item, indent + 2, sub);
      if (!sub.length) { lines.push(`${pad}- {}`); continue; }
      lines.push(`${pad}- ${sub[0].slice(indent + 2)}`);
      for (let i = 1; i < sub.length; i++) lines.push(sub[i]);
    } else lines.push(`${pad}- ${scalar(item)}`);
  }
}

/** Model (or plain object) -> feeds.yaml text, with a comment header and section comments. */
export function toYaml(config, { header = true } = {}) {
  const c = cleanConfig(config);
  const lines = [];
  if (header) { for (const h of HEADER) lines.push(`# ${h}`); lines.push(''); }
  const { settings, rules, credibility, folders, ...extra } = c;
  if (Object.keys(settings).length) { lines.push('settings:'); emit(settings, 2, lines, SETTINGS_NOTES); lines.push(''); }
  if (rules.length) {
    lines.push('# Rules run in order on every item (title + summary, case-insensitive).');
    lines.push('rules:'); emitList(rules, 2, lines); lines.push('');
  } else { lines.push('rules: []', ''); }
  lines.push('# Domains that extend the built-in credibility lists.');
  lines.push('credibility:');
  emit(credibility, 2, lines);
  lines.push('');
  if (folders.length) { lines.push('folders:'); emitList(folders, 2, lines); } else lines.push('folders: []');
  if (Object.keys(extra).length) { lines.push(''); emit(extra, 0, lines); }
  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

// ---------------------------------------------------------------- tree queries

/** Find a folder by id -> { folder, list, index, parent } */
export function findFolder(config, id) {
  const walk = (list, parent) => {
    for (let i = 0; i < list.length; i++) {
      if (list[i]._id === id) return { folder: list[i], list, index: i, parent };
      const r = walk(list[i].folders || [], list[i]);
      if (r) return r;
    }
    return null;
  };
  return walk(config.folders, null);
}

export function findSource(config, id) {
  let found = null;
  const walk = (list) => {
    for (const f of list) {
      const i = f.sources.findIndex((s) => s._id === id);
      if (i >= 0) { found = { source: f.sources[i], list: f.sources, index: i, folder: f }; return true; }
      if (walk(f.folders || [])) return true;
    }
    return false;
  };
  walk(config.folders);
  return found;
}

export function folderPath(config, id) {
  const walk = (list, trail) => {
    for (const f of list) {
      const t = [...trail, f.name];
      if (f._id === id) return t;
      const r = walk(f.folders || [], t);
      if (r) return r;
    }
    return null;
  };
  return walk(config.folders, []) || [];
}

/** Flat list of every folder with depth and its path label (for pickers). */
export function flatFolders(config, { exclude } = {}) {
  const out = [];
  const walk = (list, depth, trail) => {
    for (const f of list) {
      if (f._id === exclude) continue;
      const t = [...trail, f.name];
      out.push({ id: f._id, name: f.name, depth, label: t.join(' / '), folder: f });
      walk(f.folders || [], depth + 1, t);
    }
  };
  walk(config.folders, 0, []);
  return out;
}

export function allSources(config) {
  const out = [];
  const walk = (list, trail) => {
    for (const f of list) {
      const t = [...trail, f.name];
      for (const s of f.sources) out.push({ source: s, folder: f, path: t });
      walk(f.folders || [], t);
    }
  };
  walk(config.folders, []);
  return out;
}

/** All tags in use (sources, folders, rules), most used first. */
export function allTags(config) {
  const n = new Map();
  const bump = (t) => n.set(t, (n.get(t) || 0) + 1);
  const walk = (list) => { for (const f of list) { asList(f.tags).forEach(bump); f.sources.forEach((s) => asList(s.tags).forEach(bump)); walk(f.folders || []); } };
  walk(config.folders);
  asList(config.rules).forEach((r) => asList(r.add_tags).forEach(bump));
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
}

export function countSources(folder) {
  return folder.sources.length + (folder.folders || []).reduce((n, f) => n + countSources(f), 0);
}

// ---------------------------------------------------------------- mutations (in place)

export function addFolder(config, { name = 'New folder', parentId = null, tags = [] } = {}) {
  const f = { name: String(name).trim() || 'New folder', tags: [...tags], _id: newId('f'), sources: [], folders: [] };
  const parent = parentId ? findFolder(config, parentId)?.folder : null;
  (parent ? parent.folders : config.folders).push(f);
  return f;
}

export function renameFolder(config, id, name) {
  const r = findFolder(config, id);
  if (r && String(name).trim()) r.folder.name = String(name).trim();
  return r?.folder;
}

export function removeFolder(config, id) {
  const r = findFolder(config, id);
  if (!r) return null;
  r.list.splice(r.index, 1);
  return r.folder;
}

function swap(list, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= list.length) return false;
  [list[index], list[to]] = [list[to], list[index]];
  return true;
}

export function moveFolder(config, id, delta) {
  const r = findFolder(config, id);
  return r ? swap(r.list, r.index, delta) : false;
}

function contains(folder, id) {
  return folder._id === id || (folder.folders || []).some((f) => contains(f, id));
}

/** Move a folder under another folder (or to the top level when parentId is null). */
export function reparentFolder(config, id, parentId, index) {
  const r = findFolder(config, id);
  if (!r) return false;
  if (parentId && contains(r.folder, parentId)) return false; // cannot move into itself
  const target = parentId ? findFolder(config, parentId)?.folder.folders : config.folders;
  if (!target) return false;
  r.list.splice(r.index, 1);
  target.splice(index == null ? target.length : Math.min(index, target.length), 0, r.folder);
  return true;
}

/** Add a source; creates an "Inbox" folder when there are no folders yet. */
export function addSource(config, folderId, src, index) {
  let folder = folderId ? findFolder(config, folderId)?.folder : null;
  if (!folder) folder = config.folders[0] || addFolder(config, { name: 'Inbox' });
  const s = { ...src, tags: asList(src.tags).map(String), _id: newId('s') };
  if (index == null) folder.sources.push(s); else folder.sources.splice(index, 0, s);
  return s;
}

export function removeSource(config, id) {
  const r = findSource(config, id);
  if (!r) return null;
  r.list.splice(r.index, 1);
  return r.source;
}

export function moveSource(config, id, delta) {
  const r = findSource(config, id);
  return r ? swap(r.list, r.index, delta) : false;
}

/** Move a source into a folder, optionally at an index. */
export function moveSourceTo(config, id, folderId, index) {
  const r = findSource(config, id);
  const dest = findFolder(config, folderId)?.folder;
  if (!r || !dest) return false;
  r.list.splice(r.index, 1);
  let at = index == null ? dest.sources.length : index;
  if (dest === r.folder && index != null && index > r.index) at -= 1;
  dest.sources.splice(Math.max(0, Math.min(at, dest.sources.length)), 0, r.source);
  return true;
}

export function duplicateSource(config, id) {
  const r = findSource(config, id);
  if (!r) return null;
  const copy = { ...clone(r.source), _id: newId('s'), name: `${r.source.name || 'Source'} (copy)` };
  delete copy.id;
  r.list.splice(r.index + 1, 0, copy);
  return copy;
}

export function addRule(config, rule = {}) {
  const r = { name: 'New rule', match: '', add_tags: [], ...rule, _id: newId('r') };
  config.rules.push(r);
  return r;
}
export function removeRule(config, id) {
  const i = config.rules.findIndex((r) => r._id === id);
  return i >= 0 ? config.rules.splice(i, 1)[0] : null;
}
export function moveRule(config, id, delta) {
  const i = config.rules.findIndex((r) => r._id === id);
  return i >= 0 ? swap(config.rules, i, delta) : false;
}

/** Bulk helpers used by the selection toolbar. */
export function bulkTag(config, ids, tags, mode = 'add') {
  for (const id of ids) {
    const r = findSource(config, id);
    if (!r) continue;
    const cur = asList(r.source.tags);
    r.source.tags = mode === 'remove' ? cur.filter((t) => !tags.includes(t)) : [...new Set([...cur, ...tags])];
  }
}

/**
 * Merge folders (from OPML) into the config. Same-named folders at the same level are merged;
 * sources whose url already exists anywhere are skipped. Returns { added, skipped }.
 */
export function mergeFolders(config, folders) {
  const seen = new Set(allSources(config).map((x) => String(x.source.url || '').replace(/\/+$/, '').toLowerCase()).filter(Boolean));
  let added = 0; let skipped = 0;
  const merge = (target, list) => {
    for (const f of list) {
      let dest = target.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
      if (!dest) { dest = { name: f.name, tags: [...(f.tags || [])], _id: newId('f'), sources: [], folders: [] }; target.push(dest); }
      for (const s of f.sources || []) {
        const key = String(s.url || '').replace(/\/+$/, '').toLowerCase();
        if (key && seen.has(key)) { skipped += 1; continue; }
        if (key) seen.add(key);
        dest.sources.push({ ...s, tags: asList(s.tags), _id: newId('s') });
        added += 1;
      }
      merge(dest.folders, f.folders || []);
    }
  };
  merge(config.folders, folders);
  return { added, skipped };
}

// ---------------------------------------------------------------- diff

const stable = (v) => JSON.stringify(v, (k, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Semantic diff of two configs (models or plain objects).
 * -> { count, changes: [{ kind: 'added'|'removed'|'changed', area, label }] }
 */
export function diffConfigs(a, b) {
  const A = cleanConfig(a); const B = cleanConfig(b);
  const changes = [];
  const push = (kind, area, label) => changes.push({ kind, area, label });

  for (const k of new Set([...Object.keys(A.settings), ...Object.keys(B.settings)])) {
    if (stable(A.settings[k]) !== stable(B.settings[k])) push('changed', 'settings', `Setting ${k}`);
  }

  const ruleMap = (list) => { const m = new Map(); list.forEach((r, i) => m.set(`${r.name}#${list.slice(0, i).filter((x) => x.name === r.name).length}`, r)); return m; };
  const ra = ruleMap(A.rules); const rb = ruleMap(B.rules);
  for (const [k, r] of rb) { if (!ra.has(k)) push('added', 'rules', `Rule "${r.name}"`); else if (stable(ra.get(k)) !== stable(r)) push('changed', 'rules', `Rule "${r.name}"`); }
  for (const [k, r] of ra) if (!rb.has(k)) push('removed', 'rules', `Rule "${r.name}"`);
  if (!changes.some((c) => c.area === 'rules') && stable(A.rules.map((r) => r.name)) !== stable(B.rules.map((r) => r.name))) push('changed', 'rules', 'Rule order');

  for (const k of ['trusted', 'untrusted', 'satire']) {
    const sa = new Set(A.credibility[k] || []); const sb = new Set(B.credibility[k] || []);
    for (const d of sb) if (!sa.has(d)) push('added', 'credibility', `${k}: ${d}`);
    for (const d of sa) if (!sb.has(d)) push('removed', 'credibility', `${k}: ${d}`);
  }

  const flat = (cfg) => {
    const folders = new Map(); const sources = new Map();
    const walk = (list, trail) => {
      for (const f of list) {
        const p = [...trail, f.name].join(' / ');
        folders.set(p, stable({ tags: f.tags || [] }));
        const used = new Map();
        for (const s of f.sources) {
          const base = `${p} :: ${s.name || s.url || s.channel || s.query || ''}`;
          const n = used.get(base) || 0; used.set(base, n + 1);
          sources.set(`${base}#${n}`, { s, path: p });
        }
        walk(f.folders || [], [...trail, f.name]);
      }
    };
    walk(cfg.folders, []);
    return { folders, sources };
  };
  const fa = flat(A); const fb = flat(B);
  for (const [p, t] of fb.folders) { if (!fa.folders.has(p)) push('added', 'folders', `Folder "${p}"`); else if (fa.folders.get(p) !== t) push('changed', 'folders', `Folder tags "${p}"`); }
  for (const p of fa.folders.keys()) if (!fb.folders.has(p)) push('removed', 'folders', `Folder "${p}"`);
  for (const [k, v] of fb.sources) { if (!fa.sources.has(k)) push('added', 'sources', `Source "${v.s.name || v.s.url}"`); else if (stable(fa.sources.get(k).s) !== stable(v.s)) push('changed', 'sources', `Source "${v.s.name || v.s.url}"`); }
  for (const [k, v] of fa.sources) if (!fb.sources.has(k)) push('removed', 'sources', `Source "${v.s.name || v.s.url}"`);

  return { count: changes.length, changes };
}

// ---------------------------------------------------------------- validation paths

/**
 * Map a validator path such as `folders[0].folders[1].sources[2].url` back to the model.
 * -> { kind: 'source'|'folder'|'rule'|'rules'|'settings'|'credibility'|'folders', id?, field? } or null
 */
export function resolvePath(config, path) {
  const toks = [...String(path ?? '').matchAll(/([A-Za-z_]+)(?:\[(\d+)\])?/g)].map((m) => ({ k: m[1], i: m[2] == null ? null : Number(m[2]) }));
  if (!toks.length) return null;
  const [t0, ...rest] = toks;
  if (t0.k === 'settings') return { kind: 'settings', field: rest[0]?.k };
  if (t0.k === 'credibility') return { kind: 'credibility', field: rest[0]?.k };
  if (t0.k === 'rules') {
    const r = t0.i == null ? null : config.rules[t0.i];
    return r ? { kind: 'rule', id: r._id, field: rest[0]?.k } : { kind: 'rules' };
  }
  if (t0.k === 'folders') {
    let list = config.folders; let folder = null;
    for (let idx = 0; idx < toks.length; idx++) {
      const t = toks[idx];
      if (t.k === 'folders') {
        folder = t.i == null ? null : list[t.i];
        if (!folder) return { kind: 'folders' };
        list = folder.folders || [];
      } else if (t.k === 'sources') {
        const s = t.i == null || !folder ? null : folder.sources[t.i];
        if (!s) return folder ? { kind: 'folder', id: folder._id } : { kind: 'folders' };
        return { kind: 'source', id: s._id, field: toks.slice(idx + 1).map((x) => x.k).join('.') || undefined };
      } else return { kind: 'folder', id: folder._id, field: t.k };
    }
    return folder ? { kind: 'folder', id: folder._id } : { kind: 'folders' };
  }
  return null;
}
