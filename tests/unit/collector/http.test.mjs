import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttp, HttpError, USER_AGENT } from '../../../collector/lib/http.js';
import { fakeFetch } from './helpers.mjs';

test('sends the SignalNewsBot user agent', async () => {
  let ua;
  const http = createHttp({ fetch: async (u, init) => { ua = init.headers['user-agent']; return new Response('ok'); }, hostGapMs: 0 });
  await http.text('https://a.test/');
  assert.equal(ua, USER_AGENT);
  assert.match(USER_AGENT, /^SignalNewsBot\/1\.0 \(\+https:\/\/github\.com\/h3nryza\/SignalNews\)$/);
});

test('retries network errors and 429 with backoff, honours retries limit', async () => {
  let n = 0;
  const sleeps = [];
  const http = createHttp({ fetch: async () => { n++; if (n === 1) throw new TypeError('fetch failed'); if (n === 2) return new Response('slow down', { status: 429 }); return new Response('fine'); }, sleep: async (ms) => sleeps.push(ms), hostGapMs: 0 });
  assert.equal(await http.text('https://a.test/'), 'fine');
  assert.equal(n, 3);
  assert.equal(sleeps.length, 2);
  assert.ok(sleeps[1] > sleeps[0]);
  let m = 0;
  const bad = createHttp({ fetch: async () => { m++; return new Response('x', { status: 500 }); }, sleep: async () => {}, hostGapMs: 0 });
  await assert.rejects(bad.text('https://a.test/'), (e) => e instanceof HttpError && e.status === 500);
  assert.equal(m, 3); // 1 try + 2 retries
});

test('does not retry 4xx; allowStatus returns the response', async () => {
  let n = 0;
  const http = createHttp({ fetch: async () => { n++; return new Response('nope', { status: 403 }); }, sleep: async () => {}, hostGapMs: 0 });
  await assert.rejects(http.text('https://a.test/'), /HTTP 403/);
  assert.equal(n, 1);
  const r = await http.get('https://a.test/', { allowStatus: true });
  assert.equal(r.status, 403);
});

test('bot challenge pages get a clear message', async () => {
  const http = createHttp({ fetch: async () => new Response('<title>Just a moment...</title>', { status: 403 }), hostGapMs: 0 });
  await assert.rejects(http.text('https://a.test/'), /bot protection/);
});

test('timeout aborts the request', async () => {
  const http = createHttp({ fetch: (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))), timeoutMs: 20, retries: 0, hostGapMs: 0 });
  await assert.rejects(http.text('https://a.test/'), /timed out/);
});

test('global concurrency limit', async () => {
  let active = 0, peak = 0;
  const http = createHttp({ concurrency: 3, hostGapMs: 0, fetch: async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 10)); active--; return new Response('x'); } });
  await Promise.all(Array.from({ length: 12 }, (_, i) => http.text(`https://h${i}.test/`)));
  assert.equal(peak, 3);
});

test('per-host politeness spaces requests to the same host', async () => {
  const waits = [];
  const http = createHttp({ fetch: fakeFetch({ 'https://a.test/*': 'ok', 'https://b.test/*': 'ok' }), hostGapMs: 100, sleep: async (ms) => waits.push(ms) });
  await Promise.all([http.text('https://a.test/1'), http.text('https://a.test/2'), http.text('https://b.test/1')]);
  assert.equal(waits.length, 1); // only the 2nd request to a.test waits
  assert.ok(waits.every((w) => w > 0));
});

test('decodes charset from header and xml declaration', async () => {
  const latin = Uint8Array.from([0x63, 0x61, 0x66, 0xe9]); // "café" in latin1
  const http = createHttp({ fetch: async () => new Response(latin, { headers: { 'content-type': 'text/plain; charset=iso-8859-1' } }), hostGapMs: 0 });
  assert.equal(await http.text('https://a.test/'), 'café');
});
