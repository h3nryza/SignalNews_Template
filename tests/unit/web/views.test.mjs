import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupClusters, sortRows, selectBriefing, trendingScore, mostReadScore, outletNames, topFolder, isVideo, briefingTopCount } from '../../../web/js/lib/views.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const h = (hrs) => new Date(NOW - hrs * 3600000).toISOString();
const mk = (id, o = {}) => ({ id, sourceId: o.src || `s-${id}`, title: id, published: h(o.age ?? 1), cluster: o.c ? { id: o.c, size: o.size ?? 2, sources: o.sources || [] } : { id: `c-${id}`, size: 1, sources: [] },
  scores: { importance: o.imp ?? 50, credibility: o.cred ?? 70, flags: [], reasons: [] }, popularity: o.pop ? { score: o.pop, label: '' } : null, hasContent: true, ...o.extra });

const items = [
  mk('a1', { c: 'A', size: 3, src: 'bbc', imp: 60, cred: 90, age: 2 }),
  mk('a2', { c: 'A', size: 3, src: 'guardian', imp: 62, cred: 80, age: 3 }),
  mk('a3', { c: 'A', size: 3, src: 'aj', imp: 58, cred: 75, age: 4 }),
  mk('b1', { src: 'hn', imp: 40, age: 1, pop: 900 }),
  mk('c1', { src: 'verge', imp: 90, age: 30 }),
  mk('d1', { c: 'D', size: 5, src: 'npr', imp: 50, age: 60 }),
];

test('clusters collapse to one row led by the best version', () => {
  const rows = groupClusters(items);
  assert.equal(rows.length, 4);
  const a = rows.find((r) => r.key === 'c:A');
  assert.equal(a.members.length, 3);
  assert.equal(a.lead.id, 'a1', 'credibility + importance picks the lead');
  assert.equal(groupClusters(items, { collapse: false }).length, 6);
  assert.deepEqual(groupClusters([null, undefined]), []);
});

test('sorts', () => {
  const rows = groupClusters(items);
  assert.equal(sortRows(rows, 'newest', { now: NOW })[0].lead.id, 'b1');
  assert.equal(sortRows(rows, 'importance', { now: NOW })[0].lead.id, 'c1');
  assert.equal(sortRows(rows, 'trending', { now: NOW })[0].key, 'c:A', 'size x recency');
  assert.ok(trendingScore(rows.find((r) => r.key === 'c:D'), NOW) < trendingScore(rows.find((r) => r.key === 'c:A'), NOW));
  assert.equal(sortRows(rows, 'mostread', { now: NOW, opens: { c1: 2 } })[0].lead.id, 'c1', 'local opens first');
  assert.equal(sortRows(rows, 'mostread', { now: NOW, opens: {} })[0].lead.id, 'b1', 'then external popularity');
  assert.ok(mostReadScore(rows.find((r) => r.key === 'c:A'), { a2: 1, a3: 1 }) >= 200, 'opens across versions add up');
  assert.equal(sortRows(rows, 'credibility', { now: NOW })[0].lead.id, 'a1');
  assert.equal(sortRows(rows, 'bogus', { now: NOW }).length, 4);
});

test('briefing: corroborated + fresh first, then top N per folder', () => {
  const folder = { bbc: 'World News', guardian: 'World News', aj: 'World News', hn: 'Technology', verge: 'Technology', npr: 'World News/US' };
  const b = selectBriefing(items, { now: NOW, folderOf: (id) => folder[id], topCount: 2, perFolder: 1 });
  assert.equal(b.top.length, 2);
  assert.equal(b.top[0].key, 'c:A');
  const names = b.folders.map((f) => f.name);
  assert.ok(names.every((n) => !n.includes('/')), 'grouped by top-level folder');
  assert.ok(b.folders.every((f) => f.rows.length <= 1));
  const all = [...b.top, ...b.folders.flatMap((f) => f.rows)].map((r) => r.key);
  assert.equal(new Set(all).size, all.length, 'no story repeats');
});

test('low credibility is pushed down the briefing', () => {
  const xs = [mk('x', { imp: 70, cred: 20 }), mk('y', { imp: 60, cred: 80 })];
  assert.equal(selectBriefing(xs, { now: NOW }).top[0].lead.id, 'y');
});

test('outlet names include aggregator origins and unloaded cluster sources', () => {
  const rows = groupClusters([mk('g', { c: 'G', src: 'gnews', sources: ['gnews', 'bbc'], extra: { origin: { name: 'Reuters', domain: 'reuters.com' } } })]);
  const names = outletNames(rows[0], { bbc: { name: 'BBC World' }, gnews: { name: 'Google News' } });
  assert.deepEqual(names, ['Reuters', 'Google News', 'BBC World']);
  assert.equal(topFolder('World News/South Africa'), 'World News');
  assert.equal(topFolder(null), null);
});

test('isVideo: type video or a YouTube player, nothing else', () => {
  assert.equal(isVideo({ type: 'video', media: { kind: 'youtube' } }), true);
  assert.equal(isVideo({ type: 'article', media: { kind: 'youtube' } }), true);
  assert.equal(isVideo({ type: 'video', media: { kind: 'video', url: 'x.mp4' } }), true);
  assert.equal(isVideo({ type: 'podcast', media: { kind: 'audio' } }), false);
  assert.equal(isVideo({ type: 'article' }), false);
  assert.equal(isVideo(null), false);
});

test('briefingTopCount fills whole grid rows around the lead story', () => {
  assert.equal(briefingTopCount(1), 8); // single column: the classic list
  for (let cols = 2; cols <= 10; cols++) {
    const n = briefingTopCount(cols);
    const others = n - 1;
    // the lead takes a full row at 2 columns, a 2 x 2 block from 3 columns up
    const cells = cols === 2 ? 2 + others : 4 + others;
    assert.equal(cells % cols, 0, `${cols} columns: ${n} stories leave a ragged row`);
    assert.ok(others >= 6, `${cols} columns: at least six stories beside the lead`);
  }
  assert.equal(briefingTopCount(0), 8);
  assert.equal(briefingTopCount('x'), 8);
});


test('briefing lead prefers a story with a picture among the top three', async () => {
  const { selectBriefing } = await import('../../../web/js/lib/views.js');
  const now = Date.parse('2026-12-04T06:00:00Z');
  const mk = (id, imp, image = null) => ({ id, sourceId: 's' + id, title: 't' + id, url: 'https://x/' + id, published: '2026-12-04T05:00:00Z', fetched: '2026-12-04T05:00:00Z', image, scores: { importance: imp, credibility: 80, flags: [] }, cluster: { id: 'c' + id, size: 1, sources: ['s' + id] } });
  const { top } = selectBriefing([mk('a', 95), mk('b', 90, 'https://img/b.jpg'), mk('c', 85, 'https://img/c.jpg')], { now, topCount: 3 });
  assert.equal(top[0].lead.id, 'b');
  assert.deepEqual(top.map((r) => r.lead.id), ['b', 'a', 'c']);
  const none = selectBriefing([mk('a', 95), mk('b', 90), mk('c', 85)], { now, topCount: 3 });
  assert.equal(none.top[0].lead.id, 'a');
});
