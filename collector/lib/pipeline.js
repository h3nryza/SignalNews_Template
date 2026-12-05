// Orchestrates one collection run: collect -> normalise -> enrich -> merge -> rules -> analyse -> write.
import { createHttp } from './http.js';
import { getAdapter } from './sources/index.js';
import { makeItem, itemId, htmlToText, domainOf, iso, canonicalUrl } from './normalize.js';
import { compileRules, applyRules } from './rules.js';
import { sanitize } from './sanitize.js';
import { fetchFullText } from './fulltext.js';
import { fetchTranscript } from './sources/youtube-transcript.js';
import { loadPrevious, mergeItem, pruneItems, writeData } from './store.js';

const MAX_TRANSCRIPTS_PER_SOURCE = 5;
const MAX_FULLTEXT_PER_SOURCE = 25;

const fallbackAnalysis = {
  analyzeItems(items) {
    for (const it of items) {
      it.cluster = { id: `c-${it.id.slice(0, 6)}`, size: 1, sources: [it.sourceId] };
      it.scores = { importance: 50, credibility: 60, flags: [], reasons: [] };
    }
    return items;
  },
  sourceCredibility: (source) => source.credibility ?? 60,
};

export async function loadAnalysis(log = () => {}) {
  try {
    const m = await import('./analysis.js');
    if (typeof m.analyzeItems === 'function' && typeof m.sourceCredibility === 'function') return m;
    log('analysis.js is missing analyzeItems/sourceCredibility; using neutral scores');
  } catch (e) {
    log(`analysis.js not available (${e.code ?? e.message}); using neutral scores`);
  }
  return fallbackAnalysis;
}

async function pool(list, limit, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (i < list.length) { const n = i++; out[n] = await fn(list[n], n); }
  }));
  return out;
}

const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };

async function collectSource(source, ctx, prevIds) {
  const t0 = Date.now();
  const rec = { id: source.id, name: source.name, type: source.type, status: 'ok', error: null, items: [], content: new Map(), ms: 0, warnings: [], feedUrl: null, siteUrl: null, title: null };
  if (!source.enabled) { rec.status = 'skipped'; rec.error = 'disabled in feeds.yaml'; return rec; }
  const adapter = getAdapter(source.type);
  if (!adapter) { rec.status = 'error'; rec.error = `no adapter for type ${source.type}`; return rec; }
  try {
    const res = await adapter.collect(source, ctx);
    if (res.skipped) { rec.status = 'skipped'; rec.error = res.skipped; return rec; }
    rec.feedUrl = res.feedUrl ?? source.url;
    rec.siteUrl = res.siteUrl ?? originOf(rec.feedUrl) ?? originOf(source.url);
    rec.title = res.title ?? null;
    rec.warnings.push(...(res.warnings ?? []));
    const base = res.feedUrl ?? source.url;
    const made = [];
    // Some feeds (podcasts) give every episode the same link: key those on guid / enclosure instead.
    const linkCounts = new Map();
    for (const raw of res.entries ?? []) { const k = canonicalUrl(raw.url, base); if (k) linkCounts.set(k, (linkCounts.get(k) ?? 0) + 1); }
    for (const raw of res.entries ?? []) {
      const k = canonicalUrl(raw.url, base);
      if (k && linkCounts.get(k) > 1 && !raw.idKey) raw.idKey = raw.guid || raw.media?.url || raw.title;
      const m = makeItem(raw, source, { now: ctx.now, baseUrl: base });
      if (m) made.push({ ...m, raw });
    }
    // enrichment, only for items that are new this run
    let transcripts = 0; let blocked = 0; let fullTexts = 0;
    for (const m of made) {
      const it = m.item;
      const inWindow = !it.published || new Date(it.published).getTime() >= ctx.now.getTime() - ctx.settings.retention_days * 86400000;
      const isNew = !prevIds.has(it.id) && inWindow;
      let html = null; let text = null; let transcript = null;
      if (m.contentHtml) {
        const clean = sanitize(m.contentHtml, it.url);
        const t = htmlToText(clean);
        if (t.length > 0 && t !== it.summary && t.length >= Math.min(it.summary.length, 200)) { html = clean; text = t.slice(0, 20000); }
      }
      if (isNew && source.full_text && fullTexts < MAX_FULLTEXT_PER_SOURCE && !(html && text.length > 1500)) {
        fullTexts++;
        try {
          const ft = await fetchFullText(ctx, it.url);
          if (ft && (!text || ft.text.length > text.length)) { html = ft.html; text = ft.text; }
        } catch (e) { rec.warnings.push(`full text failed for one item: ${e.message}`.slice(0, 120)); }
      }
      if (isNew && ctx.settings.transcripts !== false && source.transcripts && !ctx.cache.get('yt:transcripts-blocked') && it.media?.kind === 'youtube' && transcripts < MAX_TRANSCRIPTS_PER_SOURCE && !ctx.offline) {
        const vid = m.raw.videoId;
        if (vid) {
          transcripts++;
          try { transcript = await fetchTranscript(ctx, vid); if (!transcript) blocked++; } catch (e) { blocked++; if (e.blocked) ctx.cache.set('yt:transcripts-blocked', true); }
        }
      }
      if (html || transcript) {
        rec.content.set(it.id, { html: html ?? '', text: text ?? '', transcript: transcript ?? null });
        it.hasContent = Boolean(html);
        it.hasTranscript = Boolean(transcript);
      }
      rec.items.push(it);
    }
    if (blocked) rec.warnings.push(`transcripts unavailable for ${blocked} of ${transcripts} videos (no captions, or YouTube refused the caption download)`);
  } catch (e) {
    rec.status = 'error';
    rec.error = (e.message || String(e)).slice(0, 300);
    rec.items = [];
  }
  rec.ms = Date.now() - t0;
  return rec;
}

/**
 * opts: { config, outDir, only, concurrency, fetch, now, env, offline, log, sleep }
 * Returns { index, results, summary }.
 */
export async function runCollector(opts) {
  const { config, outDir } = opts;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? new Date();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const http = createHttp({ fetch: opts.fetch, sleep: opts.sleep, hostGapMs: opts.hostGapMs, concurrency: 6, retries: opts.retries });
  const ctx = { http, now, env, settings: config.settings, config, cache: new Map(), offline: Boolean(opts.offline) };
  const analysis = opts.analysis ?? await loadAnalysis(log);
  const rules = compileRules(config.rules);

  const prev = await loadPrevious(outDir);
  const prevIds = new Set(prev.items.keys());
  const prevByKey = new Map();
  for (const it of prev.items.values()) prevByKey.set(`${it.sourceId}|${it.url}`, it);

  const onlyId = opts.only;
  const toRun = config.sources.filter((s) => !onlyId || s.id === onlyId);
  if (onlyId && !toRun.length) throw new Error(`no source with id "${onlyId}"`);

  let results;
  if (opts.offline) {
    results = config.sources.map((s) => ({ id: s.id, name: s.name, type: s.type, status: 'skipped', error: 'offline run', items: [], content: new Map(), ms: 0, warnings: [] }));
  } else {
    const ran = await pool(toRun, opts.concurrency ?? 6, (s) => collectSource(s, ctx, prevIds));
    const byId = new Map(ran.map((r) => [r.id, r]));
    results = config.sources.map((s) => byId.get(s.id) ?? { id: s.id, name: s.name, type: s.type, status: 'skipped', error: 'not selected (--only)', items: [], content: new Map(), ms: 0, warnings: [], notRun: true });
  }

  // Assign ids, resolving cross-source URL collisions in config order.
  const sourcesById = new Map(config.sources.map((s) => [s.id, s]));
  const fresh = new Map(); // id -> item
  const content = new Map(prev.content);
  const seenFresh = new Map(); // id -> sourceId
  for (const r of results) {
    for (const it of r.items) {
      const old = prevByKey.get(`${it.sourceId}|${it.url}`);
      let id = old?.id ?? it.id;
      if (!old && seenFresh.has(id) && seenFresh.get(id) !== it.sourceId) id = itemId(`${it.url}|${it.sourceId}`);
      if (old && seenFresh.has(id) && seenFresh.get(id) !== it.sourceId) continue;
      if (id !== it.id) { r.content.set(id, r.content.get(it.id)); r.content.delete(it.id); it.cluster.id = `c-${id.slice(0, 6)}`; it.id = id; }
      seenFresh.set(id, it.sourceId);
      if (fresh.has(id)) continue;
      fresh.set(id, it);
    }
    for (const [id, c] of r.content) if (c) content.set(id, c);
  }

  // Merge with previous data. Sources that were not (successfully) re-read keep their old items.
  const merged = new Map();
  for (const [id, it] of prev.items) {
    if (sourcesById.has(it.sourceId) && sourcesById.get(it.sourceId).enabled) merged.set(id, it);
  }
  for (const [id, it] of fresh) merged.set(id, mergeItem(merged.get(id), it));

  // Tags and rules are recomputed from the current config for every retained item.
  const finalItems = [];
  for (const it of merged.values()) {
    const src = sourcesById.get(it.sourceId);
    it.tags = [...src.tags];
    it.highlight = false;
    if (!applyRules(it, rules)) { content.delete(it.id); continue; }
    finalItems.push(it);
  }
  const kept = pruneItems(finalItems, { retentionDays: config.settings.retention_days, now });
  const keptIds = new Set(kept.map((i) => i.id));
  for (const id of [...content.keys()]) if (!keptIds.has(id)) content.delete(id);

  // Analysis needs site info per source.
  const sourceInfo = new Map();
  for (const r of results) {
    const s = sourcesById.get(r.id);
    const pi = (prev.index?.sources ?? []).find((x) => x.id === r.id);
    sourceInfo.set(r.id, {
      ...s,
      siteUrl: r.siteUrl ?? pi?.siteUrl ?? originOf(s.url) ?? null,
      feedUrl: r.feedUrl ?? pi?.url ?? s.url,
    });
  }
  analysis.analyzeItems(kept, { sourcesById: sourceInfo, config, now });

  // index.json
  const counts = new Map();
  for (const it of kept) counts.set(it.sourceId, (counts.get(it.sourceId) ?? 0) + 1);
  const tagCounts = new Map();
  for (const it of kept) for (const t of it.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const nowIso = iso(now);
  const errors = [];
  const sources = results.map((r) => {
    const s = sourcesById.get(r.id);
    const si = sourceInfo.get(r.id);
    const pi = (prev.index?.sources ?? []).find((x) => x.id === r.id);
    const domain = domainOf(si.siteUrl ?? si.feedUrl ?? s.url ?? '');
    if (r.status === 'error') errors.push({ sourceId: r.id, message: r.error });
    const name = s.autoName && r.title ? r.title : s.name;
    const out = {
      id: r.id, name, type: s.type, url: si.feedUrl ?? s.url, siteUrl: si.siteUrl,
      icon: domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=64` : null,
      folder: s.folder, tags: s.tags,
      credibility: Math.round(analysis.sourceCredibility(si, config)), weight: s.weight,
      status: r.status, error: r.error ?? null,
      lastFetched: r.status === 'ok' ? nowIso : (pi?.lastFetched ?? null),
      itemCount: counts.get(r.id) ?? 0,
    };
    if (r.warnings?.length) out.warnings = [...new Set(r.warnings)].slice(0, 5);
    return out;
  });
  const clusterIds = new Set(kept.map((i) => i.cluster?.id).filter(Boolean));
  const index = {
    version: 1,
    generatedAt: nowIso,
    title: config.settings.title,
    retentionDays: config.settings.retention_days,
    siteUrl: config.settings.site_url,
    repo: config.settings.repo,
    days: [],
    folders: config.folders,
    sources,
    tags: [...tagCounts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    stats: { items: kept.length, sources: sources.length, clusters: clusterIds.size, durationMs: Date.now() - started },
    errors,
  };
  await writeData(outDir, { items: kept, content, index });

  const ok = results.filter((r) => r.status === 'ok').length;
  const failed = results.filter((r) => r.status === 'error').length;
  const attempted = results.filter((r) => !r.notRun && r.status !== 'skipped').length;
  return { index, results, summary: { ok, failed, skipped: results.length - ok - failed, attempted, total: kept.length, http: http.stats } };
}
