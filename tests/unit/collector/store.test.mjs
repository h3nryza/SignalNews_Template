import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadPrevious, mergeItem, pruneItems, shardItems, writeData } from '../../../collector/lib/store.js';

const mk = (id, published, over = {}) => ({ id, sourceId: 's', title: id, url: `https://a.test/${id}`, published, fetched: '2026-12-04T04:00:00Z', hasContent: false, hasTranscript: false, image: null, ...over });
const now = new Date('2026-12-04T04:00:00Z');
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-store-'));

test('mergeItem keeps the earliest fetched and preserves content flags', () => {
  const prev = mk('a', '2026-12-01T00:00:00Z', { fetched: '2026-12-01T05:00:00Z', hasContent: true, hasTranscript: true, image: 'https://i/1.jpg' });
  const next = mk('a', '2026-12-01T00:00:00Z', { fetched: '2026-12-04T04:00:00Z', title: 'Updated' });
  const m = mergeItem(prev, next);
  assert.equal(m.fetched, '2026-12-01T05:00:00Z');
  assert.equal(m.title, 'Updated');
  assert.equal(m.hasContent, true);
  assert.equal(m.hasTranscript, true);
  assert.equal(m.image, 'https://i/1.jpg');
  assert.equal(mergeItem(undefined, next), next);
  const undated = mergeItem(prev, { ...next, published: null, _undated: true });
  assert.equal(undated.published, '2026-12-01T00:00:00Z');
});

test('pruneItems: retention by published (fallback fetched), future dates clamped', () => {
  const items = [
    mk('fresh', '2026-12-03T00:00:00Z'),
    mk('edge', '2026-11-05T00:00:00Z'),
    mk('old', '2026-10-01T00:00:00Z'),
    mk('undated', null, { fetched: '2026-12-02T00:00:00Z' }),
    mk('future', '2027-06-01T00:00:00Z', { fetched: '2026-12-04T03:00:00Z' }),
    mk('old-but-just-fetched', '2026-01-01T00:00:00Z', { fetched: '2026-12-04T03:00:00Z' }),
  ];
  const kept = pruneItems(items, { retentionDays: 30, now });
  assert.deepEqual(kept.map((i) => i.id), ['fresh', 'edge', 'undated', 'future']);
  assert.equal(kept.find((i) => i.id === 'undated').published, '2026-12-02T00:00:00Z');
  assert.equal(kept.find((i) => i.id === 'future').published, '2026-12-04T03:00:00Z');
  assert.equal(pruneItems(items, { retentionDays: 90, now }).some((i) => i.id === 'old'), true);
});

test('shardItems groups by UTC date of published, newest first inside a shard', () => {
  const by = shardItems([mk('a', '2026-12-03T23:59:59Z'), mk('b', '2026-12-04T00:00:00Z'), mk('c', '2026-12-03T10:00:00Z')]);
  assert.deepEqual([...by.keys()].sort(), ['2026-12-03', '2026-12-04']);
  assert.deepEqual(by.get('2026-12-03').map((i) => i.id), ['a', 'c']);
});

test('writeData writes shards, content, index, and deletes stale shard files', async () => {
  const dir = await tmp();
  try {
    await fs.mkdir(path.join(dir, 'items'), { recursive: true });
    await fs.mkdir(path.join(dir, 'content'), { recursive: true });
    await fs.writeFile(path.join(dir, 'items', '2020-01-01.json'), '{}');
    await fs.writeFile(path.join(dir, 'content', '2020-01-01.json'), '{}');
    const items = [mk('a', '2026-12-03T10:00:00Z'), mk('b', '2026-12-04T01:00:00Z')];
    const content = new Map([['a', { html: '<p>x</p>', text: 'x', transcript: null }], ['zzz', { html: '', text: 'orphan' }]]);
    const index = { version: 1 };
    const days = await writeData(dir, { items, content, index });
    assert.deepEqual(days.map((d) => d.date), ['2026-12-04', '2026-12-03']);
    assert.deepEqual((await fs.readdir(path.join(dir, 'items'))).sort(), ['2026-12-03.json', '2026-12-04.json']);
    assert.deepEqual((await fs.readdir(path.join(dir, 'content'))).sort(), ['2026-12-03.json', '2026-12-04.json']);
    const c = JSON.parse(await fs.readFile(path.join(dir, 'content', '2026-12-03.json'), 'utf8'));
    assert.deepEqual(Object.keys(c), ['a']);
    const shard = JSON.parse(await fs.readFile(path.join(dir, 'items', '2026-12-04.json'), 'utf8'));
    assert.equal(shard.date, '2026-12-04');
    assert.equal(shard.items[0].id, 'b');
    const prev = await loadPrevious(dir);
    assert.equal(prev.items.size, 2);
    assert.equal(prev.content.get('a').text, 'x');
    assert.equal(prev.index.days[0].items, 'items/2026-12-04.json');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('loadPrevious on an empty or corrupt directory returns empty maps', async () => {
  const dir = await tmp();
  try {
    assert.equal((await loadPrevious(dir)).items.size, 0);
    await fs.mkdir(path.join(dir, 'items'));
    await fs.writeFile(path.join(dir, 'items', '2026-12-01.json'), '{not json');
    await fs.writeFile(path.join(dir, 'index.json'), 'garbage');
    const p = await loadPrevious(dir);
    assert.equal(p.items.size, 0);
    assert.equal(p.index, null);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
