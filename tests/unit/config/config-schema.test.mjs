import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as yaml from 'js-yaml';
import { validateConfig } from '../../../web/js/lib/config-schema.js';
import { parseConfigText, lineForPath } from '../../../collector/lib/config.js';

const v = (o) => validateConfig(o);

test('feeds.yaml in the repo validates with zero errors and zero warnings', () => {
  const doc = yaml.load(readFileSync(new URL('../../../feeds.yaml', import.meta.url), 'utf8'));
  const r = v(doc);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.ok(r.config.sources.length >= 20);
  assert.equal(new Set(r.config.sources.map((s) => s.id)).size, r.config.sources.length);
});

test('defaults and settings normalisation', () => {
  const r = v({ folders: [{ name: 'A', sources: [{ url: 'https://a.com/feed' }] }] });
  assert.deepEqual(r.errors, []);
  assert.equal(r.config.settings.retention_days, 30);
  assert.equal(r.config.settings.max_items_per_source, 40);
  assert.equal(r.config.settings.transcripts, true);
  const s = r.config.sources[0];
  assert.equal(s.type, 'rss');
  assert.equal(s.enabled, true);
  assert.equal(s.folder, 'A');
  assert.equal(s.max_items, 40);
});

test('retention: warn when not 30/90, error outside 1..365', () => {
  assert.equal(v({ settings: { retention_days: 90 } }).warnings.filter((w) => w.path === 'settings.retention_days').length, 0);
  const w = v({ settings: { retention_days: 45 }, folders: [] });
  assert.equal(w.config.settings.retention_days, 45);
  assert.ok(w.warnings.some((x) => x.path === 'settings.retention_days'));
  for (const bad of [0, 400, -1, 'abc', 2.5]) {
    const e = v({ settings: { retention_days: bad } });
    assert.ok(e.errors.some((x) => x.path === 'settings.retention_days'), String(bad));
  }
});

test('other setting errors', () => {
  const e = v({ settings: { collect_time: '25:99', max_items_per_source: 0, transcripts: 'yes', title: 5 } });
  assert.deepEqual(e.errors.map((x) => x.path).sort(), ['settings.collect_time', 'settings.max_items_per_source', 'settings.title', 'settings.transcripts']);
  assert.equal(v({ settings: { collect_time: '4:05' } }).config.settings.collect_time, '04:05');
});

test('rules: invalid regex, bad action, missing match, tag normalisation', () => {
  const r = v({ rules: [{ name: 'a', match: '(' }, { match: 'x', action: 'nuke' }, { name: 'c' }, { name: 'ok', match: '\\bAI\\b', add_tags: ['AI Stuff'], action: 'highlight' }, { name: 'noop', match: 'x' }] });
  assert.equal(r.errors.length, 3);
  assert.match(r.errors[0].message, /not a valid regular expression/);
  assert.equal(r.errors[0].path, 'rules[0].match');
  assert.equal(r.errors[1].path, 'rules[1].action');
  assert.equal(r.errors[2].path, 'rules[2].match');
  assert.equal(r.config.rules.length, 2);
  assert.deepEqual(r.config.rules[0].add_tags, ['ai-stuff']);
  assert.equal(r.config.rules[0].action, 'highlight');
  assert.equal(r.config.rules[1].action, 'tag');
  assert.ok(r.warnings.some((w) => w.path === 'rules[4]'));
});

test('credibility lists are normalised to bare domains', () => {
  const r = v({ credibility: { trusted: ['https://www.Reuters.com/world', 'apnews.com'], satire: ['theonion.com'], bogus: [] } });
  assert.deepEqual(r.config.credibility.trusted, ['reuters.com', 'apnews.com']);
  assert.deepEqual(r.config.credibility.untrusted, []);
  assert.ok(r.warnings.some((w) => w.path === 'credibility.bogus'));
  assert.ok(v({ credibility: { trusted: 'reuters.com' } }).errors.length);
});

test('folder tags are inherited down the tree and merged with source tags', () => {
  const r = v({
    folders: [{ name: 'News', tags: ['News'], sources: [{ name: 'A', url: 'https://a.com/rss', tags: ['world', 'news'] }],
      folders: [{ name: 'SA', tags: ['south africa'], sources: [{ name: 'B', url: 'https://b.com/feed' }], folders: [{ name: 'Deep', sources: [{ name: 'C', url: 'https://c.com/feed' }] }] }] }],
  });
  assert.deepEqual(r.errors, []);
  const by = Object.fromEntries(r.config.sources.map((s) => [s.name, s]));
  assert.deepEqual(by.A.tags, ['news', 'world']);
  assert.deepEqual(by.B.tags, ['news', 'south-africa']);
  assert.deepEqual(by.C.tags, ['news', 'south-africa']);
  assert.equal(by.C.folder, 'News/SA/Deep');
  const tree = r.config.folders[0];
  assert.equal(tree.path, 'News');
  assert.equal(tree.children[0].path, 'News/SA');
  assert.equal(tree.children[0].children[0].sources.length, 1);
  assert.deepEqual(tree.sources, [by.A.id]);
});

test('ids: slug of folder path + name, explicit ids, duplicate handling', () => {
  const r = v({ folders: [{ name: 'World News', sources: [{ name: 'BBC', url: 'https://a.com/feed' }, { name: 'BBC', url: 'https://b.com/feed' }, { name: 'Z', id: 'my-id', url: 'https://c.com/feed' }, { name: 'Y', id: 'my-id', url: 'https://d.com/feed' }] }] });
  const ids = r.config.sources.map((s) => s.id);
  assert.equal(ids[0], 'world-news-bbc');
  assert.equal(ids[1], 'world-news-bbc-2');
  assert.equal(ids[2], 'my-id');
  assert.equal(ids[3], 'my-id-2');
  assert.ok(r.errors.some((e) => /duplicate id/.test(e.message)));
  assert.ok(r.warnings.some((w) => /already taken/.test(w.message)));
  assert.equal(new Set(ids).size, 4);
});

test('source errors are human and carry a path', () => {
  const r = v({ folders: [{ name: 'A', sources: [{ name: 'x' }] }, { name: 'B', sources: [{ name: 'y', url: 'ftp://x.com' }, { type: 'nope', url: 'https://x.com' }, { type: 'youtube', name: 'yt' }, { url: 'https://x.com', weight: 10, credibility: 101, max_items: 0, selectors: { title: 'h2' } }, 'junk'] }] });
  const byPath = Object.fromEntries(r.errors.map((e) => [e.path, e.message]));
  assert.match(byPath['folders[0].sources[0]'], /needs a url, or a type-specific key like channel:/);
  assert.match(byPath['folders[1].sources[0].url'], /not a valid http\(s\) URL/);
  assert.match(byPath['folders[1].sources[1].type'], /unknown type "nope"/);
  assert.match(byPath['folders[1].sources[2]'], /type youtube needs channel: or playlist:/);
  assert.match(byPath['folders[1].sources[3].weight'], /0\.5 and 3/);
  assert.match(byPath['folders[1].sources[3].credibility'], /0 and 100/);
  assert.match(byPath['folders[1].sources[3].max_items'], /between 1 and 500/);
  assert.match(byPath['folders[1].sources[3].selectors.item'], /selectors needs item/);
  assert.match(byPath['folders[1].sources[4]'], /must be a mapping/);
});

test('type detection from url and type-specific keys', () => {
  const r = v({ folders: [{ name: 'F', sources: [
    { url: 'https://www.youtube.com/@veritasium' }, { channel: '@Fireship' }, { search: 'The Daily' }, { repo: 'a/b' }, { subreddit: 'technology' },
    { url: 'https://example.substack.com' }, { query: 'climate' }, { type: 'hackernews' }, { url: 'https://example.com/blog' }, { url: 'https://example.com/feed.xml', enabled: false },
    { type: 'website', url: 'https://x.com', selectors: { item: '.card', title: '.t' } },
  ] }] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.config.sources.map((s) => s.type), ['youtube', 'youtube', 'podcast', 'github', 'reddit', 'substack', 'google-news', 'hackernews', 'website', 'rss', 'website']);
  assert.equal(r.config.sources[7].query, 'frontpage');
  assert.equal(r.config.sources[9].enabled, false);
  assert.equal(r.config.sources[10].selectors.item, '.card');
  assert.equal(r.config.sources[0].channel, '@veritasium');
});

test('never throws on junk input', () => {
  for (const junk of [null, undefined, 5, 'str', [], { folders: 'x' }, { folders: [null, 5, { name: 3 }] }, { settings: [] }, { rules: {} }, { folders: [{ name: 'a', sources: 'x' }] }]) {
    const r = v(junk);
    assert.ok(Array.isArray(r.errors) && Array.isArray(r.warnings) && r.config);
  }
  assert.ok(v(null).errors.length);
});

test('YAML loader maps errors to line numbers', () => {
  const text = `settings:\n  retention_days: 400\nfolders:\n  - name: A\n    sources:\n      - name: ok\n        url: https://a.com/feed\n      - name: bad\n  - name: B\n    sources:\n      - name: x\n        url: https://b.com\n        weight: 9\n`;
  const r = parseConfigText(text);
  const line = (p) => r.errors.find((e) => e.path === p)?.line;
  assert.equal(line('settings.retention_days'), 2);
  assert.equal(line('folders[0].sources[1]'), 8);
  assert.equal(line('folders[1].sources[0].weight'), 13);
  assert.equal(lineForPath(text, 'folders[0].name'), 4);
});

test('YAML syntax errors are reported, not thrown', () => {
  const r = parseConfigText('folders:\n  - name: [unclosed\n');
  assert.equal(r.config, null);
  assert.match(r.errors[0].message, /YAML syntax error/);
});

test('settings.gtm_id is optional and validated', () => {
  const v = (settings) => validateConfig({ settings, folders: [] });
  const absent = v({});
  assert.equal(absent.config.settings.gtm_id, undefined);
  assert.ok(!absent.errors.some((e) => e.path === 'settings.gtm_id'));
  assert.ok(!absent.warnings.some((w) => w.path === 'settings.gtm_id'));
  assert.equal(v({ gtm_id: 'GTM-TWFCLVQK' }).config.settings.gtm_id, 'GTM-TWFCLVQK');
  assert.equal(v({ gtm_id: 'G-ABC123XYZ' }).config.settings.gtm_id, 'G-ABC123XYZ');
  for (const bad of ['gtm-abc123', 'UA-1234-1', 'GTM-1', 42, 'GTM-abcd']) assert.ok(v({ gtm_id: bad }).errors.some((e) => e.path === 'settings.gtm_id'), String(bad));
});
