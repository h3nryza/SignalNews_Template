import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankVoices, bestVoice, chunkText, scoreVoice, voiceLabel } from '../../../web/js/lib/voices.js';

const V = [
  { name: 'Fred', lang: 'en-US', localService: true },
  { name: 'Samantha', lang: 'en-US', localService: true, default: true },
  { name: 'Google UK English Female', lang: 'en-GB', localService: false },
  { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', localService: false },
  { name: 'Ava (Premium)', lang: 'en-US', localService: true },
  { name: 'Thomas', lang: 'fr-FR', localService: true },
  { name: 'Amélie (Enhanced)', lang: 'fr-CA', localService: true },
  { name: 'eSpeak English', lang: 'en', localService: true },
];

test('natural / neural voices rank first for the language', () => {
  const r = rankVoices(V, 'en-US');
  assert.equal(r[0].name, V[3].name);
  assert.equal(r[1].name, 'Ava (Premium)');
  assert.ok(r.indexOf(V[0]) > r.indexOf(V[1]), 'novelty voices sink');
  assert.ok(r.indexOf(V.find((v) => v.name === 'eSpeak English')) > r.indexOf(V[1]));
});

test('language match beats quality across languages', () => {
  assert.equal(rankVoices(V, 'fr')[0].name, 'Amélie (Enhanced)');
  assert.equal(bestVoice(V, 'fr-FR').name, 'Amélie (Enhanced)');
  assert.ok(scoreVoice(V[5], 'fr-FR') > scoreVoice(V[3], 'fr-FR'));
});

test('missing item language falls back to UI language', () => {
  assert.equal(rankVoices(V, null, 'en')[0].lang, 'en-US');
});

test('a preferred voice is honoured when it matches the language', () => {
  assert.equal(bestVoice(V, 'en-US', 'en', 'Samantha').name, 'Samantha');
  assert.equal(bestVoice(V, 'fr', 'en', 'Samantha').name, 'Amélie (Enhanced)');
});

test('junk input', () => {
  assert.deepEqual(rankVoices(null, 'en'), []);
  assert.equal(bestVoice([], 'en'), null);
  assert.deepEqual(rankVoices([null, {}, { name: 'X', lang: 'en' }], 'en').map((v) => v.name), ['X']);
  assert.equal(voiceLabel(null), 'System default');
});

test('chunkText splits by sentence under the limit', () => {
  const text = 'First sentence here. Second one! A third? ' + 'Long clause, '.repeat(40) + 'end.';
  const chunks = chunkText(text, 120);
  assert.ok(chunks.length > 3);
  for (const c of chunks) assert.ok(c.length <= 121, c);
  assert.equal(chunks[0], 'First sentence here. Second one! A third?');
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' ').trim());
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText(null), []);
  const noPunct = chunkText('word '.repeat(200), 100);
  assert.ok(noPunct.every((c) => c.length <= 101));
});
