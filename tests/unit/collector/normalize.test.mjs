import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalUrl, itemId, htmlToText, truncate, makeItem, parseDate, parseDuration, formatCount, decodeEntities } from '../../../collector/lib/normalize.js';
import { src } from './helpers.mjs';

const now = new Date('2026-12-04T04:00:00Z');

test('canonicalUrl strips tracking params, fragments, default ports, trailing slashes', () => {
  assert.equal(canonicalUrl('https://Example.com/a/?utm_source=x&id=7&fbclid=1&gclid=2&ref=tw&mc_cid=3&mc_eid=4#frag'), 'https://example.com/a?id=7');
  assert.equal(canonicalUrl('http://example.com:80/x'), 'http://example.com/x');
  assert.equal(canonicalUrl('/rel/path?utm_campaign=z', 'https://base.test/feed'), 'https://base.test/rel/path');
  assert.equal(canonicalUrl('https://a.com/?b=2&a=1'), 'https://a.com/?a=1&b=2');
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
  assert.equal(canonicalUrl(''), null);
});

test('itemId is a stable 12-char sha1 of the canonical url', () => {
  const a = itemId(canonicalUrl('https://example.com/a?utm_source=x'));
  const b = itemId(canonicalUrl('https://example.com/a?fbclid=zzz#top'));
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.notEqual(a, itemId('https://example.com/b'));
});

test('htmlToText decodes entities, strips tags and handles double-escaped markup', () => {
  assert.equal(htmlToText('<p>Rand &amp; JSE &#8211; up</p>'), 'Rand & JSE – up');
  assert.equal(htmlToText('&lt;p&gt;escaped &amp;amp; twice&lt;/p&gt;'), 'escaped & twice');
  assert.equal(htmlToText('a<br>b<script>x()</script>'), 'a b');
  assert.equal(htmlToText('Copyright &copy; 2026&nbsp;Example'), 'Copyright © 2026 Example');
  assert.equal(decodeEntities('A &amp; B'), 'A & B');
  assert.equal(htmlToText(null), '');
});

test('truncate keeps summaries at or below 400 chars on a word boundary', () => {
  const long = 'word '.repeat(200);
  const t = truncate(long, 400);
  assert.ok(t.length <= 400);
  assert.ok(t.endsWith('…'));
  assert.equal(truncate('short', 400), 'short');
});

test('dates and durations', () => {
  assert.equal(parseDate('Thu, 03 Dec 2026 08:30:00 +0200').toISOString(), '2026-12-03T06:30:00.000Z');
  assert.equal(parseDate('Fri, 04 Dec 2026 10:00:00 SAST').toISOString(), '2026-12-04T10:00:00.000Z');
  assert.equal(parseDate('2026-12-02').toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(parseDate('garbage'), null);
  assert.equal(parseDuration('01:02:03'), 3723);
  assert.equal(parseDuration('45:10'), 2710);
  assert.equal(parseDuration('1800'), 1800);
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration(''), null);
  assert.equal(formatCount(1234567), '1.2M');
  assert.equal(formatCount(412), '412');
});

test('makeItem builds the contract shape', () => {
  const r = makeItem({
    title: 'Rand firms &amp; JSE rallies', url: '/a?utm_source=x', guid: 'g1', author: ' Ann ', summaryHtml: '<p>Hello &amp;amp; welcome</p><img src="/i.jpg">',
    published: 'Thu, 03 Dec 2026 08:30:00 GMT', lang: 'en-ZA',
  }, src(), { now, baseUrl: 'https://news.test/feed' });
  const it = r.item;
  assert.equal(it.title, 'Rand firms & JSE rallies');
  assert.equal(it.url, 'https://news.test/a');
  assert.equal(it.id, itemId('https://news.test/a'));
  assert.equal(it.author, 'Ann');
  assert.equal(it.summary, 'Hello & welcome');
  assert.equal(it.image, 'https://news.test/i.jpg');
  assert.equal(it.published, '2026-12-03T08:30:00Z');
  assert.equal(it.fetched, '2026-12-04T04:00:00Z');
  assert.equal(it.lang, 'en');
  assert.equal(it.type, 'article');
  assert.deepEqual(it.tags, ['t']);
  for (const k of ['media', 'popularity', 'origin']) assert.equal(it[k], null);
  assert.equal(it.hasContent, false);
  assert.equal(it.highlight, false);
});

test('makeItem: future dates clamp to now, missing dates are flagged, bad entries dropped', () => {
  const fut = makeItem({ title: 'x', url: 'https://a.test/x', published: '2031-01-01T00:00:00Z' }, src(), { now }).item;
  assert.equal(fut.published, '2026-12-04T04:00:00Z');
  const undated = makeItem({ title: 'x', url: 'https://a.test/y' }, src(), { now }).item;
  assert.equal(undated.published, null);
  assert.equal(makeItem({ title: 'no link' }, src(), { now }), null);
  assert.equal(makeItem({ url: 'https://a.test/z' }, src(), { now }), null);
});

test('makeItem: title falls back to summary, summary truncated to 400', () => {
  const it = makeItem({ title: '', url: 'https://a.test/p', summaryHtml: `<p>${'lorem ipsum '.repeat(80)}</p>` }, src(), { now }).item;
  assert.ok(it.title.length <= 100);
  assert.ok(it.summary.length <= 400);
});
