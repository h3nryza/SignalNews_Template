import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const fixture = (name) => readFileSync(path.join(here, '../../fixtures/collector', name), 'utf8');

/** routes: { url: string | { status, body, headers } | (url, init) => same }. Unknown URLs -> 404. */
export function fakeFetch(routes, calls = []) {
  const fn = async (url, init = {}) => {
    calls.push(String(url));
    let r = routes[url];
    if (r === undefined) {
      const key = Object.keys(routes).find((k) => k.endsWith('*') && String(url).startsWith(k.slice(0, -1)));
      r = key ? routes[key] : undefined;
    }
    if (typeof r === 'function') r = await r(url, init);
    if (r === undefined) r = { status: 404, body: 'not found' };
    if (typeof r === 'string') r = { status: 200, body: r };
    const res = new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers ?? { 'content-type': 'text/plain' } });
    Object.defineProperty(res, 'url', { value: r.finalUrl ?? String(url) });
    return res;
  };
  fn.calls = calls;
  return fn;
}

export function testCtx(routes, extra = {}) {
  const calls = [];
  return import('../../../collector/lib/http.js').then(({ createHttp }) => ({
    http: createHttp({ fetch: fakeFetch(routes, calls), sleep: async () => {}, hostGapMs: 0, retries: 2 }),
    cache: new Map(), env: {}, now: new Date('2026-12-04T04:00:00Z'), settings: {}, calls, ...extra,
  }));
}

export const src = (over = {}) => ({ id: 's1', name: 'S1', type: 'rss', url: 'https://x.test/feed', tags: ['t'], folder: 'F', enabled: true, max_items: 40, weight: 1, credibility: null, full_text: false, transcripts: false, ...over });
