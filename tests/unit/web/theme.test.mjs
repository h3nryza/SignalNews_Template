import test from 'node:test';
import assert from 'node:assert/strict';
import { nextTheme, THEME_COLOR } from '../../../web/js/theme.js';

test('one tap from System always changes the look, then cycles back to System', () => {
  // OS in light mode: System -> Dark -> Light -> System
  assert.equal(nextTheme('system', false), 'dark');
  assert.equal(nextTheme('dark', false), 'light');
  assert.equal(nextTheme('light', false), 'system');
  // OS in dark mode: System -> Light -> Dark -> System
  assert.equal(nextTheme('system', true), 'light');
  assert.equal(nextTheme('light', true), 'dark');
  assert.equal(nextTheme('dark', true), 'system');
  assert.equal(nextTheme('neon', true), 'light');
});

test('theme-color values match the rail colours used by boot.js', async () => {
  const { readFileSync } = await import('node:fs');
  const boot = readFileSync(new URL('../../../web/js/boot.js', import.meta.url), 'utf8');
  assert.ok(boot.includes(`'${THEME_COLOR.dark}'`) && boot.includes(`'${THEME_COLOR.light}'`));
  for (const page of ['index.html', 'builder.html', 'news.html']) {
    const html = readFileSync(new URL(`../../../web/${page}`, import.meta.url), 'utf8');
    assert.match(html, new RegExp(`theme-color" content="${THEME_COLOR.light}" media="\\(prefers-color-scheme: light\\)"`), page);
    assert.match(html, new RegExp(`theme-color" content="${THEME_COLOR.dark}" media="\\(prefers-color-scheme: dark\\)"`), page);
    assert.match(html, /data-theme-toggle/, `${page} offers the theme toggle`);
  }
});
