import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterItems, titleTokens } from '../../../collector/lib/analysis.js';
import { item, analyze, hoursAgo, sourcesById } from './helpers.mjs';

test('same story from 3 outlets clusters with size 3', async () => {
  const a = item({ sourceId: 'bbc', title: 'Eskom suspends load shedding as power stations recover', published: hoursAgo(5) });
  const b = item({ sourceId: 'guardian', title: 'Eskom suspends load shedding after power stations recover', published: hoursAgo(4) });
  const c = item({ sourceId: 'news24', title: 'Load shedding suspended: Eskom says power stations recovering', published: hoursAgo(3) });
  const other = item({ sourceId: 'npr', title: 'Heavy snow closes mountain passes across Colorado', published: hoursAgo(3) });
  await analyze([a, b, c, other]);
  assert.equal(a.cluster.id, b.cluster.id);
  assert.equal(a.cluster.id, c.cluster.id);
  assert.equal(a.cluster.size, 3);
  assert.deepEqual([...a.cluster.sources].sort(), ['bbc', 'guardian', 'news24']);
  assert.equal(other.cluster.size, 1);
  assert.notEqual(other.cluster.id, a.cluster.id);
  assert.match(a.cluster.id, /^c-[0-9a-f]{8}$/);
});

test('same outlet twice counts once', async () => {
  const a = item({ sourceId: 'bbc', title: 'Central bank raises interest rate to curb inflation', published: hoursAgo(6) });
  const b = item({ sourceId: 'bbc', title: 'Central bank raises interest rate to curb inflation - live updates', published: hoursAgo(5), url: 'https://example.test/other' });
  const c = item({ sourceId: 'guardian', title: 'Central bank raises interest rate in bid to curb inflation', published: hoursAgo(4) });
  await analyze([a, b, c]);
  assert.equal(a.cluster.id, b.cluster.id);
  assert.equal(c.cluster.id, a.cluster.id);
  assert.equal(a.cluster.size, 2);
});

test('unrelated stories sharing generic words do not cluster', async () => {
  const a = item({ sourceId: 'bbc', title: 'Government announces new plan for schools' });
  const b = item({ sourceId: 'guardian', title: 'Company announces new plan for stores' });
  const c = item({ sourceId: 'npr', title: 'City says new bridge plan will open next year' });
  const d = item({ sourceId: 'news24', title: 'Minister says government plan for hospitals is ready' });
  await analyze([a, b, c, d]);
  assert.equal(new Set([a, b, c, d].map((x) => x.cluster.id)).size, 4);
});

test('time window is respected', async () => {
  const a = item({ sourceId: 'bbc', title: 'Parliament passes sweeping data protection amendment bill', published: hoursAgo(200) });
  const b = item({ sourceId: 'guardian', title: 'Parliament passes sweeping data protection amendment bill', published: hoursAgo(2) });
  await analyze([a, b]);
  assert.notEqual(a.cluster.id, b.cluster.id);
  const c = item({ sourceId: 'npr', title: 'Parliament passes sweeping data protection amendment bill', published: hoursAgo(30) });
  await analyze([b, c]);
  assert.equal(b.cluster.id, c.cluster.id);
});

test('chains of loosely similar headlines do not merge across a long span', async () => {
  const mk = (h, t, s) => item({ sourceId: s, title: t, published: hoursAgo(h) });
  const items = [
    mk(150, 'Flood warning issued for Limpopo river towns tonight', 'bbc'),
    mk(110, 'Flood warning issued for Limpopo river towns, roads closed', 'guardian'),
    mk(70, 'Limpopo river towns roads closed, relief teams deployed', 'npr'),
    mk(30, 'Relief teams deployed, Limpopo roads closed, schools shut', 'news24'),
    mk(2, 'Schools shut, relief teams deployed as Limpopo recovers', 'gnews'),
  ];
  await analyze(items);
  assert.ok(new Set(items.map((x) => x.cluster.id)).size >= 2);
});

test('Google News style " - Publisher" suffix is ignored', async () => {
  const a = item({ sourceId: 'gnews', title: 'Rand strengthens against dollar after US inflation data - Reuters', origin: { name: 'Reuters', domain: 'reuters.com' } });
  const b = item({ sourceId: 'bbc', title: 'Rand strengthens against dollar after US inflation data' });
  const c = item({ sourceId: 'gnews', title: 'Rand strengthens against dollar after US inflation data | Moneyweb', origin: { name: 'Moneyweb', domain: 'moneyweb.co.za' } });
  assert.deepEqual(titleTokens('Foo bar baz qux - Reuters', ['reuters']), titleTokens('Foo bar baz qux'));
  await analyze([a, b, c]);
  assert.equal(a.cluster.id, b.cluster.id);
  assert.equal(a.cluster.id, c.cluster.id);
  assert.equal(a.cluster.size, 3);
});

test('origin domain is used for outlet counting', async () => {
  const a = item({ sourceId: 'gnews', title: 'Telecom giant fined over data breach in landmark ruling', origin: { name: 'Reuters', domain: 'reuters.com' } });
  const b = item({ sourceId: 'hn', title: 'Telecom giant fined over data breach in landmark ruling', origin: { name: 'Reuters', domain: 'www.reuters.com' }, url: 'https://reuters.com/x' });
  const c = item({ sourceId: 'hn', title: 'Telecom giant fined over data breach in landmark ruling', origin: { name: 'BBC', domain: 'bbc.co.uk' }, url: 'https://bbc.co.uk/x' });
  await analyze([a, b, c]);
  assert.equal(a.cluster.size, 2); // reuters.com (via two aggregators) + bbc.co.uk
});

test('same canonical URL clusters even with different titles', async () => {
  const a = item({ sourceId: 'bbc', title: 'Alpha', url: 'https://www.example.test/story/1?utm_source=x' });
  const b = item({ sourceId: 'gnews', title: 'Totally different words here', url: 'https://example.test/story/1/', origin: { name: 'Ex', domain: 'example.test' } });
  await analyze([a, b]);
  assert.equal(a.cluster.id, b.cluster.id);
});

test('clusterItems is pure and tolerates junk', () => {
  const items = [null, undefined, 5, item({ title: null, url: 'nonsense', published: null, fetched: null }), item({ title: '' })];
  const before = JSON.stringify(items);
  const r = clusterItems(items, { sourcesById });
  assert.equal(JSON.stringify(items), before);
  assert.equal(r.indexOf[0], -1);
  assert.ok(r.indexOf[3] >= 0);
});
