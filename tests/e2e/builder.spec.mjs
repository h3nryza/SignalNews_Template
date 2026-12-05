import { test, expect, isPhone } from './fixtures.mjs';

async function openBuilder(page) {
  await page.goto('./builder.html');
  await expect(page.getByRole('textbox', { name: /Paste a link/ })).toBeVisible();
}

test.describe('builder', () => {
  test('loads feeds.yaml as valid', async ({ page }, testInfo) => {
    await openBuilder(page);
    if (isPhone(testInfo)) await page.getByRole('button', { name: 'Preview' }).click();
    const out = page.locator('#output');
    await expect(out.getByText('Valid', { exact: true })).toBeVisible();
    await expect(out).toContainText('settings:');
    expect(page.problems).toEqual([]);
  });

  test('pasting @veritasium detects YouTube and the YAML preview updates', async ({ page }, testInfo) => {
    await openBuilder(page);
    const box = page.getByRole('textbox', { name: /Paste a link/ });
    await box.fill('@veritasium');
    await expect(page.getByText('Detected').first()).toBeVisible();
    await expect(page.getByText(/YouTube/i).first()).toBeVisible();
    const add = page.getByRole('button', { name: /^Add/ }).first();
    await add.click();
    if (isPhone(testInfo)) await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.locator('#output')).toContainText(/veritasium/i);
  });

  test('OPML export downloads a file', async ({ page }, testInfo) => {
    await openBuilder(page);
    if (isPhone(testInfo)) await page.getByRole('button', { name: 'Preview' }).click();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export OPML' }).click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.opml$/);
    const text = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
    expect(text).toMatch(/<opml/);
    expect((text.match(/<outline/g) || []).length).toBeGreaterThan(10);
  });

  test('nav links are labelled Reader, Builder and News', async ({ page }) => {
    await openBuilder(page);
    const nav = page.getByRole('navigation', { name: 'SignalNews pages' });
    await expect(nav.getByRole('link')).toHaveText(['Reader', 'Builder', 'News']);
    await expect(nav.getByRole('link', { name: 'Builder' })).toHaveAttribute('aria-current', 'page');
  });

  test('a blocked site warns, offers Google News, and still allows adding anyway', async ({ page }) => {
    await openBuilder(page);
    const box = page.getByRole('textbox', { name: /Paste a link/ });
    await box.fill('https://www.news24.com');
    const card = page.locator('.addcard');
    await expect(card.getByText('Likely blocked on GitHub')).toBeVisible();
    await expect(card.getByRole('button', { name: /Add anyway/ })).toBeVisible();
    await card.getByRole('button', { name: 'Follow through Google News instead' }).click();
    await expect(card.getByText('Swapped from')).toBeVisible();
    await expect(card.locator('.addcard__type')).toContainText('Google News search');
    await expect(card.locator('.assess:visible')).toHaveCount(0);
    await card.getByRole('button', { name: /^Add to/ }).click();
    await expect(page.locator('#tree').getByText('News24 (via Google News)').first()).toBeVisible();
  });

  test('reddit warns, X is not supported, @veritasium is clean', async ({ page }) => {
    await openBuilder(page);
    const box = page.getByRole('textbox', { name: /Paste a link/ });
    await box.fill('r/technology');
    await expect(page.locator('.assess--warn')).toContainText('Often blocked on GitHub');
    await box.fill('https://x.com/someone');
    await expect(page.locator('.assess--unsupported')).toContainText('Not supported');
    await expect(page.locator('.assess--unsupported')).toContainText('Bluesky');
    await box.fill('@veritasium');
    await expect(page.getByText('Detected').first()).toBeVisible();
    await expect(page.locator('.assess:visible')).toHaveCount(0);
  });

  test('Test now (container) asks for the admin token and shows the first titles', async ({ page }) => {
    await page.route('**/api/probe', async (route) => {
      const auth = route.request().headers().authorization;
      if (auth !== 'Bearer s3cret') return route.fulfill({ status: 401, contentType: 'application/json', body: '{"ok":false,"error":"bad"}' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, type: 'rss', feedUrl: 'https://x.test/feed', count: 8, items: ['Alpha story', 'Beta story'] }) });
    });
    await openBuilder(page);
    await page.getByRole('textbox', { name: /Paste a link/ }).fill('https://www.theverge.com');
    await page.getByRole('button', { name: 'Test now' }).click();
    await page.getByLabel('Admin token').fill('wrong');
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    await expect(page.locator('.probe')).toContainText('Wrong admin token');
    await page.getByLabel('Admin token').fill('s3cret');
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    await expect(page.locator('.probe--ok')).toContainText('Works: 8 items found');
    await expect(page.locator('.probe--ok')).toContainText('Alpha story');
  });

  test('list shows the last collection, with failures prominent and a Google News fix', async ({ page }) => {
    await page.route('**/data/index.json', async (route) => {
      const res = await route.fetch();
      const idx = await res.json();
      const s = idx.sources.find((x) => x.id === 'world-news-south-africa-news24');
      Object.assign(s, { status: 'error', itemCount: 0, error: "HTTP 403: blocked by the site's bot protection (https://www.news24.com/rss)", url: 'https://www.news24.com/rss', siteUrl: 'https://www.news24.com' });
      await route.fulfill({ response: res, json: idx });
    });
    await page.route('**/feeds.yaml', async (route) => route.fulfill({ contentType: 'text/yaml', body: 'folders:\n  - name: World News\n    sources:\n      - name: BBC World\n        url: https://feeds.bbci.co.uk/news/world/rss.xml\n    folders:\n      - name: South Africa\n        sources:\n          - name: News24\n            url: https://www.news24.com/rss\n          - name: Daily Maverick\n            url: https://www.dailymaverick.co.za/dmrss/\n' }));
    await page.route('**/api/config', (route) => route.abort());
    await openBuilder(page);
    // the sample data already has Daily Maverick failing with an HTTP 503
    await expect(page.getByText(/2 sources failed in the last collection/)).toBeVisible();
    await expect(page.locator('.srow__problem')).toHaveCount(2);
    await expect(page.locator('.srow__problem').first()).toContainText('Likely blocked on GitHub');
    await expect(page.locator('.srow__status').filter({ hasText: /items/ }).first()).toBeVisible();
    await page.locator('.srow__problem').getByRole('button', { name: /Google News/ }).click();
    await expect(page.locator('#tree')).toContainText('News24');
    await expect(page.locator('.srow__problem')).toHaveCount(1);
    await expect(page.locator('#tree')).not.toContainText('news24.com/rss');
  });

  test('YouTube Takeout import: preview, search, select, folder, dedupe', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('button', { name: 'Start or import' }).click();
    await page.getByRole('button', { name: /Import YouTube subscriptions/ }).click();
    await expect(page.getByRole('link', { name: 'takeout.google.com' })).toHaveAttribute('href', 'https://takeout.google.com');
    const A = 'UCHnyfMqiRRG1u-2MsSQLbXA'; const B = 'UCsBjURrPoezykLs9EqgamOA'; const C = 'UCX6OQ3DkcsbYNE6H8uQQuVA';
    const csv = `﻿Channel Id,Channel Url,Channel Title\r\n${A},http://www.youtube.com/channel/${A},Veritasium\r\n${B},http://www.youtube.com/channel/${B},"Fireship, Inc"\r\n${C},http://www.youtube.com/channel/${C},MrBeast\r\n`;
    await page.locator('#yt-file').setInputFiles({ name: 'subscriptions.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('3 new channels');
    await expect(dlg.getByText('3 of 3 selected')).toBeVisible();
    await dlg.getByRole('button', { name: 'Select none' }).click();
    await expect(dlg.getByText('0 of 3 selected')).toBeVisible();
    await dlg.getByRole('searchbox', { name: 'Search channels' }).fill('fire');
    await dlg.getByRole('button', { name: 'Select all' }).click();
    await expect(dlg.getByText('1 of 3 selected')).toBeVisible();
    await dlg.getByRole('button', { name: /^Add 1 channel to/ }).click();
    await expect(page.locator('#tree')).toContainText('Fireship, Inc');
    // running it again leaves the followed channel out
    await page.getByRole('button', { name: 'Start or import' }).click();
    await page.getByRole('button', { name: /Import YouTube subscriptions/ }).click();
    await page.locator('#yt-file').setInputFiles({ name: 'subscriptions.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.getByRole('dialog')).toContainText('2 new channels');
    await expect(page.getByRole('dialog')).toContainText('1 channel you already follow is left out');
  });

  test('several YouTube @handles pasted on one line become a bulk add', async ({ page }) => {
    await openBuilder(page);
    await page.getByRole('textbox', { name: /Paste a link/ }).fill('@veritasium @fireship https://www.youtube.com/@mkbhd');
    await expect(page.locator('.addcard')).toContainText('Found 3 links');
    await expect(page.locator('.bulklist')).toContainText('fireship');
  });
});
