import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseTakeoutSubscriptions, dedupeChannels, channelIdOf } from '../../../web/js/lib/youtube-takeout.js';

const A = 'UCHnyfMqiRRG1u-2MsSQLbXA'; const B = 'UCsBjURrPoezykLs9EqgamOA'; const C = 'UCX6OQ3DkcsbYNE6H8uQQuVA';
const csv = `Channel Id,Channel Url,Channel Title\r\n${A},http://www.youtube.com/channel/${A},Veritasium\r\n${B},http://www.youtube.com/channel/${B},"Fireship, Inc ""dev"""\r\n`;

test('parses CRLF, quoted commas and escaped quotes', () => {
  const r = parseTakeoutSubscriptions(csv);
  assert.equal(r.channels.length, 2);
  assert.deepEqual(r.channels[0], { id: A, url: `http://www.youtube.com/channel/${A}`, title: 'Veritasium' });
  assert.equal(r.channels[1].title, 'Fireship, Inc "dev"');
});
test('handles a BOM and LF endings', () => {
  const r = parseTakeoutSubscriptions(`﻿${csv.replace(/\r\n/g, '\n')}`);
  assert.equal(r.channels.length, 2);
  assert.equal(r.channels[0].id, A);
});
test('localised headers are skipped by position', () => {
  const r = parseTakeoutSubscriptions(`ID del canal,URL del canal,Título del canal\n${A},u,Uno\n`);
  assert.deepEqual(r.channels.map((c) => c.id), [A]);
  assert.equal(r.skipped, 0);
});
test('works without a header and dedupes repeated ids', () => {
  const r = parseTakeoutSubscriptions(`${A},x,One\n${A},x,Again\n${C},y,Two`);
  assert.deepEqual(r.channels.map((c) => c.id), [A, C]);
});
test('title with a newline inside quotes stays one row', () => {
  assert.equal(parseCsv('a,b\n"x\ny",z\n').length, 2);
});
test('counts junk rows and reports an error when nothing is a channel', () => {
  const r = parseTakeoutSubscriptions('Channel Id,Channel Url,Channel Title\nnope,nope,nope\n');
  assert.equal(r.channels.length, 0); assert.equal(r.skipped, 1); assert.match(r.error, /No YouTube channels/);
  assert.match(parseTakeoutSubscriptions('').error, /empty/);
});
test('dedupe matches UC ids inside channel: values and URLs, not handles', () => {
  const chans = parseTakeoutSubscriptions(csv).channels;
  const { fresh, dupes } = dedupeChannels(chans, [A, '@someone', undefined]);
  assert.deepEqual(dupes.map((c) => c.id), [A]);
  assert.deepEqual(fresh.map((c) => c.id), [B]);
  assert.equal(dedupeChannels(chans, [`https://www.youtube.com/channel/${B}`]).dupes[0].id, B);
  assert.equal(channelIdOf('@veritasium'), null);
});
