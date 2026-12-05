import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseConfigText } from '../../../collector/lib/config.js';
import { runCollector, loadAnalysis } from '../../../collector/lib/pipeline.js';
import { fixture, fakeFetch } from './helpers.mjs';

const YAML = `
settings:
  title: Test Desk
  retention_days: 30
  transcripts: true
rules:
  - name: AI
    match: "\\\\b(AI|LLMs?)\\\\b"
    add_tags: [ai]
  - name: No sponsored
    match: "^sponsored"
    action: hide
  - name: Breaking
    match: "rand firms"
    action: highlight
folders:
  - name: News
    tags: [news]
    sources:
      - name: Example
        url: https://news.example.com/feed
        tags: [za]
      - name: Broken
        url: https://broken.example.com/feed
      - name: Off
        url: https://off.example.com/feed
        enabled: false
      - name: Spot
        type: spotify
        show: abc
  - name: Media
    tags: [media]
    sources:
      - name: Pod
        type: podcast
        url: https://show.example.com/feed
      - name: Vid
        type: youtube
        channel: UCHnyfMqiRRG1u-2MsSQLbXA
      - name: HN
        type: hackernews
        query: frontpage
`;

const routes = () => ({
  'https://news.example.com/feed': fixture('rss2.xml'),
  'https://broken.example.com/feed': { status: 500, body: 'boom' },
  'https://show.example.com/feed': fixture('podcast.xml'),
  'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA': fixture('youtube.xml'),
  'https://www.youtube.com/watch?v=abcDEF12345&hl=en': '<html>no captions here</html>',
  'https://hnrss.org/frontpage': fixture('hn.xml'),
});

const NOW = new Date('2026-12-04T04:00:00Z');

async function run(dir, extra = {}) {
  const { config, errors } = parseConfigText(YAML);
  assert.deepEqual(errors, []);
  return runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(routes()), sleep: async () => {}, hostGapMs: 0, env: {}, ...extra });
}

const readJson = async (f) => JSON.parse(await fs.readFile(f, 'utf8'));
const allItems = async (dir) => (await Promise.all((await fs.readdir(path.join(dir, 'items'))).map((f) => readJson(path.join(dir, 'items', f))))).flatMap((s) => s.items);

test('end to end: valid data tree, per-source isolation, rules, content, dedupe on re-run', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-e2e-'));
  try {
    const r1 = await run(dir);
    const index = await readJson(path.join(dir, 'index.json'));
    assert.equal(index.version, 1);
    assert.equal(index.title, 'Test Desk');
    assert.equal(index.retentionDays, 30);
    assert.equal(index.generatedAt, '2026-12-04T04:00:00Z');
    const st = Object.fromEntries(index.sources.map((s) => [s.name, s]));
    assert.equal(st.Example.status, 'ok');
    assert.equal(st.Broken.status, 'error');
    assert.match(st.Broken.error, /HTTP 500/);
    assert.equal(st.Off.status, 'skipped');
    assert.equal(st.Spot.status, 'skipped');
    assert.match(st.Spot.error, /SPOTIFY_CLIENT_ID/);
    assert.equal(index.errors.length, 1);
    assert.equal(index.errors[0].sourceId, st.Broken.id);
    assert.equal(r1.summary.failed, 1);
    assert.ok(index.sources.every((s) => typeof s.credibility === 'number' && s.icon !== undefined));
    assert.equal(st.Example.folder, 'News');
    assert.deepEqual(index.folders[0].children, []);
    assert.equal(index.folders[0].sources.length, 4);

    const items = await allItems(dir);
    const byTitle = (t) => items.find((i) => i.title === t);
    assert.equal(items.length, index.stats.items);
    assert.ok(!items.some((i) => /^Sponsored/.test(i.title)), 'hidden by rule');
    const rand = byTitle('Rand firms & JSE rallies');
    assert.equal(rand.url, 'https://news.example.com/2026/12/03/rand-firms?id=7');
    assert.equal(rand.published, '2026-12-03T06:30:00Z');
    assert.equal(rand.highlight, true);
    assert.deepEqual(rand.tags, ['news', 'za']);
    assert.equal(rand.hasContent, true);
    assert.equal(rand.image, 'https://news.example.com/img/thumb.jpg');
    assert.equal(rand.lang, 'en');
    const future = byTitle('Future dated');
    assert.equal(future.published, '2026-12-04T04:00:00Z');
    const nodate = byTitle('No date item');
    assert.equal(nodate.published, '2026-12-04T04:00:00Z');
    assert.equal(nodate.summary, 'Plain escaped text – with entity © and nbsp here.');

    const pods = items.filter((i) => i.type === 'podcast');
    assert.equal(pods.length, 2, 'episodes sharing one link stay distinct');
    assert.equal(pods[0].media.kind, 'audio');
    const vid = items.find((i) => i.type === 'video');
    assert.equal(vid.media.kind, 'youtube');
    assert.equal(vid.hasTranscript, false);
    const hn = items.filter((i) => i.type === 'discussion');
    assert.equal(hn.length, 2);
    assert.ok(hn.find((i) => i.origin)?.popularity.score === 412);
    assert.ok(index.sources.find((s) => s.name === 'Vid').warnings?.[0].includes('transcripts'));

    // every item has the contract fields, scores and cluster
    for (const it of items) {
      assert.match(it.id, /^[0-9a-f]{12}$/);
      for (const k of ['sourceId', 'title', 'url', 'summary', 'published', 'fetched', 'type', 'tags', 'cluster', 'scores', 'highlight']) assert.ok(k in it, `${it.title} missing ${k}`);
      assert.ok(it.summary.length <= 400);
      assert.ok(it.scores.importance >= 0 && it.scores.importance <= 100);
      assert.ok(it.cluster.size >= 1);
    }
    // ai rule tag
    assert.ok(items.find((i) => /Show HN/.test(i.title)) && !items.find((i) => /Show HN/.test(i.title)).tags.includes('ai'));

    // content shard
    const content = await readJson(path.join(dir, 'content', `${rand.published.slice(0, 10)}.json`));
    assert.ok(content[rand.id].html.includes('<p>'));
    assert.ok(!/script|alert/.test(content[rand.id].html));
    assert.ok(content[rand.id].text.startsWith('The rand gained and the JSE rose'));
    assert.ok(index.tags.some((t) => t.tag === 'news'));
    assert.equal(index.days.every((d) => d.count > 0), true);
    assert.equal(index.days.reduce((n, d) => n + d.count, 0), items.length);

    // second run: no duplicates, fetched keeps the earliest value
    const later = new Date('2026-12-05T04:00:00Z');
    await run(dir, { now: later });
    const items2 = await allItems(dir);
    assert.equal(items2.length, items.length);
    assert.equal(new Set(items2.map((i) => i.id)).size, items2.length);
    assert.equal(items2.find((i) => i.id === rand.id).fetched, '2026-12-04T04:00:00Z');
    const index2 = await readJson(path.join(dir, 'index.json'));
    assert.equal(index2.sources.find((s) => s.name === 'Example').lastFetched, '2026-12-05T04:00:00Z');
    assert.equal(index2.sources.find((s) => s.name === 'Broken').status, 'error');

    // a failing source keeps its previous items
    const failing = routes();
    failing['https://news.example.com/feed'] = { status: 500, body: '' };
    const { config } = parseConfigText(YAML);
    await runCollector({ config, outDir: dir, now: later, fetch: fakeFetch(failing), sleep: async () => {}, hostGapMs: 0, env: {} });
    assert.equal((await allItems(dir)).length, items.length);

    // retention: 40 days later everything published in Dec 2026 is pruned
    const much = new Date('2027-02-01T04:00:00Z');
    await runCollector({ config, outDir: dir, now: much, fetch: fakeFetch({}), sleep: async () => {}, hostGapMs: 0, env: {}, retries: 0 });
    assert.equal((await allItems(dir)).length, 0);
    assert.deepEqual((await readJson(path.join(dir, 'index.json'))).days, []);
    assert.deepEqual(await fs.readdir(path.join(dir, 'items')), []);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('--only restricts the run; unknown source id throws', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-only-'));
  try {
    const { config } = parseConfigText(YAML);
    const calls = [];
    const res = await runCollector({ config, outDir: dir, now: NOW, only: 'media-pod', fetch: fakeFetch(routes(), calls), sleep: async () => {}, hostGapMs: 0, env: {} });
    assert.equal(res.results.filter((r) => !r.notRun).length, 1);
    assert.ok(calls.every((c) => c.includes('show.example.com')));
    await assert.rejects(runCollector({ config, outDir: dir, now: NOW, only: 'nope', fetch: fakeFetch({}), env: {} }), /no source with id/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('transcripts: fetched for new videos only, stored in the content shard', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-tr-'));
  try {
    const yaml = YAML.replace('channel: UCHnyfMqiRRG1u-2MsSQLbXA', 'channel: UCHnyfMqiRRG1u-2MsSQLbXA\n        transcripts: true');
    const { config } = parseConfigText(yaml);
    const captions = JSON.stringify([{ baseUrl: 'https://www.youtube.com/api/timedtext?v=abcDEF12345&lang=en', languageCode: 'en' }]);
    const r = routes();
    const calls = [];
    r['https://www.youtube.com/watch?v=abcDEF12345&hl=en'] = `<html>"captionTracks":${captions},"audioTracks":[]</html>`;
    r['https://www.youtube.com/api/timedtext?v=abcDEF12345&lang=en&fmt=json3'] = JSON.stringify({ events: [{ segs: [{ utf8: 'Hello there' }] }, { segs: [{ utf8: 'general kenobi' }] }] });
    await runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(r, calls), sleep: async () => {}, hostGapMs: 0, env: {} });
    const vid = (await allItems(dir)).find((i) => i.type === 'video');
    assert.equal(vid.hasTranscript, true);
    const c = await readJson(path.join(dir, 'content', `${vid.published.slice(0, 10)}.json`));
    assert.equal(c[vid.id].transcript, 'Hello there general kenobi');
    const before = calls.filter((u) => u.includes('watch?v=')).length;
    assert.equal(before, 1);
    await runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(r, calls), sleep: async () => {}, hostGapMs: 0, env: {} });
    assert.equal(calls.filter((u) => u.includes('watch?v=')).length, 1, 'not refetched on the second run');
    assert.equal((await allItems(dir)).find((i) => i.type === 'video').hasTranscript, true);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('full_text: article page is fetched for new items and stored sanitised', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-ft-'));
  try {
    const yaml = `
folders:
  - name: F
    sources:
      - name: Atom
        url: https://blog.example.org/atom.xml
        full_text: true
`;
    const { config } = parseConfigText(yaml);
    const r = { 'https://blog.example.org/atom.xml': fixture('atom.xml'), 'https://blog.example.org/posts/second': { body: fixture('article.html'), headers: { 'content-type': 'text/html' } } };
    await runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(r), sleep: async () => {}, hostGapMs: 0, env: {} });
    const items = await allItems(dir);
    const second = items.find((i) => i.title === 'Second post');
    assert.equal(second.hasContent, true);
    const c = await readJson(path.join(dir, 'content', `${second.published.slice(0, 10)}.json`));
    assert.match(c[second.id].text, /first paragraph of a long article/);
    assert.ok(!c[second.id].html.includes('<script'));
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('same URL in two sources keeps both items with distinct ids', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'signalnews-dup-'));
  try {
    const yaml = `
folders:
  - name: F
    sources:
      - { name: A, url: https://a.test/feed }
      - { name: B, url: https://b.test/feed }
`;
    const { config } = parseConfigText(yaml);
    const feed = fixture('atom.xml');
    const r = { 'https://a.test/feed': feed, 'https://b.test/feed': feed };
    await runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(r), sleep: async () => {}, hostGapMs: 0, env: {} });
    const first = await allItems(dir);
    assert.equal(first.length, 4);
    assert.equal(new Set(first.map((i) => i.id)).size, 4);
    await runCollector({ config, outDir: dir, now: NOW, fetch: fakeFetch(r), sleep: async () => {}, hostGapMs: 0, env: {} });
    assert.equal((await allItems(dir)).length, 4);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('analysis module is used when present (real or fallback has the right shape)', async () => {
  const a = await loadAnalysis();
  assert.equal(typeof a.analyzeItems, 'function');
  assert.equal(typeof a.sourceCredibility, 'function');
});
