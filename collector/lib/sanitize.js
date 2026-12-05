import sanitizeHtml from 'sanitize-html';
import * as cheerio from 'cheerio';

const EMBED_HOSTS = ['www.youtube.com', 'www.youtube-nocookie.com', 'open.spotify.com'];

const OPTIONS = {
  allowedTags: ['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's', 'sub', 'sup', 'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'iframe', 'span', 'div'],
  allowedAttributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    iframe: ['src', 'width', 'height', 'allowfullscreen', 'title'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['http', 'https'] },
  allowedIframeHostnames: EMBED_HOSTS,
  allowProtocolRelative: false,
  transformTags: {
    a: (tag, attribs) => ({ tagName: 'a', attribs: { ...attribs, rel: 'noopener noreferrer nofollow', target: '_blank' } }),
  },
  exclusiveFilter: (frame) => frame.tag === 'iframe' && !frame.attribs.src,
};

OPTIONS.allowedAttributes.a.push('rel', 'target');

/** Make relative URLs absolute before sanitising. */
export function absolutize(html, baseUrl) {
  if (!baseUrl || !html) return html ?? '';
  const $ = cheerio.load(`<div id="__r">${html}</div>`, null, false);
  const fix = (el, attr) => {
    const v = $(el).attr(attr);
    if (!v) return;
    try { $(el).attr(attr, new URL(v, baseUrl).href); } catch { /* leave */ }
  };
  $('a[href]').each((_, el) => fix(el, 'href'));
  $('img[src]').each((_, el) => fix(el, 'src'));
  $('iframe[src]').each((_, el) => fix(el, 'src'));
  return $('#__r').html() ?? html;
}

export function sanitize(html, baseUrl) {
  return sanitizeHtml(absolutize(html ?? '', baseUrl), OPTIONS).trim();
}
