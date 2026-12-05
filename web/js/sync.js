// Sync engine: container API (auto-detected), private GitHub Gist, file export/import.
// All targets exchange the same state blob and merge with lib/state.js mergeState.

import { store } from './store.js';
import { mergeState, normalizeState, sameState } from './lib/state.js';
import { debounce } from './dom.js';

const META_KEY = 'signaldesk:sync:v1';
const GIST_FILE = 'signaldesk-sync.json';
const listeners = new Set();

function readMeta() { try { return JSON.parse(localStorage.getItem(META_KEY) || 'null') || {}; } catch { return {}; } }
let meta = {
  container: null,        // null = unknown, true/false after detection
  containerToken: '',
  containerOff: false,
  gistToken: '',
  gistId: '',
  gistLogin: '',
  lastSync: 0,
  lastError: null,
  lastTarget: null,
  ...readMeta(),
};
let syncing = false;
let queued = false;

function saveMeta(patch) {
  meta = { ...meta, ...patch };
  try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* ignore */ }
  for (const fn of listeners) fn(meta);
}

export const syncMeta = () => meta;
export const onSync = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const isSyncing = () => syncing;
export const syncEnabled = () => (meta.container && !meta.containerOff) || !!meta.gistToken;

async function timedFetch(url, opts = {}, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); } finally { clearTimeout(t); }
}

export async function detectContainer() {
  // GitHub Pages and file:// never have the container API; skip the probe (and its 404)
  if (/\.github\.io$/i.test(location.hostname) || location.protocol === 'file:') { saveMeta({ container: false }); return false; }
  try {
    const res = await timedFetch('api/health', { cache: 'no-store', headers: { accept: 'application/json' } }, 5000);
    if (!res.ok) { saveMeta({ container: false }); return false; }
    const j = await res.json();
    const ok = !!(j && (j.mode === 'container' || j.ok));
    saveMeta({ container: ok, containerInfo: { lastCollect: j.lastCollect || null, nextCollect: j.nextCollect || null } });
    return ok;
  } catch {
    saveMeta({ container: false });
    return false;
  }
}

// ---------- container ----------
export function containerHeaders() {
  const h = { accept: 'application/json', 'content-type': 'application/json' };
  if (meta.containerToken) h.authorization = `Bearer ${meta.containerToken}`;
  return h;
}
async function containerPull() {
  const res = await timedFetch('api/sync', { cache: 'no-store', headers: containerHeaders() });
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'The server needs a sync token. Add it below.');
  if (res.status === 404) return null;
  if (!res.ok) throw new SyncError('http', `Server sync failed (HTTP ${res.status}).`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function containerPush(state) {
  const res = await timedFetch('api/sync', { method: 'PUT', headers: containerHeaders(), body: JSON.stringify(state) });
  if (res.status === 401 || res.status === 403) throw new SyncError('auth', 'The server rejected the sync token.');
  if (!res.ok) throw new SyncError('http', `Server sync failed (HTTP ${res.status}).`);
  try { return await res.json(); } catch { return null; }
}

// ---------- gist ----------
function gh(path, opts = {}) {
  return timedFetch(`https://api.github.com${path}`, {
    ...opts,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${meta.gistToken}`, 'x-github-api-version': '2022-11-28', ...(opts.body ? { 'content-type': 'application/json' } : {}) },
  });
}
async function ghCheck(res) {
  if (res.status === 401) throw new SyncError('auth', 'GitHub rejected the token. Create a new one with the "gist" scope.');
  if (res.status === 403) throw new SyncError('auth', 'GitHub refused access (rate limit, or the token lacks the "gist" scope).');
  if (!res.ok) throw new SyncError('http', `GitHub error (HTTP ${res.status}).`);
  return res.json();
}
async function findOrCreateGist() {
  if (meta.gistId) {
    const res = await gh(`/gists/${meta.gistId}`);
    if (res.ok) return res.json();
    if (res.status !== 404) await ghCheck(res);
  }
  for (let page = 1; page <= 5; page++) {
    const list = await ghCheck(await gh(`/gists?per_page=100&page=${page}`));
    const g = list.find((x) => x.files && x.files[GIST_FILE]);
    if (g) { saveMeta({ gistId: g.id, gistLogin: g.owner?.login || '' }); return ghCheck(await gh(`/gists/${g.id}`)); }
    if (list.length < 100) break;
  }
  const created = await ghCheck(await gh('/gists', {
    method: 'POST',
    body: JSON.stringify({ description: 'SignalNews reader state (read, starred, tags). Managed by the app.', public: false, files: { [GIST_FILE]: { content: JSON.stringify(normalizeState(store.state)) } } }),
  }));
  saveMeta({ gistId: created.id, gistLogin: created.owner?.login || '' });
  return created;
}
async function gistPull() {
  const g = await findOrCreateGist();
  const f = g.files?.[GIST_FILE];
  if (!f) return null;
  let content = f.content;
  if (f.truncated && f.raw_url) content = await (await timedFetch(f.raw_url)).text();
  try { return JSON.parse(content); } catch { return null; }
}
async function gistPush(state) {
  await ghCheck(await gh(`/gists/${meta.gistId}`, { method: 'PATCH', body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(state) } } }) }));
}

class SyncError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

/** Pull, merge, push to every configured target. */
export async function syncNow({ reason = 'manual' } = {}) {
  if (syncing) { queued = true; return; }
  if (!navigator.onLine) { saveMeta({ lastError: 'Offline. Changes are saved on this device and will sync when you reconnect.' }); return; }
  const targets = [];
  if (meta.container && !meta.containerOff) targets.push(['container', containerPull, containerPush]);
  if (meta.gistToken) targets.push(['gist', gistPull, gistPush]);
  if (!targets.length) return;
  syncing = true;
  for (const fn of listeners) fn(meta);
  let error = null;
  try {
    for (const [name, pull, push] of targets) {
      try {
        const remote = await pull();
        if (remote) store.merge(remote);
        const merged = mergeState(store.state, null);
        if (!remote || !sameState(merged, remote)) {
          const echoed = await push(merged);
          if (echoed && typeof echoed === 'object' && echoed.v) store.merge(echoed);
        }
      } catch (e) {
        error = `${name === 'gist' ? 'GitHub Gist' : 'Server'}: ${e instanceof SyncError ? e.message : (e?.name === 'AbortError' ? 'timed out' : 'could not connect')}`;
      }
    }
  } finally {
    syncing = false;
    saveMeta({ lastSync: error ? meta.lastSync : Date.now(), lastError: error, lastTarget: reason });
    if (queued) { queued = false; setTimeout(() => syncNow({ reason: 'queued' }), 500); }
  }
}

export const scheduleSync = debounce(() => { dirty = false; syncNow({ reason: 'change' }); }, 4000);

export function configure(patch) {
  saveMeta(patch);
}

export function disconnectGist() { saveMeta({ gistToken: '', gistId: '', gistLogin: '', lastError: null }); }

// ---------- file export / import ----------
export function exportState() {
  const blob = new Blob([JSON.stringify(normalizeState(store.state), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const d = new Date();
  a.download = `signalnews-state-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function importState(file) {
  const text = await file.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || (!parsed.read && !parsed.starred && !parsed.v)) throw new Error('That file does not look like a SignalNews state export.');
  const before = JSON.stringify(store.state);
  store.merge(parsed);
  return JSON.stringify(store.state) !== before;
}

let dirty = false;
export function initSync() {
  const kick = () => { if (syncEnabled()) syncNow({ reason: 'auto' }); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kick();
    else if (dirty && syncEnabled()) { dirty = false; scheduleSync.flush(); } // push pending changes before the tab sleeps
  });
  window.addEventListener('online', kick);
  store.subscribe((kind) => { if (kind !== 'merge' && kind !== 'local' && syncEnabled()) { dirty = true; scheduleSync(); } });
  detectContainer().then(kick);
  if (meta.gistToken) kick();
}
