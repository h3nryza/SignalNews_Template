// OPML import / export for the builder. Pure: a small tolerant XML reader (no DOMParser)
// so it runs in Node tests and in the browser alike.
//
// parseOpml(xml) -> { title, folders: [{ name, folders, sources: [{ name, url, ... }] }], stats }
// toOpml(config) -> OPML 2.0 string (one <outline> per folder, one per source)

import { detectSource, feedUrlFor } from './source-detect.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function escapeXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function parseAttrs(str) {
  const attrs = {};
  const re = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(str))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3]);
  return attrs;
}

function stripNoise(xml) {
  return String(xml ?? '')
    .replace(/^﻿/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) => escapeXml(t))
    .replace(/<\?[\s\S]*?\?>/g, '');
}

function sourceFromOutline(a) {
  const url = (a.xmlurl || '').trim();
  const name = (a.title || a.text || '').trim();
  const src = {};
  if (name) src.name = name;
  // Recognise the two feed shapes that map to a nicer type; everything else stays "auto".
  const d = detectSource(url);
  if (d?.type === 'youtube' && (d.channel || d.playlist)) {
    src.type = 'youtube';
    if (d.channel) src.channel = d.channel; else src.playlist = d.playlist;
  } else if (d?.type === 'reddit' && d.subreddit && /\/r\/[\w]+\/?(\.rss)?$/i.test(url.replace(/[?#].*$/, ''))) {
    src.type = 'reddit';
    src.subreddit = d.subreddit;
  } else {
    src.url = url;
  }
  return src;
}

/**
 * Parse an OPML export (Feedly, Inoreader, Feedbin, NetNewsWire, Miniflux ...).
 * Outlines with xmlUrl are feeds; outlines without are folders (nesting preserved).
 * Feeds that sit at the top level go into a folder called "Imported".
 */
export function parseOpml(xmlString) {
  const xml = stripNoise(xmlString);
  const stats = { feeds: 0, folders: 0, skipped: 0 };
  if (!/<opml[\s>]/i.test(xml) && !/<outline[\s>]/i.test(xml)) {
    return { title: '', folders: [], stats, error: 'This does not look like an OPML file (no <opml> or <outline> found).' };
  }
  const title = decodeEntities((xml.match(/<head[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  const bodyStart = xml.search(/<body[\s>]/i);
  const body = bodyStart >= 0 ? xml.slice(bodyStart) : xml;

  const root = { name: '', sources: [], folders: [] };
  const stack = [root];
  const tagRe = /<(\/?)(outline|body)\b([^>]*?)(\/?)>/gi;
  let m;
  while ((m = tagRe.exec(body))) {
    const [, closing, tag, attrStr, selfClose] = m;
    if (tag.toLowerCase() === 'body') continue;
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const a = parseAttrs(attrStr);
    const parent = stack[stack.length - 1];
    if (a.xmlurl) {
      if (/^https?:\/\//i.test(a.xmlurl.trim())) {
        parent.sources.push(sourceFromOutline(a));
        stats.feeds += 1;
      } else stats.skipped += 1;
      if (!selfClose) stack.push({ name: '', sources: [], folders: [], _feedWrapper: true, _into: parent });
      continue;
    }
    const name = (a.title || a.text || '').trim() || 'Untitled folder';
    const folder = { name, sources: [], folders: [] };
    if (!selfClose) {
      parent.folders.push(folder); stats.folders += 1;
      stack.push(folder);
    } else if (a.url || a.htmlurl) stats.skipped += 1; // a bare link, not a feed
    else { parent.folders.push(folder); stats.folders += 1; }
  }

  const prune = (list) => list.map((f) => ({ ...f, folders: prune(f.folders) }))
    .filter((f) => f.sources.length || f.folders.length);
  let folders = prune(root.folders);
  if (root.sources.length) {
    const existing = folders.find((f) => f.name.toLowerCase() === 'imported');
    if (existing) existing.sources.unshift(...root.sources);
    else folders = [{ name: 'Imported', sources: root.sources, folders: [] }, ...folders];
  }
  stats.folders = countFolders(folders);
  return { title, folders, stats };
}

function countFolders(list) { return list.reduce((n, f) => n + 1 + countFolders(f.folders || []), 0); }

/** The URL another reader would subscribe to for this source, or null when it needs the network. */
export function opmlFeedUrl(src) {
  return feedUrlFor(src) || (src.url && /^https?:/i.test(src.url) ? src.url : null);
}

/** Config (model or plain object) -> OPML 2.0 text. Returns the string; `toOpmlWithStats` also returns counts. */
export function toOpml(config) {
  return toOpmlWithStats(config).xml;
}

export function toOpmlWithStats(config) {
  let exported = 0; let skipped = 0;
  const title = config?.settings?.title || 'SignalNews subscriptions';
  const lines = [];
  const walk = (folders, depth) => {
    const pad = '  '.repeat(depth);
    for (const f of folders || []) {
      lines.push(`${pad}<outline text="${escapeXml(f.name)}" title="${escapeXml(f.name)}">`);
      for (const s of f.sources || []) {
        const xml = opmlFeedUrl(s);
        if (!xml) { skipped += 1; continue; }
        const label = s.name || xml;
        const html = s.url && s.url !== xml && /^https?:/i.test(s.url) ? ` htmlUrl="${escapeXml(s.url)}"` : '';
        lines.push(`${pad}  <outline type="rss" text="${escapeXml(label)}" title="${escapeXml(label)}" xmlUrl="${escapeXml(xml)}"${html}/>`);
        exported += 1;
      }
      walk(f.folders, depth + 1);
      lines.push(`${pad}</outline>`);
    }
  };
  walk(config?.folders, 2);
  const xml = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(title)}</title>`,
    '  </head>',
    '  <body>',
    ...lines,
    '  </body>',
    '</opml>',
    ''].join('\n');
  return { xml, exported, skipped };
}
