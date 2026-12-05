#!/usr/bin/env node
// Assemble dist/: web/ + data/ + feeds.yaml + news.json + news.xml + version.json (+ CNAME, .nojekyll, 404.html)
// usage: node scripts/build.mjs [--data data] [--out dist]
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import * as yaml from 'js-yaml';
import { parseLog, toPublicEntries, groupByIsoWeek, weekTitle, categoriesOf, mdInlineToHtml, slug } from './lib/log-parser.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const xml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

export { slug };

/**
 * docs/log.md -> the public news.json. Only public fields leave this function:
 * no agent, session, dateline, quotes or internal task ids (see toPublicEntry).
 * `tasksMd` is accepted for backwards compatibility and ignored: the task list is internal.
 */
export function buildNews(logMd, tasksMd = '', now = new Date()) {
  const entries = toPublicEntries(parseLog(logMd)).map((e) => ({
    id: e.id,
    date: e.date,
    area: e.area,
    category: e.category,
    headline: e.headline,
    summaryHtml: mdInlineToHtml(e.summaryMd),
    detailHtml: mdInlineToHtml(e.detailMd),
  }));
  const weeks = groupByIsoWeek(entries);
  // newest first overall (date, then later log position first)
  const order = new Map(entries.map((e, i) => [e.id, i]));
  entries.sort((a, b) => (a.date === b.date ? order.get(b.id) - order.get(a.id) : a.date < b.date ? 1 : -1));
  for (const e of entries) e.week = weeks.find((w) => w.entries.some((x) => x.id === e.id))?.key || null;
  return {
    version: 2,
    generatedAt: now.toISOString(),
    entries,
    categories: categoriesOf(entries),
    weeks: weeks.map((w) => ({
      key: w.key, year: w.year, week: w.week, start: w.start, end: w.end, title: weekTitle(w), count: w.entries.length,
      categories: categoriesOf(w.entries),
      entryIds: w.entries.map((e) => e.id),
    })),
  };
}

export function renderRss(news, { siteUrl, title = 'SignalNews: what’s new' }) {
  const base = siteUrl.replace(/\/?$/, '/');
  const items = news.entries.map((e) => {
    const pub = e.date ? new Date(`${e.date}T12:00:00Z`).toUTCString() : '';
    return `    <item>
      <title>${xml(e.headline)}</title>
      <link>${xml(`${base}news.html#${e.id}`)}</link>
      <guid isPermaLink="false">signaldesk:${xml(e.id)}</guid>
      ${pub ? `<pubDate>${pub}</pubDate>` : ''}
      <category>${xml(e.category)}</category>
      <description>${cdata(e.summaryHtml + e.detailHtml)}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(title)}</title>
    <link>${xml(`${base}news.html`)}</link>
    <description>Product updates and release notes for SignalNews.</description>
    <language>en</language>
    <lastBuildDate>${new Date(news.generatedAt).toUTCString()}</lastBuildDate>
    <atom:link href="${xml(`${base}news.xml`)}" rel="self" type="application/rss+xml"/>
${items.join('\n')}
  </channel>
</rss>
`;
}

function emptyIndex(settings, now) {
  return {
    version: 1,
    generatedAt: now.toISOString(),
    pending: true,
    title: settings.title || 'SignalNews',
    retentionDays: settings.retention_days || 30,
    siteUrl: settings.site_url || '',
    repo: settings.repo || '',
    days: [], folders: [], sources: [], tags: [],
    stats: { items: 0, sources: 0, clusters: 0, durationMs: 0 },
    errors: [],
  };
}

function gitCommit(root, env) {
  if (env.GITHUB_SHA) return env.GITHUB_SHA;
  try { return execSync('git rev-parse HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'unknown'; }
}

function countFiles(dir) {
  let n = 0;
  for (const f of readdirSync(dir, { withFileTypes: true })) n += f.isDirectory() ? countFiles(join(dir, f.name)) : 1;
  return n;
}

// Stamp the service worker cache version so every release invalidates the old shell cache.
export function stampServiceWorker(src, commit, now) {
  const sha = /^[0-9a-f]{7,40}$/i.test(commit) ? commit.slice(0, 7).toLowerCase() : 'dev';
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 12); // yyyymmddhhmm
  const version = `sd-${sha}-${stamp}`;
  const re = /^(const VERSION = )(['"`])[^'"`\n]*\2/m;
  if (!re.test(src)) throw new Error('sw.js: could not find the `const VERSION = ...` line to stamp');
  return { src: src.replace(re, `$1'${version}'`), version };
}

const ANALYTICS_ID_RE = /^(GTM|G)-[A-Z0-9]{4,}$/;

/** The <meta> that web/js/analytics.js reads, or '' when there is no valid id or host. */
export function analyticsMeta(gtmId, siteUrl) {
  let host = '';
  try { host = new URL(siteUrl).hostname.toLowerCase(); } catch { /* no usable site_url */ }
  if (!ANALYTICS_ID_RE.test(String(gtmId ?? '')) || !host) return '';
  const content = JSON.stringify({ id: gtmId, host }).replace(/'/g, '&#39;');
  return `<meta name="signalnews-analytics" content='${content}'>`;
}

/** Put the analytics meta at the end of <head> (idempotent). */
export function injectAnalyticsMeta(htmlText, meta) {
  if (!meta || htmlText.includes('name="signalnews-analytics"')) return htmlText;
  return htmlText.replace(/<\/head>/i, `  ${meta}\n</head>`);
}

function htmlFiles(dir) {
  const out = [];
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) { if (f.name !== 'data') out.push(...htmlFiles(p)); } else if (f.name.endsWith('.html')) out.push(p);
  }
  return out;
}

export function build({ data = 'data', out = 'dist', root = ROOT, env = process.env, now = new Date(), quiet = false } = {}) {
  const log = quiet ? () => {} : (m) => console.log(m);
  const dataDir = resolve(root, data);
  const outDir = resolve(root, out);
  if (outDir === root || root.startsWith(outDir + '/')) throw new Error(`Refusing to clean ${outDir}`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(root, 'web'), outDir, { recursive: true });

  const feedsPath = join(root, 'feeds.yaml');
  let settings = {};
  if (existsSync(feedsPath)) {
    cpSync(feedsPath, join(outDir, 'feeds.yaml'));
    try { settings = yaml.load(readFileSync(feedsPath, 'utf8'))?.settings || {}; } catch { /* the collector reports config errors */ }
  }

  // data
  const outData = join(outDir, 'data');
  let hasData = false;
  if (existsSync(dataDir) && statSync(dataDir).isDirectory() && existsSync(join(dataDir, 'index.json'))) {
    cpSync(dataDir, outData, { recursive: true, filter: (src) => relative(dataDir, src).split('/')[0] !== 'sync' && !src.endsWith('.DS_Store') });
    hasData = true;
  } else {
    mkdirSync(outData, { recursive: true });
    writeFileSync(join(outData, 'index.json'), JSON.stringify(emptyIndex(settings, now), null, 2) + '\n');
  }

  // site url
  let siteUrl = settings.site_url || 'https://h3nryza.github.io/SignalNews/';
  if (env.CUSTOM_DOMAIN) siteUrl = `https://${env.CUSTOM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '')}/`;

  // news
  const logPath = join(root, 'docs/log.md');
  const news = buildNews(existsSync(logPath) ? readFileSync(logPath, 'utf8') : '', '', now);
  writeFileSync(join(outDir, 'news.json'), JSON.stringify(news));
  writeFileSync(join(outDir, 'news.xml'), renderRss(news, { siteUrl, title: `${settings.title || 'SignalNews'}: what’s new` }));

  const commit = gitCommit(root, env);
  const swPath = join(outDir, 'sw.js');
  let swVersion = null;
  if (existsSync(swPath)) {
    const stamped = stampServiceWorker(readFileSync(swPath, 'utf8'), commit, now);
    writeFileSync(swPath, stamped.src);
    swVersion = stamped.version;
  }
  writeFileSync(join(outDir, 'version.json'), JSON.stringify({ commit, builtAt: now.toISOString(), sw: swVersion }) + '\n');
  writeFileSync(join(outDir, '.nojekyll'), '');
  if (env.CUSTOM_DOMAIN) writeFileSync(join(outDir, 'CNAME'), env.CUSTOM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '') + '\n');
  const aMeta = analyticsMeta(settings.gtm_id, siteUrl);
  if (aMeta) for (const f of htmlFiles(outDir)) writeFileSync(f, injectAnalyticsMeta(readFileSync(f, 'utf8'), aMeta));
  if (existsSync(join(outDir, 'index.html'))) cpSync(join(outDir, 'index.html'), join(outDir, '404.html'));

  const summary = {
    out: outDir, files: countFiles(outDir), data: hasData ? 'copied' : 'empty (first collection pending)',
    news: news.entries.length, weeks: news.weeks.length, commit: commit.slice(0, 7), customDomain: env.CUSTOM_DOMAIN || null,
  };
  log(`SignalNews build -> ${relative(process.cwd(), outDir) || '.'}`);
  log(`  files: ${summary.files}  data: ${summary.data}`);
  log(`  news: ${summary.news} entries, ${summary.weeks} weekly issues  commit: ${summary.commit}${summary.customDomain ? `  CNAME: ${summary.customDomain}` : ''}`);
  return summary;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { build({ data: arg('data', 'data'), out: arg('out', 'dist'), root: ROOT }); } catch (e) { console.error(e.message); process.exit(1); }
}
