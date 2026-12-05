// Runs in a DST-observing zone so the boundary tests are meaningful.
process.env.TZ = 'America/New_York';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const D = await import('../../../web/js/lib/dates.js');

test('timezone is applied', () => {
  assert.equal(new Date(Date.UTC(2026, 0, 1, 12)).getHours(), 7);
});

test('today and yesterday are local calendar days', () => {
  const now = new Date(2026, 11, 4, 0, 30); // 00:30 local
  const t = D.resolveRange('today', now);
  assert.equal(t.from.getTime(), new Date(2026, 11, 4).getTime());
  assert.equal(t.to.getTime(), new Date(2026, 11, 5).getTime());
  const y = D.resolveRange('yesterday', now);
  assert.equal(y.from.getTime(), new Date(2026, 11, 3).getTime());
  assert.equal(y.to.getTime(), t.from.getTime());
  assert.equal(D.inRange(t, new Date(2026, 11, 4, 0, 0)), true);
  assert.equal(D.inRange(t, new Date(2026, 11, 3, 23, 59)), false);
  assert.equal(D.inRange(y, new Date(2026, 11, 3, 23, 59)), true);
});

test('last 7 / 30 days start at local midnight', () => {
  const now = new Date(2026, 11, 4, 15);
  const w = D.resolveRange('7d', now);
  assert.equal(w.from.getTime(), new Date(2026, 10, 28).getTime());
  const mo = D.resolveRange('30d', now);
  assert.equal(mo.from.getTime(), new Date(2026, 10, 5).getTime());
  assert.equal(mo.label, 'Last 30 days');
});

test('DST spring forward: yesterday is 23 hours, still midnight to midnight', () => {
  // US DST 2026 starts Sunday 8 March 02:00
  const now = new Date(2026, 2, 9, 10);
  const y = D.resolveRange('yesterday', now);
  assert.equal(y.from.getHours(), 0);
  assert.equal(y.from.getDate(), 8);
  assert.equal((y.to - y.from) / 3600000, 23);
  const w = D.resolveRange('7d', now);
  assert.equal(w.from.getHours(), 0);
  assert.equal(w.from.getDate(), 3);
});

test('DST fall back: yesterday is 25 hours', () => {
  // US DST 2026 ends Sunday 1 November 02:00
  const y = D.resolveRange('yesterday', new Date(2026, 10, 2, 9));
  assert.equal(y.from.getDate(), 1);
  assert.equal((y.to - y.from) / 3600000, 25);
  const day = D.addLocalDays(new Date(2026, 9, 31, 12), 1);
  assert.equal(day.getHours(), 12, 'adding a local day keeps wall-clock time');
});

test('month boundaries and year wrap', () => {
  const now = new Date(2027, 0, 1, 9);
  assert.equal(D.resolveRange('yesterday', now).from.getTime(), new Date(2026, 11, 31).getTime());
  assert.equal(D.localDayKey(D.resolveRange('7d', now).from), '2026-12-26');
  const mar = new Date(2026, 2, 1, 9);
  assert.equal(D.localDayKey(D.resolveRange('yesterday', mar).from), '2026-02-28');
});

test('custom ranges are inclusive local days and tolerate swapped inputs', () => {
  const r = D.resolveRange({ key: 'custom', from: '2026-12-03', to: '2026-12-01' }, new Date(2026, 11, 4));
  assert.equal(D.localDayKey(r.from), '2026-12-01');
  assert.equal(D.localDayKey(r.to), '2026-12-04');
  const bad = D.resolveRange({ key: 'custom', from: 'nope', to: '2026-02-30' }, new Date(2026, 11, 4));
  assert.equal(bad.from, null);
});

test('all retained honours retentionDays', () => {
  const r = D.resolveRange('all', new Date(2026, 11, 4), { retentionDays: 90 });
  assert.equal(r.to, null);
  assert.ok(r.from < new Date(2026, 8, 6));
  assert.equal(D.resolveRange('bogus', new Date()).key, 'all');
});

test('shardsForRange picks UTC day shards that overlap the local range', () => {
  const days = ['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-11-20'].map((date) => ({ date }));
  const now = new Date(2026, 11, 4, 22); // 22:00 NY = 03:00Z on the 5th
  const today = D.shardsForRange(D.resolveRange('today', now), days).map((d) => d.date);
  assert.deepEqual(today, ['2026-12-05', '2026-12-04']); // local 4 Dec = 05:00Z 4th .. 05:00Z 5th
  const y = D.shardsForRange(D.resolveRange('yesterday', now), days).map((d) => d.date);
  assert.deepEqual(y, ['2026-12-04', '2026-12-03']);
  assert.equal(D.shardsForRange(D.resolveRange('all', now), days).length, 5);
  assert.deepEqual(D.shardsForRange(D.resolveRange('7d', now), ['2026-12-01', 'junk', null]), ['2026-12-01']);
});

test('day keys, parsing and spans', () => {
  assert.equal(D.utcDayKey('2026-12-04T03:00:00Z'), '2026-12-04');
  assert.equal(D.localDayKey('2026-12-04T03:00:00Z'), '2026-12-03');
  assert.equal(D.parseLocalDate('2026-13-01'), null);
  assert.equal(D.parseLocalDate('2026-12-04').getHours(), 0);
  assert.equal(D.parseSpan('7d'), 7 * 86400000);
  assert.equal(D.parseSpan('12h'), 12 * 3600000);
  assert.equal(D.parseSpan('x'), null);
});

test('relative time phrases', () => {
  const now = new Date(2026, 11, 4, 12);
  assert.equal(D.relativeTime(new Date(2026, 11, 4, 11, 59, 40), now), 'now');
  assert.equal(D.relativeTime(new Date(2026, 11, 4, 11, 15), now), '45m');
  assert.equal(D.relativeTime(new Date(2026, 11, 4, 2), now), '10h');
  assert.equal(D.relativeTime(new Date(2026, 11, 3, 23), now), 'Yesterday');
  assert.equal(D.relativeTime('garbage', now), '');
  assert.match(D.relativeTime(new Date(2026, 10, 1), now), /Nov/);
  assert.equal(D.agoPhrase(Date.now() - 5000), 'just now');
  assert.equal(D.agoPhrase(0), 'never');
  assert.equal(D.formatDuration(3725), '1:02:05');
  assert.equal(D.formatDuration(65), '1:05');
});
