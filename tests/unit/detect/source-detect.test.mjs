import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSource, feedUrlFor, slugify, SOURCE_TYPES } from '../../../web/js/lib/source-detect.js';

const cases = [
  ['https://www.youtube.com/@veritasium', { type: 'youtube', channel: '@veritasium' }, null],
  ['@Fireship', { type: 'youtube', channel: '@Fireship' }, null],
  ['https://www.youtube.com/channel/UCHnyfMqiRRG1u-2MsSQLbXA', { type: 'youtube', channel: 'UCHnyfMqiRRG1u-2MsSQLbXA' },
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA'],
  ['https://www.youtube.com/playlist?list=PL123abc', { type: 'youtube', playlist: 'PL123abc' },
    'https://www.youtube.com/feeds/videos.xml?playlist_id=PL123abc'],
  ['r/worldnews', { type: 'reddit', subreddit: 'worldnews' }, 'https://www.reddit.com/r/worldnews/.rss'],
  ['https://old.reddit.com/r/southafrica/', { type: 'reddit', subreddit: 'southafrica' }, 'https://www.reddit.com/r/southafrica/.rss'],
  ['https://github.com/anthropics/claude-code', { type: 'github', repo: 'anthropics/claude-code' },
    'https://github.com/anthropics/claude-code/releases.atom'],
  ['anthropics/claude-code', { type: 'github', repo: 'anthropics/claude-code' },
    'https://github.com/anthropics/claude-code/releases.atom'],
  ['@Gargron@mastodon.social', { type: 'mastodon', handle: '@Gargron@mastodon.social' }, 'https://mastodon.social/@Gargron.rss'],
  ['https://mastodon.social/@Gargron', { type: 'mastodon', handle: '@Gargron@mastodon.social' }, 'https://mastodon.social/@Gargron.rss'],
  ['jay.bsky.social', { type: 'bluesky', handle: 'jay.bsky.social' }, 'https://bsky.app/profile/jay.bsky.social/rss'],
  ['https://bsky.app/profile/jay.bsky.social', { type: 'bluesky', handle: 'jay.bsky.social' }, 'https://bsky.app/profile/jay.bsky.social/rss'],
  ['https://feeds.bbci.co.uk/news/world/rss.xml', { type: 'rss' }, 'https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['https://github.blog/feed/', { type: 'rss' }, 'https://github.blog/feed/'],
  ['https://simonwillison.net/', { type: 'website' }, null],
  ['https://example.com/sitemap.xml', { type: 'sitemap' }, 'https://example.com/sitemap.xml'],
  ['https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk', { type: 'spotify', show: '4rOoJ6Egrf8K2IrywzwOMk' }, null],
  ['https://news.ycombinator.com/', { type: 'hackernews' }, 'https://hnrss.org/frontpage'],
  ['https://someone.substack.com/p/a-post', { type: 'substack', url: 'https://someone.substack.com' }, 'https://someone.substack.com/feed'],
  ['https://medium.com/@someone', { type: 'medium' }, 'https://medium.com/feed/@someone'],
  ['https://lexfridman.com/feed/podcast/', { type: 'rss' }, 'https://lexfridman.com/feed/podcast/'],
];

for (const [input, expected, feed] of cases) {
  test(`detectSource(${input})`, () => {
    const got = detectSource(input);
    for (const [k, v] of Object.entries(expected)) assert.equal(got[k], v, `${k} for ${input}`);
    assert.ok(SOURCE_TYPES[got.type], `known type ${got.type}`);
    assert.equal(feedUrlFor(got), feed);
  });
}

test('free text becomes a Google News search with a podcast alternative', () => {
  const got = detectSource('climate policy south africa');
  assert.equal(got.type, 'google-news');
  assert.equal(got.alternatives[0].type, 'podcast');
  assert.match(feedUrlFor(got), /^https:\/\/news\.google\.com\/rss\/search\?q=climate%20policy/);
});

test('empty and junk input never throws', () => {
  for (const junk of ['', '   ', null, undefined, 42, {}, 'http://', '::::']) {
    assert.doesNotThrow(() => detectSource(junk));
  }
  assert.equal(detectSource(''), null);
  assert.equal(feedUrlFor(null), null);
  assert.equal(feedUrlFor({ type: 'nope' }), null);
});

test('hackernews search queries use hnrss newest', () => {
  assert.equal(feedUrlFor({ type: 'hackernews', query: 'rust' }), 'https://hnrss.org/newest?q=rust');
});

test('slugify', () => {
  assert.equal(slugify('World News/South Africa News24'), 'world-news-south-africa-news24');
  assert.equal(slugify('Café Été'), 'cafe-ete');
  assert.equal(slugify(''), 'source');
});
