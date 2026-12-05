// Raw feed entry -> Item (architecture.md section 4).
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';

const TRACKING = /^(utm_[\w]*|fbclid|gclid|dclid|msclkid|igshid|yclid|ref|ref_src|ref_url|mc_[\w]*|_hsenc|_hsmi|mkt_tok|cmpid|ocid|spm)$/i;

export function canonicalUrl(url, base) {
  if (!url) return null;
  let u;
  try { u = new URL(String(url).trim(), base); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  const keep = [...u.searchParams.entries()];
  u.search = '';
  keep.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).forEach(([k, v]) => u.searchParams.append(k, v));
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  return u.href;
}

export function itemId(canonicalOrGuid) {
  return createHash('sha1').update(String(canonicalOrGuid)).digest('hex').slice(0, 12);
}

export function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
}

export function decodeEntities(s) {
  if (!s) return '';
  return cheerio.load(`<i>${String(s).replace(/</g, '&lt;')}</i>`, null, false)('i').text();
}

/** HTML (possibly double-escaped) -> plain text. */
export function htmlToText(html) {
  if (!html) return '';
  let s = String(html);
  const strip = (h) => {
    const $ = cheerio.load(`<div>${h}</div>`, null, false);
    $('script,style,noscript').remove();
    $('br').replaceWith('\n');
    $('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,tr').each((_, el) => { $(el).append('\n'); });
    return $('div').first().text();
  };
  let t = strip(s);
  // Double-escaped feeds: "&lt;p&gt;text&lt;/p&gt;" decodes to markup on first pass.
  if (/<\/?[a-z][\w-]*[^>]*>/i.test(t)) t = strip(t);
  if (/&(#\d+|#x[0-9a-f]+|[a-z]{2,8});/i.test(t)) t = decodeEntities(t);
  return t.replace(/ /g, ' ').replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').replace(/\s+/g, ' ').trim();
}

export function truncate(text, max = 400) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

export function firstImgFromHtml(html, base) {
  if (!html) return null;
  const $ = cheerio.load(`<div>${html}</div>`, null, false);
  let found = null;
  $('img').each((_, el) => {
    if (found) return;
    const src = $(el).attr('src') || $(el).attr('data-src');
    const w = Number($(el).attr('width'));
    if (!src || /^data:/.test(src) || (w && w < 40) || /(pixel|tracking|spacer|\/stat\?|feeds\.feedburner\.com.*\.gif)/i.test(src)) return;
    found = src;
  });
  return found ? canonicalImage(found, base) : null;
}

function canonicalImage(src, base) {
  try {
    const u = new URL(src, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
}

export function parseDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') { const d = new Date(v < 1e11 ? v * 1000 : v); return Number.isNaN(d.getTime()) ? null : d; }
  let s = String(v).trim();
  if (/^\d{9,13}$/.test(s)) return parseDate(Number(s));
  let d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    // "Fri, 04 Dec 2026 10:00:00 SAST" and similar unknown zone names: treat as UTC.
    d = new Date(`${s.replace(/\s+[A-Z]{2,5}$/, '')} GMT`);
  }
  return Number.isNaN(d.getTime()) ? null : d;
}

export const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export function parseDuration(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/);
  if (m) return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
  const iso8601 = s.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (iso8601) return Number(iso8601[1] || 0) * 3600 + Number(iso8601[2] || 0) * 60 + Math.round(Number(iso8601[3] || 0));
  return null;
}

export function formatCount(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function popularity(score, noun) {
  if (!Number.isFinite(score)) return null;
  return { score, label: `${formatCount(score)} ${noun}` };
}

/**
 * raw: { title, url, guid, author, summaryHtml|summary, contentHtml, published, image, type, media,
 *        popularity, origin, lang, categories }
 * source: normalised config source. ctx: { now: Date, baseUrl }
 * Returns { item, content } or null when the entry has no usable link/title.
 */
export function makeItem(raw, source, ctx) {
  const now = ctx.now ?? new Date();
  const url = canonicalUrl(raw.url, ctx.baseUrl) ?? null;
  const key = raw.idKey ? `guid:${raw.idKey}` : (url ?? (raw.guid ? `guid:${raw.guid}` : null));
  if (!key) return null;

  let title = htmlToText(raw.title);
  const summaryText = htmlToText(raw.summaryHtml ?? raw.summary ?? raw.contentHtml ?? '');
  if (!title) {
    if (!summaryText) return null;
    title = truncate(summaryText, 100);
  }
  let summary = truncate(summaryText, 400);
  if (summary === title) summary = '';

  let published = parseDate(raw.published);
  if (published && published.getTime() > now.getTime()) published = now;

  const image = raw.image ? canonicalImage(raw.image, ctx.baseUrl)
    : (firstImgFromHtml(raw.contentHtml, ctx.baseUrl) || firstImgFromHtml(raw.summaryHtml, ctx.baseUrl));

  const item = {
    id: itemId(key),
    sourceId: source.id,
    title,
    url: url ?? raw.guid,
    author: raw.author ? htmlToText(raw.author) || null : null,
    summary,
    image: image ?? null,
    published: published ? iso(published) : null, // store.js falls back to fetched
    fetched: iso(now),
    type: raw.type ?? 'article',
    tags: [...source.tags],
    media: raw.media ?? null,
    hasContent: false,
    hasTranscript: false,
    lang: raw.lang ? String(raw.lang).toLowerCase().split(/[-_]/)[0] : null,
    popularity: raw.popularity ?? null,
    origin: raw.origin ?? null,
    cluster: { id: `c-${itemId(key).slice(0, 6)}`, size: 1, sources: [source.id] },
    scores: { importance: 50, credibility: 60, flags: [], reasons: [] },
    highlight: false,
  };
  if (!item.published) item._undated = true;
  return { item, contentHtml: raw.contentHtml ?? null, summaryHtml: raw.summaryHtml ?? null };
}
