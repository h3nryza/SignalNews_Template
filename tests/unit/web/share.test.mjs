import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareUrl, normalizeInstance, shareClipboardText, SHARE_TARGETS } from '../../../web/js/lib/share.js';

const it = { url: 'https://example.com/a?b=1&c=2', title: 'Rand firms & bonds rally' };
const qs = (u) => new URL(u).searchParams;

test('every documented target is listed', () => {
  const ids = SHARE_TARGETS.map((t) => t.id);
  for (const id of ['x', 'facebook', 'linkedin', 'reddit', 'whatsapp', 'telegram', 'bluesky', 'mastodon', 'email', 'hackernews', 'medium', 'copy']) assert.ok(ids.includes(id), id);
});

test('intent URLs encode title and url', () => {
  assert.equal(qs(shareUrl('x', it)).get('url'), it.url);
  assert.equal(qs(shareUrl('x', it)).get('text'), it.title);
  assert.equal(qs(shareUrl('facebook', it)).get('u'), it.url);
  assert.equal(qs(shareUrl('linkedin', it)).get('url'), it.url);
  assert.equal(qs(shareUrl('reddit', it)).get('title'), it.title);
  assert.equal(qs(shareUrl('whatsapp', it)).get('text'), `${it.title} ${it.url}`);
  assert.equal(qs(shareUrl('telegram', it)).get('url'), it.url);
  assert.equal(qs(shareUrl('bluesky', it)).get('text'), `${it.title} ${it.url}`);
  assert.equal(qs(shareUrl('hackernews', it)).get('u'), it.url);
  assert.equal(qs(shareUrl('hackernews', it)).get('t'), it.title);
  assert.ok(shareUrl('x', it).startsWith('https://x.com/intent/post?'));
  assert.ok(!shareUrl('x', it).includes('&c=2'), 'inner query string is encoded');
});

test('email builds a mailto with subject and body', () => {
  const u = shareUrl('email', { ...it, text: 'Summary here' });
  assert.ok(u.startsWith('mailto:?subject='));
  assert.ok(decodeURIComponent(u).includes('Summary here\n\nhttps://example.com/a?b=1&c=2'));
});

test('mastodon needs a valid instance', () => {
  assert.equal(shareUrl('mastodon', it), null);
  assert.equal(shareUrl('mastodon', it, { instance: 'not an instance' }), null);
  const u = shareUrl('mastodon', it, { instance: 'https://Mastodon.Social/home' });
  assert.ok(u.startsWith('https://mastodon.social/share?text='));
  assert.equal(normalizeInstance('@me@hachyderm.io'), 'hachyderm.io');
  assert.equal(normalizeInstance(''), null);
  assert.equal(normalizeInstance('javascript:alert(1)'), null);
});

test('medium has no intent: open the editor and copy text', () => {
  assert.equal(shareUrl('medium', it), 'https://medium.com/new-story');
  assert.equal(shareClipboardText(it), `${it.title}\n${it.url}`);
  assert.equal(shareUrl('nope', it), null);
});

test('builders tolerate missing fields', () => {
  for (const t of SHARE_TARGETS) assert.doesNotThrow(() => shareUrl(t.id, {}));
  assert.doesNotThrow(() => shareUrl('x'));
});

import { toMarkdown, obsidianUrl, safeFileName, SHARE_GROUPS } from '../../../web/js/lib/share.js';

const story = {
  title: 'Rand [firms] & bonds rally', url: 'https://example.com/a?b=1&c=2', summary: 'Short summary.\nSecond line.', published: '2026-12-03T10:00:00Z',
  tags: ['markets', 'ai'], scores: { credibility: 82, flags: ['corroborated', 'trusted-source'] },
};
const mdCtx = { source: 'Example News', flagLabels: { corroborated: ['Corroborated'], 'trusted-source': ['Trusted source'] }, tags: ['read-later', 'ai'] };

test('share groups: Share, Save to, Copy', () => {
  assert.deepEqual(SHARE_GROUPS.map((g) => g.label), ['Share', 'Save to', 'Copy']);
  const by = (g) => SHARE_TARGETS.filter((t) => t.group === g).map((t) => t.id);
  assert.deepEqual(by('save'), ['obsidian']);
  assert.deepEqual(by('copy'), ['copy', 'markdown']);
  assert.equal(by('share').length, 11);
  assert.equal(SHARE_TARGETS.every((t) => SHARE_GROUPS.some((g) => g.id === t.group) && t.icon.startsWith('i-')), true);
  assert.equal(shareUrl('notion', story), null);
});

test('toMarkdown has title, link, source, date, summary, tags and trust line', () => {
  const md = toMarkdown(story, mdCtx);
  assert.match(md, /^# Rand \[firms\] & bonds rally\n/);
  assert.ok(md.includes('[Rand \\[firms\\] & bonds rally](https://example.com/a?b=1&c=2)'));
  assert.ok(md.includes('**Source:** Example News · **Date:** 2026-12-03'));
  assert.ok(md.includes('Short summary.\nSecond line.'));
  assert.ok(md.includes('**Tags:** #markets #ai #read-later'), 'tags de-duplicated');
  assert.ok(md.includes('Trust: credibility 82/100 (Corroborated, Trusted source)'));
  assert.ok(md.endsWith('\n'));
});

test('toMarkdown tolerates sparse items', () => {
  assert.doesNotThrow(() => toMarkdown());
  const md = toMarkdown({ title: 'T', url: 'https://x.org' });
  assert.ok(!md.includes('Trust:') && !md.includes('Tags:') && !md.includes('Date:'));
});

test('safeFileName strips forbidden characters and caps length', () => {
  assert.equal(safeFileName('a/b\\c:d*e?f"g<h>i|j'), 'a b c d e f g h i j');
  assert.equal(safeFileName('   '), 'Untitled');
  assert.equal(safeFileName('x'.repeat(300)).length, 120);
  assert.equal(safeFileName('Ends with dot.'), 'Ends with dot');
});

test('obsidianUrl: vault, default folder, file and content', () => {
  const u = new URL(obsidianUrl(story, { vault: 'My Vault', markdown: 'hello' }));
  assert.equal(u.protocol, 'obsidian:');
  assert.equal(u.hostname, 'new');
  assert.equal(u.searchParams.get('vault'), 'My Vault');
  assert.equal(u.searchParams.get('file'), 'SignalNews/Rand [firms] & bonds rally');
  assert.equal(u.searchParams.get('content'), 'hello');
  assert.equal(new URL(obsidianUrl(story, { folder: 'Reading/News' })).searchParams.get('file'), 'Reading/News/Rand [firms] & bonds rally');
  assert.equal(new URL(obsidianUrl(story, { folder: '' })).searchParams.get('file'), 'Rand [firms] & bonds rally');
});

test('obsidianUrl omits vault when none is set', () => {
  const raw = obsidianUrl(story, {});
  assert.ok(!raw.includes('vault='));
  assert.ok(raw.startsWith('obsidian://new?file='));
  assert.equal(new URL(obsidianUrl(story, { vault: '  ' })).searchParams.has('vault'), false);
});

test('obsidianUrl truncates long notes to under 6000 chars and keeps the link', () => {
  const big = { ...story, summary: 'Long paragraph with ünïcode and emoji \u{1F600}. '.repeat(600) };
  const raw = obsidianUrl(big, { vault: 'V', ctx: mdCtx });
  assert.ok(raw.length <= 6000, String(raw.length));
  const content = new URL(raw).searchParams.get('content');
  assert.ok(content.includes(big.url), 'link kept');
  assert.ok(content.includes('(shortened)'));
  assert.doesNotThrow(() => decodeURIComponent(raw.split('content=')[1]));
  const emoji = obsidianUrl({ ...story, summary: '\u{1F600}'.repeat(5000) }, {});
  assert.ok(emoji.length <= 6000 && new URL(emoji).searchParams.get('content').length > 0);
  assert.ok(obsidianUrl(big, { maxLength: 400 }).length <= 400 || obsidianUrl(big, { maxLength: 400 }).includes(encodeURIComponent(big.url)));
});
