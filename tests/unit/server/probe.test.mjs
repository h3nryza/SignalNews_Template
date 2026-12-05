import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, isPrivateAddress, assertPublicUrl, guardedFetch } from '../../../server/index.mjs';

const RSS = '<?xml version="1.0"?><rss version="2.0"><channel><title>Fake Feed</title><link>https://good.test/</link>'
  + [1, 2, 3, 4, 5, 6, 7].map((i) => `<item><title>Story ${i}</title><link>https://good.test/${i}</link><pubDate>Fri, 04 Dec 2026 0${i}:00:00 GMT</pubDate></item>`).join('') + '</channel></rss>';

const tmp = mkdtempSync(join(tmpdir(), 'sd-probe-'));
const PUBLIC = { 'good.test': '93.184.216.34', 'redir.test': '93.184.216.35', 'rebind.test': '10.0.0.5', 'v6.test': '::1' };
const lookup = async (h) => { if (!PUBLIC[h]) throw new Error('ENOTFOUND'); return [{ address: PUBLIC[h], family: PUBLIC[h].includes(':') ? 6 : 4 }]; };
const fetched = [];
const fakeFetch = async (url) => {
  fetched.push(String(url));
  if (url === 'https://redir.test/feed') return new Response('', { status: 302, headers: { location: 'http://127.0.0.1:9/secret' } });
  if (url === 'https://good.test/slow') return new Promise(() => {});
  if (url === 'https://good.test/forbidden') return new Response('Just a moment...', { status: 403 });
  return new Response(RSS, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
};
let s; let base;
const post = (body, { token = 'adm', raw } = {}) => fetch(`${base}/api/probe`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: raw ?? JSON.stringify(body) });

before(async () => {
  mkdirSync(join(tmp, 'dist'), { recursive: true }); mkdirSync(join(tmp, 'data'), { recursive: true });
  writeFileSync(join(tmp, 'feeds.yaml'), 'folders: []\n');
  s = await startServer({ dist: join(tmp, 'dist'), data: join(tmp, 'data'), config: join(tmp, 'feeds.yaml'), port: 0, host: '127.0.0.1', collect: false, adminToken: 'adm', log: () => {}, env: {}, probeFetch: fakeFetch, probeLookup: lookup, probeTimeoutMs: 1000 });
  base = `http://127.0.0.1:${s.port}`;
});
after(async () => { await s.close(); rmSync(tmp, { recursive: true, force: true }); });

test('isPrivateAddress covers loopback, private, link-local, CGNAT, metadata and v6 forms', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'not-an-ip']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '100.63.0.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('assertPublicUrl rejects bad schemes, credentials, private hosts and failed lookups', async () => {
  await assertPublicUrl('https://good.test/x', lookup);
  for (const u of ['ftp://good.test/x', 'file:///etc/passwd', 'javascript:1', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest', 'https://rebind.test/', 'https://v6.test/', 'https://u:p@good.test/', 'https://nope.test/', 'not a url']) {
    await assert.rejects(assertPublicUrl(u, lookup), (e) => e.status === 400, u);
  }
});

test('guardedFetch re-checks redirect targets', async () => {
  const f = guardedFetch(fakeFetch, lookup);
  await assert.rejects(f('https://redir.test/feed'), /private or local/);
  assert.equal((await f('https://good.test/ok')).status, 200);
});

test('auth: 403 without ADMIN_TOKEN, 401 with a bad token, 405 for GET', async () => {
  const open = await startServer({ dist: join(tmp, 'dist'), data: join(tmp, 'data'), config: join(tmp, 'feeds.yaml'), port: 0, host: '127.0.0.1', collect: false, log: () => {}, env: {}, probeFetch: fakeFetch, probeLookup: lookup });
  try {
    const r = await fetch(`http://127.0.0.1:${open.port}/api/probe`, { method: 'POST', headers: { authorization: 'Bearer anything' }, body: '{}' });
    assert.equal(r.status, 403);
  } finally { await open.close(); }
  assert.equal((await post({ source: { url: 'https://good.test/feed' } }, { token: 'wrong' })).status, 401);
  assert.equal((await post({ source: { url: 'https://good.test/feed' } }, { token: null })).status, 401);
  assert.equal((await fetch(`${base}/api/probe`, { headers: { authorization: 'Bearer adm' } })).status, 405);
});

test('probe runs the real rss adapter and returns the first five titles', async () => {
  const r = await post({ source: { type: 'rss', url: 'https://good.test/feed' } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.type, 'rss'); assert.equal(j.feedUrl, 'https://good.test/feed');
  assert.equal(j.items.length, 5); assert.equal(j.count, 7); assert.equal(j.title, 'Fake Feed');
  assert.match(j.items[0], /^Story/);
});

test('probe reports collector errors in the body (ok:false) with the real message', async () => {
  const j = await (await post({ source: { url: 'https://good.test/forbidden' } })).json();
  assert.equal(j.ok, false); assert.match(j.error, /403/); assert.deepEqual(j.items, []);
});

test('probe rejects non-http, private and redirect-to-private targets', async () => {
  assert.equal((await post({ source: { url: 'ftp://good.test/x' } })).status, 422);
  assert.equal((await post({ source: { url: 'http://127.0.0.1:8080/feed' } })).status, 400);
  assert.equal((await post({ source: { url: 'https://rebind.test/feed' } })).status, 400);
  assert.equal((await post({ source: { url: 'http://169.254.169.254/latest/meta-data' } })).status, 400);
  const before = fetched.length;
  const j = await (await post({ source: { url: 'https://redir.test/feed' } })).json();
  assert.equal(j.ok, false); assert.match(j.error, /private or local/);
  assert.ok(fetched.slice(before).every((u) => !u.includes('127.0.0.1')));
});

test('probe validates the body and limits its size', async () => {
  assert.equal((await post(null, { raw: 'nope' })).status, 400);
  assert.equal((await post({ nope: 1 })).status, 400);
  assert.equal((await post({ source: {} })).status, 422);
  assert.equal((await post({ source: { url: 'https://good.test/' + 'a'.repeat(20000) } })).status, 413);
});

test('one probe at a time, and 20 a minute', async () => {
  const slow = post({ source: { url: 'https://good.test/slow' } }); // never resolves; ends at the probe time limit
  await new Promise((r) => setTimeout(r, 100));
  const second = await post({ source: { url: 'https://good.test/feed' } });
  assert.equal(second.status, 429); assert.match((await second.json()).error, /still running/);
  const j = await (await slow).json();
  assert.equal(j.ok, false); assert.match(j.error, /timed out/);
});

test('rate limit window', async () => {
  const s2 = await startServer({ dist: join(tmp, 'dist'), data: join(tmp, 'data'), config: join(tmp, 'feeds.yaml'), port: 0, host: '127.0.0.1', collect: false, adminToken: 'adm', log: () => {}, env: {}, probeFetch: fakeFetch, probeLookup: lookup });
  try {
    const p = () => fetch(`http://127.0.0.1:${s2.port}/api/probe`, { method: 'POST', headers: { authorization: 'Bearer adm' }, body: JSON.stringify({ source: { url: 'https://good.test/feed' } }) });
    for (let i = 0; i < 20; i++) assert.equal((await p()).status, 200, `request ${i + 1}`);
    assert.equal((await p()).status, 429);
  } finally { await s2.close(); }
});
