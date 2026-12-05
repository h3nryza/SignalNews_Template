// SignalNews client state model + merge (architecture.md section 6).
// Pure: no DOM, no storage. Imported by the reader app and by server/index.mjs.
//
// Shape:
// { v, updatedAt, deviceId,
//   read/starred/later: { id: ts }   ts > 0 = set at ts; value 0 is a tombstone. We also
//                                    accept negative timestamps (-ts) as a timed tombstone,
//                                    so "unset at time T" can beat "set at time T-1".
//   userTags: { id: { tags: [], t } },
//   opens: { id: count },              merge = max
//   savedSearches: [ { id, name, query, pinned, t, deleted? } ],
//   prefs: { theme, density, view, voice, rate, t, ...} }

export const STATE_KEY = 'signaldesk:state:v1';
export const FLAG_MAPS = ['read', 'starred', 'later'];

const DEFAULT_PREFS = Object.freeze({
  theme: 'system', density: 'comfortable', view: 'list', voice: null, rate: 1, t: 0,
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const safeKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 200
  && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';

export function emptyState(deviceId) {
  return {
    v: 1,
    updatedAt: 0,
    deviceId: typeof deviceId === 'string' && deviceId ? deviceId : randomId(),
    read: {}, starred: {}, later: {}, userTags: {}, opens: {},
    savedSearches: [],
    prefs: { ...DEFAULT_PREFS },
  };
}

export function randomId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  } catch { /* fall through */ }
  let s = '';
  for (let i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Magnitude of a flag timestamp (tombstones may be 0 or negative). */
export function flagTime(v) {
  const n = num(v);
  return n === null ? -Infinity : Math.abs(n);
}
/** Is the flag currently on? */
export function flagOn(v) {
  const n = num(v);
  return n !== null && n > 0;
}

function cleanFlagMap(m) {
  const out = {};
  if (!isObj(m)) return out;
  for (const [k, v] of Object.entries(m)) {
    if (!safeKey(k)) continue;
    const n = num(v);
    if (n === null) continue;
    out[k] = n;
  }
  return out;
}

function mergeFlagMap(a, b) {
  const out = cleanFlagMap(a);
  for (const [k, v] of Object.entries(cleanFlagMap(b))) {
    if (!(k in out)) { out[k] = v; continue; }
    const ta = flagTime(out[k]); const tb = flagTime(v);
    if (tb > ta) out[k] = v;
    // equal time: a tombstone with time wins over "on" (removal is the later intent),
    // otherwise keep a deterministic winner (the larger raw value).
    else if (tb === ta && v !== out[k]) out[k] = (v <= 0 || out[k] <= 0) ? Math.min(v, out[k]) : Math.max(v, out[k]);
  }
  return out;
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    const s = t.trim().toLowerCase().slice(0, 40);
    if (s) seen.add(s);
  }
  return [...seen].slice(0, 50);
}

function mergeUserTags(a, b) {
  const out = {};
  const add = (m) => {
    if (!isObj(m)) return;
    for (const [k, v] of Object.entries(m)) {
      if (!safeKey(k) || !isObj(v)) continue;
      const t = num(v.t) ?? 0;
      const cur = out[k];
      if (!cur || t > cur.t) out[k] = { tags: cleanTags(v.tags), t };
    }
  };
  add(a); add(b);
  return out;
}

function mergeOpens(a, b) {
  const out = {};
  for (const m of [a, b]) {
    if (!isObj(m)) continue;
    for (const [k, v] of Object.entries(m)) {
      if (!safeKey(k)) continue;
      const n = num(v);
      if (n === null || n < 0) continue;
      const c = Math.min(Math.floor(n), 1e6);
      if (!(k in out) || c > out[k]) out[k] = c;
    }
  }
  return out;
}

function mergeSaved(a, b) {
  const byId = new Map();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const s of list) {
      if (!isObj(s) || typeof s.id !== 'string' || !s.id) continue;
      const t = num(s.t) ?? 0;
      const clean = {
        id: s.id.slice(0, 64),
        name: typeof s.name === 'string' ? s.name.slice(0, 120) : 'Saved search',
        query: typeof s.query === 'string' ? s.query.slice(0, 1000) : '',
        pinned: s.pinned !== false,
        t,
      };
      if (s.deleted) clean.deleted = true;
      const cur = byId.get(clean.id);
      if (!cur || t > cur.t) byId.set(clean.id, clean);
    }
  }
  return [...byId.values()].sort((x, y) => (x.name || '').localeCompare(y.name || ''));
}

function cleanPrefs(p) {
  const out = { ...DEFAULT_PREFS };
  if (!isObj(p)) return out;
  for (const [k, v] of Object.entries(p)) {
    if (!safeKey(k)) continue;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
  }
  out.t = num(out.t) ?? 0;
  if (!['system', 'light', 'dark'].includes(out.theme)) out.theme = 'system';
  if (!['comfortable', 'compact'].includes(out.density)) out.density = 'comfortable';
  const r = num(out.rate);
  out.rate = r === null ? 1 : Math.min(2, Math.max(0.75, r));
  return out;
}

function mergePrefs(a, b) {
  const pa = cleanPrefs(a); const pb = cleanPrefs(b);
  return pb.t > pa.t ? pb : pa;
}

/** Normalise any input into a valid state (never throws). */
export function normalizeState(s, deviceId) {
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = null; } }
  const base = emptyState(isObj(s) && typeof s.deviceId === 'string' ? s.deviceId : deviceId);
  if (!isObj(s)) return base;
  return {
    v: 1,
    updatedAt: num(s.updatedAt) ?? 0,
    deviceId: base.deviceId,
    read: cleanFlagMap(s.read),
    starred: cleanFlagMap(s.starred),
    later: cleanFlagMap(s.later),
    userTags: mergeUserTags(s.userTags, null),
    opens: mergeOpens(s.opens, null),
    savedSearches: mergeSaved(s.savedSearches, null),
    prefs: cleanPrefs(s.prefs),
  };
}

/**
 * Merge two states. Per-key last-writer-wins by timestamp; opens = max.
 * Never throws; junk input is treated as empty. The result keeps `a`'s deviceId.
 */
export function mergeState(a, b) {
  try {
    const A = normalizeState(a); const B = normalizeState(b);
    return {
      v: 1,
      updatedAt: Math.max(A.updatedAt, B.updatedAt),
      deviceId: isObj(a) && typeof a.deviceId === 'string' && a.deviceId ? a.deviceId : B.deviceId,
      read: mergeFlagMap(A.read, B.read),
      starred: mergeFlagMap(A.starred, B.starred),
      later: mergeFlagMap(A.later, B.later),
      userTags: mergeUserTags(A.userTags, B.userTags),
      opens: mergeOpens(A.opens, B.opens),
      savedSearches: mergeSaved(A.savedSearches, B.savedSearches),
      prefs: mergePrefs(A.prefs, B.prefs),
    };
  } catch {
    return emptyState();
  }
}

/** True when two states carry the same data (ignores updatedAt/deviceId). */
export function sameState(a, b) {
  const strip = (s) => { const { updatedAt, deviceId, ...rest } = normalizeState(s); return JSON.stringify(rest); };
  return strip(a) === strip(b);
}

// ---- mutation helpers (return new state; pure) ----

export function setFlag(state, map, id, on, now = Date.now()) {
  const s = { ...state, [map]: { ...state[map] }, updatedAt: now };
  s[map][id] = on ? now : -now;
  return s;
}

export function isFlag(state, map, id) {
  return flagOn(state?.[map]?.[id]);
}

export function bumpOpen(state, id, now = Date.now()) {
  const s = { ...state, opens: { ...state.opens }, updatedAt: now };
  s.opens[id] = (s.opens[id] || 0) + 1;
  return s;
}

export function setUserTags(state, id, tags, now = Date.now()) {
  return { ...state, userTags: { ...state.userTags, [id]: { tags: cleanTags(tags), t: now } }, updatedAt: now };
}

export function getUserTags(state, id) {
  return state?.userTags?.[id]?.tags || [];
}

export function setPrefs(state, patch, now = Date.now()) {
  return { ...state, prefs: cleanPrefs({ ...state.prefs, ...patch, t: now }), updatedAt: now };
}

export function upsertSavedSearch(state, search, now = Date.now()) {
  const list = (state.savedSearches || []).filter((s) => s.id !== search.id);
  list.push({ pinned: true, ...search, t: now });
  return { ...state, savedSearches: mergeSaved(list, null), updatedAt: now };
}

export function deleteSavedSearch(state, id, now = Date.now()) {
  const list = (state.savedSearches || []).map((s) => (s.id === id ? { ...s, deleted: true, t: now } : s));
  return { ...state, savedSearches: mergeSaved(list, null), updatedAt: now };
}

export function liveSavedSearches(state) {
  return (state?.savedSearches || []).filter((s) => !s.deleted);
}

/** Drop tombstones and per-item data older than `cutoff` ms to keep the blob small. */
export function compactState(state, cutoff) {
  const s = normalizeState(state);
  for (const m of FLAG_MAPS) {
    for (const [k, v] of Object.entries(s[m])) if (flagTime(v) < cutoff && !flagOn(v)) delete s[m][k];
  }
  return s;
}
