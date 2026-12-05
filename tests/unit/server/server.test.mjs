import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { startServer, safeJoin } from '../../../server/index.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'sd-server-'));
const dist = join(tmp, 'dist');
const data = join(tmp, 'data');
const config = join(tmp, 'config', 'feeds.yaml');
const VALID_YAML = 'settings:\n  title: Test\nfolders:\n  - name: News\n    sources:\n      - name: BBC\n        url: https://feeds.bbci.co.uk/news/rss.xml\n';
let s; let base; let sAdmin; let baseAdmin;

// raw request helper (keeps paths un-normalised, unlike fetch)
function raw(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

before(async () => {
  mkdirSync(join(dist, 'css'), { recursive: true });
  mkdirSync(join(dist, 'fonts'), { recursive: true });
  mkdirSync(join(data, 'items'), { recursive: true });
  mkdirSync(join(tmp, 'config'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>x</title>' + 'a'.repeat(600));
  writeFileSync(join(dist, '404.html'), '<!doctype html><title>404</title>');
  writeFileSync(join(dist, 'manifest.webmanifest'), '{"name":"x"}');
  writeFileSync(join(dist, 'app.mjs'), 'export default 1;');
  writeFileSync(join(dist, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(dist, 'sw.js'), '//sw');
  writeFileSync(join(dist, 'fonts', 'a.woff2'), 'woff');
  writeFileSync(join(dist, '.secret'), 'nope');
  writeFileSync(join(tmp, 'outside.txt'), 'outside');
  writeFileSync(join(data, 'index.json'), '{"generatedAt":"2026-01-01T00:00:00Z","days":[]}');
  writeFileSync(join(data, 'items', 'd.json'), '{}');
  writeFileSync(config, VALID_YAML);
  s = await startServer({ dist, data, config, port: 0, host: '127.0.0.1', collect: false, log: () => {}, env: {} });
  base = `http://127.0.0.1:${s.port}`;
  sAdmin = await startServer({
    dist, data, config, port: 0, host: '127.0.0.1', collect: true, adminToken: 'adm', syncToken: 'syn', log: () => {}, env: {},
    collectorCmd: [process.execPath, '-e', 'process.exit(0)'],
  });
  baseAdmin = `http://127.0.0.1:${sAdmin.port}`;
});
after(async () => { await s.close(); await sAdmin.close(); rmSync(tmp, { recursive: true, force: true }); });

test('safeJoin rejects traversal and dotfiles', () => {
  assert.equal(safeJoin('/a/b', '/../c'), null);
  assert.equal(safeJoin('/a/b', '/%2e%2e/c'), null);
  assert.equal(safeJoin('/a/b', '/x%00'), null);
  assert.equal(safeJoin('/a/b', '/.env'), null);
  assert.equal(safeJoin('/a/b', '/x\\..\\y'), null);
  assert.equal(safeJoin('/a/b', '/x/y.css'), '/a/b/x/y.css');
});

test('serves static files with MIME, cache and security headers', async () => {
  const cases = [['/', 'text/html'], ['/index.html', 'text/html'], ['/manifest.webmanifest', 'application/manifest+json'],
    ['/app.mjs', 'text/javascript'], ['/icon.svg', 'image/svg+xml'], ['/fonts/a.woff2', 'font/woff2'], ['/feeds.yaml', 'text/yaml'], ['/data/index.json', 'application/json']];
  for (const [p, type] of cases) {
    const r = await raw(s.port, p);
    assert.equal(r.status, 200, p);
    assert.ok(r.headers['content-type'].startsWith(type), `${p} -> ${r.headers['content-type']}`);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.match(r.headers['content-security-policy'], /youtube-nocookie\.com/);
    assert.match(r.headers['content-security-policy'], /api\.github\.com/);
    assert.ok(r.headers['referrer-policy']);
    assert.ok(r.headers['permissions-policy']);
  }
  assert.equal((await raw(s.port, '/')).headers['cache-control'], 'no-cache');
  assert.equal((await raw(s.port, '/sw.js')).headers['cache-control'], 'no-cache');
  assert.match((await raw(s.port, '/fonts/a.woff2')).headers['cache-control'], /immutable/);
  assert.equal((await raw(s.port, '/feeds.yaml')).body.toString(), VALID_YAML);
  assert.equal((await raw(s.port, '/data/items/d.json')).status, 200);
});

test('gzip for text when accepted, ETag gives 304', async () => {
  const r = await raw(s.port, '/index.html', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(r.headers['content-encoding'], 'gzip');
  assert.match(gunzipSync(r.body).toString(), /<title>x<\/title>/);
  const again = await raw(s.port, '/index.html', { headers: { 'If-None-Match': r.headers.etag } });
  assert.equal(again.status, 304);
});

test('path traversal is blocked (plain, encoded, double-encoded, backslash)', async () => {
  const paths = ['/../outside.txt', '/..%2foutside.txt', '/%2e%2e/outside.txt', '/%2e%2e%2foutside.txt', '/..%5coutside.txt',
    '/%252e%252e/outside.txt', '/css/../../outside.txt', '/data/../../outside.txt', '/data/%2e%2e/%2e%2e/outside.txt', '/..%00/x',
    '/.secret', '/data/sync/state.json', '/%2e%2e/package.json'];
  for (const p of paths) {
    const r = await raw(s.port, p);
    assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.ok(!r.body.toString().includes('outside'), p);
  }
});

test('404s: unknown file is JSON 404, extensionless html request falls back to 404.html', async () => {
  const r = await raw(s.port, '/missing.js');
  assert.equal(r.status, 404);
  const d = await raw(s.port, '/deep/link', { headers: { Accept: 'text/html' } });
  assert.equal(d.status, 404);
  assert.match(d.body.toString(), /<title>404<\/title>/);
  assert.equal((await raw(s.port, '/x', { method: 'POST' })).status, 405);
  assert.equal((await raw(s.port, '/api/nope')).status, 404);
});

test('GET /api/health', async () => {
  const j = JSON.parse((await raw(s.port, '/api/health')).body);
  assert.equal(j.ok, true);
  assert.equal(j.mode, 'container');
  assert.equal(j.lastCollect, '2026-01-01T00:00:00Z');
  assert.ok('nextCollect' in j);
});

test('sync: GET empty, PUT merges, stored atomically, no token needed when unset', async () => {
  const get0 = JSON.parse((await raw(s.port, '/api/sync')).body);
  assert.equal(get0.v, 1);
  const put = (state) => raw(s.port, '/api/sync', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) });
  const a = { v: 1, updatedAt: 10, deviceId: 'a', read: { x: 100 }, starred: {}, later: {}, userTags: {}, opens: { x: 2 }, savedSearches: [], prefs: {} };
  const b = { v: 1, updatedAt: 20, deviceId: 'b', read: { y: 200 }, starred: { x: 150 }, later: {}, userTags: {}, opens: { x: 5 }, savedSearches: [], prefs: {} };
  assert.equal((await put(a)).status, 200);
  const merged = JSON.parse((await put(b)).body);
  assert.deepEqual(Object.keys(merged.read).sort(), ['x', 'y']);
  assert.equal(merged.opens.x, 5);
  assert.equal(merged.starred.x, 150);
  const got = JSON.parse((await raw(s.port, '/api/sync')).body);
  assert.deepEqual(got.read, merged.read);
  assert.ok(existsSync(join(data, 'sync', 'state.json')));
  assert.equal((await put('nope')).status, 400);
  assert.equal((await raw(s.port, '/api/sync', { method: 'PUT', body: '{bad' })).status, 400);
  assert.equal((await raw(s.port, '/data/sync/state.json')).status, 404);
});

test('sync: bearer token enforced when SYNC_TOKEN set', async () => {
  assert.equal((await raw(sAdmin.port, '/api/sync')).status, 401);
  assert.equal((await raw(sAdmin.port, '/api/sync', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await raw(sAdmin.port, '/api/sync', { headers: { Authorization: 'Bearer syn' } })).status, 200);
  assert.equal((await raw(sAdmin.port, '/api/sync', { method: 'PUT', body: '{}' })).status, 401);
});

test('body limit is 2 MB', async () => {
  const r = await raw(s.port, '/api/sync', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(2.1 * 1024 * 1024) }) }).catch((e) => ({ status: e.code }));
  assert.ok(r.status === 413 || r.status === 'ECONNRESET' || r.status === 'EPIPE', String(r.status));
});

test('config + collect are disabled (403) without ADMIN_TOKEN', async () => {
  const c = await raw(s.port, '/api/collect', { method: 'POST' });
  assert.equal(c.status, 403);
  assert.match(JSON.parse(c.body).error, /ADMIN_TOKEN/);
  const p = await raw(s.port, '/api/config', { method: 'PUT', body: VALID_YAML });
  assert.equal(p.status, 403);
});

test('config PUT: auth, validation (422), atomic replace', async () => {
  const put = (body, token = 'adm', type = 'text/yaml') => raw(sAdmin.port, '/api/config', { method: 'PUT', headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body });
  assert.equal((await put(VALID_YAML, null)).status, 401);
  assert.equal((await put(VALID_YAML, 'bad')).status, 401);
  const syntax = await put('settings: [unclosed');
  assert.equal(syntax.status, 422);
  assert.ok(JSON.parse(syntax.body).errors.length > 0);
  const invalid = await put('folders:\n  - name: X\n    sources:\n      - name: Bad\n        type: not-a-real-type\n        url: ":::"\n');
  assert.equal(invalid.status, 422, invalid.body.toString());
  assert.equal(readFileSync(config, 'utf8'), VALID_YAML, 'invalid config must not replace the file');
  const next = VALID_YAML.replace('Test', 'Changed');
  const ok = await put(next);
  assert.equal(ok.status, 200, ok.body.toString());
  assert.match(readFileSync(config, 'utf8'), /Changed/);
  const viaJson = await put(JSON.stringify({ yaml: VALID_YAML }), 'adm', 'application/json');
  assert.equal(viaJson.status, 200);
  assert.equal((await raw(sAdmin.port, '/api/config')).body.toString(), VALID_YAML);
});

test('POST /api/collect: auth, runs the collector once at a time', async () => {
  assert.equal((await raw(sAdmin.port, '/api/collect', { method: 'POST' })).status, 401);
  assert.equal((await raw(sAdmin.port, '/api/collect', { method: 'POST', headers: { Authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await raw(sAdmin.port, '/api/collect')).status, 405);
  await new Promise((r) => setTimeout(r, 300)); // let the startup collection settle
  const r = await raw(sAdmin.port, '/api/collect', { method: 'POST', headers: { Authorization: 'Bearer adm' } });
  assert.ok([202, 409].includes(r.status));
  await new Promise((r2) => setTimeout(r2, 400));
  const h = JSON.parse((await raw(sAdmin.port, '/api/health')).body);
  assert.equal(h.collecting, false);
  assert.equal(h.lastRun.ok, true);
});

test('a failing collector never crashes the server', async () => {
  const t = await startServer({ dist, data, config, port: 0, host: '127.0.0.1', collect: false, adminToken: 'a', log: () => {}, env: {}, collectorCmd: ['/definitely/not/a/binary'] });
  const res = await t.runCollection('test');
  assert.equal(res.ok, false);
  assert.equal((await raw(t.port, '/api/health')).status, 200);
  await t.close();
});
