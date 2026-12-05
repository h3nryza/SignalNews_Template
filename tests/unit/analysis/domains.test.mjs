import test from 'node:test';
import assert from 'node:assert/strict';
import { domainOf, sourceCredibility } from '../../../collector/lib/analysis.js';

test('domainOf strips www/m/amp and reduces to the registrable domain', () => {
  assert.equal(domainOf('https://www.news24.com/news/x'), 'news24.com');
  assert.equal(domainOf('https://m.news24.com/x'), 'news24.com');
  assert.equal(domainOf('https://amp.theguardian.com/a'), 'theguardian.com');
  assert.equal(domainOf('https://www.bbc.co.uk/news'), 'bbc.co.uk');
  assert.equal(domainOf('https://feeds.bbci.co.uk/news/world/rss.xml'), 'bbc.co.uk');
  assert.equal(domainOf('https://feeds.npr.org/1001/rss.xml'), 'npr.org');
  assert.equal(domainOf('https://feeds.news24.com/articles/x'), 'news24.com');
  assert.equal(domainOf('https://www.dailymaverick.co.za/dmrss/'), 'dailymaverick.co.za');
  assert.equal(domainOf('abcnews.com.co/story'), 'abcnews.com.co');
  assert.equal(domainOf('https://news.ycombinator.com/item?id=1'), 'news.ycombinator.com');
  assert.equal(domainOf('https://someone.substack.com/p/x'), 'someone.substack.com');
});

test('domainOf returns null on junk', () => {
  for (const j of [null, undefined, '', '   ', 'not a url', 'javascript:alert(1)', 42, {}, 'http://']) {
    assert.equal(domainOf(j), null, String(j));
  }
});

test('sourceCredibility: explicit override wins, lists apply, defaults sensible', () => {
  const cfg = { credibility: { trusted: ['someblog.example'], untrusted: ['dodgy.example'], satire: ['funny.example'] } };
  assert.equal(sourceCredibility({ siteUrl: 'https://www.reuters.com', credibility: 33 }, cfg), 33);
  assert.equal(sourceCredibility({ siteUrl: 'https://www.reuters.com' }, cfg) >= 85, true);
  assert.equal(sourceCredibility({ siteUrl: 'https://someblog.example' }, cfg) >= 85, true);
  assert.equal(sourceCredibility({ siteUrl: 'https://dodgy.example' }, cfg), 15);
  assert.equal(sourceCredibility({ siteUrl: 'https://funny.example' }, cfg), 10);
  assert.equal(sourceCredibility({ siteUrl: 'https://theonion.com' }, {}), 10);
  assert.ok(sourceCredibility({ siteUrl: 'https://infowars.com' }, undefined) <= 15);
  const unknown = sourceCredibility({ url: 'https://random.example/feed' }, {});
  assert.ok(unknown >= 55 && unknown <= 60);
  assert.ok(sourceCredibility({ type: 'reddit', siteUrl: 'https://reddit.com/r/x' }, {}) <= 52);
  assert.ok(sourceCredibility({ credibility: 150, url: 'https://x.example' }, {}) === 100);
  assert.equal(sourceCredibility(null, null) >= 0, true);
});

test('mainstream broadcasters that Google News surfaces carry reputation data', () => {
  // live run: CBS News and ITV were reported as "No reputation data"
  for (const [url, min] of [['https://www.cbsnews.com/x', 70], ['https://www.itv.com/news', 70], ['https://www.cnbcafrica.com/x', 65]]) {
    assert.ok(sourceCredibility({ url, siteUrl: url }, {}) >= min, url);
  }
});
