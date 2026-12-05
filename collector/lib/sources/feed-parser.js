// Parse RSS 0.9x / 1.0 (RDF) / 2.0, Atom and JSON Feed by content.
// parseFeed(text, { baseUrl }) -> { format, title, siteUrl, lang, entries: [raw] }
import { XMLParser } from 'fast-xml-parser';
import { parseDuration, parseDate } from '../normalize.js';

export class NotFeedError extends Error {
  constructor(msg = 'not a feed') { super(msg); this.name = 'NotFeedError'; }
}

const ARRAYS = new Set(['item', 'entry', 'link', 'category', 'enclosure', 'media:content', 'media:thumbnail', 'atom:link', 'author', 'dc:creator', 'media:group']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
  isArray: (name) => ARRAYS.has(name),
});

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** Flatten any text-like node (string, {#text}, xhtml div) to a string. */
function txt(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === 'object') {
    if (v['#text'] != null && Object.keys(v).every((k) => k === '#text' || k.startsWith('@_'))) return String(v['#text']);
    // xhtml content: re-serialise the inner markup crudely
    return Object.entries(v).filter(([k]) => !k.startsWith('@_')).map(([k, x]) => (k === '#text' ? txt(x) : `<${k}>${txt(x)}</${k}>`)).join('');
  }
  return '';
}

const attr = (n, a) => (n && typeof n === 'object' ? n[`@_${a}`] : undefined);

function resolve(u, base) {
  if (!u) return null;
  try { return new URL(String(u).trim(), base).href; } catch { return null; }
}

function pickLink(links, base) {
  const list = arr(links);
  // RSS: plain strings; Atom: objects with @_href and optional rel.
  const strings = list.filter((l) => typeof l === 'string' && l.trim());
  if (strings.length) return resolve(strings[0], base);
  const objs = list.filter((l) => l && typeof l === 'object');
  const alt = objs.find((l) => attr(l, 'href') && (!attr(l, 'rel') || attr(l, 'rel') === 'alternate') && (!attr(l, 'type') || /html/.test(attr(l, 'type'))))
    || objs.find((l) => attr(l, 'href') && (!attr(l, 'rel') || attr(l, 'rel') === 'alternate'))
    || objs.find((l) => attr(l, 'href') && attr(l, 'rel') !== 'self' && attr(l, 'rel') !== 'enclosure' && attr(l, 'rel') !== 'replies' && attr(l, 'rel') !== 'edit');
  if (alt) return resolve(attr(alt, 'href'), base);
  const t = objs.find((l) => l['#text']);
  return t ? resolve(t['#text'], base) : null;
}

function names(v) {
  return arr(v).map((a) => (typeof a === 'object' ? txt(a.name ?? a['#text']) : String(a))).map((s) => s.trim()).filter(Boolean);
}

function mediaInfo(e, base) {
  const out = { image: null, enclosures: [], duration: null, views: null, rating: null };
  const groups = arr(e['media:group']);
  const nodes = [e, ...groups];
  for (const n of nodes) {
    for (const t of arr(n['media:thumbnail'])) {
      const u = resolve(attr(t, 'url'), base);
      if (u && !out.image) out.image = u;
    }
    for (const c of arr(n['media:content'])) {
      const u = resolve(attr(c, 'url'), base);
      if (!u) continue;
      const type = attr(c, 'type') ?? '';
      const medium = attr(c, 'medium') ?? '';
      if (/^image/.test(type) || medium === 'image') { if (!out.image) out.image = u; } else out.enclosures.push({ url: u, type: type || (medium ? `${medium}/*` : ''), length: Number(attr(c, 'fileSize')) || null });
      for (const t of arr(c['media:thumbnail'])) { const tu = resolve(attr(t, 'url'), base); if (tu && !out.image) out.image = tu; }
    }
    const comm = n['media:community'];
    if (comm) {
      const v = Number(attr(comm['media:statistics'], 'views'));
      if (Number.isFinite(v)) out.views = v;
      const c = Number(attr(comm['media:starRating'], 'count'));
      if (Number.isFinite(c)) out.rating = c;
    }
    if (n['media:description'] && !out.mediaDescription) out.mediaDescription = txt(n['media:description']);
  }
  for (const en of arr(e.enclosure)) {
    const u = resolve(attr(en, 'url'), base);
    if (u) out.enclosures.push({ url: u, type: attr(en, 'type') ?? '', length: Number(attr(en, 'length')) || null });
  }
  for (const l of arr(e.link)) {
    if (l && typeof l === 'object' && attr(l, 'rel') === 'enclosure') {
      const u = resolve(attr(l, 'href'), base);
      if (u) out.enclosures.push({ url: u, type: attr(l, 'type') ?? '', length: Number(attr(l, 'length')) || null });
    }
  }
  const ii = attr(e['itunes:image'], 'href');
  if (ii && !out.image) out.image = resolve(ii, base);
  // image enclosures count as images
  const imgEnc = out.enclosures.find((x) => /^image\//.test(x.type) || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(x.url) && !x.type);
  if (imgEnc && !out.image) out.image = imgEnc.url;
  out.enclosures = out.enclosures.filter((x) => x !== imgEnc && !/^image\//.test(x.type));
  out.duration = parseDuration(txt(e['itunes:duration']));
  return out;
}

function baseEntry(e, base, lang) {
  const m = mediaInfo(e, base);
  const cats = arr(e.category).map((c) => (typeof c === 'object' ? (attr(c, 'term') ?? txt(c)) : String(c))).map((s) => s.trim()).filter(Boolean);
  return { m, cats, lang: attr(e, 'xml:lang') ?? lang ?? null };
}

function rssEntry(e, base, lang) {
  const { m, cats } = baseEntry(e, base, lang);
  const guidNode = arr(e.guid)[0];
  const guid = txt(guidNode).trim() || null;
  const isPerma = guidNode && attr(guidNode, 'isPermaLink') !== 'false';
  let url = pickLink(e.link, base);
  if (!url && guid && /^https?:\/\//.test(guid) && isPerma) url = resolve(guid, base);
  if (!url) url = pickLink(e['atom:link'], base);
  const author = names(e['dc:creator'])[0] || txt(e.author).replace(/^[^(]*\(([^)]+)\)$/, '$1').trim() || txt(e['itunes:author']).trim() || null;
  const src = e.source;
  return {
    title: txt(e.title), url, guid, author,
    summaryHtml: txt(e.description) || txt(e['itunes:summary']) || txt(e.summary) || m.mediaDescription || '',
    contentHtml: txt(e['content:encoded']) || null,
    published: txt(e.pubDate) || txt(e['dc:date']) || txt(e.date) || txt(e.published) || txt(e['dcterms:created']) || null,
    image: m.image, enclosures: m.enclosures, duration: m.duration, views: m.views,
    categories: cats, lang: baseEntry(e, base, lang).lang,
    comments: txt(e.comments) || null,
    sourceInfo: src ? { name: txt(src).trim(), url: attr(src, 'url') ?? null } : null,
    itunes: { episode: txt(e['itunes:episode']) || null, season: txt(e['itunes:season']) || null },
  };
}

function atomEntry(e, base, lang) {
  const { m, cats } = baseEntry(e, base, lang);
  const content = e.content;
  const contentHtml = content ? txt(content) : null;
  const authors = arr(e.author).map((a) => txt(a?.name ?? a)).filter(Boolean);
  const eBase = attr(e, 'xml:base') ? resolve(attr(e, 'xml:base'), base) : base;
  const url = pickLink(e.link, eBase);
  const mediaDesc = m.mediaDescription;
  return {
    title: txt(e.title), url,
    guid: txt(e.id).trim() || null,
    author: authors[0] || names(e['dc:creator'])[0] || null,
    summaryHtml: txt(e.summary) || mediaDesc || '',
    contentHtml,
    published: txt(e.published) || txt(e.updated) || txt(e['dc:date']) || null,
    image: m.image, enclosures: m.enclosures, duration: m.duration, views: m.views,
    categories: cats, lang: attr(e, 'xml:lang') ?? lang,
    videoId: txt(e['yt:videoId']) || null,
    channelId: txt(e['yt:channelId']) || null,
    sourceInfo: null,
  };
}

function jsonEntry(it, base, lang) {
  const enc = arr(it.attachments).map((a) => ({ url: resolve(a.url, base), type: a.mime_type ?? '', length: a.size_in_bytes ?? null, duration: a.duration_in_seconds })).filter((a) => a.url);
  const audioish = enc.filter((a) => !/^image\//.test(a.type));
  return {
    title: it.title ?? '', url: resolve(it.url ?? it.external_url, base), guid: it.id != null ? String(it.id) : null,
    author: it.author?.name ?? it.authors?.[0]?.name ?? null,
    summaryHtml: it.summary ?? it.content_text ?? it.content_html ?? '',
    contentHtml: it.content_html ?? null,
    published: it.date_published ?? it.date_modified ?? null,
    image: resolve(it.image ?? it.banner_image, base),
    enclosures: audioish.map(({ url, type, length }) => ({ url, type, length })),
    duration: audioish[0]?.duration ?? null, views: null,
    categories: arr(it.tags).map(String), lang: it.language ?? lang, sourceInfo: null,
  };
}

export function parseFeed(text, { baseUrl } = {}) {
  const src = String(text ?? '').replace(/^﻿/, '').trim();
  if (!src) throw new NotFeedError('empty response');

  if (src[0] === '{') {
    let j;
    try { j = JSON.parse(src); } catch { throw new NotFeedError('invalid JSON'); }
    if (!Array.isArray(j.items) || !(String(j.version ?? '').includes('jsonfeed') || j.title !== undefined || j.items.length >= 0)) throw new NotFeedError('JSON but not a JSON Feed');
    const base = j.home_page_url || baseUrl;
    return {
      format: 'jsonfeed', title: j.title ?? null, siteUrl: j.home_page_url ?? null, lang: j.language ?? null,
      entries: j.items.map((i) => jsonEntry(i, base, j.language)),
    };
  }
  if (src[0] !== '<') throw new NotFeedError('not XML or JSON');
  // HTML pages are not feeds (cheap check before parsing).
  if (/^<!doctype\s+html|^<html[\s>]/i.test(src)) throw new NotFeedError('HTML page');

  let doc;
  try { doc = parser.parse(src); } catch (e) { throw new NotFeedError(`XML parse error: ${e.message}`); }

  const rdfKey = Object.keys(doc).find((k) => /(^|:)RDF$/i.test(k));
  if (doc.rss || rdfKey) {
    const root = doc.rss ?? doc[rdfKey];
    const ch = doc.rss ? (root.channel && (Array.isArray(root.channel) ? root.channel[0] : root.channel)) : root.channel;
    if (!ch) throw new NotFeedError('RSS without channel');
    const items = doc.rss ? arr(ch.item) : arr(root.item ?? ch.item);
    const siteUrl = pickLink(ch.link, baseUrl) ?? null;
    const base = siteUrl && /^https?:/.test(siteUrl) ? siteUrl : baseUrl;
    const lang = ch.language ? txt(ch.language) : null;
    return {
      format: doc.rss ? 'rss' : 'rdf', title: txt(ch.title).trim() || null, siteUrl, lang,
      image: txt(ch.image?.url) || attr(ch['itunes:image'], 'href') || null,
      entries: items.map((e) => rssEntry(e, base ?? baseUrl, lang)),
    };
  }
  if (doc.feed) {
    const f = doc.feed;
    const fBase = attr(f, 'xml:base') ? resolve(attr(f, 'xml:base'), baseUrl) : baseUrl;
    const lang = attr(f, 'xml:lang') ?? null;
    return {
      format: 'atom', title: txt(f.title).trim() || null, siteUrl: pickLink(f.link, fBase) ?? null, lang,
      image: txt(f.logo) || txt(f.icon) || null,
      entries: arr(f.entry).map((e) => atomEntry(e, fBase, lang)),
    };
  }
  throw new NotFeedError('XML but not RSS, RDF or Atom');
}

/** Sitemap / sitemap index parser. -> { kind: 'urlset'|'index', urls: [{loc,lastmod,title,pubDate}] } */
export function parseSitemap(text) {
  let doc;
  try { doc = parser.parse(String(text).replace(/^﻿/, '')); } catch { throw new NotFeedError('invalid sitemap XML'); }
  if (doc.sitemapindex) {
    return { kind: 'index', urls: arr(doc.sitemapindex.sitemap).map((s) => ({ loc: txt(s.loc).trim(), lastmod: txt(s.lastmod) || null })) };
  }
  if (doc.urlset) {
    return {
      kind: 'urlset',
      urls: arr(doc.urlset.url).map((u) => ({
        loc: txt(u.loc).trim(), lastmod: txt(u.lastmod) || null,
        title: txt(u['news:news']?.['news:title']) || null,
        pubDate: txt(u['news:news']?.['news:publication_date']) || null,
        image: txt(u['image:image']?.['image:loc']) || null,
      })).filter((u) => u.loc),
    };
  }
  throw new NotFeedError('not a sitemap');
}

export { parseDate };
