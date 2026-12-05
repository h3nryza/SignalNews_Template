import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, parseSitemap, NotFeedError } from '../../../collector/lib/sources/feed-parser.js';
import { fixture } from './helpers.mjs';

test('RSS 2.0: CDATA, namespaces, relative links, missing dates, enclosures', () => {
  const f = parseFeed(fixture('rss2.xml'), { baseUrl: 'https://news.example.com/feed' });
  assert.equal(f.format, 'rss');
  assert.equal(f.title, 'Example News');
  assert.equal(f.lang, 'en-ZA');
  assert.equal(f.entries.length, 4);
  const [a, b] = f.entries;
  assert.equal(a.title, 'Rand firms &amp; JSE rallies'); // CDATA is literal; normalize decodes it
  assert.match(a.url, /^https:\/\/news\.example\.com\/2026\/12\/03\/rand-firms/);
  assert.equal(a.author, 'Thandi Nkosi');
  assert.equal(a.guid, 'post-1001');
  assert.match(a.contentHtml, /central bank held rates/);
  assert.equal(a.image, 'https://news.example.com/img/thumb.jpg');
  assert.deepEqual(a.categories, ['Markets']);
  assert.equal(b.published, null);
  assert.equal(b.image, 'https://news.example.com/img/enc.png');
  assert.deepEqual(b.enclosures, []);
});

test('Atom: xml:base, alternate link, html and xhtml text, categories', () => {
  const f = parseFeed(fixture('atom.xml'), { baseUrl: 'https://blog.example.org/atom.xml' });
  assert.equal(f.format, 'atom');
  assert.equal(f.siteUrl, 'https://blog.example.org/');
  assert.equal(f.entries[0].url, 'https://blog.example.org/posts/shipping-v2');
  assert.equal(f.entries[0].author, 'Sam Dev');
  assert.equal(f.entries[0].published, '2026-12-02T09:15:00Z');
  assert.deepEqual(f.entries[0].categories, ['release']);
  assert.match(f.entries[0].contentHtml, /<p>We shipped version two/);
  assert.match(f.entries[1].summaryHtml, /XHTML summary/);
  assert.equal(f.entries[1].published, '2026-12-01T09:15:00Z'); // falls back to updated
});

test('RDF / RSS 1.0 with dc:date and ISO-8859-1 declaration', () => {
  const f = parseFeed(fixture('rdf.xml'));
  assert.equal(f.format, 'rdf');
  assert.equal(f.entries.length, 2);
  assert.equal(f.entries[0].published, '2026-12-02T12:00:00+00:00');
  assert.equal(f.entries[0].author, 'Ann');
  assert.equal(f.entries[1].url, 'https://old.example.net/b');
});

test('JSON Feed 1.1', () => {
  const f = parseFeed(fixture('jsonfeed.json'), { baseUrl: 'https://json.example.com/feed.json' });
  assert.equal(f.format, 'jsonfeed');
  assert.equal(f.entries.length, 2);
  assert.equal(f.entries[0].author, 'Jo');
  assert.equal(f.entries[0].image, 'https://json.example.com/one.jpg');
  assert.equal(f.entries[1].url, 'https://json.example.com/two');
  assert.deepEqual(f.entries[0].categories, ['a', 'b']);
});

test('YouTube feed: video id, thumbnail, views from media:community', () => {
  const f = parseFeed(fixture('youtube.xml'));
  const e = f.entries[0];
  assert.equal(e.videoId, 'abcDEF12345');
  assert.equal(e.image, 'https://i2.ytimg.com/vi/abcDEF12345/hqdefault.jpg');
  assert.equal(e.views, 1234567);
  assert.match(e.summaryHtml, /spinning things/);
  assert.deepEqual(e.enclosures.map((x) => x.type), ['application/x-shockwave-flash']);
});

test('Podcast feed: audio enclosure, itunes duration and image', () => {
  const f = parseFeed(fixture('podcast.xml'), { baseUrl: 'https://show.example.com/feed' });
  assert.equal(f.entries[0].duration, 3723);
  assert.equal(f.entries[0].enclosures[0].url, 'https://cdn.example.com/ep2.mp3');
  assert.equal(f.entries[1].duration, 1800);
  assert.equal(f.entries[1].image, 'https://show.example.com/ep1.jpg');
  assert.equal(f.image, 'https://show.example.com/cover.jpg');
});

test('non-feeds throw NotFeedError', () => {
  for (const bad of ['', '   ', '<!doctype html><html></html>', '<html><body/></html>', 'plain text', '<foo><bar/></foo>', '{"nope": 1}', '{broken']) {
    assert.throws(() => parseFeed(bad), NotFeedError, bad);
  }
});

test('sitemap and sitemap index', () => {
  const s = parseSitemap(fixture('sitemap.xml'));
  assert.equal(s.kind, 'urlset');
  assert.equal(s.urls.length, 2);
  assert.equal(s.urls[1].lastmod, '2026-12-03T10:00:00Z');
  const idx = parseSitemap('<sitemapindex xmlns="x"><sitemap><loc>https://a/p1.xml</loc><lastmod>2026-01-01</lastmod></sitemap></sitemapindex>');
  assert.equal(idx.kind, 'index');
  assert.equal(idx.urls[0].loc, 'https://a/p1.xml');
});
