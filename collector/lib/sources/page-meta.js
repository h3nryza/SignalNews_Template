import * as cheerio from 'cheerio';

export function extractPageMeta(html, baseUrl) {
  const $ = cheerio.load(html);
  const meta = (...names) => {
    for (const n of names) {
      const v = $(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`).first().attr('content');
      if (v && v.trim()) return v.trim();
    }
    return null;
  };
  let ld = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (ld) return;
    try {
      const j = JSON.parse($(el).text());
      const nodes = [].concat(j, j['@graph'] ?? []);
      ld = nodes.find((n) => n && /Article|Posting|NewsArticle|VideoObject/i.test([].concat(n['@type'] ?? []).join(','))) ?? null;
    } catch { /* ignore */ }
  });
  const abs = (u) => { try { return u ? new URL(u, baseUrl).href : null; } catch { return null; } };
  const author = meta('author', 'article:author') ?? (typeof ld?.author === 'string' ? ld.author : ld?.author?.name ?? [].concat(ld?.author ?? [])[0]?.name ?? null);
  return {
    title: meta('og:title', 'twitter:title') ?? ld?.headline ?? ($('h1').first().text().trim() || null) ?? ($('title').first().text().trim() || null),
    description: meta('og:description', 'description', 'twitter:description') ?? ld?.description ?? null,
    image: abs(meta('og:image', 'twitter:image') ?? (typeof ld?.image === 'string' ? ld.image : ld?.image?.url ?? ld?.image?.[0])),
    published: meta('article:published_time', 'datePublished', 'og:published_time', 'date') ?? ld?.datePublished ?? $('time[datetime]').first().attr('datetime') ?? null,
    author: author && !/^https?:/.test(author) ? author : null,
    lang: $('html').attr('lang') ?? null,
    siteName: meta('og:site_name'),
  };
}

export async function fetchPageMeta(ctx, url) {
  const r = await ctx.http.get(url, { accept: 'text/html,application/xhtml+xml', retries: 0 });
  return { ...extractPageMeta(r.text, r.url || url), url: r.url || url };
}
