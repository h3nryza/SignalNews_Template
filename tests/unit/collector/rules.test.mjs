import test from 'node:test';
import assert from 'node:assert/strict';
import { compileRules, applyRules } from '../../../collector/lib/rules.js';

const rules = compileRules([
  { name: 'AI', match: '\\b(AI|LLMs?)\\b', add_tags: ['ai'], action: 'tag' },
  { name: 'Sponsored', match: 'sponsored|advertorial', add_tags: [], action: 'hide' },
  { name: 'Breaking', match: '^breaking\\b', add_tags: ['breaking'], action: 'highlight' },
  { name: 'broken', match: '(', add_tags: [], action: 'tag' },
]);

const mk = (title, summary = '') => ({ title, summary, tags: ['x'], highlight: false });

test('invalid regexes are skipped, valid ones compile case-insensitively', () => {
  assert.equal(rules.length, 3);
});

test('tag rule adds tags once, matching title or summary, case-insensitively', () => {
  const a = mk('New llm released');
  assert.equal(applyRules(a, rules), true);
  assert.deepEqual(a.tags, ['x', 'ai']);
  const b = mk('Other', 'about AI and AI'); applyRules(b, rules);
  assert.deepEqual(b.tags, ['x', 'ai']);
  const c = mk('Mainstream'); applyRules(c, rules);
  assert.deepEqual(c.tags, ['x']);
});

test('hide drops the item, highlight flags it', () => {
  assert.equal(applyRules(mk('A Sponsored post'), rules), false);
  assert.equal(applyRules(mk('x', 'This is an ADVERTORIAL'), rules), false);
  const h = mk('BREAKING: something'); assert.equal(applyRules(h, rules), true);
  assert.equal(h.highlight, true);
  assert.ok(h.tags.includes('breaking'));
});

test('rules can be limited to the title with in: title', async () => {
  const { compileRules, applyRules } = await import('../../../collector/lib/rules.js');
  const rules = compileRules([{ name: 'No sponsored', match: '\\bsponsored\\b', action: 'hide', in: 'title' }]);
  const video = { title: 'Scientists Said This Wave Was Impossible', summary: 'This video is sponsored by a VPN.', tags: [] };
  const ad = { title: 'Sponsored: the best VPN of 2026', summary: '', tags: [] };
  assert.equal(applyRules(video, rules), true);
  assert.equal(applyRules(ad, rules), false);
  const all = compileRules([{ match: '\\bsponsored\\b', action: 'hide' }]);
  assert.equal(applyRules({ ...video, tags: [] }, all), false);
});
