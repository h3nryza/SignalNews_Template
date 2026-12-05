import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldLoad, shouldAsk, parseAnalyticsMeta, analyticsState, validAnalyticsId } from '../../../web/js/lib/analytics-gate.js';

const ok = { hostname: 'h3nryza.github.io', host: 'h3nryza.github.io', optedOut: false, gpc: false, id: 'GTM-TWFCLVQK', consent: 'granted' };

test('loads only on the configured host with a valid id and granted consent', () => {
  assert.equal(shouldLoad(ok), true);
  assert.equal(shouldLoad({ ...ok, id: 'G-ABCD1234' }), true);
  assert.equal(shouldLoad({ ...ok, hostname: 'H3nryza.github.io' }), true, 'host compare ignores case');
});

test('opt-in: no stored choice, or a denied one, never loads', () => {
  assert.equal(shouldLoad({ ...ok, consent: undefined }), false);
  assert.equal(shouldLoad({ ...ok, consent: 'denied' }), false);
  assert.equal(shouldLoad({ ...ok, consent: 'yes' }), false, 'only the exact value granted counts');
  assert.equal(shouldLoad({ ...ok, consent: true }), false);
});

test('never loads on localhost, forks, containers or unknown hosts, even when granted', () => {
  for (const hostname of ['localhost', '127.0.0.1', 'someone-else.github.io', 'h3nryza.github.io.evil.test', '']) assert.equal(shouldLoad({ ...ok, hostname }), false, hostname);
  assert.equal(shouldLoad({ ...ok, host: '' }), false);
});

test('Global Privacy Control means denied, even when granted', () => {
  assert.equal(shouldLoad({ ...ok, gpc: true }), false);
  assert.equal(shouldLoad({ ...ok, gpc: undefined }), true);
});

test('the legacy optedOut flag still wins over a granted record', () => {
  assert.equal(shouldLoad({ ...ok, optedOut: true }), false);
  assert.equal(shouldAsk({ ...ok, consent: undefined, optedOut: true }), false, 'an old opt-out is a choice: no banner');
});

test('rejects missing or malformed ids', () => {
  for (const id of [undefined, '', 'GTM-', 'GTM-abc', 'UA-12345', 'GTM-ABC', '<script>']) assert.equal(shouldLoad({ ...ok, id }), false, String(id));
  assert.equal(validAnalyticsId('GTM-TWFCLVQK'), true);
  assert.equal(shouldLoad(), false);
});

test('the banner is asked for only when analytics could run and no choice is stored', () => {
  const ask = { ...ok, consent: undefined };
  assert.equal(shouldAsk(ask), true);
  assert.equal(shouldAsk({ ...ask, consent: 'granted' }), false);
  assert.equal(shouldAsk({ ...ask, consent: 'denied' }), false);
  assert.equal(shouldAsk({ ...ask, gpc: true }), false, 'GPC: denied with no banner');
  for (const hostname of ['localhost', '127.0.0.1', 'fork.github.io', '']) assert.equal(shouldAsk({ ...ask, hostname }), false, hostname);
  assert.equal(shouldAsk({ ...ask, id: undefined }), false);
  assert.equal(shouldAsk(), false);
});

test('meta parsing and state description', () => {
  assert.deepEqual(parseAnalyticsMeta('{"id":"GTM-TWFCLVQK","host":"Example.org"}'), { id: 'GTM-TWFCLVQK', host: 'example.org' });
  assert.equal(parseAnalyticsMeta('nope'), null);
  assert.equal(parseAnalyticsMeta('{"id":"x","host":"a"}'), null);
  assert.equal(analyticsState(ok), 'on');
  assert.equal(analyticsState({ ...ok, consent: 'denied' }), 'off');
  assert.equal(analyticsState({ ...ok, consent: undefined }), 'ask');
  assert.equal(analyticsState({ ...ok, optedOut: true }), 'off');
  assert.equal(analyticsState({ ...ok, gpc: true }), 'gpc');
  assert.equal(analyticsState({ ...ok, hostname: 'localhost' }), 'other-host');
  assert.equal(analyticsState({ ...ok, id: undefined }), 'unconfigured');
});
