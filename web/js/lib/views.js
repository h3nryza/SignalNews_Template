// List shaping: cluster collapse, sorting, Trending / Most read / Briefing selection. Pure.
//
// A "row" is { key, lead, members } where lead is the item shown and members are every
// loaded item of the same story cluster (lead included), one per outlet.

import { itemTime } from './dates.js';

export const SORTS = {
  importance: 'Importance', newest: 'Newest', trending: 'Trending', mostread: 'Most read', credibility: 'Credibility',
};

const HOUR = 3600000;
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const importanceOf = (it) => num(it?.scores?.importance, 0);
export const credibilityOf = (it) => num(it?.scores?.credibility, 50);
export const clusterSize = (it) => Math.max(1, num(it?.cluster?.size, 1));

/** Pick the best version of a story to lead a cluster row. */
export function leadScore(it) {
  return importanceOf(it) * 0.5 + credibilityOf(it) * 0.5 + (it?.hasContent ? 3 : 0) + (it?.image ? 1 : 0);
}

/** Group items into rows by cluster id (size > 1); keeps first-seen order of clusters. */
export function groupClusters(items, { collapse = true } = {}) {
  const rows = [];
  const byKey = new Map();
  for (const it of items || []) {
    if (!it) continue;
    const cid = collapse && it.cluster && clusterSize(it) > 1 && it.cluster.id ? `c:${it.cluster.id}` : `i:${it.id}`;
    let row = byKey.get(cid);
    if (!row) { row = { key: cid, lead: it, members: [] }; byKey.set(cid, row); rows.push(row); }
    if (!row.members.some((m) => m.id === it.id)) row.members.push(it);
  }
  for (const row of rows) {
    if (row.members.length > 1) {
      row.members.sort((a, b) => leadScore(b) - leadScore(a) || itemTime(b) - itemTime(a));
      row.lead = row.members[0];
    }
  }
  return rows;
}

export const rowSize = (row) => Math.max(clusterSize(row.lead), new Set(row.members.map((m) => m.sourceId)).size);
export const rowNewest = (row) => Math.max(...row.members.map(itemTime));
export const rowImportance = (row) => Math.max(...row.members.map(importanceOf));

/** "Published most": outlets x recency decay (half weight at ~36h). */
export function trendingScore(row, now = Date.now()) {
  const ageH = Math.max(0, (num(+now) - rowNewest(row)) / HOUR);
  return rowSize(row) * (1 / (1 + ageH / 36)) + rowImportance(row) / 1000;
}

/** Local + synced open counts first, then external popularity (HN points, views...). */
export function mostReadScore(row, opens = {}) {
  const o = row.members.reduce((s, m) => s + num(opens?.[m.id], 0), 0);
  const pop = Math.max(0, ...row.members.map((m) => num(m.popularity?.score, 0)));
  return o * 100 + Math.log10(1 + pop) * 10;
}

/** Briefing: important + corroborated + fresh. */
export function briefingScore(row, now = Date.now()) {
  const ageH = Math.max(0, (num(+now) - rowNewest(row)) / HOUR);
  const size = rowSize(row);
  const cred = Math.max(...row.members.map(credibilityOf));
  const freshness = ageH <= 24 ? 1 : ageH <= 48 ? 0.75 : 0.4 / (1 + (ageH - 48) / 48);
  const highlight = row.members.some((m) => m.highlight) ? 8 : 0;
  const credPenalty = cred < 40 ? 25 : 0;
  return (rowImportance(row) + Math.min(5, size - 1) * 6 + highlight - credPenalty) * freshness;
}

export function sortRows(rows, sort = 'newest', { now = Date.now(), opens = {} } = {}) {
  const list = [...(rows || [])];
  const by = {
    newest: (a, b) => rowNewest(b) - rowNewest(a),
    importance: (a, b) => rowImportance(b) - rowImportance(a) || rowNewest(b) - rowNewest(a),
    credibility: (a, b) => credibilityOf(b.lead) - credibilityOf(a.lead) || rowNewest(b) - rowNewest(a),
    trending: (a, b) => trendingScore(b, now) - trendingScore(a, now) || rowNewest(b) - rowNewest(a),
    mostread: (a, b) => mostReadScore(b, opens) - mostReadScore(a, opens) || rowNewest(b) - rowNewest(a),
  }[sort] || ((a, b) => rowNewest(b) - rowNewest(a));
  return list.sort(by);
}

/**
 * Briefing sections. Returns { top: rows, folders: [{ name, rows }] }.
 * topCount stories overall, then perFolder per top-level folder (not repeating top stories).
 */
export function selectBriefing(items, { now = Date.now(), folderOf = () => null, topCount = 8, perFolder = 3, folderOrder = [] } = {}) {
  const rows = groupClusters(items);
  const scored = rows.map((r) => ({ r, s: briefingScore(r, now) })).sort((a, b) => b.s - a.s || rowNewest(b.r) - rowNewest(a.r));
  const top = scored.slice(0, topCount).map((x) => x.r);
  // The lead slot is a large picture tile: if the top story has no picture, promote the
  // highest-ranked of the next two that has one (importance order otherwise unchanged).
  const hasPicture = (r) => !!(r.lead.image || r.lead.media?.thumbnail);
  if (top.length > 1 && !hasPicture(top[0])) {
    const i = top.slice(1, 3).findIndex(hasPicture);
    if (i >= 0) top.unshift(...top.splice(i + 1, 1));
  }
  const used = new Set(top.map((r) => r.key));
  const groups = new Map();
  for (const name of folderOrder) groups.set(name, []);
  for (const { r } of scored) {
    if (used.has(r.key)) continue;
    const f = topFolder(folderOf(r.lead.sourceId));
    if (!f) continue;
    if (!groups.has(f)) groups.set(f, []);
    const g = groups.get(f);
    if (g.length < perFolder) g.push(r);
  }
  return { top, folders: [...groups.entries()].filter(([, g]) => g.length).map(([name, g]) => ({ name, rows: g })) };
}

/** A video clip: an item of type video, or anything carrying a YouTube player. */
export const isVideo = (it) => !!it && (it.type === 'video' || it.media?.kind === 'youtube');

/**
 * How many Top stories fill whole grid rows when the lead takes a 2 x 2 block (cols >= 3) or a
 * full row (cols = 2): the briefing never ends on a ragged half-empty row. One column: the classic 8.
 */
export function briefingTopCount(cols) {
  const c = Math.max(1, Math.floor(Number(cols) || 1));
  if (c === 1) return 8;
  const minOthers = 6;
  let others = c === 2 ? 0 : 2 * c - 4;
  while (others < minOthers) others += c;
  return others + 1;
}


export function topFolder(path) {
  if (!path) return null;
  return String(path).split('/')[0] || null;
}

/** Rough count of distinct outlets for a row, honouring aggregator origins. */
export function outletNames(row, sourcesById) {
  const get = (id) => (typeof sourcesById?.get === 'function' ? sourcesById.get(id) : sourcesById?.[id]);
  const names = [];
  const seen = new Set();
  for (const m of row.members) {
    const n = m.origin?.name || get(m.sourceId)?.name || m.sourceId;
    if (!seen.has(n)) { seen.add(n); names.push(n); }
  }
  for (const id of row.lead.cluster?.sources || []) {
    const n = get(id)?.name || id;
    if (!seen.has(n)) { seen.add(n); names.push(n); }
  }
  return names;
}
