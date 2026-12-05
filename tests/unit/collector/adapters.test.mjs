import test from 'node:test';
import assert from 'node:assert/strict';
import { getAdapter, ADAPTER_TYPES } from '../../../collector/lib/sources/index.js';
import { discoverFeedLinks, extractHeuristic, extractWithSelectors } from '../../../collector/lib/sources/website.js';
import { extractMainContent } from '../../../collector/lib/fulltext.js';
import { transcriptFromJson3, transcriptFromXml } from '../../../collector/lib/sources/youtube-transcript.js';
import { makeItem } from '../../../collector/lib/normalize.js';
import { fixture, testCtx, src } from './helpers.mjs';

const now = new Date('2026-12-04T04:00:00Z');
const run = async (type, source, routes, extra) => {
  const ctx = await testCtx(routes, extra);
  return { res: await getAdapter(type).collect(src({ type, ...source }), ctx), ctx };
};

test('every source type in source-detect has an adapter', async () => {
  const { SOURCE_TYPES } = await import('../../../web/js/lib/source-detect.js');
  for (const t of Object.keys(SOURCE_TYPES)) assert.ok(ADAPTER_TYPES.includes(t), t);
});

test('rss adapter: sorted newest first, respects max_items, enclosure images stay images', async () => {
  const { res } = await run('rss', { url: 'https://news.example.com/feed', max_items: 3 }, { 'https://news.example.com/feed': fixture('rss2.xml') });
  assert.equal(res.entries.length, 3);
  assert.equal(res.title, 'Example News');
  assert.equal(res.entries[0].title, 'Future dated');
  assert.ok(res.entries.every((e) => e.type === 'article'));
});

test('rss adapter retries 5xx and then succeeds', async () => {
  let n = 0;
  const { res } = await run('rss', { url: 'https://a.test/feed' }, { 'https://a.test/feed': () => (++n < 3 ? { status: 503, body: 'x' } : fixture('atom.xml')) });
  assert.equal(n, 3);
  assert.equal(res.entries.length, 2);
});

test('rss adapter: 404 is not retried and surfaces a clear error', async () => {
  let n = 0;
  await assert.rejects(run('rss', { url: 'https://a.test/feed' }, { 'https://a.test/feed': () => { n++; return { status: 404, body: 'no' }; } }), /HTTP 404/);
  assert.equal(n, 1);
});

test('youtube adapter: channel id feed, video items with embed and views, shorts skipped', async () => {
  const url = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA';
  const { res } = await run('youtube', { channel: 'UCHnyfMqiRRG1u-2MsSQLbXA' }, { [url]: fixture('youtube.xml') });
  assert.equal(res.entries.length, 1);
  const e = res.entries[0];
  assert.equal(e.type, 'video');
  assert.equal(e.media.kind, 'youtube');
  assert.equal(e.media.embedUrl, 'https://www.youtube-nocookie.com/embed/abcDEF12345');
  assert.equal(e.media.thumbnail, 'https://i2.ytimg.com/vi/abcDEF12345/hqdefault.jpg');
  const item = makeItem(e, src({ type: 'youtube' }), { now }).item;
  assert.deepEqual(item.popularity, { score: 1234567, label: '1.2M views' });
  assert.equal(item.author, 'Veritasium');
});

test('youtube adapter resolves @handle through the channel page', async () => {
  const page = '<html><head><link rel="alternate" type="application/rss+xml" title="RSS" href="https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA"></head></html>';
  const { res, ctx } = await run('youtube', { channel: '@veritasium' }, {
    'https://www.youtube.com/@veritasium': page,
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA': fixture('youtube.xml'),
  });
  assert.equal(res.entries.length, 1);
  assert.ok(ctx.calls.includes('https://www.youtube.com/@veritasium'));
  // fallback to externalId in the page JSON
  const { res: r2 } = await run('youtube', { channel: '@x' }, {
    'https://www.youtube.com/@x': 'blah "externalId":"UCHnyfMqiRRG1u-2MsSQLbXA" blah',
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA': fixture('youtube.xml'),
  });
  assert.equal(r2.entries.length, 1);
  await assert.rejects(run('youtube', { channel: '@nothing' }, { 'https://www.youtube.com/@nothing': '<html></html>' }), /could not resolve a YouTube channel id/);
});

test('youtube playlist feed url', async () => {
  const { ctx } = await run('youtube', { playlist: 'PL123' }, { 'https://www.youtube.com/feeds/videos.xml?playlist_id=PL123': fixture('youtube.xml') });
  assert.ok(ctx.calls[0].includes('playlist_id=PL123'));
});

test('transcript parsers', () => {
  assert.equal(transcriptFromJson3({ events: [{ segs: [{ utf8: 'Hello ' }, { utf8: 'world' }] }, { tStartMs: 1 }, { segs: [{ utf8: '\n' }] }, { segs: [{ utf8: 'again' }] }] }), 'Hello world again');
  assert.equal(transcriptFromXml('<transcript><text start="0">Hi &amp; bye</text><text>there</text></transcript>'), 'Hi & bye there');
});

test('podcast adapter: audio media with duration; same-link episodes keep distinct media', async () => {
  const { res } = await run('podcast', { url: 'https://show.example.com/feed' }, { 'https://show.example.com/feed': fixture('podcast.xml') });
  const e = res.entries[0];
  assert.equal(e.type, 'podcast');
  assert.deepEqual(e.media, { kind: 'audio', url: 'https://cdn.example.com/ep2.mp3', duration: 3723 });
  assert.equal(res.entries[1].image, 'https://show.example.com/ep1.jpg');
  assert.equal(res.entries[0].image, 'https://show.example.com/cover.jpg');
});

test('podcast adapter: iTunes search and Apple URL lookup resolve the feed', async () => {
  const feed = 'https://show.example.com/feed';
  const { res, ctx } = await run('podcast', { search: 'The Example Show', url: null }, {
    'https://itunes.apple.com/search?media=podcast&limit=1&term=The%20Example%20Show': JSON.stringify({ results: [{ feedUrl: feed }] }),
    [feed]: fixture('podcast.xml'),
  });
  assert.equal(res.entries.length, 2);
  assert.ok(ctx.calls[0].startsWith('https://itunes.apple.com/search'));
  const { res: r2 } = await run('podcast', { url: 'https://podcasts.apple.com/us/podcast/the-daily/id1200361736' }, {
    'https://itunes.apple.com/lookup?id=1200361736&entity=podcast': JSON.stringify({ results: [{ feedUrl: feed }] }),
    [feed]: fixture('podcast.xml'),
  });
  assert.equal(r2.entries.length, 2);
  await assert.rejects(run('podcast', { search: 'zzz', url: null }, { 'https://itunes.apple.com/search?media=podcast&limit=1&term=zzz': JSON.stringify({ results: [] }) }), /found no podcast/);
});

test('spotify: skipped without credentials, embed urls with them', async () => {
  const { res } = await run('spotify', { show: 'abc' }, {});
  assert.match(res.skipped, /SPOTIFY_CLIENT_ID/);
  const routes = {
    'https://accounts.spotify.com/api/token': JSON.stringify({ access_token: 'tok' }),
    'https://api.spotify.com/v1/shows/abc?market=ZA': JSON.stringify({ name: 'Show', publisher: 'Pub' }),
    'https://api.spotify.com/v1/shows/abc/episodes?market=ZA&limit=40': (u, init) => (init.headers.authorization === 'Bearer tok'
      ? JSON.stringify({ items: [{ id: 'ep1', name: 'Ep One', description: 'd', release_date: '2026-12-01', duration_ms: 60000, images: [{ url: 'https://i/1.jpg' }], external_urls: { spotify: 'https://open.spotify.com/episode/ep1' } }] })
      : { status: 401, body: '' }),
  };
  const { res: r2 } = await run('spotify', { show: 'abc' }, routes, { env: { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 's' } });
  assert.equal(r2.entries[0].media.embedUrl, 'https://open.spotify.com/embed/episode/ep1');
  assert.equal(r2.entries[0].media.duration, 60);
  assert.equal(r2.entries[0].type, 'podcast');
});

test('hackernews: points, comments, origin domain, boilerplate stripped', async () => {
  const { res } = await run('hackernews', { query: 'frontpage' }, { 'https://hnrss.org/frontpage': fixture('hn.xml') });
  const [a, b] = res.entries;
  assert.equal(a.type, 'discussion');
  assert.deepEqual(a.popularity, { score: 412, label: '412 points, 87 comments' });
  assert.deepEqual(a.origin, { name: 'tinydb.example.dev', domain: 'tinydb.example.dev' });
  assert.ok(!b.origin);
  const it = makeItem(b, src({ type: 'hackernews' }), { now }).item;
  assert.equal(it.summary, 'I am curious what everyone uses these days.');
  assert.equal(makeItem(a, src(), { now }).item.summary, '');
});

test('google-news: strips publisher suffix, origin from <source>, keeps the redirect link', async () => {
  const url = 'https://news.google.com/rss/search?q=jse&hl=en&gl=ZA&ceid=ZA:en';
  const { res } = await run('google-news', { query: 'jse' }, { [url]: fixture('googlenews.xml') });
  const e = res.entries[0];
  assert.equal(e.title, 'JSE hits record high as miners surge');
  assert.deepEqual(e.origin, { name: 'Reuters', domain: 'reuters.com' });
  assert.match(e.url, /^https:\/\/news\.google\.com\/rss\/articles\//);
  assert.equal(e.summaryHtml, '');
});

test('reddit: external link sets origin, footer removed; discussion type', async () => {
  const { res } = await run('reddit', { subreddit: 'technology' }, { 'https://www.reddit.com/r/technology/.rss': fixture('reddit.xml') });
  const e = res.entries[0];
  assert.equal(e.type, 'discussion');
  assert.deepEqual(e.origin, { name: 'theverge.com', domain: 'theverge.com' });
  assert.equal(makeItem(e, src({ type: 'reddit' }), { now }).item.summary, '');
});

test('github: release type; mastodon/bluesky: post type with generated titles', async () => {
  const gh = await run('github', { repo: 'o/r' }, { 'https://github.com/o/r/releases.atom': fixture('github.atom') });
  assert.equal(gh.res.entries[0].type, 'release');
  const ghItem = makeItem(gh.res.entries[0], src({ type: 'github' }), { now }).item;
  assert.equal(ghItem.title, 'v1.2.0');
  const m = await run('mastodon', { handle: '@Gargron@mastodon.social' }, { 'https://mastodon.social/@Gargron.rss': fixture('mastodon.xml') });
  assert.equal(m.res.entries[0].type, 'post');
  assert.ok(m.res.entries[0].title.length <= 100 && m.res.entries[0].title.startsWith('Just a short toot'));
  assert.equal(m.res.entries[0].image, 'https://files.example/pic.jpg');
  const b = await run('bluesky', { handle: 'name.bsky.social' }, { 'https://bsky.app/profile/name.bsky.social/rss': fixture('mastodon.xml') });
  assert.equal(b.res.entries[0].type, 'post');
});

test('substack and medium use the derived feed url', async () => {
  const s = await run('substack', { url: 'https://x.substack.com' }, { 'https://x.substack.com/feed': fixture('atom.xml') });
  assert.equal(s.res.entries.length, 2);
  const m = await run('medium', { url: 'https://medium.com/@name' }, { 'https://medium.com/feed/@name': fixture('rss2.xml') });
  assert.equal(m.res.entries.length, 4);
});

test('website: feed autodiscovery prefers posts over comments feed', async () => {
  const links = discoverFeedLinks(fixture('page-autodiscovery.html'), 'https://site.test/');
  assert.equal(links[0].url, 'https://site.test/posts.atom');
  const { res } = await run('website', { type: 'website', url: 'https://site.test/' }, {
    'https://site.test/': { body: fixture('page-autodiscovery.html'), headers: { 'content-type': 'text/html' } },
    'https://site.test/posts.atom': fixture('atom.xml'),
  });
  assert.equal(res.via, 'autodiscovery');
  assert.equal(res.entries.length, 2);
});

test('website: common feed paths when no autodiscovery link', async () => {
  const { res } = await run('website', { url: 'https://site.test/' }, {
    'https://site.test/': { body: fixture('page-nofeed.html'), headers: { 'content-type': 'text/html' } },
    'https://site.test/index.xml': fixture('rss2.xml'),
  });
  assert.equal(res.via, 'path /index.xml');
});

test('website: a URL that is itself a feed is detected by content', async () => {
  const { res } = await run('website', { url: 'https://site.test/dmrss/' }, { 'https://site.test/dmrss/': { body: fixture('rss2.xml'), headers: { 'content-type': 'text/html' } } });
  assert.equal(res.via, 'feed');
  assert.equal(res.entries.length, 4);
});

test('website: sitemap fallback fetches page metadata', async () => {
  const { res } = await run('website', { url: 'https://map.example.com/' }, {
    'https://map.example.com/': { body: '<html><head><title>Map</title></head><body>nothing</body></html>', headers: { 'content-type': 'text/html' } },
    'https://map.example.com/sitemap.xml': fixture('sitemap.xml'),
    'https://map.example.com/posts/newest-post': { body: fixture('article.html'), headers: { 'content-type': 'text/html' } },
  });
  assert.equal(res.via, 'sitemap');
  assert.equal(res.entries[0].url, 'https://map.example.com/posts/newest-post');
  assert.equal(res.entries[0].title, 'Og Title');
  assert.equal(res.entries[1].title, 'Older Post'); // page fetch 404 -> title from slug
});

test('website: heuristic article links and CSS selectors', async () => {
  const h = extractHeuristic(fixture('page-nofeed.html'), 'https://site.test/');
  assert.deepEqual(h.map((x) => x.url), ['https://site.test/news/first-big-story-of-the-day', 'https://site.test/news/second-story-from-the-desk']);
  assert.equal(h[0].published, '2026-12-03T08:00:00Z');
  assert.equal(h[0].image, 'https://site.test/i/1.jpg');
  const s = extractWithSelectors(fixture('page-selectors.html'), 'https://site.test/', { item: '.card', title: '.t', link: '.l', date: '.d', summary: '.s' });
  assert.equal(s.length, 2);
  assert.equal(s[0].title, 'Alpha result');
  assert.equal(s[0].url, 'https://site.test/a');
  assert.equal(s[0].summaryHtml, 'alpha summary');
  const { res } = await run('website', { url: 'https://site.test/', selectors: { item: '.card', title: '.t', link: '.l' } }, { 'https://site.test/': { body: fixture('page-selectors.html'), headers: { 'content-type': 'text/html' } } });
  assert.equal(res.via, 'selectors');
});

test('website with nothing usable gives an actionable error', async () => {
  await assert.rejects(run('website', { url: 'https://empty.test/' }, { 'https://empty.test/': { body: '<html><body><p>hi</p></body></html>', headers: { 'content-type': 'text/html' } } }), /add selectors/);
});

test('full text extraction: main block, sanitised, youtube iframes kept, scripts stripped', () => {
  const r = extractMainContent(fixture('article.html'), 'https://site.test/a');
  assert.ok(r.text.startsWith('Og Title This is the first paragraph'));
  assert.ok(!/evil|Footer junk|Menu links/.test(r.html + r.text));
  assert.match(r.html, /href="https:\/\/site\.test\/relative"/);
  assert.match(r.html, /youtube\.com\/embed\/abc/);
  assert.ok(!/evil\.example/.test(r.html));
});
