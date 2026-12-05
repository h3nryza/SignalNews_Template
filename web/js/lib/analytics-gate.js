// Decides whether the analytics tag may load. Pure: no DOM, no window.
// analytics.js feeds it the page's facts; consent.js and settings.js use it to decide what to show.
// Analytics is opt-in (POPIA / GDPR): nothing loads until the visitor has said yes.

/** Legacy opt-out key. Still read once, to migrate it to a stored "denied" (see lib/consent.js). */
export const ANALYTICS_OFF_KEY = 'signaldesk:analytics:off';
export const ANALYTICS_ID_RE = /^(GTM|G)-[A-Z0-9]{4,}$/;

export function validAnalyticsId(id) {
  return typeof id === 'string' && ANALYTICS_ID_RE.test(id);
}

/** Parse the content of <meta name="signalnews-analytics">. Returns { id, host } or null. */
export function parseAnalyticsMeta(content) {
  if (!content) return null;
  try {
    const j = JSON.parse(content);
    if (!j || typeof j !== 'object' || !validAnalyticsId(j.id) || typeof j.host !== 'string' || !j.host) return null;
    return { id: j.id, host: j.host.toLowerCase() };
  } catch { return null; }
}

function hostMatches(hostname, host) {
  return !!host && !!hostname && String(hostname).toLowerCase() === String(host).toLowerCase();
}

/** The visitor's stored choice, folding the old `optedOut` flag in as "denied". Returns 'granted' | 'denied' | undefined. */
function choice({ consent, optedOut } = {}) {
  if (optedOut) return 'denied';
  return consent === 'granted' || consent === 'denied' ? consent : undefined;
}

/**
 * True only when every condition holds: valid id, matching host, no Global Privacy Control
 * and the visitor has granted consent. No stored choice means no.
 */
export function shouldLoad({ hostname, host, optedOut, gpc, id, consent } = {}) {
  if (!validAnalyticsId(id)) return false;
  if (!hostMatches(hostname, host)) return false;
  if (gpc === true) return false;
  return choice({ consent, optedOut }) === 'granted';
}

/** True when the page should ask: analytics could load here, GPC is not set and no choice is stored. */
export function shouldAsk({ hostname, host, optedOut, gpc, id, consent } = {}) {
  if (!validAnalyticsId(id)) return false;
  if (!hostMatches(hostname, host)) return false;
  if (gpc === true) return false;
  return choice({ consent, optedOut }) === undefined;
}

/**
 * Why the tag is (not) active, for the Settings switch:
 * 'unconfigured' | 'other-host' | 'gpc' | 'on' (allowed) | 'off' (not allowed) | 'ask' (no choice yet).
 */
export function analyticsState({ hostname, host, optedOut, gpc, id, consent } = {}) {
  if (!validAnalyticsId(id) || !host) return 'unconfigured';
  if (!hostMatches(hostname, host)) return 'other-host';
  if (gpc === true) return 'gpc';
  const c = choice({ consent, optedOut });
  return c === 'granted' ? 'on' : c === 'denied' ? 'off' : 'ask';
}
