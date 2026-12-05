// The visitor's analytics consent: one small record in localStorage, plus helpers that are
// pure or take their storage as a parameter so they can be unit-tested.
// Record: { analytics: 'granted' | 'denied', t: <ms>, v: 1 } under CONSENT_KEY.

import { ANALYTICS_OFF_KEY } from './analytics-gate.js';

export const CONSENT_KEY = 'signaldesk:consent:v1';
/** sessionStorage: "decide later" hides the banner for this tab session only. */
export const CONSENT_LATER_KEY = 'signaldesk:consent:later';
export const CONSENT_EVENT = 'signalnews:consent';

/** Parse a stored record. Returns 'granted' | 'denied' | undefined (missing, malformed or unknown version). */
export function parseConsent(raw) {
  if (!raw) return undefined;
  try {
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object' || j.v !== 1) return undefined;
    return j.analytics === 'granted' || j.analytics === 'denied' ? j.analytics : undefined;
  } catch { return undefined; }
}

export function serializeConsent(analytics, now = Date.now()) {
  if (analytics !== 'granted' && analytics !== 'denied') throw new Error(`consent must be granted or denied, got ${analytics}`);
  return JSON.stringify({ analytics, t: now, v: 1 });
}

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };

/**
 * Read the stored choice. The legacy `signaldesk:analytics:off` = '1' key is migrated once
 * to a stored "denied" and removed. `storage` is anything with getItem/setItem/removeItem.
 */
export function readConsent(storage, now = Date.now()) {
  const stored = parseConsent(safe(() => storage.getItem(CONSENT_KEY), null));
  if (stored) return stored;
  if (safe(() => storage.getItem(ANALYTICS_OFF_KEY), null) === '1') {
    safe(() => { storage.setItem(CONSENT_KEY, serializeConsent('denied', now)); storage.removeItem(ANALYTICS_OFF_KEY); });
    return 'denied';
  }
  return undefined;
}

/** Store a choice. Returns false when storage is blocked (the choice then only lasts for this page). */
export function writeConsent(storage, analytics, now = Date.now()) {
  return safe(() => { storage.setItem(CONSENT_KEY, serializeConsent(analytics, now)); storage.removeItem(ANALYTICS_OFF_KEY); return true; }, false);
}

/** Names of the Google Analytics cookies in a document.cookie string: `_ga` and `_ga_<id>`. */
export function gaCookieNames(cookieString) {
  return String(cookieString || '').split(';').map((c) => c.split('=')[0].trim()).filter((n) => n === '_ga' || /^_ga_[A-Za-z0-9]+$/.test(n));
}

/** Every domain a cookie for `hostname` could have been set on: host, and each parent with at least two labels. */
export function cookieDomains(hostname) {
  const parts = String(hostname || '').toLowerCase().split('.').filter(Boolean);
  if (parts.length < 2 || /^\d+(\.\d+){3}$/.test(hostname)) return [];
  const out = [];
  for (let i = 0; i <= parts.length - 2; i++) out.push(parts.slice(i).join('.'));
  return out;
}

/** The `document.cookie` assignments that expire the given cookies on this site's domain and path (best effort). */
export function expiryStrings(names, hostname, pathname = '/') {
  const paths = new Set(['/']);
  const segs = String(pathname || '/').split('/').filter(Boolean);
  // a cookie set on /a/b/ may also be scoped to /a and /a/b
  for (let i = 1; i <= segs.length; i++) paths.add(`/${segs.slice(0, i).join('/')}`);
  const domains = [undefined, ...cookieDomains(hostname).flatMap((d) => [d, `.${d}`])];
  const out = [];
  for (const n of names) for (const p of paths) for (const d of domains) {
    out.push(`${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=${p}${d ? `; domain=${d}` : ''}`);
  }
  return out;
}

/** Best-effort removal of the Google Analytics cookies on this site. Returns how many names it tried. */
export function clearGaCookies(doc = document, loc = location) {
  const names = gaCookieNames(safe(() => doc.cookie, ''));
  for (const s of expiryStrings(names, loc.hostname, loc.pathname)) safe(() => { doc.cookie = s; });
  return names.length;
}
