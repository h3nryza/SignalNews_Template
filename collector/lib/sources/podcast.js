import { collectFeed, toRaw } from './rss.js';

export async function resolvePodcastFeed(source, ctx) {
  if (source.url && !/podcasts\.apple\.com/.test(source.url)) return source.url;
  const key = `pod:${source.url ?? source.search}`;
  if (ctx.cache?.has(key)) return ctx.cache.get(key);
  let feedUrl = null;
  if (source.url) {
    const id = /id(\d{5,})/.exec(source.url)?.[1];
    if (!id) throw new Error(`could not find an Apple Podcasts id in ${source.url}`);
    const j = await ctx.http.json(`https://itunes.apple.com/lookup?id=${id}&entity=podcast`);
    feedUrl = j.results?.[0]?.feedUrl;
    if (!feedUrl) throw new Error(`iTunes lookup for id ${id} returned no feedUrl`);
  } else {
    const j = await ctx.http.json(`https://itunes.apple.com/search?media=podcast&limit=1&term=${encodeURIComponent(source.search)}`);
    feedUrl = j.results?.[0]?.feedUrl;
    if (!feedUrl) throw new Error(`iTunes search for "${source.search}" found no podcast with a public feed`);
  }
  ctx.cache?.set(key, feedUrl);
  return feedUrl;
}

export default {
  type: 'podcast',
  async collect(source, ctx) {
    const url = await resolvePodcastFeed(source, ctx);
    return collectFeed(source, ctx, {
      url,
      map: (e, feed) => {
        const raw = toRaw(e);
        raw.type = 'podcast';
        if (!raw.media && e.enclosures?.[0]) raw.media = { kind: 'audio', url: e.enclosures[0].url, duration: e.duration ?? null };
        if (raw.media && raw.media.kind === 'video') raw.media = { ...raw.media };
        raw.author = e.author || feed.title;
        if (!raw.image) raw.image = feed.image || null;
        return raw;
      },
    });
  },
};
