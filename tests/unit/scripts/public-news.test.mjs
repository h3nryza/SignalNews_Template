import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLog, toPublicEntry, toPublicEntries, splitSentences, categoryLabel, CREW_NAMES } from '../../../scripts/lib/log-parser.mjs';
import { buildNews, renderRss } from '../../../scripts/build.mjs';

const LOG = readFileSync(new URL('../../../docs/log.md', import.meta.url), 'utf8');
const NOW = new Date('2026-12-07T06:00:00Z');

// Anything that would tell a reader who changed it, or that reads as an internal note.
const LEAKS = [
  ...CREW_NAMES, 'Padme', 'Obi-Wan', 'Kenobi', 'Organa', 'Amidala', 'Ahsoka', 'Leia',
  /\bsaid\b/, /\bagents?\b/i, /\bcrew\b/i, /translated from/i, /\bsession\b/i,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/, /tasks\.md/, /^\*\*/m, /^>/m, /\bmission log\b/i,
  /\bpress releases?\b/i, /^(Next|Still open)\s*:/m, /\bDAGOBAH|TATOOINE|ALDERAAN|SCARIF|SHILI|MOS EISLEY\b/,
];
function assertClean(text, where) {
  for (const l of LEAKS) {
    const hit = typeof l === 'string' ? text.includes(l) : l.test(text);
    assert.ok(!hit, `${where} leaks ${l}: ${text.slice(0, 160)}`);
  }
}

const RAW = {
  headline: 'Reader gets offline mode',
  agent: 'Leia Organa',
  session: '9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa',
  date: '2026-12-05',
  area: 'reader',
  dateline: 'ALDERAAN, 5 December 2026',
  bodyMd: [
    '**ALDERAAN, 5 December 2026** - The reader now works offline. Stories you opened stay readable on the train.',
    '',
    'Images are cached for seven days; the full plan lives in `docs/tasks.md`. "Hope travels light," said Leia Organa. Leia tested it on three phones.',
    '',
    '> "Hope travels light."',
    '',
    'Still open: a sync conflict screen. Next: background refresh.',
  ].join('\n'),
};

test('toPublicEntry removes agent, session, dateline, quotes and crew sentences', () => {
  const p = toPublicEntry(RAW);
  assert.deepEqual(Object.keys(p).sort(), ['area', 'bodyMd', 'category', 'date', 'detailMd', 'headline', 'summaryMd']);
  assert.equal(p.headline, 'Reader gets offline mode');
  assert.equal(p.category, 'Reader');
  assert.equal(p.date, '2026-12-05');
  assert.equal(p.summaryMd, 'The reader now works offline. Stories you opened stay readable on the train.');
  assert.equal(p.detailMd, 'Images are cached for seven days.', 'internal clause trimmed, quote and name sentences dropped, to-dos dropped');
  assertClean(JSON.stringify(p), 'public entry');
});

test('toPublicEntry is idempotent and tolerates junk', () => {
  const once = toPublicEntry(RAW);
  const twice = toPublicEntry(once);
  assert.equal(twice.summaryMd, once.summaryMd);
  assert.equal(twice.detailMd, once.detailMd);
  assert.deepEqual(toPublicEntry({}), { headline: '', date: '', area: 'programme', category: 'Release', summaryMd: '', detailMd: '', bodyMd: '' });
  assert.equal(toPublicEntry(null).bodyMd, '');
});

test('toPublicEntry keeps ordinary quotation marks that are not attributed speech', () => {
  const p = toPublicEntry({ headline: 'h', area: 'reader', bodyMd: 'A strip says "5 outlets" when five outlets ran it. "Listen" sits next to "Top stories".' });
  assert.equal(p.bodyMd, 'A strip says "5 outlets" when five outlets ran it. "Listen" sits next to "Top stories".');
});

test('toPublicEntry scrubs extra names passed in and rewrites house vocabulary', () => {
  const p = toPublicEntry({ headline: 'The news board gets a facelift', area: 'design', agent: 'Wedge',
    bodyMd: 'The mission log now feeds the news board. Wedge reviewed it. Eight agents worked in parallel.' }, { names: ['Wedge Antilles'] });
  assert.equal(p.headline, 'The What’s new page gets a facelift');
  assert.equal(p.bodyMd, 'The changelog now feeds the What’s new page.');
});

test('splitSentences keeps quotes, code and abbreviations whole', () => {
  assert.deepEqual(splitSentences('"I am fine. Really," said X. Next one.'), ['"I am fine. Really," said X.', 'Next one.']);
  assert.deepEqual(splitSentences('Run `a. B` now. Use e.g. Firefox. Done.'), ['Run `a. B` now.', 'Use e.g. Firefox.', 'Done.']);
  assert.deepEqual(splitSentences(''), []);
});

test('category labels are user-facing', () => {
  const want = { reader: 'Reader', builder: 'Builder', collector: 'Sources', analysis: 'Trust signals', devops: 'Hosting & delivery',
    docs: 'Documentation', design: 'Design', quality: 'Reliability', programme: 'Release' };
  for (const [k, v] of Object.entries(want)) assert.equal(categoryLabel(k), v);
  assert.equal(categoryLabel('new-area'), 'New area');
});

test('every real log entry has a clean, non-empty public version', () => {
  const pub = toPublicEntries(parseLog(LOG));
  assert.ok(pub.length >= 11);
  assert.equal(new Set(pub.map((e) => e.id)).size, pub.length, 'ids unique');
  for (const e of pub) {
    assert.ok(e.headline, 'headline');
    assert.ok(e.summaryMd.length > 30, `summary of "${e.headline}"`);
    assert.match(e.summaryMd, /[.!?)`"]$/, `summary of "${e.headline}" ends a sentence`);
    assertClean(`${e.headline}\n${e.bodyMd}`, `"${e.headline}"`);
  }
});

test('news.json carries public fields only', () => {
  const news = buildNews(LOG, '## S\n- [ ] T1 secret task (Yoda)\n', NOW);
  assert.deepEqual(Object.keys(news).sort(), ['categories', 'entries', 'generatedAt', 'version', 'weeks']);
  for (const e of news.entries) {
    assert.deepEqual(Object.keys(e).sort(), ['area', 'category', 'date', 'detailHtml', 'headline', 'id', 'summaryHtml', 'week']);
  }
  for (const w of news.weeks) {
    assert.deepEqual(Object.keys(w).sort(), ['categories', 'count', 'end', 'entryIds', 'key', 'start', 'title', 'week', 'year']);
  }
  assert.ok(news.categories.every((c) => c.key && c.label && c.count > 0));
  const json = JSON.stringify(news);
  assertClean(json.replace(/"id":"[^"]*"|"entryIds":\[[^\]]*\]/g, ''), 'news.json'); // ids are slugs of the original headline
  assert.ok(!json.includes('T1') && !json.includes('secret task'), 'no internal tasks');
  const rss = renderRss(news, { siteUrl: 'https://x.test/' });
  assert.ok(!rss.includes('dc:creator'));
  assertClean(rss.replace(/<link>[^<]*<\/link>|<guid[^>]*>[^<]*<\/guid>/g, ''), 'news.xml');
  assert.match(rss, /<category>Reader<\/category>/);
});

test('public entries use the current product name', async () => {
  const { toPublicEntry } = await import('../../../scripts/lib/log-parser.mjs');
  const e = toPublicEntry({ headline: 'SignalDesk 1.0 is live', agent: 'Yoda', session: 'x', date: '2026-12-04', area: 'programme', dateline: '', bodyMd: 'SignalDesk now collects 27 sources.' }, { names: ['Yoda'] });
  assert.match(e.headline, /^SignalNews 1\.0/);
  assert.doesNotMatch(JSON.stringify(e), /SignalDesk/);
});
