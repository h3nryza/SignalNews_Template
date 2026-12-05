// Will a source work on the collector? Pure, no DOM, no network.
//
// assessSource(source, { observed }) -> { level, title, message, suggestion? }
//   level: 'ok' | 'warn' | 'blocked' | 'unsupported'
//   observed: the site's last data/index.json (or just its `sources` array). Sources
//   there with status "error" are evidence about their domain.
// assessCollected(entry) -> the same shape, for one index.json source row (list status).
// Every curated rule below cites behaviour seen in the real collection (docs/problems.md).

export const LEVEL_ORDER = { ok: 0, warn: 1, blocked: 2, unsupported: 3 };

const norm = (h) => String(h || '').toLowerCase().replace(/^(www\.|m\.|mobile\.)/, '');

export function hostOf(u) {
  try { return norm(new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `https://${u}`).hostname); } catch { return ''; }
}

const sameSite = (a, b) => Boolean(a && b) && (a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`));

/** Hostnames a source will talk to (best effort, from its own fields). */
export function domainsOf(src) {
  const out = new Set();
  if (src?.url) { const h = hostOf(src.url); if (h) out.add(h); }
  if (src?.channel && /^https?:|youtube\./i.test(src.channel)) out.add('youtube.com');
  if (src?.type === 'youtube') out.add('youtube.com');
  if (src?.type === 'reddit') out.add('reddit.com');
  if (src?.type === 'mastodon' && src.handle) { const m = String(src.handle).match(/@[^@]+@(.+)$/); if (m) out.add(norm(m[1])); }
  return [...out];
}

/** One-click alternative: follow a site through Google News. */
export function googleNewsFor(domain, name) {
  const d = norm(domain);
  return { label: 'Follow through Google News instead', source: { type: 'google-news', query: `site:${d}`, name: `${name || d} (via Google News)` } };
}

const SOCIAL_MSG = 'has no public feed; only logged-in pages. SignalNews cannot read it. Follow the person\'s own website or newsletter, their YouTube channel, or their Bluesky or Mastodon account instead.';

const SITE_RULES = [
  { domains: ['news24.com'], level: 'blocked', name: 'News24',
    title: 'Likely blocked on GitHub', message: 'News24 answers automated readers with a Cloudflare challenge (HTTP 403), so the daily collection on GitHub gets nothing.', google: true },
  { domains: ['businesstech.co.za'], level: 'blocked', name: 'BusinessTech',
    title: 'Likely blocked on GitHub', message: 'BusinessTech returns HTTP 403 to GitHub\'s servers. The direct feed usually works when SignalNews runs at home.', google: true },
  { domains: ['sabcnews.com'], level: 'blocked', name: 'SABC News',
    title: 'Likely blocked on GitHub', message: 'SABC News sends an incomplete TLS certificate chain, which strict readers like the collector reject.', google: true },
  { domains: ['x.com', 'twitter.com', 'facebook.com', 'fb.com', 'instagram.com', 'linkedin.com', 'tiktok.com'], level: 'unsupported', title: 'Not supported', social: true },
  { domains: ['wsj.com', 'ft.com', 'bloomberg.com'], level: 'warn',
    title: 'Works with limits', message: 'This outlet is paywalled, so its feed carries headlines and summaries only, not the full article.' },
];

const RATE = /\b429\b|rate.?limit|too many requests/i;
const TLS = /certificate|\bTLS\b|\bSSL\b|CERT_|UNABLE_TO_(GET|VERIFY)|self.signed/i;
const FORBIDDEN = /\b40[13]\b|bot protection|blocked|forbidden|cloudflare|just a moment/i;

/** Classify one collection error message, or null when it is not about reaching the site. */
export function classifyError(message) {
  const m = String(message || '');
  if (TLS.test(m)) return { level: 'blocked', kind: 'tls', title: 'Likely blocked on GitHub', message: 'The site\'s certificate could not be verified (certificate problem), so the collector refused to connect.' };
  if (RATE.test(m)) return { level: 'warn', kind: 'rate', title: 'Rate limited', message: 'The site rate-limited the collector (HTTP 429). It may work on another run or when self-hosted.' };
  if (FORBIDDEN.test(m)) return { level: 'blocked', kind: 'forbidden', title: 'Likely blocked on GitHub', message: 'The site refused the collector (HTTP 403, usually its bot protection).' };
  return null;
}

const pick = (a, b) => (!b || (a && LEVEL_ORDER[a.level] >= LEVEL_ORDER[b.level]) ? a : b);

function curated(src) {
  const domains = domainsOf(src);
  const type = src?.type;
  if (type === 'spotify') {
    return { level: 'warn', title: 'Needs Spotify keys', message: 'Spotify has no public feeds. Add free Spotify API keys as repository secrets or the show is skipped (see docs/problems.md). Most podcasts also have a normal feed: use Podcast with a search term.' };
  }
  if (type === 'reddit' || domains.some((d) => sameSite(d, 'reddit.com'))) {
    return { level: 'warn', title: 'Often blocked on GitHub', message: 'Reddit rate-limits or refuses shared server addresses (HTTP 429 or 403), so it often fails on GitHub but usually works when self-hosted. Lobsters or Hacker News are steadier.' };
  }
  let best = null;
  for (const r of SITE_RULES) {
    const hit = domains.find((d) => r.domains.some((x) => sameSite(d, x)));
    if (!hit) continue;
    const out = { level: r.level, title: r.title, message: r.social ? `${hit} ${SOCIAL_MSG}` : r.message };
    if (r.google) out.suggestion = googleNewsFor(r.domains[0], r.name);
    best = pick(best, out);
  }
  return best;
}

const sourcesOf = (observed) => (Array.isArray(observed) ? observed : Array.isArray(observed?.sources) ? observed.sources : []);

function evidenceFor(src, observed) {
  const domains = domainsOf(src);
  if (!domains.length) return null;
  let best = null;
  for (const o of sourcesOf(observed)) {
    if (o?.status !== 'error') continue;
    const od = hostOf(o.siteUrl || o.url);
    if (!domains.some((d) => sameSite(d, od))) continue;
    const c = classifyError(o.error);
    if (!c) continue;
    const hit = { level: c.level, title: c.title, message: `${c.message} Seen on "${o.name || od}" in the last collection: ${String(o.error).slice(0, 120)}` };
    best = pick(best, hit);
  }
  return best;
}

export function assessSource(source, { observed } = {}) {
  const src = source || {};
  const c = curated(src);
  const e = evidenceFor(src, observed);
  const best = pick(c, e) || null;
  if (!best) return { level: 'ok', title: 'Looks good', message: '' };
  const out = { ...best };
  if (!out.suggestion && (out.level === 'blocked')) {
    const d = domainsOf(src).find((x) => !sameSite(x, 'youtube.com') && !sameSite(x, 'reddit.com'));
    if (d && src.type !== 'google-news') out.suggestion = googleNewsFor(d, src.name || d);
  }
  return out;
}

/** The last collection's result for one source row from data/index.json. */
export function assessCollected(entry) {
  if (!entry) return null;
  if (entry.status === 'ok') {
    return { level: 'ok', title: 'Collected', message: `${entry.itemCount ?? 0} ${entry.itemCount === 1 ? 'item' : 'items'}`, when: entry.lastFetched || null, items: entry.itemCount ?? 0 };
  }
  if (entry.status === 'skipped') {
    return { level: 'warn', title: 'Skipped', message: String(entry.error || 'Skipped in the last collection.'), when: entry.lastFetched || null };
  }
  const c = classifyError(entry.error);
  const out = { level: c?.level || 'warn', title: c ? c.title : 'Failed in the last collection', message: c ? c.message : String(entry.error || 'Unknown error'), detail: String(entry.error || ''), when: entry.lastFetched || null, failed: true };
  if (c?.level === 'blocked') {
    const d = hostOf(entry.siteUrl || entry.url);
    if (d && entry.type !== 'google-news' && !sameSite(d, 'youtube.com')) out.suggestion = googleNewsFor(d, entry.name);
  }
  return out;
}

export function summariseCollection(index) {
  const list = sourcesOf(index);
  const failed = list.filter((s) => s.status === 'error');
  return { total: list.length, failed: failed.length, skipped: list.filter((s) => s.status === 'skipped').length, generatedAt: index?.generatedAt || null };
}
