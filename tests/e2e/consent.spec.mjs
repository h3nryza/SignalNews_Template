import { test, expect, openReader, settingsButton } from './fixtures.mjs';

const PAGES = ['./', './builder.html', './news.html'];
const KEY = 'signaldesk:consent:v1';
const stored = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, KEY);
const bar = (page) => page.getByRole('region', { name: 'Privacy choice' });
const gtm = (page) => page.analyticsRequests.filter((u) => /googletagmanager\.com\/gtm\.js\?id=GTM-TWFCLVQK/.test(u));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Make the gate believe this is the owner's published site. The template's feeds.yaml has no gtm_id,
 *  so the build adds no analytics meta: inject one that names a test tag and host "localhost". */
const TEST_META = `<meta name="signalnews-analytics" content='{"id":"GTM-TWFCLVQK","host":"localhost"}'>`;
async function forceGate(page) {
  await page.route((url) => url.hostname === 'localhost' && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')), async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace(/<meta name="signalnews-analytics"[^>]*>/, '');
    const body = html.replace('</head>', `${TEST_META}\n</head>`);
    await route.fulfill({ response: res, body });
  });
}

test.describe('on localhost (gate not forced)', () => {
  test('the banner never shows and Google is never requested', async ({ page }) => {
    for (const p of [...PAGES, './privacy.html']) {
      await page.goto(p);
      await page.waitForTimeout(400);
      await expect(bar(page)).toHaveCount(0);
      expect(await page.evaluate(() => typeof window.gtag)).toBe('undefined');
    }
    expect(page.analyticsRequests).toEqual([]);
    expect(await stored(page)).toBeNull();
  });

  test('the privacy notice reads cleanly and says the choice is unavailable here', async ({ page }) => {
    await page.goto('./privacy.html');
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
    await expect(page.locator('#choice-state')).toHaveText('Not available here');
    await expect(page.getByRole('link', { name: 'Information Regulator (South Africa)' })).toHaveAttribute('href', 'https://inforegulator.org.za');
    await expect(page.getByText('Last updated: 4 December 2026')).toBeVisible();
    for (const n of ['Reader', 'Builder', 'News']) await expect(page.locator('header.bar').getByRole('link', { name: n, exact: true })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test('every page links to the privacy notice', async ({ page }) => {
    for (const p of ['./builder.html', './news.html']) {
      await page.goto(p);
      await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute('href', 'privacy.html');
    }
    await openReader(page);
    await expect(page.locator('#rail a[href="privacy.html"]')).toHaveCount(1);
  });

  test('the old opt-out key migrates to a stored denial', async ({ page }) => {
    await forceGate(page);
    await page.addInitScript(() => { if (!localStorage.getItem('signaldesk:consent:v1')) localStorage.setItem('signaldesk:analytics:off', '1'); });
    await page.goto('./news.html');
    await page.waitForTimeout(400);
    await expect(bar(page)).toHaveCount(0);
    expect((await stored(page)).analytics).toBe('denied');
    expect(await page.evaluate(() => localStorage.getItem('signaldesk:analytics:off'))).toBeNull();
    expect(page.analyticsRequests).toEqual([]);
  });
});

test.describe('with the gate forced on', () => {
  test.beforeEach(async ({ page }) => { await forceGate(page); });

  test('Global Privacy Control means denied, with no banner and no request', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
    await page.goto('./news.html');
    await page.waitForTimeout(400);
    await expect(bar(page)).toHaveCount(0);
    expect(page.analyticsRequests).toEqual([]);
  });

  for (const p of PAGES) {
    test(`the banner appears on ${p}, is non-modal and fits`, async ({ page }) => {
      await page.goto(p);
      await expect(bar(page)).toBeVisible();
      await expect(bar(page)).toContainText('SignalNews can count visits with Google Analytics');
      const [a, b] = await Promise.all([bar(page).getByRole('button', { name: 'Allow' }).boundingBox(), bar(page).getByRole('button', { name: 'No thanks' }).boundingBox()]);
      expect(Math.abs(a.width - b.width)).toBeLessThan(1);
      expect(Math.abs(a.height - b.height)).toBeLessThan(1);
      expect(a.height).toBeGreaterThanOrEqual(44);
      expect(await bar(page).getByRole('link', { name: 'Privacy notice' }).getAttribute('href')).toBe('privacy.html');
      // nothing is requested or stored before a choice, and reading is not blocked
      expect(page.analyticsRequests).toEqual([]);
      expect(await stored(page)).toBeNull();
      expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
      expect(await page.evaluate(() => document.querySelector('dialog[open]'))).toBeNull();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // Consent Mode default is pushed before any tag: all denied
      const dl = await page.evaluate(() => Array.from(window.dataLayer, (e) => (e && e.length ? Array.from(e) : null)).filter(Boolean));
      expect(dl[0].slice(0, 2)).toEqual(['consent', 'default']);
      expect(dl[0][2]).toMatchObject({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', functionality_storage: 'granted', security_storage: 'granted', wait_for_update: 500 });
    });
  }

  test('"No thanks" requests nothing and stays gone after reload', async ({ page }) => {
    await page.goto('./news.html');
    await bar(page).getByRole('button', { name: 'No thanks' }).click();
    await expect(bar(page)).toHaveCount(0);
    expect((await stored(page)).analytics).toBe('denied');
    await page.reload();
    await page.waitForTimeout(500);
    await expect(bar(page)).toHaveCount(0);
    expect(gtm(page)).toEqual([]);
    expect(page.analyticsRequests).toEqual([]);
  });

  test('"Allow" requests the tag, pushes consent, and stays gone after reload', async ({ page }) => {
    await page.goto('./news.html');
    await bar(page).getByRole('button', { name: 'Allow' }).click();
    await expect(bar(page)).toHaveCount(0);
    await expect.poll(() => gtm(page).length).toBeGreaterThan(0);
    const rec = await stored(page);
    expect(rec).toMatchObject({ analytics: 'granted', v: 1 });
    expect(typeof rec.t).toBe('number');
    const dl = await page.evaluate(() => Array.from(window.dataLayer, (e) => (e && e.length ? Array.from(e) : null)).filter(Boolean));
    expect(dl.find((e) => e[0] === 'consent' && e[1] === 'update')?.[2]).toEqual({ analytics_storage: 'granted' });
    const before = gtm(page).length;
    await page.reload();
    await expect.poll(() => gtm(page).length).toBeGreaterThan(before);
    await expect(bar(page)).toHaveCount(0);
  });

  test('Esc decides later: hidden for this session, nothing stored', async ({ page }) => {
    await page.goto('./news.html');
    await bar(page).focus();
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    expect(await stored(page)).toBeNull();
    await page.reload();
    await page.waitForTimeout(400);
    await expect(bar(page)).toHaveCount(0);
    expect(page.analyticsRequests).toEqual([]);
  });

  test('keyboard order is Allow, No thanks, Privacy notice', async ({ page }) => {
    await page.goto('./news.html');
    await bar(page).focus();
    const order = [];
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Tab'); order.push(await page.evaluate(() => document.activeElement.textContent.trim())); }
    expect(order).toEqual(['Allow', 'No thanks', 'Privacy notice']);
  });

  test('the Settings switch reflects consent and withdraws it', async ({ page }, testInfo) => {
    await page.goto('./');
    await expect(page.locator('.row').first()).toBeVisible();
    await bar(page).getByRole('button', { name: 'Allow' }).click();
    await expect.poll(() => gtm(page).length).toBeGreaterThan(0);
    await settingsButton(page).click();
    const dlg = page.getByRole('dialog', { name: 'Settings' });
    const sw = dlg.getByRole('switch', { name: /Usage statistics/ });
    await sw.scrollIntoViewIfNeeded();
    await expect(sw).toBeChecked();
    await expect(dlg).toContainText('Allowed');
    await expect(dlg.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', 'privacy.html');
    await sw.uncheck();
    expect((await stored(page)).analytics).toBe('denied');
    await expect(page.locator('#toasts')).toContainText(/off/i);
    await page.keyboard.press('Escape');
    const before = gtm(page).length;
    await page.reload();
    await page.waitForTimeout(600);
    expect(gtm(page).length).toBe(before);
    await expect(bar(page)).toHaveCount(0);
    expect(testInfo.project.name).toBeTruthy();
  });

  test('the privacy notice carries the same choice and the banner stays out of its way', async ({ page }) => {
    await page.goto('./privacy.html');
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('#choice-state')).toHaveText('Not decided yet');
    await page.getByRole('button', { name: 'Allow' }).click();
    await expect(page.locator('#choice-state')).toHaveText('Allowed');
    await expect.poll(() => gtm(page).length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Withdraw consent' }).click();
    await expect(page.locator('#choice-state')).toHaveText('Not allowed');
    expect((await stored(page)).analytics).toBe('denied');
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test('#/settings opens the reader with Settings', async ({ page }) => {
    await page.goto('./#/settings');
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });
});
