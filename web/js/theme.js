// Theme toggle shared by the reader, builder and news pages. The choice lives in prefs.theme
// ('system' | 'light' | 'dark') inside the synced state, so all three pages and every device agree.
// boot.js applies it before first paint; this module keeps it in sync and drives the toggle buttons.

import { STATE_KEY, normalizeState, setPrefs } from './lib/state.js';

/** Browser-chrome colours: the rail in each theme (keep in step with tokens.css and boot.js). */
export const THEME_COLOR = { light: '#e9ebee', dark: '#07080a' };

const LABEL = { system: 'System', light: 'Light', dark: 'Dark' };
const ICON = {
  system: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  dark: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
};

const media = () => window.matchMedia?.('(prefers-color-scheme: dark)');
const systemIsDark = () => !!media()?.matches;

/** Set data-theme and the theme-color metas for a theme preference. */
export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme; else delete root.dataset.theme;
  const dark = theme === 'dark' || (theme !== 'light' && systemIsDark());
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = dark ? THEME_COLOR.dark : THEME_COLOR.light;
}

/** One tap always changes what you see: from System it flips to the opposite of the OS look,
    then to the other explicit theme, then back to System. */
export function nextTheme(theme, sysDark = systemIsDark()) {
  const same = sysDark ? 'dark' : 'light';
  const opposite = sysDark ? 'light' : 'dark';
  if (theme === opposite) return same;
  if (theme === same) return 'system';
  return opposite;
}

/** Storage-backed prefs for pages without the reader's store (builder, news). */
export const storagePrefs = {
  get() {
    try { return normalizeState(localStorage.getItem(STATE_KEY)).prefs.theme; } catch { return 'system'; }
  },
  set(theme) {
    try {
      const s = normalizeState(localStorage.getItem(STATE_KEY));
      localStorage.setItem(STATE_KEY, JSON.stringify(setPrefs(s, { theme })));
    } catch { /* private mode: the choice still applies to this page */ }
  },
};

/**
 * Wire every [data-theme-toggle] button. `prefs` supplies get()/set(); `onChange` runs after a change.
 * Buttons keep their own markup; this fills an optional .theme-btn__icon <svg> and .theme-btn__label.
 */
export function mountThemeToggle({ prefs = storagePrefs, onChange } = {}) {
  const buttons = [...document.querySelectorAll('[data-theme-toggle]')];
  const render = () => {
    const cur = prefs.get();
    const next = nextTheme(cur);
    for (const b of buttons) {
      const text = `Theme: ${LABEL[cur]}`;
      b.setAttribute('aria-label', `${text}. Switch to ${LABEL[next].toLowerCase()}`);
      b.dataset.themeState = cur;
      if (b.hasAttribute('data-tip')) b.dataset.tip = text;
      else b.title = `${text} (switch to ${LABEL[next].toLowerCase()})`;
      const label = b.querySelector('.theme-btn__label');
      if (label) label.textContent = text;
      const svg = b.querySelector('.theme-btn__icon');
      if (svg) svg.innerHTML = ICON[cur];
    }
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const next = nextTheme(prefs.get());
      prefs.set(next);
      applyTheme(next);
      render();
      onChange?.(next);
    });
  }
  // the OS flipping light/dark changes what "System" looks like and where the next tap goes
  media()?.addEventListener?.('change', () => { applyTheme(prefs.get()); render(); });
  // another tab (reader settings, builder, news) changed the theme
  window.addEventListener('storage', (e) => { if (e.key === STATE_KEY) { applyTheme(prefs.get()); render(); } });
  applyTheme(prefs.get());
  render();
  return { render };
}
