// Data access: index.json, day shards (items) and content shards, cached in memory.
// Relative URLs only so the app works under a subpath (GitHub Pages) and at / (container).

import { store } from './store.js';

const shardCache = new Map();    // date -> Promise<items[]>
const contentCache = new Map();  // date -> Promise<object>
const byId = new Map();          // id -> item
let index = null;
let indexPromise = null;
export const sourcesById = new Map();
export const folderOfSource = new Map();

export class DataError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

async function getJSON(url, { fresh = false } = {}) {
  let res;
  try {
    res = await fetch(url, { cache: fresh ? 'no-cache' : 'default' });
  } catch (e) {
    throw new DataError('offline', `Could not reach ${url}`);
  }
  if (res.status === 404) throw new DataError('missing', `${url} not found`);
  if (!res.ok) throw new DataError('http', `${url}: HTTP ${res.status}`);
  try { return await res.json(); } catch { throw new DataError('corrupt', `${url} is not valid JSON`); }
}

export function getIndex() { return index; }

export function loadIndex({ fresh = false } = {}) {
  if (indexPromise && !fresh) return indexPromise;
  indexPromise = getJSON('data/index.json', { fresh }).then((idx) => {
    if (!idx || typeof idx !== 'object' || !Array.isArray(idx.days)) throw new DataError('corrupt', 'index.json has an unexpected shape');
    const changed = !index || index.generatedAt !== idx.generatedAt;
    index = normaliseIndex(idx);
    if (changed && fresh) { shardCache.clear(); contentCache.clear(); byId.clear(); }
    return { index, changed };
  }).catch((e) => { indexPromise = null; throw e; });
  return indexPromise;
}

function normaliseIndex(idx) {
  idx.folders = Array.isArray(idx.folders) ? idx.folders : [];
  idx.sources = Array.isArray(idx.sources) ? idx.sources : [];
  idx.tags = Array.isArray(idx.tags) ? idx.tags : [];
  idx.days = idx.days.filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  idx.retentionDays = Number(idx.retentionDays) || 30;
  sourcesById.clear(); folderOfSource.clear();
  for (const s of idx.sources) { if (s?.id) { sourcesById.set(s.id, s); folderOfSource.set(s.id, s.folder || ''); } }
  return idx;
}

function shardUrl(day) { return day.items || `items/${day.date}.json`; }
function contentUrl(day) { return day.content || `content/${day.date}.json`; }

function loadShard(day) {
  if (shardCache.has(day.date)) return shardCache.get(day.date);
  const p = getJSON(`data/${shardUrl(day)}`).then((json) => {
    const items = Array.isArray(json?.items) ? json.items.filter((it) => it && typeof it.id === 'string') : [];
    for (const it of items) {
      it._day = day.date;
      if (!Array.isArray(it.tags)) it.tags = [];
      if (!byId.has(it.id)) byId.set(it.id, it);
    }
    return items;
  }).catch((e) => { shardCache.delete(day.date); throw e; });
  shardCache.set(day.date, p);
  return p;
}

export const isLoaded = (date) => shardCache.has(date);

/**
 * Load the given day entries with limited concurrency. Failed shards are skipped
 * (reported through onError) so one bad file does not blank the app.
 */
export async function ensureDays(days, { onProgress, onError, concurrency = 4 } = {}) {
  const list = [...days];
  let done = 0;
  const results = new Map();
  const worker = async () => {
    while (list.length) {
      const d = list.shift();
      try { results.set(d.date, await loadShard(d)); } catch (e) { onError?.(d, e); results.set(d.date, []); }
      done++;
      onProgress?.(done, days.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, days.length || 1) }, worker));
  return days.flatMap((d) => results.get(d.date) || []);
}

/** All loaded items, deduped. */
export function loadedItems() { return [...byId.values()]; }
export function getItem(id) { return byId.get(id) || null; }

/** Find an item anywhere in the retained window (uses date hints first). */
export async function findItem(id) {
  if (byId.has(id)) return byId.get(id);
  if (!index) return null;
  const hint = store.dayHint(id);
  const order = [...index.days];
  if (hint) order.sort((a, b) => (a.date === hint ? -1 : b.date === hint ? 1 : 0));
  for (const d of order) {
    try { await loadShard(d); } catch { /* skip */ }
    if (byId.has(id)) return byId.get(id);
  }
  return null;
}

/** Load the shards that contain these ids (hints first, then everything if needed). */
export async function ensureIds(ids, opts = {}) {
  if (!index) return;
  const missing = ids.filter((id) => !byId.has(id));
  if (!missing.length) return;
  const hinted = new Set(missing.map((id) => store.dayHint(id)).filter(Boolean));
  const first = index.days.filter((d) => hinted.has(d.date));
  if (first.length) await ensureDays(first, opts);
  if (ids.some((id) => !byId.has(id))) await ensureDays(index.days.filter((d) => !shardCache.has(d.date)), opts);
}

export async function loadContent(item) {
  if (!item?._day || !index) return null;
  const day = index.days.find((d) => d.date === item._day) || { date: item._day };
  if (!contentCache.has(day.date)) {
    const p = getJSON(`data/${contentUrl(day)}`).catch((e) => { contentCache.delete(day.date); throw e; });
    contentCache.set(day.date, p);
  }
  const all = await contentCache.get(day.date);
  return all?.[item.id] || null;
}

export function sourceOf(item) { return sourcesById.get(item?.sourceId) || null; }

export function sourceName(item) {
  const s = sourceOf(item);
  return s?.name || item?.sourceId || 'Unknown source';
}

/** Display outlet: aggregator items show the original outlet ("Reuters via Google News"). */
export function outletOf(item) {
  const s = sourceOf(item);
  if (item?.origin?.name && s && ['google-news', 'hackernews', 'reddit'].includes(s.type)) {
    return { name: item.origin.name, via: s.name, key: `o:${item.origin.domain || item.origin.name}` };
  }
  return { name: s?.name || item?.sourceId || 'Unknown', via: null, key: `s:${item?.sourceId}` };
}

/** Walk folder tree. */
export function walkFolders(fn, nodes = index?.folders || [], depth = 0) {
  for (const f of nodes) { fn(f, depth); if (f.children?.length) walkFolders(fn, f.children, depth + 1); }
}
export function findFolder(path) {
  let found = null;
  walkFolders((f) => { if (f.path === path) found = f; });
  return found;
}
