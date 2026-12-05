import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSource } from '../../../web/js/lib/source-detect.js';
import { assessSource, assessCollected, classifyError, summariseCollection } from '../../../web/js/lib/reachability.js';

const a = (raw, opts) => assessSource(detectSource(raw), opts);

test('News24 is blocked and offers Google News', () => {
  const r = a('https://www.news24.com');
  assert.equal(r.level, 'blocked');
  assert.match(r.title, /blocked on GitHub/);
  assert.deepEqual(r.suggestion.source, { type: 'google-news', query: 'site:news24.com', name: 'News24 (via Google News)' });
  assert.equal(a('https://businesstech.co.za/news/feed/').level, 'blocked');
  assert.match(a('https://www.sabcnews.com/sabcnews/feed').message, /certificate/);
});
test('social networks are unsupported with no one-click swap', () => {
  for (const u of ['https://x.com/someone', 'https://twitter.com/a', 'https://www.facebook.com/page', 'https://instagram.com/a', 'https://www.linkedin.com/in/a', 'https://tiktok.com/@a']) {
    const r = a(u);
    assert.equal(r.level, 'unsupported', u);
    assert.match(r.message, /Bluesky/);
  }
});
test('reddit warns, paywalled outlets are limited, spotify needs keys', () => {
  assert.equal(a('r/technology').level, 'warn');
  assert.match(a('r/technology').title, /GitHub/);
  assert.match(a('https://www.ft.com/rss/home').message, /headlines and summaries/);
  assert.equal(a('https://www.wsj.com/news/rss').level, 'warn');
  assert.match(assessSource({ type: 'spotify', show: 'abc' }).message, /problems\.md/);
});
test('ordinary sources have no warning', () => {
  for (const x of ['@veritasium', 'https://www.theverge.com', 'anthropics/claude-code', 'climate policy', 'https://feeds.bbci.co.uk/news/rss.xml']) assert.equal(a(x).level, 'ok', x);
});
test('observed errors give domain-level evidence', () => {
  const observed = { sources: [
    { name: 'Daily X', status: 'error', siteUrl: 'https://www.example-news.co.za/', url: 'https://www.example-news.co.za/feed', error: 'HTTP 403: blocked by the site\'s bot protection (https://www.example-news.co.za/feed)' },
    { name: 'Secure', status: 'error', siteUrl: 'https://tls.test', error: 'network error: UNABLE_TO_VERIFY_LEAF_SIGNATURE' },
    { name: 'Limited', status: 'error', url: 'https://slow.test/rss', error: 'HTTP 429: rate limited by slow.test' },
    { name: 'Gone', status: 'error', url: 'https://gone.test/rss', error: 'HTTP 404 for https://gone.test/rss' },
    { name: 'Fine', status: 'ok', url: 'https://fine.test/rss' },
  ] };
  const r = a('https://example-news.co.za/other', { observed });
  assert.equal(r.level, 'blocked');
  assert.equal(r.suggestion.source.query, 'site:example-news.co.za');
  assert.match(a('https://tls.test/feed', { observed }).message, /certificate problem/);
  assert.equal(a('https://slow.test/x', { observed }).level, 'warn');
  assert.equal(a('https://gone.test/x', { observed }).level, 'ok');   // per-feed errors are not domain evidence
  assert.equal(a('https://fine.test/x', { observed }).level, 'ok');
  assert.equal(a('https://news24.com', { observed: null }).level, 'blocked');
  assert.equal(a('https://example-news.co.za', { observed: observed.sources }).level, 'blocked');
});
test('classifyError', () => {
  assert.equal(classifyError('HTTP 404 for x'), null);
  assert.equal(classifyError('HTTP 429: rate limited by x').kind, 'rate');
  assert.equal(classifyError('network error: CERT_HAS_EXPIRED').kind, 'tls');
});
test('assessCollected maps list rows', () => {
  assert.equal(assessCollected({ status: 'ok', itemCount: 4, lastFetched: 'x' }).level, 'ok');
  assert.equal(assessCollected({ status: 'skipped', error: 'needs Spotify keys' }).title, 'Skipped');
  const bad = assessCollected({ status: 'error', name: 'News24', type: 'rss', siteUrl: 'https://www.news24.com', error: 'HTTP 403: blocked by the site\'s bot protection' });
  assert.equal(bad.level, 'blocked'); assert.equal(bad.suggestion.source.query, 'site:news24.com');
  assert.equal(assessCollected({ status: 'error', error: 'HTTP 404 for x', url: 'https://a.test/f' }).level, 'warn');
  assert.equal(assessCollected(null), null);
  assert.deepEqual(summariseCollection({ sources: [{ status: 'ok' }, { status: 'error' }, { status: 'skipped' }] }), { total: 3, failed: 1, skipped: 1, generatedAt: null });
});
