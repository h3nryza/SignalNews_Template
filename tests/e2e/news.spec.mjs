import { test, expect } from './fixtures.mjs';

// Names of the people and agents who write docs/log.md: none of them may reach the public page.
const AUTHORS = ['Yoda', 'Han Solo', 'Obi-Wan', 'Kenobi', 'Leia', 'Organa', 'Padmé', 'Padme', 'Amidala', 'R2-D2', 'K-2SO', 'Ahsoka', 'C-3PO'];
const INTERNAL = /\bAgent:|\bsession\b|\bsaid\b|\bcrew\b|translated from binary|DAGOBAH|TATOOINE|ALDERAAN|SCARIF|MOS EISLEY|SHILI|\bon the wire\b|Dispatch/i;

async function pageText(page) {
  return page.evaluate(() => `${document.title}\n${document.body.innerText}`);
}

test.describe('What’s new', () => {
  test('shows release notes with categories and no authorship', async ({ page }) => {
    await page.goto('./news.html');
    await expect(page.getByRole('heading', { level: 1, name: 'What’s new' })).toBeVisible();
    await expect(page).toHaveTitle(/What’s new/);
    const nav = page.getByRole('navigation', { name: 'SignalNews' });
    for (const label of ['Reader', 'Builder', 'News']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'News', exact: true })).toHaveAttribute('aria-current', 'page');

    const notes = page.locator('article.note');
    await expect(notes.first()).toBeVisible();
    expect(await notes.count()).toBeGreaterThan(3);
    await expect(page.locator('.day__date').first()).toHaveText(/\d{1,2} [A-Z][a-z]+ 20\d\d/);

    // category chips, no agent filter
    const chips = page.getByRole('group', { name: 'Filter updates by category' });
    await expect(chips.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true');
    for (const label of ['Release', 'Reader', 'Builder', 'Sources']) await expect(chips.getByRole('button', { name: new RegExp(`^${label}`) })).toBeAttached();
    await expect(page.getByRole('group', { name: /agent/i })).toHaveCount(0);

    // details expand open (open them all so the authorship check covers every word)
    const first = notes.first();
    await first.locator('summary').click();
    await expect(first.locator('.note__detail')).toBeVisible();
    await expect(first.locator('summary')).toHaveText(/Less detail/);
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));

    const text = await pageText(page);
    for (const name of AUTHORS) expect(text, `page mentions ${name}`).not.toContain(name);
    expect(text).not.toMatch(INTERNAL);
    expect(page.problems).toEqual([]);
  });

  test('filters by category and deep-links to one update', async ({ page }) => {
    await page.goto('./news.html');
    const chips = page.getByRole('group', { name: 'Filter updates by category' });
    const reader = chips.getByRole('button', { name: /^Reader/ });
    await reader.click();
    await expect(page).toHaveURL(/#updates\/reader$/);
    await expect(reader).toHaveAttribute('aria-pressed', 'true');
    const badges = page.locator('article.note .badge');
    expect(await badges.count()).toBeGreaterThan(0);
    for (const b of await badges.allTextContents()) expect(b).toBe('Reader');

    const id = await page.locator('article.note').first().getAttribute('id');
    await page.goto(`./news.html#${id}`);
    const target = page.locator(`[id="${id}"]`);
    await expect(target).toHaveClass(/is-target/);
    await expect(target).toBeInViewport();
    expect(page.problems).toEqual([]);
  });

  test('weekly digest opens an issue grouped by category', async ({ page }) => {
    await page.goto('./news.html');
    await page.getByRole('navigation', { name: 'What’s new sections' }).getByRole('link', { name: 'Weekly digest' }).click();
    await expect(page).toHaveURL(/#digest$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Weekly digest' })).toBeVisible();
    const row = page.locator('.digest-row').first();
    await expect(row).toContainText(/Week of \d{1,2} [A-Z][a-z]+ 20\d\d/);
    await row.click();
    await expect(page).toHaveURL(/#digest\/20\d\d-W\d\d$/);
    await expect(page.getByRole('heading', { level: 2, name: /^Week of / })).toBeVisible();
    await expect(page.locator('.issue__cat-title').first()).toBeVisible();
    await expect(page.locator('.issue__headline a').first()).toHaveAttribute('href', /^#20\d\d-\d\d-\d\d-/);
    const text = await pageText(page);
    for (const name of AUTHORS) expect(text).not.toContain(name);
    await page.getByRole('link', { name: 'All weekly digests' }).click();
    await expect(page).toHaveURL(/#digest$/);
    expect(page.problems).toEqual([]);
  });

  test('RSS feed is linked and carries no authorship', async ({ page }) => {
    await page.goto('./news.html');
    await expect(page.getByRole('link', { name: 'Subscribe via RSS' })).toHaveAttribute('href', 'news.xml');
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', 'news.xml');
    const res = await page.request.get('./news.xml');
    expect(res.ok()).toBeTruthy();
    const xml = await res.text();
    expect(xml).toMatch(/<rss version="2\.0"/);
    expect(xml).not.toContain('dc:creator');
    for (const name of AUTHORS) expect(xml).not.toContain(name);
    const json = await (await page.request.get('./news.json')).json();
    for (const e of json.entries) expect(Object.keys(e)).not.toEqual(expect.arrayContaining(['agent']));
    expect(JSON.stringify(json)).not.toMatch(/"(agent|session|dateline|next)"/);
  });

  test('has no horizontal overflow on any view', async ({ page }) => {
    for (const hash of ['', '#digest', '#digest/2026-W49']) {
      await page.goto(`./news.html${hash}`);
      await expect(page.locator('.note, .digest-row, .issue').first()).toBeVisible();
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `overflow at ${hash || 'updates'}`).toBe(true);
    }
  });
});
