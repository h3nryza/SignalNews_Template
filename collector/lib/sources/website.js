// Website adapter: feed autodiscovery -> common paths -> selectors/sitemap -> heuristic links.
import * as cheerio from 'cheerio';
import { parseFeed, NotFeedError } from './feed-parser.js';
import { collectFeed, FEED_ACCEPT } from './rss.js';
import { collectSitemap } from './sitemap.js';
import { htmlToText, truncate } from '../normalize.js';

const COMMON_PATHS = ['/feed', '/rss', '/feed.xml', '/atom.xml', '/index.xml', '/rss.xml', '/feed/', '/blog/feed', '/feeds/posts/default'];

export function discoverFeedLinks(html, baseUrl) {
  const $ = cheerio.load(html);
  const found = [];
  $('link[rel~="alternate"]').each((_, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    const href = $(el).attr('href');
    if (!href || !/(rss|atom|feed\+json|json)/.test(type)) return;
    if (/application\/json$/.test(type) && !/feed/i.test(href)) return;
    try { found.push({ url: new URL(href, baseUrl).href, title: $(el).attr('title') || '', type }); } catch { /* ignore */ }
  });
  // prefer main feeds over comment feeds, and atom/rss over json
  return found.sort((a, b) => (/comment/i.test(a.url + a.title) ? 1 : 0) - (/comment/i.test(b.url + b.title) ? 1 : 0));
}

const absUrl = (href, base) => { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };

export function extractWithSelectors(html, baseUrl, sel) {
  const $ = cheerio.load(html);
  const out = [];
  $(sel.item).each((_, el) => {
    const $el = $(el);
    const pick = (s) => (s ? ($el.is(s) ? $el : $el.find(s).first()) : $());
    const titleEl = sel.title ? pick(sel.title) : $el.find('h1,h2,h3,h4').first();
    const linkEl = sel.link ? pick(sel.link) : (titleEl.find('a').first().length ? titleEl.find('a').first() : $el.find('a[href]').first());
    const href = linkEl.attr('href') ?? ($el.is('a') ? $el.attr('href') : null);
    const url = absUrl(href, baseUrl);
    const title = (titleEl.text() || linkEl.text()).replace(/\s+/g, ' ').trim();
    if (!url || !title) return;
    const dateEl = sel.date ? pick(sel.date) : $el.find('time').first();
    const imgEl = sel.image ? pick(sel.image) : $el.find('img').first();
    out.push({
      title, url, guid: url,
      summaryHtml: sel.summary ? pick(sel.summary).text().trim() : '',
      published: dateEl.attr('datetime') || dateEl.text().trim() || null,
      image: absUrl(imgEl.attr('src') || imgEl.attr('data-src') || imgEl.attr('content'), baseUrl),
      type: 'article',
    });
  });
  return out;
}

export function extractHeuristic(html, baseUrl) {
  const $ = cheerio.load(html);
  $('script,style,nav,footer,header,aside,form,noscript').remove();
  let host;
  try { host = new URL(baseUrl).hostname.replace(/^www\./, ''); } catch { return []; }
  const scopes = $('article').length ? $('article') : ($('main').length ? $('main') : $('body'));
  const seen = new Set();
  const out = [];
  const base = new URL(baseUrl);
  scopes.each((_, scope) => {
    const $scope = $(scope);
    const anchors = $scope.is('a') ? $scope : $scope.find('a[href]');
    anchors.each((__, a) => {
      const $a = $(a);
      const url = absUrl($a.attr('href'), baseUrl);
      if (!url) return;
      const u = new URL(url);
      if (u.hostname.replace(/^www\./, '') !== host) return;
      if (u.pathname === '/' || u.pathname === base.pathname || u.pathname.split('/').filter(Boolean).length < 1) return;
      if (/\/(tag|tags|category|categories|author|page|search|about|contact|login|privacy|terms)(\/|$)/i.test(u.pathname)) return;
      u.hash = '';
      const heading = $a.find('h1,h2,h3,h4').first().text() || $a.closest('h1,h2,h3,h4').text();
      const text = (heading || $a.text()).replace(/\s+/g, ' ').trim();
      const words = text.split(' ').length;
      if (text.length < 20 || text.length > 220 || words < 4) return;
      if (seen.has(u.href)) return;
      seen.add(u.href);
      const container = $a.closest('article, li, .post, .entry, .card, div');
      const time = container.find('time').first();
      const img = container.find('img').first();
      out.push({
        title: text, url: u.href, guid: u.href,
        summaryHtml: truncate(htmlToText(container.find('p').first().text()), 400),
        published: time.attr('datetime') || null,
        image: absUrl(img.attr('src') || img.attr('data-src'), baseUrl), type: 'article',
      });
    });
  });
  return out;
}

async function tryFeed(source, ctx, url) {
  try {
    const r = await ctx.http.get(url, { accept: FEED_ACCEPT, retries: 0 });
    parseFeed(r.text, { baseUrl: r.url || url });
    return url;
  } catch { return null; }
}

export default {
  type: 'website',
  async collect(source, ctx) {
    const url = source.url;
    const first = await ctx.http.get(url, { accept: `text/html,${FEED_ACCEPT}` });
    const baseUrl = first.url || url;
    const warnings = [];

    // Already a feed (e.g. a non-obvious feed URL)?
    try {
      const feed = parseFeed(first.text, { baseUrl });
      const r = await collectFeed(source, ctx, { url: baseUrl });
      return { ...r, feed, via: 'feed' };
    } catch (e) { if (!(e instanceof NotFeedError)) throw e; }

    const html = first.text;
    const siteTitle = cheerio.load(html)('title').first().text().trim() || null;
    const finish = (entries, via, extra = {}) => ({ entries: entries.slice(0, source.max_items), title: siteTitle, siteUrl: baseUrl, feedUrl: baseUrl, via, warnings, ...extra });

    // Explicit selectors win: the user told us how to read the page.
    if (source.selectors) {
      const entries = extractWithSelectors(html, baseUrl, source.selectors);
      if (entries.length) return finish(entries, 'selectors');
      warnings.push('configured selectors matched nothing; falling back to autodiscovery');
    }

    for (const l of discoverFeedLinks(html, baseUrl)) {
      try {
        const r = await collectFeed(source, ctx, { url: l.url });
        if (r.entries.length) return { ...r, via: 'autodiscovery', warnings };
      } catch { /* try next */ }
    }

    const origin = new URL(baseUrl);
    for (const p of COMMON_PATHS) {
      const cand = new URL(p, origin.origin).href;
      if (await tryFeed(source, ctx, cand)) {
        const r = await collectFeed(source, ctx, { url: cand });
        if (r.entries.length) return { ...r, via: `path ${p}`, warnings };
      }
    }

    try {
      const r = await collectSitemap(source, ctx, new URL('/sitemap.xml', origin.origin).href);
      if (r.entries.length) return { ...r, title: siteTitle, siteUrl: baseUrl, via: 'sitemap', warnings };
    } catch { /* continue */ }

    const entries = extractHeuristic(html, baseUrl);
    if (entries.length) return finish(entries, 'heuristic');
    throw new Error('no feed, sitemap or article links found on this page (add selectors: to scrape it)');
  },
};
