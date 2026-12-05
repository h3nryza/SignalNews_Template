import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, buildNews, renderRss, stampServiceWorker } from '../../../scripts/build.mjs';
import { run as runNewsletter, weekKeyFor } from '../../../scripts/newsletter.mjs';

const ROOT = new URL('../../..', import.meta.url).pathname;
const NOW = new Date('2026-12-07T06:00:00Z');

test('build with a data dir produces a complete dist', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sd-build-'));
  try {
    const data = join(tmp, 'data');
    mkdirSync(join(data, 'items'), { recursive: true });
    mkdirSync(join(data, 'sync'), { recursive: true });
    writeFileSync(join(data, 'index.json'), JSON.stringify({ version: 1, generatedAt: '2026-12-04T04:00:00Z', days: [] }));
    writeFileSync(join(data, 'items', '2026-12-04.json'), '{"date":"2026-12-04","items":[]}');
    writeFileSync(join(data, 'sync', 'state.json'), '{"secret":true}');
    const out = join(tmp, 'dist');
    const s = build({ data, out, root: ROOT, env: { GITHUB_SHA: 'abc1234567', CUSTOM_DOMAIN: 'news.example.org' }, now: NOW, quiet: true });
    assert.equal(s.data, 'copied');
    assert.ok(existsSync(join(out, 'data/items/2026-12-04.json')));
    assert.ok(!existsSync(join(out, 'data/sync')), 'sync state must not be published');
    assert.equal(JSON.parse(readFileSync(join(out, 'data/index.json'))).generatedAt, '2026-12-04T04:00:00Z');
    assert.ok(existsSync(join(out, 'feeds.yaml')));
    assert.ok(existsSync(join(out, '.nojekyll')));
    assert.equal(readFileSync(join(out, 'CNAME'), 'utf8').trim(), 'news.example.org');
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'version.json'))), { commit: 'abc1234567', builtAt: NOW.toISOString(), sw: 'sd-abc1234-202612070600' });
    const news = JSON.parse(readFileSync(join(out, 'news.json')));
    assert.ok(news.entries.length >= 1);
    assert.ok(news.weeks.length >= 1);
    assert.match(news.weeks[0].key, /^\d{4}-W\d{2}$/);
    const rss = readFileSync(join(out, 'news.xml'), 'utf8');
    assert.match(rss, /^<\?xml/);
    assert.match(rss, /<rss version="2\.0"/);
    assert.match(rss, /https:\/\/news\.example\.org\/news\.xml/);
    assert.equal((rss.match(/<item>/g) || []).length, news.entries.length);
    assert.ok(s.files > 5);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('build with missing data writes a pending empty index; no CNAME without env', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sd-build-'));
  try {
    const out = join(tmp, 'dist');
    const s = build({ data: join(tmp, 'nope'), out, root: ROOT, env: {}, now: NOW, quiet: true });
    assert.match(s.data, /pending/);
    const idx = JSON.parse(readFileSync(join(out, 'data/index.json')));
    assert.equal(idx.version, 1);
    assert.equal(idx.pending, true);
    assert.deepEqual(idx.days, []);
    assert.ok(Array.isArray(idx.sources) && Array.isArray(idx.folders) && Array.isArray(idx.tags));
    assert.ok(!existsSync(join(out, 'CNAME')));
    if (existsSync(join(ROOT, 'web/index.html'))) assert.ok(existsSync(join(out, '404.html')));
    // rebuilding cleans stale files
    writeFileSync(join(out, 'stale.txt'), 'x');
    build({ data: join(tmp, 'nope'), out, root: ROOT, env: {}, now: NOW, quiet: true });
    assert.ok(!existsSync(join(out, 'stale.txt')));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('buildNews and RSS escape content and keep ids unique', () => {
  const md = `### Dup <b>\n\n**Agent:** A · **Date:** 2026-12-01 · **Area:** x\n\nBody & "stuff" ]]> end\n\n### Dup <b>\n\n**Agent:** A · **Date:** 2026-12-01 · **Area:** x\n\nSecond\n`;
  const news = buildNews(md, '## S\n- [ ] T1 task (A)\n', NOW);
  assert.equal(new Set(news.entries.map((e) => e.id)).size, 2);
  assert.equal(news.next, undefined, 'internal tasks are never published');
  assert.equal(news.entries[0].summaryHtml, '<p>Second</p>', 'later log entry first on the same day');
  assert.equal(news.entries[0].agent, undefined);
  const rss = renderRss(news, { siteUrl: 'https://x.test/' });
  assert.ok(rss.includes('Dup &lt;b&gt;'));
  assert.ok(!rss.includes('<b>'));
  assert.ok(!rss.slice(rss.indexOf('<description>')).replace(/\]\]><\/description>/g, '').includes(']]>'), 'no raw CDATA terminator in content');
});

test('newsletter writes issues idempotently', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sd-news-'));
  try {
    const logPath = join(tmp, 'log.md');
    writeFileSync(logPath, '### One\n\n**Agent:** A · **Session:** s · **Date:** 2026-12-04 · **Area:** devops\n\n**X, 4 December 2026** - Body.\n\n### Two\n\n**Agent:** B · **Date:** 2026-12-10 · **Area:** qa\n\nBody 2.\n');
    const outDir = join(tmp, 'out');
    const common = { logPath, outDir, tasksPath: join(tmp, 'none.md'), now: NOW };
    let w = runNewsletter({ ...common, week: 'last' });
    assert.deepEqual(readdirSync(outDir), ['2026-W49.md']);
    assert.equal(w[0].changed, true);
    const first = readFileSync(join(outDir, '2026-W49.md'), 'utf8');
    assert.match(first, /^# SignalNews weekly digest — week of 30 November 2026/);
    assert.ok(!/\bA\b · |Agent|session|\*\*X, 4 December/.test(first), 'no agent, session or dateline in the digest');
    assert.ok(!first.includes('Two'));
    w = runNewsletter({ ...common, week: 'last' });
    assert.equal(w[0].changed, false);
    assert.equal(readFileSync(join(outDir, '2026-W49.md'), 'utf8'), first);
    runNewsletter({ ...common, week: 'all' });
    assert.deepEqual(readdirSync(outDir).sort(), ['2026-W49.md', '2026-W50.md']);
    runNewsletter({ ...common, week: '2026-W50' });
    assert.equal(weekKeyFor('current', NOW), '2026-W50');
    assert.equal(weekKeyFor('last', NOW), '2026-W49');
    assert.throws(() => weekKeyFor('bogus'));
    // an empty week writes nothing
    assert.deepEqual(runNewsletter({ ...common, week: '2026-W40' }), []);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('service worker VERSION is stamped from commit and build time', () => {
  const src = "// x\nconst VERSION = 'sd-old.1';\nconst SHELL = `${VERSION}-shell`;\n";
  const a = stampServiceWorker(src, 'ABCDEF1234567890', NOW);
  assert.equal(a.version, 'sd-abcdef1-202612070600');
  assert.match(a.src, /const VERSION = 'sd-abcdef1-202612070600';/);
  assert.ok(!a.src.includes('sd-old.1'));
  assert.equal(stampServiceWorker(src, 'unknown', NOW).version, 'sd-dev-202612070600');
  assert.throws(() => stampServiceWorker('no version here', 'abc1234', NOW), /VERSION/);
});

test('build stamps dist/sw.js and leaves web/sw.js untouched', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sd-sw-'));
  try {
    const out = join(tmp, 'dist');
    build({ data: join(tmp, 'none'), out, root: ROOT, env: { GITHUB_SHA: 'feedface99' }, now: NOW, quiet: true });
    assert.match(readFileSync(join(out, 'sw.js'), 'utf8'), /const VERSION = 'sd-feedfac-202612070600';/);
    assert.ok(!readFileSync(join(ROOT, 'web/sw.js'), 'utf8').includes('feedfac'));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('analytics meta is injected into every built page from gtm_id and site_url', async () => {
  const { analyticsMeta, injectAnalyticsMeta } = await import('../../../scripts/build.mjs');
  assert.equal(analyticsMeta('', 'https://x.org/'), '');
  assert.equal(analyticsMeta('bogus', 'https://x.org/'), '');
  assert.equal(analyticsMeta('GTM-TWFCLVQK', 'not a url'), '');
  const m = analyticsMeta('GTM-TWFCLVQK', 'https://H3nryza.github.io/SignalNews/');
  assert.match(m, /name="signalnews-analytics"/);
  assert.match(m, /"host":"h3nryza\.github\.io"/);
  const page = '<html><head><title>x</title></head><body></body></html>';
  const once = injectAnalyticsMeta(page, m);
  assert.ok(once.includes(m));
  assert.equal(injectAnalyticsMeta(once, m), once, 'idempotent');
  assert.equal(injectAnalyticsMeta(page, ''), page);

  const tmp = mkdtempSync(join(tmpdir(), 'sd-an-'));
  try {
    const out = join(tmp, 'dist');
    build({ data: join(tmp, 'nodata'), out, root: ROOT, env: { GITHUB_SHA: 'abc1234567' }, now: NOW, quiet: true });
    // The template's feeds.yaml has no gtm_id, so no page may carry the analytics meta.
    for (const f of ['index.html', 'builder.html', 'news.html', 'privacy.html', '404.html']) {
      assert.doesNotMatch(readFileSync(join(out, f), 'utf8'), /name="signalnews-analytics"/, f);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
