import { test as base, expect } from '@playwright/test';

// 1x1 transparent PNG: stands in for favicons and remote images so the suite is hermetic.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

export const test = base.extend({
  // every page gets stubbed external images and a console-error collector
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL).origin;
    await page.route((url) => url.origin !== origin, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));
    // analytics hosts: never reach the network, and every attempt is recorded so tests can assert none happen on localhost
    const analytics = [];
    await page.route(/^https:\/\/([^/]*\.)?(googletagmanager|google-analytics|analytics\.google|doubleclick)\.(com|net)\//, (route) => { analytics.push(route.request().url()); return route.abort(); });
    page.analyticsRequests = analytics;
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => !/googletagmanager|google-analytics/.test(r.url()) && problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.problems = problems;
    await use(page);
  },
});

export { expect };

export const isPhone = (testInfo) => testInfo.project.name === 'phone';
export const isDesktop = (testInfo) => testInfo.project.name === 'desktop';

/** Open the reader and wait for the first story rows. */
export async function openReader(page, hash = '') {
  await page.goto(`./${hash}`);
  await expect(page.locator('.row').first()).toBeVisible();
}

/** The reader's settings button that is actually visible at this width. */
export const settingsButton = (page) => page.locator('[data-action="settings"]:visible').first();
