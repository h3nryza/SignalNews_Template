// Persistence: read previous data/, merge by id, prune by retention, shard by UTC date.
import { promises as fs } from 'node:fs';
import path from 'node:path';

const DAY = /^\d{4}-\d{2}-\d{2}\.json$/;

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

export async function loadPrevious(outDir) {
  const items = new Map();
  const content = new Map();
  const index = await readJson(path.join(outDir, 'index.json'));
  let files = [];
  try { files = (await fs.readdir(path.join(outDir, 'items'))).filter((f) => DAY.test(f)); } catch { /* none */ }
  for (const f of files) {
    const j = await readJson(path.join(outDir, 'items', f));
    for (const it of j?.items ?? []) if (it?.id) items.set(it.id, it);
    const c = await readJson(path.join(outDir, 'content', f));
    if (c && typeof c === 'object') for (const [id, v] of Object.entries(c)) content.set(id, v);
  }
  return { items, content, index };
}

export const shardDate = (item) => (item.published ?? item.fetched).slice(0, 10);

/** Merge a new item over a previous one: new fields win, earliest `fetched` survives. */
export function mergeItem(prev, next) {
  if (!prev) return next;
  const merged = { ...next };
  merged.fetched = prev.fetched && prev.fetched < next.fetched ? prev.fetched : next.fetched;
  if (!next.published || next._undated) merged.published = prev.published ?? next.published;
  merged.hasContent = Boolean(next.hasContent || prev.hasContent);
  merged.hasTranscript = Boolean(next.hasTranscript || prev.hasTranscript);
  if (!merged.image && prev.image) merged.image = prev.image;
  return merged;
}

/** Fix dates and drop items older than the retention window. Returns kept items. */
export function pruneItems(items, { retentionDays, now }) {
  const cutoff = now.getTime() - retentionDays * 86400000;
  const nowIso = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const kept = [];
  for (const it of items) {
    delete it._undated;
    if (!it.published) it.published = it.fetched;
    if (it.published > nowIso) it.published = it.fetched > nowIso ? nowIso : it.fetched; // clamp future dates
    if (new Date(it.published).getTime() < cutoff) continue;
    kept.push(it);
  }
  return kept;
}

export function shardItems(items) {
  const byDay = new Map();
  for (const it of items) {
    const d = shardDate(it);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(it);
  }
  for (const list of byDay.values()) list.sort((a, b) => (b.published < a.published ? -1 : b.published > a.published ? 1 : a.id < b.id ? -1 : 1));
  return byDay;
}

async function writeJson(file, obj) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(obj));
  await fs.rename(tmp, file);
}

/** Write items/, content/ and index.json. Deletes shard files that are no longer present. */
export async function writeData(outDir, { items, content, index }) {
  await fs.mkdir(path.join(outDir, 'items'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'content'), { recursive: true });
  const byDay = shardItems(items);
  const days = [];
  for (const date of [...byDay.keys()].sort().reverse()) {
    const list = byDay.get(date);
    await writeJson(path.join(outDir, 'items', `${date}.json`), { date, items: list });
    const c = {};
    for (const it of list) if (content.has(it.id)) c[it.id] = content.get(it.id);
    await writeJson(path.join(outDir, 'content', `${date}.json`), c);
    days.push({ date, count: list.length, items: `items/${date}.json`, content: `content/${date}.json` });
  }
  for (const dir of ['items', 'content']) {
    for (const f of await fs.readdir(path.join(outDir, dir))) {
      if ((DAY.test(f) && !byDay.has(f.slice(0, 10))) || f.endsWith('.tmp')) await fs.rm(path.join(outDir, dir, f), { force: true });
    }
  }
  index.days = days;
  await writeJson(path.join(outDir, 'index.json'), index);
  return days;
}
