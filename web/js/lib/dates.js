// Time ranges and date formatting in the user's LOCAL timezone. Pure (no DOM).
// All "day" arithmetic uses the local calendar (new Date(y, m, d + n)), never
// fixed 24h offsets, so ranges stay correct across daylight-saving changes.

export const RANGE_KEYS = ['today', 'yesterday', '7d', '30d', 'all'];
export const RANGE_LABELS = {
  today: 'Today', yesterday: 'Yesterday', '7d': 'Last 7 days', '30d': 'Last 30 days',
  all: 'All retained', custom: 'Custom range',
};

const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const toDate = (v) => (v instanceof Date ? new Date(v.getTime()) : new Date(v));
const valid = (d) => d instanceof Date && !Number.isNaN(d.getTime());

export function startOfLocalDay(d) {
  const x = toDate(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}
export function addLocalDays(d, n) {
  const x = toDate(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate() + n, x.getHours(), x.getMinutes(), x.getSeconds(), x.getMilliseconds());
}
/** 'YYYY-MM-DD' of the local calendar day. */
export function localDayKey(d) {
  const x = toDate(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}
/** 'YYYY-MM-DD' of the UTC day (the collector's shard key). */
export function utcDayKey(d) {
  const x = toDate(d);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}
/** Parse 'YYYY-MM-DD' as LOCAL midnight. Returns null when invalid. */
export function parseLocalDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const y = +m[1]; const mo = +m[2] - 1; const da = +m[3];
  const d = new Date(y, mo, da);
  if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== da) return null;
  return d;
}

/**
 * Resolve a range spec into concrete instants.
 * spec: 'today' | 'yesterday' | '7d' | '30d' | 'all' | { key: 'custom', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' }
 * Returns { key, from: Date|null, to: Date|null, label }. `to` is exclusive.
 */
export function resolveRange(spec, now = new Date(), { retentionDays = 30 } = {}) {
  const n = toDate(now);
  const today = startOfLocalDay(n);
  const tomorrow = addLocalDays(today, 1);
  const key = typeof spec === 'object' && spec ? spec.key : spec;
  switch (key) {
    case 'today': return { key, from: today, to: tomorrow, label: RANGE_LABELS.today };
    case 'yesterday': return { key, from: addLocalDays(today, -1), to: today, label: RANGE_LABELS.yesterday };
    case '7d': return { key, from: addLocalDays(today, -6), to: tomorrow, label: RANGE_LABELS['7d'] };
    case '30d': return { key, from: addLocalDays(today, -29), to: tomorrow, label: RANGE_LABELS['30d'] };
    case 'custom': {
      let from = parseLocalDate(spec.from); let to = parseLocalDate(spec.to);
      if (from && to && to < from) [from, to] = [to, from];
      const toEx = to ? addLocalDays(to, 1) : tomorrow;
      return { key, from: from || null, to: toEx, label: customLabel(from, to) };
    }
    case 'all':
    default: {
      const days = Math.max(1, Math.min(3650, Number(retentionDays) || 30));
      return { key: 'all', from: addLocalDays(today, -(days + 1)), to: null, label: RANGE_LABELS.all };
    }
  }
}

function customLabel(from, to) {
  const f = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  if (from && to) return from.getTime() === to.getTime() ? f(from) : `${f(from)} – ${f(to)}`;
  if (from) return `Since ${f(from)}`;
  if (to) return `Until ${f(to)}`;
  return RANGE_LABELS.custom;
}

export function inRange(range, iso) {
  const t = toDate(iso).getTime();
  if (Number.isNaN(t)) return false;
  if (range.from && t < range.from.getTime()) return false;
  if (range.to && t >= range.to.getTime()) return false;
  return true;
}

/**
 * Which UTC day shards overlap the range. `days` is index.json days[] (newest first)
 * or an array of 'YYYY-MM-DD'. Returns the matching entries in the same order.
 */
export function shardsForRange(range, days) {
  const list = Array.isArray(days) ? days : [];
  return list.filter((d) => {
    const key = typeof d === 'string' ? d : d?.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return false;
    const start = Date.parse(`${key}T00:00:00Z`);
    const end = start + DAY_MS;
    if (range.from && end <= range.from.getTime()) return false;
    if (range.to && start >= range.to.getTime()) return false;
    return true;
  });
}

/** Item timestamp used for ranges/sorting. */
export function itemTime(item) {
  const t = Date.parse(item?.published || item?.fetched || '');
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Compact relative time for list rows: 'now', '5m', '3h', 'Yesterday', 'Tue', '12 Nov', '12 Nov 2025'.
 */
export function relativeTime(iso, now = new Date()) {
  const d = toDate(iso); const n = toDate(now);
  if (!valid(d)) return '';
  const diff = n.getTime() - d.getTime();
  if (diff < 0) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (diff < 60000) return 'now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  const today = startOfLocalDay(n);
  if (d >= today) return `${Math.floor(diff / 3600000)}h`;
  if (d >= addLocalDays(today, -1)) return 'Yesterday';
  if (d >= addLocalDays(today, -6)) return d.toLocaleDateString(undefined, { weekday: 'short' });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Accessible long form: 'Thursday 4 December 2026, 06:10'. */
export function longDateTime(iso) {
  const d = toDate(iso);
  if (!valid(d)) return '';
  return d.toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** 'Synced 2 minutes ago' style phrase. */
export function agoPhrase(ts, now = Date.now()) {
  if (!ts) return 'never';
  const s = Math.round((toDate(now).getTime() - toDate(ts).getTime()) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** Parse relative spans like '7d', '12h', '2w', '1m' into milliseconds; null if invalid. */
export function parseSpan(s) {
  const m = /^(\d{1,4})([hdwmy])$/i.exec(String(s ?? '').trim());
  if (!m) return null;
  const n = +m[1];
  const unit = { h: 3600000, d: DAY_MS, w: 7 * DAY_MS, m: 30 * DAY_MS, y: 365 * DAY_MS }[m[2].toLowerCase()];
  return n * unit;
}

/** 'MM:SS' or 'H:MM:SS' for media durations (seconds). */
export function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

/** Rough reading time in minutes for plain text. */
export function readingMinutes(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 230));
}
