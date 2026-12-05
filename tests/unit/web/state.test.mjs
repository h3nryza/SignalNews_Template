import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, mergeState, normalizeState, setFlag, isFlag, bumpOpen, setUserTags, setPrefs,
  upsertSavedSearch, deleteSavedSearch, liveSavedSearches, sameState, compactState } from '../../../web/js/lib/state.js';

test('emptyState has the documented shape', () => {
  const s = emptyState('dev1');
  assert.equal(s.v, 1); assert.equal(s.deviceId, 'dev1');
  for (const k of ['read', 'starred', 'later', 'userTags', 'opens']) assert.deepEqual(s[k], {});
  assert.deepEqual(s.savedSearches, []);
  assert.equal(s.prefs.theme, 'system');
  assert.ok(emptyState().deviceId.length >= 8);
});

test('per-key last-writer-wins for flags, including 0 and timed tombstones', () => {
  const a = { read: { x: 100, y: 300, z: 0 } };
  const b = { read: { x: 200, y: -250, z: 50, w: 10 } };
  const m = mergeState(a, b);
  assert.equal(m.read.x, 200);
  assert.equal(m.read.y, 300, 'newer set beats older tombstone');
  assert.equal(m.read.z, 50, 'any set beats a 0 tombstone');
  assert.equal(m.read.w, 10);
  const m2 = mergeState({ starred: { q: 100 } }, { starred: { q: -150 } });
  assert.equal(isFlag(m2, 'starred', 'q'), false, 'later unstar wins');
  const tie = mergeState({ later: { q: 100 } }, { later: { q: -100 } });
  assert.equal(isFlag(tie, 'later', 'q'), false, 'tie goes to removal');
  assert.deepEqual(mergeState({ later: { q: -100 } }, { later: { q: 100 } }).later, tie.later, 'merge is commutative');
});

test('opens merge takes the max count', () => {
  const m = mergeState({ opens: { a: 3, b: 1 } }, { opens: { a: 2, b: 5, c: 1 } });
  assert.deepEqual(m.opens, { a: 3, b: 5, c: 1 });
});

test('user tags, saved searches and prefs are last-writer-wins', () => {
  const a = { userTags: { i: { tags: ['x'], t: 5 } }, savedSearches: [{ id: 's', name: 'Old', query: 'a', t: 1 }], prefs: { theme: 'dark', t: 10 } };
  const b = { userTags: { i: { tags: ['y', 'Y ', ''], t: 6 } }, savedSearches: [{ id: 's', name: 'New', query: 'b', t: 2 }, { id: 't', name: 'T', query: 'c', t: 1 }], prefs: { theme: 'light', t: 9 } };
  const m = mergeState(a, b);
  assert.deepEqual(m.userTags.i.tags, ['y']);
  assert.equal(m.savedSearches.find((s) => s.id === 's').name, 'New');
  assert.equal(m.savedSearches.length, 2);
  assert.equal(m.prefs.theme, 'dark');
});

test('deleted saved searches stay as tombstones and win when newer', () => {
  let s = emptyState('d');
  s = upsertSavedSearch(s, { id: 'q1', name: 'AI', query: 'tag:ai' }, 10);
  const other = deleteSavedSearch(s, 'q1', 20);
  const m = mergeState(s, other);
  assert.equal(liveSavedSearches(m).length, 0);
  assert.equal(m.savedSearches.length, 1);
});

test('merge never throws on junk and drops bad values', () => {
  const junk = [null, undefined, 0, 'nope', '{"read":{"a":5}}', [], { read: 'x' }, { read: { a: 'x', b: NaN, c: Infinity, __proto__: 5 } },
    { opens: { a: -3, b: 'x' } }, { userTags: { a: 'x', b: { tags: 'nope', t: 'x' } } }, { savedSearches: [null, 1, { id: 5 }] },
    { prefs: { theme: 'neon', density: 9, rate: 99 } }];
  for (const j of junk) {
    for (const [a, b] of [[j, j], [emptyState('d'), j], [j, emptyState('d')]]) {
      let m;
      assert.doesNotThrow(() => { m = mergeState(a, b); });
      assert.equal(m.v, 1);
      assert.equal(typeof m.read, 'object');
    }
  }
  assert.equal(mergeState('{"read":{"a":5}}', null).read.a, 5, 'JSON strings are accepted');
  const p = mergeState({ prefs: { theme: 'neon', rate: 99, t: 1 } }, null).prefs;
  assert.equal(p.theme, 'system'); assert.equal(p.rate, 2);
  assert.equal(Object.getPrototypeOf(mergeState(JSON.parse('{"read":{"__proto__":{"x":1}}}'), null).read), Object.prototype);
});

test('mutation helpers', () => {
  let s = emptyState('d');
  s = setFlag(s, 'read', 'a', true, 100);
  assert.equal(isFlag(s, 'read', 'a'), true);
  s = setFlag(s, 'read', 'a', false, 200);
  assert.equal(isFlag(s, 'read', 'a'), false);
  assert.equal(s.read.a, -200);
  s = bumpOpen(bumpOpen(s, 'a'), 'a');
  assert.equal(s.opens.a, 2);
  s = setUserTags(s, 'a', ['AI', 'ai', ' policy '], 5);
  assert.deepEqual(s.userTags.a.tags, ['ai', 'policy']);
  s = setPrefs(s, { theme: 'dark' }, 7);
  assert.equal(s.prefs.theme, 'dark'); assert.equal(s.prefs.t, 7);
  assert.equal(sameState(s, normalizeState(JSON.parse(JSON.stringify(s)))), true);
  const c = compactState(s, 1000);
  assert.equal('a' in c.read, false, 'old tombstones are compacted');
});

test('merge keeps the local deviceId and the newest updatedAt', () => {
  const m = mergeState({ deviceId: 'phone', updatedAt: 5 }, { deviceId: 'laptop', updatedAt: 9 });
  assert.equal(m.deviceId, 'phone'); assert.equal(m.updatedAt, 9);
});
