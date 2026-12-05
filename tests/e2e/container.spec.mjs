import { test, expect, isDesktop } from './fixtures.mjs';

// API-level checks against the real server; no need to repeat them per viewport.
test.describe('container mode', () => {
  test.beforeEach(({}, testInfo) => { test.skip(!isDesktop(testInfo), 'API checks run once, on the desktop project'); });

  test('GET api/health reports container mode', async ({ request }) => {
    const res = await request.get('api/health');
    expect(res.status()).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ ok: true, mode: 'container' });
    expect(res.headers()['content-security-policy']).toContain("script-src 'self'");
  });

  test('api/sync round trips state', async ({ request }) => {
    const state = { v: 1, updatedAt: Date.now(), deviceId: 'e2e', read: {}, starred: { e2eitem000001: Date.now() }, later: {}, userTags: {}, opens: {}, savedSearches: [], prefs: {} };
    const put = await request.put('api/sync', { data: state });
    expect(put.ok()).toBeTruthy();
    const got = await request.get('api/sync');
    expect(got.ok()).toBeTruthy();
    const body = await got.json();
    expect(Object.keys((body.state || body).starred)).toContain('e2eitem000001');
  });

  test('admin endpoints are off without ADMIN_TOKEN and the data is served', async ({ request }) => {
    expect((await request.post('api/collect')).status()).toBeGreaterThanOrEqual(401);
    const idx = await request.get('data/index.json');
    expect(idx.ok()).toBeTruthy();
    expect((await idx.json()).days.length).toBeGreaterThan(0);
  });
});
