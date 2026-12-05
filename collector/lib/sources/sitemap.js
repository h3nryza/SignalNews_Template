import { parseSitemap } from './feed-parser.js';
import { parseDate } from '../normalize.js';
import { fetchPageMeta } from './page-meta.js';

const SKIP = /(image|video|tag|categor|author|user|page|product|attachment|taxonomy|archive)/i;
const PREFER = /(post|news|article|blog|story|stories|content)/i;

function titleFromUrl(u) {
  try {
    const seg = new URL(u).pathname.split('/').filter(Boolean).pop() ?? '';
    return decodeURIComponent(seg).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  } catch { return u; }
}

export async function collectSitemap(source, ctx, url, { fetchPages = true } = {}) {
  const r = await ctx.http.get(url, { accept: 'application/xml, text/xml, */*' });
  let sm = parseSitemap(r.text);
  if (sm.kind === 'index') {
    const subs = sm.urls
      .filter((s) => s.loc)
      .map((s, i) => ({ ...s, i, t: parseDate(s.lastmod)?.getTime() ?? 0, bad: SKIP.test(s.loc), good: PREFER.test(s.loc) }))
      .filter((s) => !s.bad || s.good)
      .sort((a, b) => (b.good - a.good) || (b.t - a.t) || (b.i - a.i));
    if (!subs.length) throw new Error('sitemap index has no usable sub-sitemaps');
    const rs = await ctx.http.get(subs[0].loc, { accept: 'application/xml, text/xml, */*' });
    sm = parseSitemap(rs.text);
    if (sm.kind !== 'urlset') throw new Error('nested sitemap index not supported');
  }
  const dated = sm.urls.map((u, i) => ({ ...u, i, t: parseDate(u.pubDate ?? u.lastmod)?.getTime() ?? null }));
  const hasDates = dated.some((u) => u.t != null);
  const sorted = hasDates ? dated.sort((a, b) => (b.t ?? -Infinity) - (a.t ?? -Infinity)) : dated.sort((a, b) => b.i - a.i);
  const cap = Math.min(source.max_items ?? 20, 20);
  const chosen = sorted.filter((u) => { try { return new URL(u.loc).pathname.length > 1; } catch { return false; } }).slice(0, cap);
  const entries = [];
  for (const u of chosen) {
    let meta = null;
    if (fetchPages && !u.title) { try { meta = await fetchPageMeta(ctx, u.loc); } catch { /* fall back to slug */ } }
    entries.push({
      title: u.title ?? meta?.title ?? titleFromUrl(u.loc), url: u.loc, guid: u.loc,
      author: meta?.author ?? null, summaryHtml: meta?.description ?? '',
      published: meta?.published ?? u.pubDate ?? u.lastmod ?? null, image: meta?.image ?? u.image ?? null,
      lang: meta?.lang ?? null, type: 'article',
    });
  }
  return { entries, title: null, siteUrl: (() => { try { return new URL(url).origin; } catch { return null; } })(), feedUrl: url };
}

export default {
  type: 'sitemap',
  collect: (source, ctx) => collectSitemap(source, ctx, source.url),
};
