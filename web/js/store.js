// Persistent user state (synced) + local-only UI memory. Wraps lib/state.js.

import {
  STATE_KEY, emptyState, normalizeState, mergeState, setFlag, isFlag, bumpOpen, setUserTags, getUserTags,
  setPrefs, upsertSavedSearch, deleteSavedSearch, liveSavedSearches, randomId, compactState,
} from './lib/state.js';

const LOCAL_KEY = 'signaldesk:local:v1';     // device-only UI memory (not synced)
const DAYS_KEY = 'signaldesk:itemdays:v1';   // itemId -> shard date hints for saved/opened items

function readJSON(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
function writeJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } }

const listeners = new Set();
let state = normalizeState(readJSON(STATE_KEY));
if (!state.deviceId) state.deviceId = randomId();
let local = { range: '7d', savedRange: 'all', sorts: {}, onboarded: false, lastVisit: 0, prevVisit: 0, collapsed: {}, recentQueries: [], queue: [], listenIndex: 0, ...(readJSON(LOCAL_KEY) || {}) };
let dayHints = readJSON(DAYS_KEY) || {};

// "new since last visit": a visit counts once per 30 minutes of absence
(() => {
  const now = Date.now();
  if (!local.lastVisit || now - local.lastVisit > 30 * 60000) local.prevVisit = local.lastVisit || 0;
  local.lastVisit = now;
  writeJSON(LOCAL_KEY, local);
})();

function emit(kind, detail) { for (const fn of listeners) { try { fn(kind, detail); } catch (e) { console.error(e); } } }

function persist(kind, detail) {
  const ok = writeJSON(STATE_KEY, state);
  if (!ok) {
    // quota: drop old tombstones and try again
    state = compactState(state, Date.now() - 45 * 86400000);
    writeJSON(STATE_KEY, state);
  }
  emit(kind, detail);
}

export const store = {
  get state() { return state; },
  get local() { return local; },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  isRead: (id) => isFlag(state, 'read', id),
  isStarred: (id) => isFlag(state, 'starred', id),
  isLater: (id) => isFlag(state, 'later', id),
  opens: (id) => state.opens[id] || 0,
  userTags: (id) => getUserTags(state, id),
  savedSearches: () => liveSavedSearches(state),
  prefs: () => state.prefs,

  setFlag(map, ids, on) {
    const list = Array.isArray(ids) ? ids : [ids];
    const now = Date.now();
    for (const id of list) state = setFlag(state, map, id, on, now);
    persist('flags', { map, ids: list, on });
  },
  /** Restore exact previous values (undo). */
  restoreFlags(map, prev) {
    state = { ...state, [map]: { ...state[map] }, updatedAt: Date.now() };
    const now = Date.now();
    for (const [id, v] of Object.entries(prev)) {
      // re-stamp so the restore wins over the change on other devices
      state[map][id] = v > 0 ? now : -now;
    }
    persist('flags', { map, ids: Object.keys(prev) });
  },
  snapshotFlags(map, ids) {
    const out = {};
    for (const id of ids) out[id] = state[map][id] ?? 0;
    return out;
  },
  toggle(map, id) { const on = !isFlag(state, map, id); this.setFlag(map, id, on); return on; },
  open(id) { state = bumpOpen(state, id); persist('opens', { id }); },
  setTags(id, tags) { state = setUserTags(state, id, tags); persist('tags', { id }); },
  setPrefs(patch) { state = setPrefs(state, patch); persist('prefs', patch); },
  saveSearch(s) { state = upsertSavedSearch(state, s); persist('saved', s); },
  deleteSearch(id) { state = deleteSavedSearch(state, id); persist('saved', { id }); },

  /** Merge a remote state in (sync). Returns true when local data changed. */
  merge(remote) {
    const before = JSON.stringify(state);
    state = mergeState(state, remote);
    const changed = JSON.stringify(state) !== before;
    if (changed) persist('merge');
    return changed;
  },
  replace(next) { state = normalizeState(next, state.deviceId); persist('merge'); },
  reset() { state = emptyState(state.deviceId); persist('merge'); },

  setLocal(patch) { local = { ...local, ...patch }; writeJSON(LOCAL_KEY, local); emit('local', patch); },

  hintDay(id, day) {
    if (!id || !day || dayHints[id] === day) return;
    dayHints[id] = day;
    const keys = Object.keys(dayHints);
    if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete dayHints[k];
    writeJSON(DAYS_KEY, dayHints);
  },
  dayHint: (id) => dayHints[id] || null,

  allUserTags() {
    const set = new Map();
    for (const v of Object.values(state.userTags)) for (const t of v.tags || []) set.set(t, (set.get(t) || 0) + 1);
    return [...set.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  },
  flaggedIds(map) {
    return Object.entries(state[map]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  },
};

// other tabs: pick up changes
window.addEventListener('storage', (e) => {
  if (e.key === STATE_KEY && e.newValue) {
    try { state = mergeState(state, JSON.parse(e.newValue)); emit('merge'); } catch { /* ignore */ }
  }
});
