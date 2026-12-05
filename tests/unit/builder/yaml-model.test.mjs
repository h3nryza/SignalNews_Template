import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from '../../../web/vendor/js-yaml.mjs';
import * as M from '../../../web/js/lib/yaml-model.js';
import { validateConfig } from '../../../web/js/lib/config-schema.js';

const feedsText = readFileSync(new URL('../../../feeds.yaml', import.meta.url), 'utf8');

test('feeds.yaml round-trips: load -> toYaml -> load is deep-equal', () => {
  const { config, error } = M.fromYaml(feedsText);
  assert.equal(error, null);
  const out = M.toYaml(config);
  const a = yaml.load(feedsText);
  const b = yaml.load(out);
  const norm = M.cleanConfig(M.parseConfigObject(a));
  assert.deepEqual(b.settings, a.settings);
  assert.deepEqual(b.rules, a.rules);
  assert.deepEqual(b.credibility, a.credibility);
  assert.deepEqual(b.folders.map((f) => f.name), a.folders.map((f) => f.name));
  assert.deepEqual(b, norm);
  // and the file we produce still validates cleanly
  const v = validateConfig(b);
  assert.deepEqual(v.errors, []);
  // second pass is stable
  assert.equal(M.toYaml(M.fromYaml(out).config), out);
});

test('toYaml writes a comment header, flow tags and quoted collect_time', () => {
  const out = M.toYaml(M.fromYaml(feedsText).config);
  assert.match(out, /^# SignalNews subscriptions/);
  assert.match(out, /collect_time: "04:00"/);
  assert.match(out, /tags: \[world, us\]/);
  assert.match(out, /channel: "@veritasium"/);
});

test('fromYaml reports errors with a line number instead of throwing', () => {
  const r = M.fromYaml('settings:\n  title: [oops\nfolders: []');
  assert.equal(r.config, null);
  assert.ok(r.error.message);
  assert.ok(r.error.line >= 1);
  assert.equal(M.fromYaml('- a\n- b').config, null);
  assert.deepEqual(M.cleanConfig(M.fromYaml('').config).folders, []);
});

test('awkward strings survive a round trip', () => {
  const cfg = M.emptyConfig();
  const f = M.addFolder(cfg, { name: 'Odd: "name" #1', tags: ['a,b', 'c d'] });
  M.addSource(cfg, f._id, { name: "It's: a [test]", url: 'https://x.example/feed?a=1&b=2#frag', query: 'true', tags: ['yes', '123'] });
  M.addRule(cfg, { name: 'Esc', match: '\\b(AI|LLM)\\b', add_tags: ['ai'] });
  const text = M.toYaml(cfg);
  const back = M.cleanConfig(M.fromYaml(text).config);
  assert.deepEqual(back, M.cleanConfig(cfg));
  assert.equal(back.folders[0].sources[0].query, 'true');
});

test('cleanConfig drops ids and empties, keeps enabled:false and unknown keys', () => {
  const cfg = M.parseConfigObject({ settings: { title: 'T', site_url: '' }, folders: [{ name: 'F', color: 'red', sources: [{ name: 'S', url: 'https://a.b/feed', enabled: false, tags: [], future_key: 1 }] }] });
  const c = M.cleanConfig(cfg);
  assert.equal(c.settings.site_url, undefined);
  assert.equal(c.folders[0].color, 'red');
  assert.deepEqual(c.folders[0].sources[0], { name: 'S', url: 'https://a.b/feed', future_key: 1, enabled: false });
  assert.ok(!JSON.stringify(c).includes('_id'));
});

function sample() {
  const cfg = M.emptyConfig();
  const a = M.addFolder(cfg, { name: 'A' });
  const b = M.addFolder(cfg, { name: 'B' });
  const sub = M.addFolder(cfg, { name: 'Sub', parentId: a._id });
  const s1 = M.addSource(cfg, a._id, { name: 's1', url: 'https://1.example/feed' });
  const s2 = M.addSource(cfg, a._id, { name: 's2', url: 'https://2.example/feed' });
  const s3 = M.addSource(cfg, b._id, { name: 's3', url: 'https://3.example/feed' });
  return { cfg, a, b, sub, s1, s2, s3 };
}

test('add / move / remove sources', () => {
  const { cfg, a, b, s1, s2, s3 } = sample();
  assert.deepEqual(a.sources.map((s) => s.name), ['s1', 's2']);
  assert.equal(M.moveSource(cfg, s1._id, 1), true);
  assert.deepEqual(a.sources.map((s) => s.name), ['s2', 's1']);
  assert.equal(M.moveSource(cfg, s1._id, 1), false, 'cannot move past the end');
  assert.equal(M.moveSourceTo(cfg, s1._id, b._id, 0), true);
  assert.deepEqual(b.sources.map((s) => s.name), ['s1', 's3']);
  assert.equal(M.moveSourceTo(cfg, s2._id, a._id, 1), true, 'reorder inside the same folder');
  assert.equal(M.removeSource(cfg, s3._id).name, 's3');
  assert.equal(M.findSource(cfg, s3._id), null);
  assert.equal(M.duplicateSource(cfg, s2._id).name, 's2 (copy)');
  assert.equal(M.allSources(cfg).length, 3);
});

test('add / rename / move / remove folders, nesting and cycles', () => {
  const { cfg, a, b, sub } = sample();
  assert.equal(M.countSources(a), 2);
  M.renameFolder(cfg, b._id, '  Bee ');
  assert.equal(b.name, 'Bee');
  assert.equal(M.moveFolder(cfg, b._id, -1), true);
  assert.deepEqual(cfg.folders.map((f) => f.name), ['Bee', 'A']);
  assert.deepEqual(M.folderPath(cfg, sub._id), ['A', 'Sub']);
  assert.equal(M.reparentFolder(cfg, a._id, sub._id), false, 'folder cannot move into its own child');
  assert.equal(M.reparentFolder(cfg, sub._id, null), true);
  assert.deepEqual(cfg.folders.map((f) => f.name), ['Bee', 'A', 'Sub']);
  assert.equal(M.removeFolder(cfg, a._id).name, 'A');
  assert.equal(M.flatFolders(cfg).length, 2);
});

test('addSource creates an Inbox folder when none exist; tags and bulk tag', () => {
  const cfg = M.emptyConfig();
  const s = M.addSource(cfg, null, { name: 'x', url: 'https://x.example/rss', tags: ['t1'] });
  assert.equal(cfg.folders[0].name, 'Inbox');
  M.bulkTag(cfg, [s._id], ['t2', 't1']);
  assert.deepEqual(s.tags, ['t1', 't2']);
  M.bulkTag(cfg, [s._id], ['t1'], 'remove');
  assert.deepEqual(s.tags, ['t2']);
  assert.deepEqual(M.allTags(cfg), [{ tag: 't2', count: 1 }]);
});

test('rules: add, move, remove', () => {
  const cfg = M.emptyConfig();
  const r1 = M.addRule(cfg, { name: 'one', match: 'a' });
  const r2 = M.addRule(cfg, { name: 'two', match: 'b', action: 'hide' });
  M.moveRule(cfg, r2._id, -1);
  assert.deepEqual(cfg.rules.map((r) => r.name), ['two', 'one']);
  M.removeRule(cfg, r1._id);
  assert.equal(cfg.rules.length, 1);
});

test('mergeFolders merges by name and skips duplicate urls', () => {
  const cfg = M.fromYaml(feedsText).config;
  const before = M.allSources(cfg).length;
  const res = M.mergeFolders(cfg, [
    { name: 'Technology', sources: [{ name: 'Dup', url: 'https://www.theverge.com/rss/index.xml' }, { name: 'New', url: 'https://new.example/rss' }], folders: [] },
    { name: 'Fresh', sources: [{ name: 'F', url: 'https://f.example/rss' }], folders: [] },
  ]);
  assert.deepEqual(res, { added: 2, skipped: 1 });
  assert.equal(M.allSources(cfg).length, before + 2);
  assert.equal(cfg.folders.filter((f) => f.name === 'Technology').length, 1);
});

test('diffConfigs counts semantic changes', () => {
  const base = M.fromYaml(feedsText).config;
  assert.equal(M.diffConfigs(base, M.fromYaml(feedsText).config).count, 0);
  const next = M.fromYaml(feedsText).config;
  next.settings.retention_days = 90;
  M.addSource(next, next.folders[0]._id, { name: 'Added', url: 'https://added.example/rss' });
  M.removeFolder(next, next.folders[2]._id);
  next.credibility.trusted.push('reuters.com');
  const d = M.diffConfigs(base, next);
  const kinds = d.changes.map((c) => `${c.kind}:${c.area}`);
  assert.ok(kinds.includes('changed:settings'));
  assert.ok(kinds.includes('added:sources'));
  assert.ok(kinds.includes('removed:folders'));
  assert.ok(kinds.includes('removed:sources'));
  assert.ok(kinds.includes('added:credibility'));
  assert.equal(d.count, d.changes.length);
});

test('resolvePath maps validator paths back to model ids', () => {
  const cfg = M.fromYaml(feedsText).config;
  const sa = cfg.folders[0].folders[0].sources[1];
  assert.deepEqual(M.resolvePath(cfg, 'folders[0].folders[0].sources[1].url'), { kind: 'source', id: sa._id, field: 'url' });
  assert.deepEqual(M.resolvePath(cfg, 'folders[3].sources[0].selectors.item'), { kind: 'source', id: cfg.folders[3].sources[0]._id, field: 'selectors.item' });
  assert.deepEqual(M.resolvePath(cfg, 'rules[1].match'), { kind: 'rule', id: cfg.rules[1]._id, field: 'match' });
  assert.deepEqual(M.resolvePath(cfg, 'settings.repo'), { kind: 'settings', field: 'repo' });
  assert.equal(M.resolvePath(cfg, 'folders[0]').id, cfg.folders[0]._id);
  assert.equal(M.resolvePath(cfg, 'folders[99].name').kind, 'folders');
  assert.equal(M.resolvePath(cfg, ''), null);
});

test('settings.gtm_id round-trips through the builder model', () => {
  const { config } = M.fromYaml('settings:\n  gtm_id: GTM-TWFCLVQK\nfolders: []\n');
  assert.equal(config.settings.gtm_id, 'GTM-TWFCLVQK');
  const out = M.toYaml(config);
  assert.match(out, /gtm_id: GTM-TWFCLVQK/);
  assert.equal(yaml.load(out).settings.gtm_id, 'GTM-TWFCLVQK');
});
