// Generic feed adapter + shared helpers used by the type-specific adapters.
import { feedUrlFor } from '../../../web/js/lib/source-detect.js';
import { parseFeed } from './feed-parser.js';
import { parseDate } from '../normalize.js';

export const FEED_ACCEPT = 'application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5';

export async function loadFeed(ctx, url, init = {}) {
  const r = await ctx.http.get(url, { accept: FEED_ACCEPT, ...init });
  const feed = parseFeed(r.text, { baseUrl: r.url || url });
  return { ...feed, feedUrl: r.url || url };
}

const AUDIO = /^audio\//i;
const VIDEO = /^video\//i;
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|opus|wav)(\?|$)/i;
const VIDEO_EXT = /\.(mp4|m4v|webm|mov)(\?|$)/i;

/** Parsed feed entry -> raw entry for makeItem (generic: enclosures become media). */
export function toRaw(e, extra = {}) {
  const raw = { ...e, type: 'article' };
  const audio = e.enclosures?.find((x) => AUDIO.test(x.type) || (!x.type && AUDIO_EXT.test(x.url)) || (/octet-stream/.test(x.type) && AUDIO_EXT.test(x.url)));
  const video = e.enclosures?.find((x) => VIDEO.test(x.type) || (!x.type && VIDEO_EXT.test(x.url)));
  if (audio) { raw.type = 'podcast'; raw.media = { kind: 'audio', url: audio.url, duration: e.duration ?? null }; }
  else if (video) { raw.type = 'video'; raw.media = { kind: 'video', url: video.url, duration: e.duration ?? null }; }
  return Object.assign(raw, extra);
}

export function newestFirst(entries) {
  return entries
    .map((e, i) => ({ e, i, t: parseDate(e.published)?.getTime() ?? null }))
    .sort((a, b) => (b.t ?? -Infinity) - (a.t ?? -Infinity) || a.i - b.i)
    .map((x) => x.e);
}

/** Load the feed for a source (using feedUrlFor or an explicit url) and map entries. */
export async function collectFeed(source, ctx, { url, map = (e) => toRaw(e) } = {}) {
  const feedUrl = url ?? feedUrlFor(source) ?? source.url;
  if (!feedUrl) throw new Error('no feed URL could be determined');
  const feed = await loadFeed(ctx, feedUrl);
  const entries = newestFirst(feed.entries).slice(0, source.max_items).map((e) => map(e, feed, source));
  return { entries, title: feed.title, siteUrl: feed.siteUrl, feedUrl: feed.feedUrl, feed };
}

export default {
  type: 'rss',
  async collect(source, ctx) { return collectFeed(source, ctx); },
};
