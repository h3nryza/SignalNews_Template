import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_KEY, parseConsent, serializeConsent, readConsent, writeConsent,
  gaCookieNames, cookieDomains, expiryStrings, clearGaCookies,
} from '../../../web/js/lib/consent.js';
import { ANALYTICS_OFF_KEY } from '../../../web/js/lib/analytics-gate.js';

function memory(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('record shape is { analytics, t, v: 1 } under signaldesk:consent:v1', () => {
  assert.equal(CONSENT_KEY, 'signaldesk:consent:v1');
  assert.deepEqual(JSON.parse(serializeConsent('granted', 42)), { analytics: 'granted', t: 42, v: 1 });
  assert.throws(() => serializeConsent('maybe'));
});

test('parseConsent accepts only a well-formed v1 record', () => {
  assert.equal(parseConsent(serializeConsent('granted')), 'granted');
  assert.equal(parseConsent(serializeConsent('denied')), 'denied');
  for (const bad of [null, '', 'granted', '{', '{"analytics":"granted"}', '{"analytics":"granted","v":2}', '{"analytics":"yes","v":1}', '[]', 'null']) assert.equal(parseConsent(bad), undefined, String(bad));
});

test('read and write round-trip, and writing clears the legacy key', () => {
  const s = memory({ [ANALYTICS_OFF_KEY]: '1' });
  assert.equal(writeConsent(s, 'granted', 1), true);
  assert.equal(readConsent(s), 'granted');
  assert.equal(s.getItem(ANALYTICS_OFF_KEY), null);
  assert.equal(readConsent(memory()), undefined);
});

test('the old opt-out key migrates to a stored denied, once', () => {
  const s = memory({ [ANALYTICS_OFF_KEY]: '1' });
  assert.equal(readConsent(s, 7), 'denied');
  assert.deepEqual(JSON.parse(s.getItem(CONSENT_KEY)), { analytics: 'denied', t: 7, v: 1 });
  assert.equal(s.getItem(ANALYTICS_OFF_KEY), null, 'legacy key removed');
  assert.equal(readConsent(s), 'denied');
  // a legacy value other than '1' was never an opt-out
  assert.equal(readConsent(memory({ [ANALYTICS_OFF_KEY]: '0' })), undefined);
});

test('a stored record wins over the legacy key', () => {
  const s = memory({ [CONSENT_KEY]: serializeConsent('granted'), [ANALYTICS_OFF_KEY]: '1' });
  assert.equal(readConsent(s), 'granted');
});

test('blocked storage never throws: no choice, and writes report failure', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(readConsent(blocked), undefined);
  assert.equal(writeConsent(blocked, 'granted'), false);
});

test('only _ga and _ga_<id> cookies are picked out', () => {
  assert.deepEqual(gaCookieNames('a=1; _ga=GA1.1.2; _ga_ABC123XYZ=GS1; _gat=1; _gid=3; x_ga=1; _ga_=1'), ['_ga', '_ga_ABC123XYZ']);
  assert.deepEqual(gaCookieNames(''), []);
});

test('expiry covers the host, its parents and each path, and never a bare public suffix', () => {
  assert.deepEqual(cookieDomains('h3nryza.github.io'), ['h3nryza.github.io', 'github.io']);
  assert.deepEqual(cookieDomains('localhost'), []);
  assert.deepEqual(cookieDomains('127.0.0.1'), []);
  const out = expiryStrings(['_ga'], 'h3nryza.github.io', '/SignalNews/');
  assert.ok(out.every((s) => s.startsWith('_ga=;') && /max-age=0/.test(s) && /expires=Thu, 01 Jan 1970/.test(s)));
  assert.ok(out.some((s) => s.includes('path=/;') && s.includes('domain=.h3nryza.github.io')));
  assert.ok(out.some((s) => s.includes('path=/SignalNews') && !s.includes('domain=')));
});

test('clearGaCookies writes expiries only for GA cookies', () => {
  const writes = [];
  const doc = { get cookie() { return 'keep=1; _ga=x; _ga_ABCD=y'; }, set cookie(v) { writes.push(v); } };
  assert.equal(clearGaCookies(doc, { hostname: 'h3nryza.github.io', pathname: '/SignalNews/' }), 2);
  assert.ok(writes.length > 0);
  assert.ok(writes.every((w) => /^_ga(_ABCD)?=;/.test(w)));
});
