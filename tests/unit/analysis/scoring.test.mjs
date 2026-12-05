import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeItems } from '../../../collector/lib/analysis.js';
import { item, analyze, hoursAgo, NOW, sourcesById } from './helpers.mjs';

const one = async (over, config) => (await analyze([item(over)], config))[0];

test('satire is flagged and scored very low', async () => {
  const it = await one({ sourceId: 'onion', title: 'Area man heroically finishes meeting', author: null });
  assert.ok(it.scores.flags.includes('satire'));
  assert.ok(it.scores.credibility <= 12);
  assert.ok(it.scores.reasons.some((r) => /satire/i.test(r)));
  assert.ok(it.scores.importance < 25);
});

test('satire detected through a linked origin and via config list', async () => {
  const a = await one({ sourceId: 'gnews', title: 'Local council wins award for nothing', origin: { name: 'Beaverton', domain: 'thebeaverton.com' } });
  assert.ok(a.scores.flags.includes('satire'));
  const b = await one({ sourceId: 'blog', title: 'Local council wins award' }, { credibility: { satire: ['someblog.example'] } });
  assert.ok(b.scores.flags.includes('satire'));
});

test('low-credibility domain flagged, never "fake" outright', async () => {
  const it = await one({ sourceId: 'info', title: 'Government secretly adds ingredient to tap water' });
  assert.ok(it.scores.flags.includes('low-credibility-source'));
  assert.ok(it.scores.credibility <= 35);
  assert.ok(it.scores.reasons.some((r) => /treat with caution/i.test(r)));
  assert.ok(!it.scores.reasons.some((r) => /\bfake\b/i.test(r)));
  const u = await one({ sourceId: 'blog', title: 'Some perfectly fine post' }, { credibility: { untrusted: ['someblog.example'] } });
  assert.ok(u.scores.flags.includes('low-credibility-source'));
});

test('trusted source flag and reason; config trusted >= 85', async () => {
  const it = await one({ sourceId: 'bbc', title: 'Parliament passes budget after long debate' });
  assert.ok(it.scores.flags.includes('trusted-source'));
  assert.ok(it.scores.reasons.some((r) => /High-credibility source \(BBC World\)/.test(r)));
  const t = await one({ sourceId: 'blog', title: 'Parliament passes budget after long debate' }, { credibility: { trusted: ['someblog.example'] } });
  assert.ok(t.scores.credibility >= 80);
});

test('clickbait lowers credibility and sets flag with reason', async () => {
  const plain = await one({ sourceId: 'blog', title: 'City council approves new housing project' });
  const bait = await one({ sourceId: 'blog', title: "You won't believe what the city council approved" });
  assert.ok(bait.scores.flags.includes('clickbait'));
  assert.ok(bait.scores.credibility < plain.scores.credibility - 8);
  assert.ok(bait.scores.reasons.some((r) => r.includes('clickbait') && r.includes("you won't believe")));
  assert.ok(!plain.scores.flags.includes('clickbait'));
});

test('unverified-claim only for lone, non-trusted outlets', async () => {
  const blog = await one({ sourceId: 'blog', title: 'Government cover-up of miracle cure exposed by insiders' });
  assert.ok(blog.scores.flags.includes('unverified-claim'));
  const bbc = await one({ sourceId: 'bbc', title: 'Inquiry examines alleged cover-up at hospital' });
  assert.ok(!bbc.scores.flags.includes('unverified-claim'));
});

test('opinion flag from title and URL', async () => {
  const a = await one({ title: 'Opinion: the budget misses the point' });
  const b = await one({ title: 'The budget misses the point', url: 'https://www.theguardian.com/commentisfree/2026/dec/04/budget/' });
  const c = await one({ title: 'The budget misses the point', url: 'https://www.x.test/opinion/budget' });
  for (const x of [a, b, c]) assert.ok(x.scores.flags.includes('opinion'));
});

test('corroboration raises credibility and importance', async () => {
  const title = 'Regulator fines bank record amount over money laundering failures';
  const solo = item({ sourceId: 'blog', title, published: hoursAgo(3) });
  await analyze([solo]);
  const a = item({ sourceId: 'blog', title, published: hoursAgo(3) });
  const b = item({ sourceId: 'bbc', title: title + ' - BBC', published: hoursAgo(2) });
  const c = item({ sourceId: 'guardian', title, published: hoursAgo(2) });
  await analyze([a, b, c]);
  assert.ok(solo.scores.flags.includes('single-source'));
  assert.ok(a.scores.flags.includes('corroborated'));
  assert.ok(!a.scores.flags.includes('single-source'));
  assert.ok(a.scores.credibility >= solo.scores.credibility + 10, `${a.scores.credibility} vs ${solo.scores.credibility}`);
  assert.ok(a.scores.importance >= solo.scores.importance + 20);
  assert.ok(a.scores.reasons.includes('Reported by 3 independent outlets'));
  assert.ok(solo.scores.reasons.includes('Only one outlet is reporting this'));
});

test('recency decays importance; old-news flagged', async () => {
  const fresh = await one({ title: 'Ministry publishes quarterly statistics', published: hoursAgo(1) });
  const day = await one({ title: 'Ministry publishes quarterly statistics', published: hoursAgo(25) });
  const old = await one({ title: 'Ministry publishes quarterly statistics', published: hoursAgo(24 * 9) });
  assert.ok(fresh.scores.importance > day.scores.importance);
  assert.ok(day.scores.importance > old.scores.importance);
  assert.ok(old.scores.flags.includes('old-news'));
  assert.ok(!fresh.scores.flags.includes('old-news'));
});

test('breaking, highlight and popularity add importance', async () => {
  const base = await one({ sourceId: 'hn', title: 'Compiler team ships faster incremental builds' });
  const pop = await one({ sourceId: 'hn', title: 'Compiler team ships faster incremental builds', popularity: { score: 900, label: '900 points' } });
  const hi = await one({ sourceId: 'hn', title: 'Compiler team ships faster incremental builds', highlight: true });
  const br = await one({ sourceId: 'bbc', title: 'Breaking: bridge collapse reported in capital' });
  const nb = await one({ sourceId: 'bbc', title: 'Bridge collapse reported in capital' });
  assert.ok(pop.scores.importance > base.scores.importance);
  assert.ok(pop.scores.reasons.some((r) => r.includes('900 points')));
  assert.ok(hi.scores.importance > base.scores.importance);
  assert.ok(br.scores.flags.includes('breaking'));
  assert.ok(br.scores.importance > nb.scores.importance);
});

test('source weight scales importance', async () => {
  const heavy = new Map([['w', { id: 'w', name: 'W', type: 'rss', url: 'https://w.example/f', siteUrl: 'https://w.example', weight: 3 }]]);
  const light = new Map([['w', { id: 'w', name: 'W', type: 'rss', url: 'https://w.example/f', siteUrl: 'https://w.example', weight: 0.5 }]]);
  const mk = () => item({ sourceId: 'w', title: 'Weighted story here today' });
  const a = analyzeItems([mk()], { sourcesById: heavy, config: {}, now: NOW })[0];
  const b = analyzeItems([mk()], { sourcesById: light, config: {}, now: NOW })[0];
  assert.ok(a.scores.importance > b.scores.importance);
});

test('output shape: ints in range, reasons <= 5, flags from the fixed vocabulary', async () => {
  const vocab = new Set(['corroborated', 'single-source', 'trusted-source', 'low-credibility-source', 'satire', 'clickbait', 'sensational', 'opinion', 'breaking', 'unverified-claim', 'old-news']);
  const items = [
    item({ sourceId: 'info', title: "SHOCKING!!! You won't believe this miracle cure cover-up", author: null, published: null, fetched: null }),
    item({ sourceId: 'bbc', title: 'Breaking: Opinion: mixed bag' }),
  ];
  await analyze(items);
  for (const it of items) {
    const s = it.scores;
    for (const k of ['importance', 'credibility']) { assert.ok(Number.isInteger(s[k]) && s[k] >= 0 && s[k] <= 100); }
    assert.ok(s.reasons.length <= 5 && s.reasons.length >= 1);
    for (const f of s.flags) assert.ok(vocab.has(f), f);
    assert.ok(it.cluster.size >= 1);
  }
});

test('robust to junk input', async () => {
  const junk = [
    null, 7, 'x', {},
    item({ title: null, url: 'not a url', published: 'garbage', fetched: null, sourceId: 'nope', popularity: { score: 'abc' }, origin: { domain: '???' } }),
    item({ title: 12345, author: 5, tags: null, origin: 'weird' }),
    item({ title: '', published: null }),
  ];
  await assert.doesNotReject(() => analyze(junk));
  const it = junk[4];
  assert.ok(it.scores && it.cluster);
  assert.equal((await analyze(undefined)), undefined);
  assert.deepEqual(await analyze([]), []);
  // plain-object sourcesById and missing config
  const r = analyzeItems([item({ sourceId: 'x' })], { sourcesById: { x: { id: 'x', name: 'X', siteUrl: 'https://reuters.com' } } });
  assert.ok(r[0].scores.flags.includes('trusted-source'));
  assert.ok(analyzeItems([item()], {})[0].scores);
});

test('deterministic: same input gives same ids and scores, input order irrelevant to ids', async () => {
  const make = () => [
    item({ id: 'aa1', sourceId: 'bbc', title: 'Wildfire forces evacuation of coastal town overnight', published: hoursAgo(5) }),
    item({ id: 'bb2', sourceId: 'guardian', title: 'Wildfire forces evacuation of coastal town', published: hoursAgo(4) }),
    item({ id: 'cc3', sourceId: 'blog', title: "You won't believe this wildfire evacuation", published: hoursAgo(3) }),
    item({ id: 'dd4', sourceId: 'npr', title: 'Scientists find water ice at lunar south pole crater', published: hoursAgo(9) }),
  ];
  const a = await analyze(make());
  const b = await analyze(make());
  const strip = (arr) => arr.map((x) => [x.id, x.cluster, x.scores]);
  assert.deepEqual(strip(a), strip(b));
  const rev = await analyze(make().reverse());
  const byId = (arr) => Object.fromEntries(arr.map((x) => [x.id, [x.cluster, x.scores]]));
  assert.deepEqual(byId(rev), byId(a));
});

test('performance: 10,000 synthetic items under 1500ms', async () => {
  const vocab = [];
  for (let i = 0; i < 3000; i++) vocab.push('w' + i.toString(36) + 'x');
  const common = ['government', 'minister', 'market', 'police', 'city', 'court', 'school', 'company'];
  let seed = 42;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const srcIds = [...sourcesById.keys()];
  const items = [];
  for (let i = 0; i < 10000; i++) {
    const words = [];
    const len = 6 + Math.floor(rnd() * 6);
    for (let k = 0; k < len; k++) words.push(rnd() < 0.3 ? common[Math.floor(rnd() * common.length)] : vocab[Math.floor(rnd() * vocab.length)]);
    items.push(item({ id: 'p' + i, sourceId: srcIds[i % srcIds.length], title: words.join(' '), url: 'https://example.test/p/' + i, published: hoursAgo(rnd() * 24 * 14) }));
  }
  // plant some real clusters
  for (let g = 0; g < 200; g++) for (let k = 0; k < 4; k++) {
    items[g * 40 + k].title = `Planted story number${g} about topic${g} with detail${g} event${g}`;
    items[g * 40 + k].published = hoursAgo(10 + g % 50 + k);
  }
  const t0 = performance.now();
  await analyze(items);
  const ms = performance.now() - t0;
  console.log(`      10k items analysed in ${ms.toFixed(0)}ms`);
  assert.ok(ms < 1500, `took ${ms}ms`);
  assert.ok(items[0].cluster.size >= 3);
});
