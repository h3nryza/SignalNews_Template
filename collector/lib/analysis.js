// Story analysis engine: cross-source clustering, importance and credibility scoring.
//
// Pure functions, no I/O, safe in Node and in the browser. Everything is a heuristic;
// every score comes with short human reasons and the UI must say so.
//
// Contract: docs/architecture.md sections 4, 5 and 10.

import {
  reputation, platforms, typeDefaults, satire as SATIRE, lowCredibility as LOW,
  UNKNOWN_SCORE, TRUSTED_SCORE, UNTRUSTED_SCORE, SATIRE_SCORE, LOW_SCORE,
  headlineLexicon, capsAllowlist, extraordinaryClaims, opinionTitle, opinionPath, breakingTitle,
} from './credibility-data.js';

const HOUR = 3600e3;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// Domains

const MULTI_SUFFIX = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'co.za', 'org.za',
  'gov.za', 'ac.za', 'net.za', 'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'co.nz',
  'org.nz', 'govt.nz', 'co.jp', 'or.jp', 'ne.jp', 'co.in', 'org.in', 'net.in', 'com.br',
  'org.br', 'com.mx', 'com.ar', 'com.co', 'co.ke', 'co.zw', 'co.tz', 'co.ug', 'co.il',
  'com.sg', 'com.hk', 'com.tw', 'com.cn', 'com.tr', 'com.ng', 'com.eg', 'com.pk', 'com.ph',
  'com.my', 'co.id', 'co.kr', 'or.kr', 'com.ua', 'com.pl',
]);
/** Hosts whose subdomain is the outlet (blogs on shared platforms). */
const PLATFORM_SUFFIX = ['substack.com', 'medium.com', 'github.io', 'blogspot.com',
  'wordpress.com', 'tumblr.com', 'bsky.social', 'netlify.app', 'pages.dev', 'vercel.app'];
/** Hosts kept as-is because the bare registrable domain would be wrong. */
const KEEP_HOST = new Set(['news.google.com', 'news.ycombinator.com']);
const ALIASES = {
  'bbci.co.uk': 'bbc.co.uk', 'nyti.ms': 'nytimes.com', 'wapo.st': 'washingtonpost.com',
  'reut.rs': 'reuters.com', 'apne.ws': 'apnews.com', 'ap.org': 'apnews.com',
  'youtu.be': 'youtube.com', 'redd.it': 'reddit.com',
};
const HOST_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const PREFIX_RE = /^(?:www\d?|m|amp|mobile|amp-?cdn)\./;

/** Registrable-ish hostname without www/m/amp. Returns null on junk. */
export function domainOf(urlString) {
  if (typeof urlString !== 'string') return null;
  const s = urlString.trim();
  if (!s || s.length > 2048 || /\s/.test(s)) return null;
  let host = null;
  try {
    host = new URL(s).hostname;
  } catch {
    try { host = new URL('https://' + s).hostname; } catch { return null; }
  }
  host = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!HOST_RE.test(host)) return null;
  if (/^\d+(?:\.\d+){3}$/.test(host)) return host;
  while (PREFIX_RE.test(host) && host.split('.').length > 2) host = host.replace(PREFIX_RE, '');
  if (KEEP_HOST.has(host)) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return ALIASES[host] || host;
  for (const p of PLATFORM_SUFFIX) {
    if (host.endsWith('.' + p)) {
      const keep = p.split('.').length + 1;
      return labels.slice(-keep).join('.');
    }
  }
  const two = labels.slice(-2).join('.');
  const reg = MULTI_SUFFIX.has(two) ? labels.slice(-3).join('.') : two;
  return ALIASES[reg] || reg;
}

function normDomain(s) {
  if (typeof s !== 'string') return null;
  const t = s.trim().toLowerCase();
  if (!t) return null;
  return domainOf(t.includes('://') ? t : 'https://' + t.replace(/^\/+/, ''));
}

function toDomainSet(list) {
  const out = new Set();
  if (!Array.isArray(list)) return out;
  for (const d of list) { const n = normDomain(String(d ?? '')); if (n) out.add(n); }
  return out;
}

function lookup(domain, tableHas) {
  // exact, then parent labels (blog.example.com -> example.com)
  let d = domain;
  while (d) {
    const v = tableHas(d);
    if (v !== undefined) return v;
    const i = d.indexOf('.');
    if (i < 0 || d.indexOf('.', i + 1) < 0) return undefined;
    d = d.slice(i + 1);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Context (config + source lookups, precomputed once per run)

const BUILTIN_SATIRE = new Set(SATIRE);
const BUILTIN_LOW = new Set(LOW);

function makeContext(config, sourcesById) {
  const cred = (config && config.credibility) || {};
  const ctx = {
    trusted: toDomainSet(cred.trusted),
    untrusted: toDomainSet(cred.untrusted),
    satire: toDomainSet(cred.satire),
    domainCache: new Map(),
    outletCache: new Map(),
    getSource(id) {
      if (id == null || !sourcesById) return null;
      if (typeof sourcesById.get === 'function') return sourcesById.get(id) || null;
      return Object.prototype.hasOwnProperty.call(sourcesById, id) ? sourcesById[id] : null;
    },
  };
  ctx.classify = (domain) => classifyDomain(domain, ctx);
  ctx.outletInfo = (item) => outletInfo(item, ctx);
  return ctx;
}

/**
 * Judge a domain. kind: satire | low | trusted | known | platform | unknown.
 * `trusted` is true for configured trusted domains and built-in scores >= 80.
 */
function classifyDomain(domain, ctx) {
  if (!domain) return { score: UNKNOWN_SCORE, kind: 'unknown', trusted: false };
  const hit = ctx.domainCache.get(domain);
  if (hit) return hit;
  const inSet = (set) => lookup(domain, (d) => (set.has(d) ? true : undefined)) === true;
  let r;
  if (inSet(ctx.satire)) r = { score: SATIRE_SCORE, kind: 'satire', trusted: false };
  else if (inSet(ctx.untrusted)) r = { score: UNTRUSTED_SCORE, kind: 'low', trusted: false };
  else if (inSet(ctx.trusted)) {
    const b = lookup(domain, (d) => reputation[d]);
    r = { score: Math.max(TRUSTED_SCORE, b || 0), kind: 'trusted', trusted: true };
  } else if (inSet(BUILTIN_SATIRE)) r = { score: SATIRE_SCORE, kind: 'satire', trusted: false };
  else if (inSet(BUILTIN_LOW)) r = { score: LOW_SCORE, kind: 'low', trusted: false };
  else {
    const rep = lookup(domain, (d) => (Object.prototype.hasOwnProperty.call(reputation, d) ? reputation[d] : undefined));
    if (rep !== undefined) r = { score: rep, kind: rep >= 80 ? 'trusted' : 'known', trusted: rep >= 80 };
    else {
      const pl = lookup(domain, (d) => (Object.prototype.hasOwnProperty.call(platforms, d) ? platforms[d] : undefined));
      r = pl !== undefined ? { score: pl, kind: 'platform', trusted: false }
        : { score: UNKNOWN_SCORE, kind: 'unknown', trusted: false };
    }
  }
  ctx.domainCache.set(domain, r);
  return r;
}

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

function sourceSiteDomain(source) {
  if (!source) return null;
  return domainOf(source.siteUrl) || domainOf(source.url);
}

/**
 * Base credibility 0..100 of a source (index.json sources[].credibility).
 * An explicit `source.credibility` wins.
 */
export function sourceCredibility(source, config) {
  if (source && Number.isFinite(Number(source.credibility)) && source.credibility !== null && source.credibility !== '') {
    return Math.round(clamp(Number(source.credibility), 0, 100));
  }
  return sourceScoreIn(source, makeContext(config, null)).score;
}

function sourceScoreIn(source, ctx) {
  const domain = sourceSiteDomain(source);
  if (source && Number.isFinite(Number(source.credibility)) && source.credibility !== null && source.credibility !== '') {
    const c = ctx.classify(domain);
    return { score: Math.round(clamp(Number(source.credibility), 0, 100)), kind: c.kind === 'unknown' ? 'known' : c.kind, trusted: c.trusted };
  }
  const c = ctx.classify(domain);
  if (c.kind === 'unknown' || c.kind === 'platform') {
    const t = source && typeDefaults[source.type];
    if (t !== undefined && (c.kind === 'unknown' || source.type === 'google-news')) return { ...c, score: t };
  }
  return c;
}

const AGGREGATORS = new Set(['google-news', 'hackernews', 'reddit', 'mastodon', 'bluesky']);

/** Outlet identity + reputation for one item: origin domain first, else source site. */
function outletInfo(item, ctx) {
  const source = ctx.getSource(item.sourceId);
  const od = item.origin && typeof item.origin === 'object' ? normDomain(item.origin.domain) : null;
  const cacheKey = od ? null : 's:' + (item.sourceId ?? '');
  let base = cacheKey && source ? ctx.outletCache.get(cacheKey) : null;
  if (!base) {
    let key; let name; let cls;
    if (od) {
      cls = ctx.classify(od);
      // Linked outlet we know nothing about: slightly below the generic unknown score.
      if (cls.kind === 'unknown') cls = { ...cls, score: UNKNOWN_SCORE - 3 };
      key = od; name = (item.origin && item.origin.name) || od;
    } else if (source) {
      const sd = sourceSiteDomain(source) || domainOf(item.url);
      cls = sourceScoreIn(source, ctx);
      // Aggregator/platform feeds without an origin: the source itself stands in as the outlet.
      key = (AGGREGATORS.has(source.type) || cls.kind === 'platform' || !sd) ? 'src:' + (item.sourceId ?? sd) : sd;
      name = source.name || sd || String(item.sourceId ?? 'Unknown source');
    } else {
      const ud = domainOf(item.url);
      cls = ctx.classify(ud);
      key = ud || 'src:' + (item.sourceId ?? 'unknown');
      name = ud || String(item.sourceId ?? 'Unknown source');
    }
    base = { key, name, ...cls };
    if (cacheKey && source) ctx.outletCache.set(cacheKey, base);
  }
  // Satire / known-bad domains win even when linked from an innocent feed.
  let out = base;
  if (base.kind !== 'satire' && base.kind !== 'low') {
    const ud = domainOf(item.url);
    if (ud && ud !== base.key) {
      const uc = ctx.classify(ud);
      if (uc.kind === 'satire' || uc.kind === 'low') out = { ...base, ...uc };
    }
  }
  return { ...out, sourceId: item.sourceId ?? null };
}

// ---------------------------------------------------------------------------
// Time helpers

function toMs(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
}

function itemTime(item) {
  return toMs(item.published) ?? toMs(item.fetched);
}

function fnv(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function hash8(str) {
  return fnv(str, 2166136261).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// Title normalisation

const STOP = new Set(`a an the and or but nor so yet of in on at to for from by with without about against
between into through during before after above below up down out off over under again further then once
here there when where why how all any both each few more most other some such no not only own same than
too very can will just should now is are was were be been being have has had having do does did doing
would could may might must shall i me my we our you your he him his she her it its they them their
this that these those what which who whom whose as if because while until via per vs versus
live update updates updated watch video videos breaking news latest says say said new announces
announce announced report reports reported reportedly amid today tonight yesterday week
year years day days get gets got make makes made take takes took back first more still also
just ahead key explained explainer factbox analysis exclusive opinion photos pictures gallery
podcast episode listen read reads full list top big major huge plan plans set sets
after over like one two three due see sees seen show shows`.split(/\s+/));

function stem(w) {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('ing') && w.length > 5) { w = w.slice(0, -3); if (/(.)\1$/.test(w)) w = w.slice(0, -1); }
  else if (w.endsWith('ed') && w.length > 4) { w = w.slice(0, -2); if (/(.)\1$/.test(w)) w = w.slice(0, -1); }
  else if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
  return w;
}

const SUFFIX_SPLIT = /\s+(?:[-–—|:]{1,2}|·|•)\s+/;

/** Remove " - Publisher" / " | Site" tails. `names` are known outlet names (lowercase). */
function stripPublisherSuffix(title, names) {
  const parts = title.split(SUFFIX_SPLIT);
  if (parts.length < 2) return title;
  const last = parts[parts.length - 1].trim();
  const rest = parts.slice(0, -1).join(' - ');
  const lw = last.split(/\s+/).length;
  const known = names && names.some((n) => n && (last.toLowerCase() === n || last.toLowerCase().includes(n) || n.includes(last.toLowerCase())));
  const restWords = rest.split(/\s+/).length;
  if (restWords < 3) return title;
  if (known || (lw <= 3 && last.length <= 32 && !/[.?!]$/.test(last))) return rest;
  return title;
}

/** Normalised significant tokens of a title (unique, light-stemmed). */
export function titleTokens(title, names) {
  if (typeof title !== 'string' || !title.trim()) return [];
  let t = stripPublisherSuffix(title.normalize('NFKC'), names);
  t = t.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’‘`]/g, '');
  const out = []; const seen = new Set();
  for (const raw of t.split(/[^a-z0-9]+/)) {
    if (!raw) continue;
    if (/^\d+$/.test(raw)) { if (raw.length < 2 || /^(?:19|20)\d\d$/.test(raw)) continue; }
    else if (raw.length < 3) continue;
    if (STOP.has(raw)) continue;
    const s = stem(raw);
    if (STOP.has(s) || s.length < 2 || seen.has(s)) continue;
    seen.add(s); out.push(s);
  }
  return out;
}

/** Normalised title string (for display of the algorithm / debugging). */
export function normalizeTitle(title, names) {
  return titleTokens(title, names).join(' ');
}

const TRACKING = /^(?:utm_|fbclid|gclid|mc_|ref$|ref_|cmp|ocid|at_|igshid|spm|oc$)/i;
function canonUrl(u) {
  if (typeof u !== 'string' || !u) return null;
  let url;
  try { url = new URL(u.trim()); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const params = [];
  for (const [k, v] of url.searchParams) if (!TRACKING.test(k)) params.push(k + '=' + v);
  params.sort();
  const path = url.pathname.replace(/\/+$/, '');
  if (!path && !params.length) return null; // a homepage identifies nothing
  const host = (domainOf(url.hostname) === null ? url.hostname : url.hostname.replace(PREFIX_RE, '')).toLowerCase();
  return host + path + (params.length ? '?' + params.join('&') : '');
}

// ---------------------------------------------------------------------------
// Clustering

const WINDOW_H = 72;
const SPAN_H = 96;

/**
 * Group items that report the same story.
 * Items are visited in time order; each joins at most one existing cluster (best title
 * match inside the time window, or same canonical URL), so unrelated stories are never
 * chained through a bridge item. Does not mutate items.
 * @returns {{clusters: Array<{id,size,sources,outlets,members,start,end}>, indexOf: Int32Array}}
 *   `members` are indexes into `items`; indexOf[i] = cluster index (-1 for non-objects).
 */
export function clusterItems(items, opts = {}) {
  const ctx = opts.ctx || makeContext(opts.config, opts.sourcesById);
  const windowMs = (opts.windowHours ?? WINDOW_H) * HOUR;
  const spanMs = (opts.spanHours ?? SPAN_H) * HOUR;
  const nowMs = toMs(opts.now) ?? Date.now();
  const n = Array.isArray(items) ? items.length : 0;
  const indexOf = new Int32Array(n).fill(-1);
  const order = [];
  const meta = new Array(n);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    if (!it || typeof it !== 'object') continue;
    const outlet = ctx.outletInfo(it);
    const t = itemTime(it) ?? nowMs;
    meta[i] = { t, outlet, id: String(it.id ?? ''), url: canonUrl(it.url) };
    order.push(i);
  }
  order.sort((a, b) => meta[a].t - meta[b].t || (meta[a].id < meta[b].id ? -1 : meta[a].id > meta[b].id ? 1 : a - b));
  const m = order.length;

  // tokens + document frequency
  const toks = new Array(n);
  const df = new Map();
  for (const i of order) {
    const names = [meta[i].outlet.name, items[i].origin && items[i].origin.name].filter(Boolean).map((s) => String(s).toLowerCase());
    const tk = titleTokens(items[i].title, names);
    toks[i] = tk;
    for (const w of tk) df.set(w, (df.get(w) || 0) + 1);
  }
  const cap = Math.max(80, Math.floor(m * 0.02));
  const postings = new Map(); // token -> positions (in `order`)
  const posCluster = new Int32Array(m).fill(-1);
  const cl = []; // {members:[pos], seed:Set, counts:Map, startT}
  const urlSeen = new Map();
  const counts = new Int32Array(m);
  const tokSets = new Array(m);

  for (let p = 0; p < m; p++) {
    const i = order[p];
    const mt = meta[i];
    const tk = toks[i];
    const set = new Set(tk);
    tokSets[p] = set;
    let joined = -1;

    if (mt.url && urlSeen.has(mt.url)) joined = posCluster[urlSeen.get(mt.url)];

    if (joined < 0 && tk.length >= 3) {
      const touched = [];
      for (const w of tk) {
        if (df.get(w) > cap) continue;
        const list = postings.get(w);
        if (!list) continue;
        for (let k = list.length - 1; k >= 0; k--) {
          const q = list[k];
          if (mt.t - meta[order[q]].t > windowMs) break;
          if (counts[q]++ === 0) touched.push(q);
        }
      }
      let cands = null;
      for (const q of touched) {
        if (counts[q] >= 2) {
          const other = tokSets[q];
          let shared = 0;
          for (const w of tk) if (other.has(w)) shared++;
          const uni = set.size + other.size - shared;
          const jac = shared / uni;
          const ov = shared / Math.min(set.size, other.size);
          if (shared >= 3 && (jac >= 0.45 || (shared >= 4 && ov >= 0.7 && jac >= 0.33))) {
            (cands || (cands = [])).push({ q, sim: jac + ov * 0.25 });
          }
        }
        counts[q] = 0;
      }
      if (cands) {
        cands.sort((a, b) => b.sim - a.sim || a.q - b.q);
        for (const c of cands) {
          const g = cl[posCluster[c.q]];
          if (mt.t - g.startT > spanMs) continue;
          let seedShared = 0;
          for (const w of tk) if (g.seed.has(w)) seedShared++;
          if (seedShared < 2) continue;
          if (g.members.length >= 3) {
            const need = Math.ceil(g.members.length / 2);
            let core = 0;
            for (const w of tk) if ((g.counts.get(w) || 0) >= need) core++;
            if (core < 2) continue;
          }
          joined = posCluster[c.q];
          break;
        }
      }
    }

    if (joined < 0) {
      joined = cl.length;
      cl.push({ members: [], seed: set, counts: new Map(), startT: mt.t });
    }
    const g = cl[joined];
    g.members.push(p);
    for (const w of tk) g.counts.set(w, (g.counts.get(w) || 0) + 1);
    posCluster[p] = joined;
    if (mt.url && !urlSeen.has(mt.url)) urlSeen.set(mt.url, p);
    for (const w of tk) {
      if (df.get(w) > cap) continue;
      let l = postings.get(w);
      if (!l) postings.set(w, (l = []));
      l.push(p);
    }
  }

  const clusters = cl.map((g, ci) => {
    const outlets = []; const seen = new Set();
    const members = [];
    for (const p of g.members) {
      const i = order[p];
      members.push(i);
      indexOf[i] = ci;
      const o = meta[i].outlet;
      if (!seen.has(o.key)) { seen.add(o.key); outlets.push({ key: o.key, name: o.name, score: o.score, kind: o.kind, trusted: o.trusted, sourceId: o.sourceId }); }
    }
    const first = items[members[0]];
    const idSeed = first.id != null && first.id !== '' ? String(first.id) : String(first.url || first.title || members[0]);
    return {
      id: 'c-' + hash8(idSeed),
      size: outlets.length,
      sources: outlets.map((o) => o.sourceId).filter((s) => s != null),
      outlets,
      members,
      start: meta[members[0]].t,
      end: meta[members[members.length - 1]].t,
    };
  });
  return { clusters, indexOf };
}

// ---------------------------------------------------------------------------
// Headline signals

/** Strip a leading ALL-CAPS kicker and a trailing publisher tag, keeping the headline itself. */
export function headlineBody(t) {
  let b = t;
  const kicker = /^[A-Z0-9][A-Z0-9 '&/.,-]{1,40}:\s+(?=\S)/.exec(b);
  if (kicker && /[a-z]/.test(b.slice(kicker[0].length))) b = b.slice(kicker[0].length);
  const tag = /\s+(?:\|\s+[^|]{2,60}|[-\u2013\u2014]\s+[A-Z][\w.'&]*(?:\s+[\w.'&-]+){0,4})$/.exec(b);
  if (tag && tag.index > 12 && /[a-z]/.test(b.slice(0, tag.index))) b = b.slice(0, tag.index);
  return b;
}

function normQuotes(s) { return s.replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"'); }

/**
 * Detect clickbait / sensational wording, opinion and breaking markers, extraordinary claims.
 * @returns {{clickbait: object[], sensational: object[], clickbaitScore:number, sensationalScore:number,
 *   opinion:boolean, breaking:boolean, claims:object[]}}
 */
export function headlineSignals(title, extra = {}) {
  const out = { clickbait: [], sensational: [], clickbaitScore: 0, sensationalScore: 0, opinion: false, breaking: false, claims: [] };
  if (typeof title !== 'string' || !title.trim()) {
    if (extra.url && opinionPath.test(String(extra.url))) out.opinion = true;
    return out;
  }
  const t = normQuotes(title.trim());
  for (const e of headlineLexicon) {
    const mm = e.re.exec(t);
    if (!mm) continue;
    const hit = { id: e.id, match: mm[0].trim(), weight: e.weight };
    (e.kind === 'clickbait' ? out.clickbait : out.sensational).push(hit);
  }
  // shouting. Judge the headline proper: a house-style capitalised kicker ("LEVEL 2: ...") and a
  // trailing publisher tag ("... | NHK WORLD-JAPAN News", "... - BBC NEWS") are not shouting.
  const body = headlineBody(t);
  const words = body.split(/[^A-Za-z]+/).filter((w) => w.length >= 4);
  const shouted = words.filter((w) => w === w.toUpperCase() && !capsAllowlist.has(w));
  const letters = body.replace(/[^A-Za-z]/g, '');
  const allCaps = letters.length >= 12 && letters === letters.toUpperCase();
  if (allCaps) out.sensational.push({ id: 'se-allcaps', match: 'whole headline in capitals', weight: 5 });
  else if (shouted.length >= 2) out.sensational.push({ id: 'se-caps', match: shouted.slice(0, 3).join(' '), weight: 6 });
  for (const h of out.clickbait) out.clickbaitScore += h.weight;
  for (const h of out.sensational) out.sensationalScore += h.weight;
  out.opinion = opinionTitle.test(t) || (extra.url ? opinionPath.test(String(extra.url)) : false)
    || (Array.isArray(extra.tags) && extra.tags.includes('opinion'));
  out.breaking = breakingTitle.test(t);
  for (const c of extraordinaryClaims) { const mm = c.re.exec(t); if (mm) out.claims.push({ id: c.id, match: mm[0] }); }
  return out;
}

// ---------------------------------------------------------------------------
// Credibility

const SINGLE_TYPES = new Set([undefined, null, 'article', 'post', 'video', 'discussion']);
const CB_THRESHOLD = 6;
const SE_THRESHOLD = 4;

function nameList(outlets, k = 3) {
  const names = outlets.slice(0, k).map((o) => o.name);
  return names.join(', ') + (outlets.length > k ? ' and others' : '');
}

/**
 * Credibility 0..100 for one item.
 * @param opts {ctx?, config?, sourcesById?, source?, outlet?, cluster?: {size, outlets}, signals?}
 * @returns {{score:number, flags:string[], reasons:{text:string,p:number}[], signals:object}}
 *   `reasons` carry a priority `p` (higher = shown first); analyzeItems turns them into strings.
 */
export function scoreCredibility(item, opts = {}) {
  const ctx = opts.ctx || makeContext(opts.config, opts.sourcesById);
  const info = opts.outlet || ctx.outletInfo(item);
  const cluster = opts.cluster || { size: 1, outlets: [info] };
  const sig = opts.signals || headlineSignals(item.title, item);
  const flags = []; const reasons = [];
  const add = (text, p) => reasons.push({ text, p });
  let score = info.score;
  const isSatire = info.kind === 'satire';
  const isLow = info.kind === 'low';

  if (isSatire) { flags.push('satire'); add('Satire site - not real news', 100); }
  if (isLow) { flags.push('low-credibility-source'); add('This source has a record of publishing false stories - treat with caution', 98); }
  if (info.trusted && !isSatire && !isLow) { flags.push('trusted-source'); add(`High-credibility source (${info.name})`, 60); }
  if (info.kind === 'unknown') add(`No reputation data for this source (${info.name})`, 28);

  // headline
  let cb = 0; let se = 0;
  if (sig.clickbaitScore >= CB_THRESHOLD) {
    cb = Math.min(25, sig.clickbaitScore); flags.push('clickbait');
    add(`Headline uses clickbait phrasing ("${sig.clickbait[0].match.toLowerCase()}")`, 85);
  }
  if (sig.sensationalScore >= SE_THRESHOLD) {
    se = Math.min(15, sig.sensationalScore); flags.push('sensational');
    add(`Headline uses sensational wording ("${sig.sensational[0].match.toLowerCase()}")`, 80);
  }
  score -= Math.min(30, cb + se);

  // corroboration
  const others = cluster.outlets.filter((o) => o.key !== info.key);
  const credible = others.filter((o) => o.score >= 40 && o.kind !== 'satire' && o.kind !== 'low');
  const trustedOthers = credible.filter((o) => o.trusted);
  const size = cluster.size || 1;
  if (!isSatire && !isLow) {
    const n = credible.length;
    const bonus = [0, 4, 9, 13][Math.min(n, 3)] + Math.min(2, trustedOthers.length) * 3;
    score += Math.min(18, bonus);
    if (n >= 2) flags.push('corroborated');
    if (trustedOthers.length && n >= 1) add(`Also reported by trusted outlets (${nameList(trustedOthers)})`, 70);
  }

  const singleOk = SINGLE_TYPES.has(item.type);
  if (size === 1 && singleOk) {
    flags.push('single-source');
    score -= info.trusted ? 1 : 3;
    add('Only one outlet is reporting this', 50);
  }
  if (sig.claims.length && size === 1 && !info.trusted && !isSatire) {
    flags.push('unverified-claim'); score -= 8;
    add('Makes an extraordinary claim that no other outlet backs up - treat with caution', 92);
  }
  if (sig.opinion) { flags.push('opinion'); score -= 2; add('Opinion piece - a viewpoint, not straight reporting', 45); }

  if (singleOk || item.type === 'podcast') {
    const noAuthor = !(typeof item.author === 'string' && item.author.trim());
    const noDate = itemTime({ published: item.published }) == null;
    if (noDate) score -= 3;
    if (noAuthor && (item.type == null || item.type === 'article')) score -= 2;
    if (noDate && noAuthor) add('No author or publication date given', 20);
    else if (noDate) add('No publication date given', 18);
  }

  score = clamp(score, 0, 100);
  if (isSatire) score = Math.min(score, 12);
  else if (isLow) score = Math.min(score, 35);
  return { score: Math.round(score), flags, reasons, signals: sig };
}

// ---------------------------------------------------------------------------
// Importance

function plural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }

/**
 * Importance 0..100 for one item.
 * @param opts {ctx?, config?, sourcesById?, source?, cluster?, credibility, now?, signals?}
 * @returns {{score:number, flags:string[], reasons:{text:string,p:number}[]}}
 */
export function scoreImportance(item, opts = {}) {
  const ctx = opts.ctx || makeContext(opts.config, opts.sourcesById);
  const source = opts.source !== undefined ? opts.source : ctx.getSource(item.sourceId);
  const size = (opts.cluster && opts.cluster.size) || 1;
  const cred = Number.isFinite(opts.credibility) ? opts.credibility : 55;
  const nowMs = toMs(opts.now) ?? Date.now();
  const sig = opts.signals || headlineSignals(item.title, item);
  const flags = []; const reasons = [];
  const add = (text, p) => reasons.push({ text, p });

  const t = itemTime(item);
  const ageMs = t == null ? null : Math.max(0, nowMs - t);
  const recency = ageMs == null ? 0.3 : Math.pow(0.5, ageMs / DAY);
  const corr = size >= 2 ? Math.min(1, Math.log2(size) / 3) : 0;
  const pscore = item.popularity && Number(item.popularity.score) > 0 ? Number(item.popularity.score) : 0;
  const pop = pscore ? Math.min(1, Math.log10(1 + pscore) / 4) : 0;
  const w = source && Number.isFinite(Number(source.weight)) ? clamp(Number(source.weight), 0.5, 3) : 1;

  let base = 100 * (0.40 * corr + 0.20 * (cred / 100) + 0.25 * recency + 0.10 * pop);
  base *= clamp(0.75 + 0.25 * w, 0.8, 1.5);

  if (item.highlight === true) { base += 10; add('Highlighted by your rules', 42); }
  if (sig.breaking && (ageMs == null || ageMs <= 48 * HOUR)) {
    flags.push('breaking');
    if (ageMs == null || ageMs <= DAY) base += 8;
    add('Breaking or live coverage', 55);
  }
  if (ageMs != null && ageMs > 7 * DAY) {
    flags.push('old-news'); base -= 15;
    add(`Older story (published ${Math.floor(ageMs / DAY)} days ago)`, 48);
  }
  if (size >= 2) add(`Reported by ${plural(size, 'independent outlet')}`, 90);
  if (pscore && item.popularity.label) add(`Popular: ${item.popularity.label}`, 40);
  if (w >= 1.5) add('From a source you marked as high priority', 30);

  const kind = opts.kind;
  if (kind === 'satire') base *= 0.3;
  else if (kind === 'low') base *= 0.5;
  else if (cred < 25) base *= 0.6;
  return { score: Math.round(clamp(base, 0, 100)), flags, reasons };
}

// ---------------------------------------------------------------------------
// Orchestration

const FLAG_ORDER = ['satire', 'low-credibility-source', 'unverified-claim', 'clickbait', 'sensational',
  'corroborated', 'trusted-source', 'single-source', 'opinion', 'breaking', 'old-news'];

/**
 * Cluster and score every item. Mutates and returns `items`: sets `item.cluster`
 * ({id,size,sources}) and `item.scores` ({importance,credibility,flags,reasons}).
 */
export function analyzeItems(items, { sourcesById, config, now } = {}) {
  if (!Array.isArray(items)) return items;
  const nowD = now instanceof Date ? now : (toMs(now) != null ? new Date(toMs(now)) : new Date());
  const ctx = makeContext(config, sourcesById);
  const { clusters, indexOf } = clusterItems(items, { ctx, now: nowD });

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== 'object') continue;
    const cluster = clusters[indexOf[i]];
    const outlet = ctx.outletInfo(item);
    const source = ctx.getSource(item.sourceId);
    const sig = headlineSignals(item.title, item);
    const c = scoreCredibility(item, { ctx, outlet, cluster, source, signals: sig });
    const imp = scoreImportance(item, { ctx, source, cluster, credibility: c.score, now: nowD, signals: sig, kind: outlet.kind });
    const flagSet = new Set([...c.flags, ...imp.flags]);
    const flags = FLAG_ORDER.filter((f) => flagSet.has(f));
    const seen = new Set();
    const reasons = [...c.reasons, ...imp.reasons]
      .map((r, k) => ({ ...r, k }))
      .sort((a, b) => b.p - a.p || a.k - b.k)
      .filter((r) => (seen.has(r.text) ? false : seen.add(r.text)))
      .slice(0, 5).map((r) => r.text);
    item.cluster = { id: cluster.id, size: cluster.size, sources: cluster.sources.slice() };
    item.scores = { importance: imp.score, credibility: c.score, flags, reasons };
  }
  return items;
}
