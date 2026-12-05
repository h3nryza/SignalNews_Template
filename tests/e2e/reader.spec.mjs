import { test, expect, isPhone, isDesktop, openReader, settingsButton } from './fixtures.mjs';
import { briefingTopCount } from '../../web/js/lib/views.js';

/** Folders, tags and saved searches: the Feeds tab on phones, the rail (or its drawer on tablets) elsewhere. */
async function showFeeds(page, testInfo) {
  if (isPhone(testInfo)) return;
  if (await page.evaluate(() => document.documentElement.classList.contains('rail-mini') && !document.documentElement.classList.contains('rail-drawer'))) {
    await page.locator('#rail-toggle').click();
    await expect(page.locator('html')).toHaveClass(/rail-drawer/);
  }
}

/** Every video clip in the published data (fetched the way the app does). */
async function videoCount(page) {
  return page.evaluate(async () => {
    const idx = await (await fetch('data/index.json')).json();
    let n = 0;
    for (const d of idx.days) {
      const { items } = await (await fetch(`data/${d.items || `items/${d.date}.json`}`)).json();
      n += items.filter((it) => it.type === 'video' || it.media?.kind === 'youtube').length;
    }
    return n;
  });
}

test.describe('reader', () => {
  test('loads cleanly and the briefing shows stories', async ({ page }) => {
    await openReader(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Briefing' })).toBeVisible();
    expect(await page.locator('.row').count()).toBeGreaterThan(3);
    await expect(page.locator('#list-body')).not.toHaveAttribute('aria-busy', 'true');
    expect(page.problems).toEqual([]);
  });

  test('has no horizontal overflow', async ({ page }) => {
    await openReader(page);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.iw);
    expect(m.bw).toBeLessThanOrEqual(m.iw);
  });

  test('the bottom tab bar shows on phones only', async ({ page }, testInfo) => {
    await openReader(page);
    const tabbar = page.getByRole('navigation', { name: 'Sections' });
    if (isPhone(testInfo)) {
      await expect(tabbar).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'Briefing' })).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'Feeds' })).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'Listen' })).toBeVisible();
    } else {
      await expect(tabbar).toBeHidden();
    }
  });

  test('time filter changes the list header and the list', async ({ page }) => {
    await openReader(page);
    const sub = page.locator('#view-sub');
    const counts = {};
    for (const [label, header] of [['Yesterday', /Yesterday/], ['7 days', /Last 7 days/], ['30 days', /Last 30 days/], ['Today', /Today/]]) {
      const chip = page.getByRole('radio', { name: label, exact: true });
      await chip.click();
      await expect(chip).toHaveAttribute('aria-checked', 'true');
      await expect(sub).toContainText(header);
      counts[label] = await page.locator('.row').count();
    }
    expect(counts['7 days']).toBeGreaterThanOrEqual(counts.Yesterday);
    expect(counts['30 days']).toBeGreaterThanOrEqual(counts['7 days']);
    expect(counts['30 days']).toBeGreaterThan(counts.Today);
  });

  test('query tag:ai filters the list', async ({ page }, testInfo) => {
    const count = async () => Number((await page.locator('#view-sub').innerText()).match(/(\d+) stor/)?.[1] ?? 0);
    let before = 0;
    if (isPhone(testInfo)) {
      await page.goto('./#/search'); // phones keep the search box on its own tab
      await expect(page.locator('#q')).toBeVisible();
    } else {
      await openReader(page, '#/view/all');
      await page.getByRole('radio', { name: '30 days', exact: true }).click();
      await expect(page.locator('#view-sub')).toContainText(/Last 30 days/);
      before = await count();
    }
    const q = page.getByRole('searchbox', { name: /search and filter/i });
    await q.fill('tag:ai');
    await q.press('Enter');
    if (before) await expect.poll(count).toBeLessThan(before);
    else await expect(page.locator('#view-sub')).toContainText(/stories/);
    await expect(page.locator('.row').first()).toBeVisible();
    expect(await count()).toBeGreaterThan(0);
    await page.locator('.row__link').first().click();
    await expect(page.locator('.story__tags a', { hasText: /^ai$/ })).toBeVisible();
  });

  test('opening a story shows the trust panel with credibility and reasons', async ({ page }) => {
    await openReader(page);
    await page.locator('.row__link').first().click();
    const trust = page.locator('details.trust');
    await expect(trust).toBeVisible();
    if (!(await trust.evaluate((d) => d.open))) await trust.locator('summary').click();
    await expect(trust.getByText('Credibility', { exact: true })).toBeVisible();
    await expect(trust.getByRole('img', { name: /Credibility: \d+ out of 100/ })).toBeVisible();
    await expect(trust.getByRole('heading', { name: 'Why' })).toBeVisible();
    expect(await trust.locator('.trust__reasons li').count()).toBeGreaterThan(0);
    await expect(trust.getByText(/heuristics, not a verdict/)).toBeVisible();
    expect(page.problems).toEqual([]);
  });

  test('the coverage strip expands to the outlets that ran the story', async ({ page }) => {
    await openReader(page);
    const cov = page.locator('button.coverage').first();
    await expect(cov).toHaveAttribute('aria-expanded', 'false');
    await cov.click();
    await expect(cov).toHaveAttribute('aria-expanded', 'true');
    const panel = page.locator(`#${await cov.getAttribute('aria-controls')}`);
    await expect(panel).toBeVisible();
    expect(await panel.locator('a, li').count()).toBeGreaterThan(1);
  });

  test('a starred story survives a reload', async ({ page }) => {
    await openReader(page);
    await page.locator('.row__link').first().click();
    const star = page.locator('#reader-view [data-action="toggle-star"]').first();
    const title = (await page.locator('#story-title').innerText()).trim();
    const was = await star.getAttribute('aria-pressed');
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', was === 'true' ? '' : 'true');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('signaldesk:state:v1')).starred);
    expect(Object.keys(stored).length).toBeGreaterThan(0);
    await page.reload();
    await expect(page.locator('.row').first()).toBeVisible();
    const id = await page.evaluate(() => location.hash.split('/').pop());
    // flag maps store ts > 0 for "on" and -ts for a timed tombstone
    const starredNow = await page.evaluate((i) => (JSON.parse(localStorage.getItem('signaldesk:state:v1')).starred[i] || 0) > 0, id);
    expect(starredNow).toBe(was !== 'true');
    if (was !== 'true') {
      await page.goto('./#/view/starred');
      await expect(page.locator('.row__link', { hasText: title }).first()).toBeVisible();
    }
  });

  test('share sheet lists the networks and copy link works', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openReader(page);
    await page.locator('.row__link').first().click();
    const url = await page.locator('a[data-action-link="original"]').getAttribute('href');
    await page.locator('#reader-view [data-action="share"]:visible').first().click();
    const dlg = page.getByRole('dialog', { name: 'Share story' });
    await expect(dlg).toBeVisible();
    for (const n of ['X', 'Facebook', 'LinkedIn', 'Medium']) await expect(dlg.getByRole('button', { name: new RegExp(`^${n}`) })).toBeVisible();
    await dlg.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.locator('#toasts')).toContainText(/copied/i);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  });

  test('analytics tag is not requested, and no meta is built without a gtm_id', async ({ page }) => {
    await openReader(page);
    await page.waitForTimeout(500);
    await expect(page.locator('meta[name="signalnews-analytics"]')).toHaveCount(0);
    expect(await page.evaluate(() => typeof window.gtag)).toBe('undefined');
    expect(page.analyticsRequests).toEqual([]);
  });

  test('share sheet groups Share, Save to and Copy; copy as Markdown works', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openReader(page);
    await page.locator('.row__link').first().click();
    await page.locator('#reader-view [data-action="share"]:visible').first().click();
    const dlg = page.getByRole('dialog', { name: 'Share story' });
    for (const g of ['Share', 'Save to', 'Copy']) await expect(dlg.getByRole('heading', { name: g, exact: true })).toBeVisible();
    await expect(dlg.getByRole('button', { name: /^Notion/ })).toHaveCount(0);
    await expect(dlg.getByRole('button', { name: /^Obsidian/ })).toBeVisible();
    await dlg.getByRole('button', { name: /^Copy as Markdown/ }).click();
    await expect(page.locator('#toasts')).toContainText(/Markdown copied/);
    const md = await page.evaluate(() => navigator.clipboard.readText());
    expect(md).toMatch(/^# .+\n\n\[.+\]\(https?:\/\//);
  });

  test('copy link is available from the reader actions', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openReader(page);
    await page.locator('.row__link').first().click();
    const url = await page.locator('a[data-action-link="original"]').getAttribute('href');
    await page.locator('#reader-view [data-action="copy-link"]:visible').first().click();
    await expect(page.locator('#toasts')).toContainText(/Link copied/);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  });

  test('settings holds the Obsidian vault', async ({ page }) => {
    await openReader(page);
    await settingsButton(page).click();
    const s = page.getByRole('dialog', { name: 'Settings' });
    await s.locator('#obs-vault').fill('Reading');
    await s.locator('[data-form="obsidian"] button[type="submit"]').click();
    expect(await page.evaluate(() => localStorage.getItem('signaldesk:obsidian:vault'))).toBe('Reading');
    await expect(s.getByRole('switch', { name: /Usage statistics/ })).toBeDisabled();
  });

  test('settings opens', async ({ page }) => {
    await openReader(page);
    await settingsButton(page).click();
    const dlg = page.getByRole('dialog', { name: 'Settings' });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await expect(dlg.getByText(/syncs automatically through/)).toBeVisible(); // container detected
    await dlg.getByRole('button', { name: 'Close' }).click();
    await expect(dlg).toBeHidden();
  });

  test('the feeds page lists folders and tags with counts', async ({ page }, testInfo) => {
    await page.goto(isPhone(testInfo) ? './#/feeds' : './');
    await showFeeds(page, testInfo);
    const rail = page.getByRole('navigation', { name: 'Feeds and views' });
    await expect(rail.getByRole('heading', { name: 'Folders' })).toBeVisible();
    await expect(rail.locator('.tree__row .nav__link').first()).toBeVisible();
    await expect(rail.getByRole('heading', { name: 'Tags' })).toBeVisible();
    expect(page.problems).toEqual([]);
  });

  test('a folder badge matches the story count in that folder view', async ({ page }, testInfo) => {
    // regression: the rail counted raw items while the list counted stories (clusters collapsed)
    await page.goto(isPhone(testInfo) ? './#/feeds' : './');
    // Sync pulls state left by earlier projects (one shared server); let it land and
    // the debounced rail re-render finish before reading any badge.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    await showFeeds(page, testInfo);
    const rail = page.getByRole('navigation', { name: 'Feeds and views' });
    const links = rail.locator('.tree--root > .tree__item > .tree__row .nav__link');
    await expect(links.first()).toBeVisible();
    const n = await links.count();
    let checked = 0;
    for (let i = 0; i < n; i++) {
      if (isPhone(testInfo)) { await page.goto('./#/feeds'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); }
      await showFeeds(page, testInfo);
      const link = rail.locator('.tree--root > .tree__item > .tree__row .nav__link').nth(i);
      const badge = Number((await link.locator('.nav__count').innerText().catch(() => '0')).match(/\d+/)?.[0] ?? 0);
      if (!badge) continue;
      const name = (await link.locator('.nav__label').innerText()).trim();
      await link.click();
      await expect(page.locator('#view-title')).toHaveText(name);
      await expect(page.locator('#view-sub')).toContainText(/stor/);
      const unread = Number((await page.locator('#view-sub').innerText()).match(/(\d+) unread/)?.[1] ?? 0);
      expect(unread, `folder ${i}`).toBe(badge);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
  test('with no story open the list fills the screen; a story splits it; closing gives the width back', async ({ page }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'desktop layout');
    await page.setViewportSize({ width: 2560, height: 1300 });
    await openReader(page);
    const width = (sel) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().width);
    const railW = await width('#rail');
    expect(await width('#list')).toBeGreaterThanOrEqual(2560 - railW - 1);
    await expect(page.locator('#reader')).toBeHidden();
    await expect(page.getByText('Pick a story to read')).toHaveCount(0);
    // Top stories become a multi-column grid with the lead story spanning two columns
    const cols = await page.locator('.rows--top').evaluate((ol) => getComputedStyle(ol).gridTemplateColumns.split(' ').length);
    expect(cols).toBeGreaterThanOrEqual(4);
    await expect(page.locator('.rows--top > .row')).toHaveCount(briefingTopCount(cols)); // whole rows, no ragged edge

    await page.locator('.row__link').first().click();
    await expect(page.locator('#reader')).toBeVisible();
    const listW = await width('#list');
    expect(listW).toBeGreaterThanOrEqual(360);
    expect(listW).toBeLessThanOrEqual(521);
    expect(await width('#reader')).toBeGreaterThan(1500);

    await page.keyboard.press('Escape');
    await expect(page.locator('#reader')).toBeHidden();
    expect(await width('#list')).toBeGreaterThanOrEqual(2560 - railW - 1);
    expect(await page.evaluate(() => !!document.activeElement?.closest('#list'))).toBe(true);
    expect(page.problems).toEqual([]);
  });

  test('full-screen reading hides the rail and list, f and Esc leave it', async ({ page }, testInfo) => {
    test.skip(isPhone(testInfo), 'the phone reader is already full screen');
    await openReader(page);
    await page.locator('.row__link').first().click();
    const btn = page.getByRole('button', { name: 'Full-screen reading' });
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    await expect(page.locator('#app')).toHaveAttribute('data-focus', 'on');
    await expect(page.locator('#rail')).toBeHidden();
    await expect(page.locator('#list')).toBeHidden();
    const vw = page.viewportSize().width;
    expect(await page.locator('#reader').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(vw);
    await page.keyboard.press('Escape'); // leaves full-screen reading, keeps the story
    await expect(page.locator('#app')).toHaveAttribute('data-focus', 'off');
    await expect(page.locator('#reader')).toBeVisible();
    await expect(page.locator('#rail')).toBeVisible();
    await page.locator('body').press('f');
    await expect(page.locator('#app')).toHaveAttribute('data-focus', 'on');
    await page.keyboard.press('f');
    await expect(page.locator('#app')).toHaveAttribute('data-focus', 'off');
  });

  test('Videos shows every clip from the followed channels as a thumbnail grid', async ({ page }, testInfo) => {
    await openReader(page, '#/view/videos');
    await expect(page.locator('#view-title')).toHaveText('Videos');
    await page.getByRole('radio', { name: 'All', exact: true }).click();
    await expect(page.locator('#view-sub')).toContainText(/All/);
    const total = await videoCount(page);
    expect(total).toBeGreaterThan(0);
    const tiles = page.locator('.row--video');
    await expect(tiles).toHaveCount(total);
    expect(await page.locator('.row:not(.row--video)').count()).toBe(0);
    // newest first, with a 16:9 thumbnail and the channel name
    const times = await page.locator('.row--video time').evaluateAll((els) => els.map((e) => Date.parse(e.getAttribute('datetime'))));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const box = await tiles.first().locator('.row__thumb--video').boundingBox();
    expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.05);
    await expect(tiles.first().locator('.row__source')).not.toBeEmpty();
    // opening a clip plays it inline (privacy-friendly player) and marks it watched
    const id = await tiles.first().getAttribute('data-id');
    await tiles.first().locator('.row__link').click();
    await expect(page.locator('#reader-view iframe.embed--video')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\//);
    await expect(page.locator(`.row--video[data-id="${id}"]`)).not.toHaveClass(/is-unread/);
    // no transcript warnings anywhere in the reader
    await expect(page.locator('#reader-view')).not.toContainText(/transcript (is )?unavailable|no transcript/i);
    if (isPhone(testInfo)) return;
    await expect(page.getByRole('navigation', { name: 'Feeds and views' }).getByRole('link', { name: /^Videos/ })).toHaveAttribute('aria-current', 'page');
  });

  test('Builder and News are one click away and on g u / g n', async ({ page }, testInfo) => {
    if (isPhone(testInfo)) {
      await page.goto('./#/feeds');
      const quick = page.getByRole('list', { name: 'Shortcuts' });
      await expect(quick.getByRole('link', { name: /Builder/ })).toBeVisible();
      await expect(quick.getByRole('link', { name: /News/ })).toBeVisible();
      await quick.getByRole('link', { name: /Builder/ }).click();
      await expect(page).toHaveURL(/builder\.html/);
      return;
    }
    await openReader(page);
    const rail = page.getByRole('navigation', { name: 'Feeds and views' });
    // visible in the full rail and in the icon rail (named by their hidden labels, with a tooltip)
    await expect(rail.getByRole('link', { name: 'Builder', exact: true })).toBeVisible();
    await expect(rail.getByRole('link', { name: 'News', exact: true })).toBeVisible();
    if (await page.evaluate(() => document.documentElement.classList.contains('rail-mini'))) {
      await rail.getByRole('link', { name: 'Builder', exact: true }).hover();
      await expect(page.locator('#tip')).toHaveText(/Builder/);
    }
    await rail.getByRole('link', { name: 'News', exact: true }).click();
    await expect(page).toHaveURL(/news\.html/);
    await openReader(page);
    await page.locator('body').press('g');
    await page.locator('body').press('u');
    await expect(page).toHaveURL(/builder\.html/);
    await openReader(page);
    await page.locator('body').press('g');
    await page.locator('body').press('n');
    await expect(page).toHaveURL(/news\.html/);
    await openReader(page);
    await page.locator('body').press('?');
    const keys = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(keys.getByText('Open the Builder')).toBeVisible();
    await expect(keys.getByText('Open News')).toBeVisible();
  });

  test('the sidebar collapses to icons and the choice is remembered', async ({ page }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'desktop toggle');
    await openReader(page);
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/rail-mini/);
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(html).toHaveClass(/rail-mini/);
    expect(await page.locator('#rail').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(80);
    await page.reload();
    await expect(page.locator('.row').first()).toBeVisible();
    await expect(html).toHaveClass(/rail-mini/);
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(html).not.toHaveClass(/rail-mini/);
  });

  test('a live resize from 2560px to 320px never overflows or leaves the wrong mode behind', async ({ page }, testInfo) => {
    test.skip(!isDesktop(testInfo), 'one sweep is enough');
    await page.setViewportSize({ width: 2560, height: 1100 });
    await openReader(page);
    for (const open of [false, true]) {
      if (open) { await page.setViewportSize({ width: 2560, height: 1100 }); await page.locator('.row__link').first().click(); await expect(page.locator('#reader')).toBeVisible(); }
      for (let w = 2560; w >= 320; w -= 160) {
        await page.setViewportSize({ width: w, height: w < 700 ? 844 : 1000 });
        await page.waitForTimeout(120);
        const m = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth, mini: document.documentElement.classList.contains('rail-mini'),
          ro: document.documentElement.classList.contains('reader-open'), rail: getComputedStyle(document.getElementById('rail')).display,
          list: document.getElementById('list').getBoundingClientRect().width, railW: document.getElementById('rail').getBoundingClientRect().width,
        }));
        expect(m.sw, `${w}px overflows`).toBeLessThanOrEqual(w);
        expect(m.mini, `${w}px icon rail`).toBe(w >= 700 && w < 1280);
        expect(m.ro, `${w}px reader overlay`).toBe(open && w < 1000);
        if (w < 700) expect(m.rail).toBe('none');
        else if (!open) expect(m.list).toBeGreaterThanOrEqual(w - m.railW - 1);
        if (open) await expect(page.locator('#reader')).toBeVisible();
      }
    }
    expect(page.problems).toEqual([]);
  });
});
