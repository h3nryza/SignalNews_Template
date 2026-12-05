#!/usr/bin/env node
// SignalNews collector CLI.
//   node collector/index.js --config feeds.yaml --out data [--validate] [--only <sourceId>] [--concurrency N] [--offline]
import path from 'node:path';
import { loadConfig, formatIssue } from './lib/config.js';
import { runCollector } from './lib/pipeline.js';

function parseArgs(argv) {
  const a = { config: 'feeds.yaml', out: 'data', validate: false, only: null, concurrency: 6, offline: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--config') a.config = v();
    else if (k === '--out') a.out = v();
    else if (k === '--validate') a.validate = true;
    else if (k === '--only') a.only = v();
    else if (k === '--concurrency') a.concurrency = Math.max(1, Number(v()) || 6);
    else if (k === '--offline') a.offline = true;
    else if (k === '-h' || k === '--help') a.help = true;
    else { console.error(`unknown option ${k}`); a.help = true; a.bad = true; }
  }
  return a;
}

const pad = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s).padEnd(n));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: node collector/index.js --config feeds.yaml --out data [--validate] [--only <sourceId>] [--concurrency N] [--offline]');
    return args.bad ? 2 : 0;
  }
  const { config, errors, warnings } = await loadConfig(args.config);
  for (const w of warnings) console.warn(formatIssue(args.config, w, 'warning'));
  if (errors.length) {
    for (const e of errors) console.error(formatIssue(args.config, e, 'error'));
    console.error(`\n${args.config} is not valid (${errors.length} error${errors.length === 1 ? '' : 's'}).`);
    return 1;
  }
  if (args.validate) {
    console.log(`${args.config} is valid: ${config.sources.length} sources in ${countFolders(config.folders)} folders, ${config.rules.length} rules, retention ${config.settings.retention_days} days.`);
    return 0;
  }
  const out = path.resolve(args.out);
  const { index, results, summary } = await runCollector({
    config, outDir: out, only: args.only, concurrency: args.concurrency, offline: args.offline,
    log: (m) => console.warn(`note: ${m}`),
  });
  const rows = results.filter((r) => !r.notRun);
  console.log(`\n${pad('SOURCE', 40)} ${pad('TYPE', 11)} ${pad('STATUS', 8)} ${pad('ITEMS', 6)} ${pad('MS', 6)} NOTE`);
  console.log('-'.repeat(100));
  for (const r of rows) {
    const note = r.error ?? r.warnings?.[0] ?? '';
    console.log(`${pad(r.id, 40)} ${pad(r.type, 11)} ${pad(r.status, 8)} ${pad(r.items.length, 6)} ${pad(r.ms, 6)} ${String(note).slice(0, 80)}`);
  }
  console.log('-'.repeat(100));
  console.log(`${summary.ok} ok, ${summary.failed} failed, ${summary.skipped} skipped | ${index.stats.items} items retained in ${index.days.length} days | ${(index.stats.durationMs / 1000).toFixed(1)}s | wrote ${out}`);
  if (summary.attempted > 0 && summary.ok === 0) {
    console.error('every source failed; check your network connection');
    return 3;
  }
  return 0;
}

function countFolders(list) { return list.reduce((n, f) => n + 1 + countFolders(f.children ?? []), 0); }

main().then((code) => { process.exitCode = code; }, (e) => { console.error(e.stack || e.message); process.exitCode = 1; });
