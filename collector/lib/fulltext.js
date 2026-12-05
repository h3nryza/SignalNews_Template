// Full-text extraction for a single article page.
import * as cheerio from 'cheerio';
import { sanitize } from './sanitize.js';
import { htmlToText } from './normalize.js';

const CANDIDATES = ['[itemprop="articleBody"]', 'article .entry-content', '.entry-content', '.post-content', '.article-body', '.article__body', '.story-body', '.post-body', 'article', 'main', '[role="main"]'];

export function extractMainContent(html, baseUrl) {
  const $ = cheerio.load(html);
  $('script,style,noscript,nav,header,footer,aside,form,iframe:not([src*="youtube"]):not([src*="spotify"]),button,svg,[aria-hidden="true"],.advert,.ad,.ads,.share,.social,.related,.comments,#comments').remove();
  let best = null;
  for (const sel of CANDIDATES) {
    $(sel).each((_, el) => {
      const len = $(el).find('p').text().length;
      if (len > 200 && (!best || len > best.len * 1.0)) best = best && sel !== 'article' && best.len >= len ? best : { el, len };
    });
    if (best && best.len > 400) break;
  }
  if (!best) {
    // largest block of paragraphs
    $('div,section').each((_, el) => {
      const len = $(el).children('p').text().length;
      if (len > 300 && (!best || len > best.len)) best = { el, len };
    });
  }
  if (!best) return null;
  const inner = $(best.el).html() ?? '';
  const clean = sanitize(inner, baseUrl);
  const text = htmlToText(clean).slice(0, 20000);
  return text.length > 100 ? { html: clean, text } : null;
}

export async function fetchFullText(ctx, url) {
  const r = await ctx.http.get(url, { accept: 'text/html,application/xhtml+xml', retries: 1 });
  return extractMainContent(r.text, r.url || url);
}
