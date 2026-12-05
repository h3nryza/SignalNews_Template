// Thin adapters that are a feed URL plus type-specific post-processing.
import { collectFeed, toRaw } from './rss.js';
import { htmlToText, domainOf, truncate, popularity } from '../normalize.js';
import * as cheerio from 'cheerio';

const stripMediumPixel = (html) => (html ? html.replace(/<img[^>]+medium\.com\/_\/stat[^>]*>/gi, '') : html);

export const substack = {
  type: 'substack',
  collect: (source, ctx) => collectFeed(source, ctx),
};

export const medium = {
  type: 'medium',
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => toRaw({ ...e, contentHtml: stripMediumPixel(e.contentHtml), summaryHtml: stripMediumPixel(e.summaryHtml) }),
  }),
};

function postTitle(e) {
  const text = htmlToText(e.summaryHtml || e.contentHtml || '');
  return e.title && e.title.trim() ? e.title : truncate(text, 100);
}

const social = (type) => ({
  type,
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => ({ ...toRaw(e), type: 'post', title: postTitle(e) }),
  }),
});
export const mastodon = social('mastodon');
export const bluesky = social('bluesky');

export const github = {
  type: 'github',
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => ({ ...toRaw(e), type: 'release', origin: { name: 'GitHub', domain: 'github.com' } }),
  }),
};

export const reddit = {
  type: 'reddit',
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => {
      const raw = toRaw(e);
      raw.type = 'discussion';
      let external = null;
      if (e.contentHtml || e.summaryHtml) {
        const $ = cheerio.load(`<div>${e.contentHtml || e.summaryHtml}</div>`, null, false);
        $('a').each((_, a) => {
          if (external) return;
          if ($(a).text().trim() === '[link]') {
            const d = domainOf($(a).attr('href'));
            if (d && !/(^|\.)(reddit\.com|redd\.it|redditmedia\.com)$/.test(d)) external = { href: $(a).attr('href'), domain: d };
          }
        });
        // drop the "submitted by /u/x [link] [comments]" footer
        $('.md').first();
        const text = htmlToText(e.contentHtml || e.summaryHtml).replace(/\s*submitted by\s+\/?u\/\S+.*$/i, '').replace(/\s*\[link\]\s*\[comments\]\s*$/i, '').trim();
        raw.summaryHtml = text;
        raw.contentHtml = null;
      }
      if (external) raw.origin = { name: external.domain, domain: external.domain };
      return raw;
    },
  }),
};

export const hackernews = {
  type: 'hackernews',
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => {
      const raw = toRaw(e);
      raw.type = 'discussion';
      const html = e.summaryHtml || '';
      const pts = /Points:\s*(\d+)/i.exec(html);
      const com = /#\s*Comments:\s*(\d+)/i.exec(html);
      if (pts) {
        const score = Number(pts[1]);
        const c = com ? Number(com[1]) : null;
        raw.popularity = { score, label: `${score} points${c != null ? `, ${c} comments` : ''}` };
      } else if (com) raw.popularity = popularity(Number(com[1]), 'comments');
      const d = domainOf(e.url);
      if (d && d !== 'news.ycombinator.com') raw.origin = { name: d, domain: d };
      // remove boilerplate paragraphs, keep Ask HN / Show HN body text
      const $ = cheerio.load(`<div>${html}</div>`, null, false);
      $('p').each((_, p) => { if (/^(Article URL|Comments URL|Points|#\s*Comments):/i.test($(p).text().trim())) $(p).remove(); });
      raw.summaryHtml = $('div').html() ?? '';
      raw.contentHtml = null;
      return raw;
    },
  }),
};

export const googleNews = {
  type: 'google-news',
  collect: (source, ctx) => collectFeed(source, ctx, {
    map: (e) => {
      const raw = toRaw(e);
      const pub = e.sourceInfo?.name;
      let title = raw.title ?? '';
      if (pub && title.endsWith(` - ${pub}`)) title = title.slice(0, -(pub.length + 3));
      else { const m = /^(.*\S)\s+-\s+([^-]{2,60})$/.exec(title); if (m && !pub) title = m[1]; }
      raw.title = title;
      const sd = domainOf(e.sourceInfo?.url);
      if (pub || sd) raw.origin = { name: pub || sd, domain: sd };
      // description is a list of related headlines; keep it only when it adds information
      const t = htmlToText(e.summaryHtml);
      const rest = t.replace(title, '').replace(pub ?? '', '').trim();
      raw.summaryHtml = rest.length > 30 ? t : '';
      raw.contentHtml = null;
      return raw;
    },
  }),
};
