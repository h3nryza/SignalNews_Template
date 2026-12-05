import { feedUrlFor } from '../../../web/js/lib/source-detect.js';
import { collectFeed, toRaw } from './rss.js';
import { popularity } from '../normalize.js';

const CONSENT = { cookie: 'CONSENT=YES+1; SOCS=CAI', 'accept-language': 'en-US,en;q=0.9' };

const CID = /UC[\w-]{22}/;

export async function resolveChannelId(ctx, channel) {
  const c = String(channel ?? '').trim();
  const direct = c.match(CID);
  if (direct) return direct[0];
  const cacheKey = `yt:${c}`;
  if (ctx.cache?.has(cacheKey)) return ctx.cache.get(cacheKey);
  let url;
  if (/^https?:\/\//.test(c)) url = c;
  else if (c.startsWith('@')) url = `https://www.youtube.com/${c}`;
  else url = `https://www.youtube.com/@${c}`;
  const r = await ctx.http.get(url, { headers: CONSENT, accept: 'text/html' });
  const html = r.text;
  const id =
    (html.match(/<link[^>]+type="application\/rss\+xml"[^>]+channel_id=(UC[\w-]{22})/) || [])[1]
    || (html.match(/<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) || [])[1]
    || (html.match(/"externalId":"(UC[\w-]{22})"/) || [])[1]
    || (html.match(/<meta itemprop="(?:identifier|channelId)" content="(UC[\w-]{22})"/) || [])[1]
    || (html.match(/"channelId":"(UC[\w-]{22})"/) || [])[1]
    || (html.match(/"browseId":"(UC[\w-]{22})"/) || [])[1];
  if (!id) throw new Error(`could not resolve a YouTube channel id from ${url} (YouTube may be blocking this network; set channel: UC… to skip lookup)`);
  ctx.cache?.set(cacheKey, id);
  return id;
}

export function videoIdFromUrl(u) {
  try {
    const x = new URL(u);
    return x.searchParams.get('v') || (x.hostname === 'youtu.be' ? x.pathname.slice(1) : null) || (/\/(shorts|embed)\/([\w-]{11})/.exec(x.pathname) || [])[2] || null;
  } catch { return null; }
}

export default {
  type: 'youtube',
  async collect(source, ctx) {
    let url = feedUrlFor(source);
    if (!url) {
      const id = await resolveChannelId(ctx, source.channel);
      url = `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
    }
    return collectFeed(source, ctx, {
      url,
      map: (e, feed) => {
        const raw = toRaw(e);
        const id = e.videoId || videoIdFromUrl(e.url);
        raw.type = 'video';
        raw.videoId = id;
        raw.author = e.author || feed.title;
        if (id) {
          raw.media = {
            kind: 'youtube', url: `https://www.youtube.com/watch?v=${id}`, embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
            duration: null, thumbnail: e.image || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          };
          raw.image = raw.media.thumbnail;
        }
        if (e.views != null) raw.popularity = popularity(e.views, 'views');
        raw.contentHtml = null; // the description is the summary
        return raw;
      },
    }).then((r) => ({ ...r, entries: r.entries.filter((e) => !/\/shorts\//.test(e.url ?? '')) }));
  },
};
