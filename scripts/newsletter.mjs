#!/usr/bin/env node
// docs/log.md -> docs/newsletter/<YYYY>-W<ww>.md   (idempotent)
// The weekly digest is user-facing: entries pass through toPublicEntry() (no agents, sessions or datelines).
// usage: node scripts/newsletter.mjs [--week last|current|all|YYYY-Www] [--log docs/log.md] [--out docs/newsletter]
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLog, toPublicEntries, groupByIsoWeek, renderIssueMarkdown, isoWeekOf, isoWeekRange } from './lib/log-parser.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

export function weekKeyFor(spec, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  if (spec === 'current') return isoWeekOf(today).key;
  if (spec === 'last') {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7);
    return isoWeekOf(d.toISOString().slice(0, 10)).key;
  }
  if (/^\d{4}-W\d{2}$/.test(spec)) return spec;
  throw new Error(`Unknown --week value "${spec}" (use last, current, all or YYYY-Www)`);
}

export function run({ week = 'last', logPath = join(ROOT, 'docs/log.md'), outDir = join(ROOT, 'docs/newsletter'),
  siteUrl = 'https://h3nryza.github.io/SignalNews/', now = new Date() } = {}) {
  const entries = toPublicEntries(parseLog(readFileSync(logPath, 'utf8')));
  const weeks = groupByIsoWeek(entries);
  let targets;
  if (week === 'all') targets = weeks;
  else {
    const key = weekKeyFor(week, now);
    const found = weeks.find((w) => w.key === key);
    const [y, n] = key.split('-W').map(Number);
    targets = [found || { year: y, week: n, key, ...isoWeekRange(y, n), entries: [] }];
  }
  mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const w of targets) {
    if (!w.entries.length && week !== 'all') {
      console.log(`No log entries for ${w.key}; nothing written.`);
      continue;
    }
    const file = join(outDir, `${w.key}.md`);
    const md = renderIssueMarkdown(w, w.entries, { siteUrl });
    const prev = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (prev !== md) writeFileSync(file, md);
    written.push({ file, changed: prev !== md });
    console.log(`${prev === md ? 'unchanged' : prev === null ? 'created  ' : 'updated  '} ${file} (${w.entries.length} entries)`);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run({ week: arg('week', 'last'), logPath: resolve(arg('log', join(ROOT, 'docs/log.md'))), outDir: resolve(arg('out', join(ROOT, 'docs/newsletter'))) });
  } catch (e) { console.error(e.message); process.exit(1); }
}
