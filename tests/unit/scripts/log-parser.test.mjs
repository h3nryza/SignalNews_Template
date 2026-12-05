import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLog, groupByIsoWeek, isoWeekOf, isoWeekRange, renderIssueMarkdown, parseOpenTasks, pickNext, mdInlineToHtml, normaliseDate } from '../../../scripts/lib/log-parser.mjs';

const LOG = new URL('../../../docs/log.md', import.meta.url);

test('parses the real docs/log.md', () => {
  const entries = parseLog(readFileSync(LOG, 'utf8'));
  assert.ok(entries.length >= 1);
  for (const e of entries) {
    assert.ok(e.headline, 'headline');
    assert.ok(e.agent && e.agent !== 'Unknown', `agent of "${e.headline}"`);
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `date of "${e.headline}"`);
    assert.ok(e.area);
    assert.ok(e.session, `session of "${e.headline}"`);
    assert.ok(e.dateline, `dateline of "${e.headline}"`);
    assert.ok(e.bodyMd.length > 40);
    assert.ok(!/^\*\*/.test(e.bodyMd), 'dateline stripped from body');
    assert.ok(!e.bodyMd.includes('**Agent:**'));
  }
  assert.equal(entries[0].agent, 'Yoda');
  assert.equal(entries[0].area, 'programme');
});

const GOOD = `---

### First headline

**Agent:** Han Solo · **Session:** \`abc/han\` · **Date:** 2026-12-04 · **Area:** collector

**MOS EISLEY, 4 December 2026** - Shipped the thing.

Second para with "a quote".

---

### Second headline

**Agent:** Leia Organa · **Session:** \`abc/leia\` · **Date:** 2026-12-05 · **Area:** reader

**ALDERAAN, 5 December 2026** - Reader shipped.
`;

test('parses well-formed entries', () => {
  const [a, b] = parseLog(GOOD);
  assert.equal(a.headline, 'First headline');
  assert.equal(a.agent, 'Han Solo');
  assert.equal(a.session, 'abc/han');
  assert.equal(a.area, 'collector');
  assert.equal(a.dateline, 'MOS EISLEY, 4 December 2026');
  assert.equal(a.bodyMd, 'Shipped the thing.\n\nSecond para with "a quote".');
  assert.equal(b.bodyMd, 'Reader shipped.');
});

test('tolerates formatting slips', () => {
  const slips = `
### Missing meta line

**TATOOINE, 6 December 2026** - Body without meta.

### CRLF and odd spacing\r
\r
**Agent:**   R2-D2   ·   **Date:** 7 December 2026 · **Area:** DevOps\r
\r
**TANTIVE IV, 7 December 2026** – En dash dateline.\r

### No dateline here

**Agent:** K-2SO | **Session:** x | **Date:** 2026/12/08 | **Area:** qa

Just a paragraph.

###

**Agent:** Nobody · **Date:** 2026-12-09

## Not an entry
text
`;
  const e = parseLog(slips);
  assert.equal(e.length, 3, 'empty headline dropped, h2 ends entry');
  assert.equal(e[0].agent, 'Unknown');
  assert.equal(e[0].date, '2026-12-06', 'date falls back to the dateline');
  assert.equal(e[1].agent, 'R2-D2');
  assert.equal(e[1].date, '2026-12-07');
  assert.equal(e[1].area, 'devops');
  assert.equal(e[1].dateline, 'TANTIVE IV, 7 December 2026');
  assert.equal(e[2].date, '2026-12-08');
  assert.equal(e[2].dateline, '');
  assert.equal(e[2].bodyMd, 'Just a paragraph.');
});

test('empty and junk input never throws', () => {
  assert.deepEqual(parseLog(''), []);
  assert.deepEqual(parseLog(null), []);
  assert.deepEqual(parseLog('just text\n---\nmore'), []);
  assert.equal(normaliseDate('nonsense'), '');
});

test('headings inside code fences are not entries', () => {
  const md = '### Real\n\n**Agent:** A · **Date:** 2026-12-01 · **Area:** x\n\n```\n### fake\n```\n\nafter';
  assert.equal(parseLog(md).length, 1);
});

test('ISO week numbers, including year boundaries', () => {
  assert.deepEqual(isoWeekOf('2026-12-04'), { year: 2026, week: 49, key: '2026-W49' });
  assert.equal(isoWeekOf('2026-12-07').key, '2026-W50');
  assert.equal(isoWeekOf('2026-12-06').key, '2026-W49', 'Sunday belongs to the week it ends');
  assert.equal(isoWeekOf('2024-12-30').key, '2025-W01', 'late December can be week 1 of next year');
  assert.equal(isoWeekOf('2021-01-03').key, '2020-W53', 'early January can be week 53 of last year');
  assert.equal(isoWeekOf('2027-01-01').key, '2026-W53');
  assert.equal(isoWeekOf('2027-01-04').key, '2027-W01');
  assert.equal(isoWeekOf('not a date'), null);
  assert.equal(isoWeekOf('2026-02-31')?.key, isoWeekOf('2026-03-03').key, 'JS date overflow is consistent');
  assert.deepEqual(isoWeekRange(2026, 49), { start: '2026-11-30', end: '2026-12-06' });
  assert.deepEqual(isoWeekRange(2025, 1), { start: '2024-12-30', end: '2025-01-05' });
});

test('groupByIsoWeek orders weeks newest first and skips undated entries', () => {
  const mk = (date, headline) => ({ headline, agent: 'A', session: '', date, area: 'x', dateline: '', bodyMd: 'b' });
  const weeks = groupByIsoWeek([mk('2026-12-31', 'a'), mk('2027-01-02', 'b'), mk('2027-01-04', 'c'), mk('', 'undated'), mk('2026-12-30', 'd')]);
  assert.deepEqual(weeks.map((w) => w.key), ['2027-W01', '2026-W53']);
  assert.deepEqual(weeks[1].entries.map((e) => e.headline), ['b', 'a', 'd']);
  assert.equal(weeks[1].start, '2026-12-28');
});

test('renderIssueMarkdown builds a user-facing weekly digest', () => {
  const entries = parseLog(GOOD);
  const [week] = groupByIsoWeek(entries);
  const tasks = parseOpenTasks('## R1 Config\n\n- [ ] R1.2 Loader (Han)\n');
  const md = renderIssueMarkdown(week, week.entries, { openTasks: tasks, siteUrl: 'https://x.test/app' });
  assert.match(md, /^# SignalNews weekly digest — week of 30 November 2026\n/);
  assert.match(md, /Two updates shipped from 30 November to 6 December 2026, covering Reader and Sources\./);
  assert.match(md, /## Sources\n\n### First headline\n\nShipped the thing\./);
  assert.match(md, /## Reader\n\n### Second headline\n\nReader shipped\./);
  assert.match(md, /https:\/\/x\.test\/app\/news\.xml/);
  for (const banned of ['Han Solo', 'Leia', 'MOS EISLEY', 'ALDERAAN', 'abc/han', 'session', 'Coming next', 'R1.2']) {
    assert.ok(!md.includes(banned), `digest must not contain "${banned}"`);
  }
  assert.equal(md, renderIssueMarkdown(week, week.entries, { openTasks: tasks, siteUrl: 'https://x.test/app' }), 'deterministic');
});

test('open task parsing and picking', () => {
  const t = parseOpenTasks('## A\n- [ ] A1 one (X)\n- [ ] A2 two (Y)\n- [x] A3 done\n## B\n- [ ] B1 three\n');
  assert.deepEqual(t.map((x) => x.id), ['A1', 'A2', 'B1']);
  assert.deepEqual(pickNext(t, 2).map((x) => x.id), ['A1', 'B1']);
  assert.equal(t[2].owner, '');
});

test('mdInlineToHtml escapes html and renders inline markup', () => {
  const h = mdInlineToHtml('Hello <script>alert(1)</script> **bold** `code` *em* [a](https://e.com)\n\nSecond');
  assert.ok(!h.includes('<script>'));
  assert.match(h, /<strong>bold<\/strong>/);
  assert.match(h, /<code>code<\/code>/);
  assert.match(h, /<em>em<\/em>/);
  assert.match(h, /<a href="https:\/\/e\.com">a<\/a>/);
  assert.equal(h.split('<p>').length - 1, 2);
});
