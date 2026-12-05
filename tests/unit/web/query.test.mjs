import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, matchItem, tokenize, astToQuery, compileQuery, textTerms } from '../../../web/js/lib/query.js';
import { modelToQuery, queryToModel, activeCount } from '../../../web/js/lib/filter-model.js';

const NOW = new Date(2026, 11, 4, 12, 0, 0); // local noon, 4 Dec 2026
const iso = (d) => d.toISOString();
const sources = {
  'world-news-bbc-world': { id: 'world-news-bbc-world', name: 'BBC World', folder: 'World News' },
  'world-news-south-africa-news24': { id: 'world-news-south-africa-news24', name: 'News24', folder: 'World News/South Africa' },
  'video-veritasium': { id: 'video-veritasium', name: 'Veritasium', folder: 'Video' },
};
const base = {
  id: 'a1', sourceId: 'world-news-bbc-world', title: 'Climate summit agrees budget for adaptation',
  summary: 'Leaders in Belém reached a deal.', author: 'Jane Doe', published: iso(new Date(2026, 11, 4, 8)),
  type: 'article', tags: ['news', 'world'], media: null, hasTranscript: false, hasContent: true, image: null,
  lang: 'en', popularity: null, origin: null, cluster: { id: 'c1', size: 3, sources: [] },
  scores: { importance: 72, credibility: 85, flags: ['corroborated', 'trusted-source'], reasons: [] }, highlight: false,
};
const video = {
  ...base, id: 'v1', sourceId: 'video-veritasium', title: 'Why the sky is blue', type: 'video', tags: ['video', 'science'],
  media: { kind: 'youtube', url: 'x' }, hasTranscript: true, published: iso(new Date(2026, 11, 2, 9)),
  cluster: { id: 'c2', size: 1, sources: [] }, scores: { importance: 40, credibility: 70, flags: ['single-source'], reasons: [] },
};
const sa = {
  ...base, id: 's1', sourceId: 'world-news-south-africa-news24', title: 'Rand firms after SARB "surprise" cut', tags: ['news', 'south-africa', 'markets'],
  published: iso(new Date(2026, 11, 3, 18)), cluster: null, scores: { importance: 55, credibility: 30, flags: ['clickbait'], reasons: [] },
};
const state = { read: { a1: 1, s1: -5 }, starred: { v1: 10 }, later: { s1: 3 }, userTags: { v1: { tags: ['watch'], t: 1 } }, opens: { a1: 4 } };
const ctx = { now: NOW, state, sourcesById: sources, isNew: (it) => it.id === 'v1' };
const m = (q, it) => matchItem(parseQuery(q), it, ctx);

test('empty and whitespace queries match everything', () => {
  assert.deepEqual(parseQuery(''), { type: 'all' });
  assert.deepEqual(parseQuery('   '), { type: 'all' });
  assert.equal(m('', base), true);
});

test('free text is case and accent insensitive across title, summary, source and tags', () => {
  assert.equal(m('climate', base), true);
  assert.equal(m('CLIMATE budget', base), true);
  assert.equal(m('belem', base), true);
  assert.equal(m('bbc', base), true);
  assert.equal(m('world', base), true);
  assert.equal(m('football', base), false);
});

test('exact phrases need adjacency', () => {
  assert.equal(m('"summit agrees"', base), true);
  assert.equal(m('"agrees summit"', base), false);
});

test('title: only searches the title', () => {
  assert.equal(m('title:"budget"', base), true);
  assert.equal(m('title:belem', base), false);
  assert.equal(m('title:"adaptation"', base), true);
});

test('tag:, -tag: and user tags', () => {
  assert.equal(m('tag:news', base), true);
  assert.equal(m('tag:NEWS', base), true);
  assert.equal(m('-tag:sport', base), true);
  assert.equal(m('-tag:news', base), false);
  assert.equal(m('tag:watch', video), true);
  assert.equal(m('tag:sci*', video), true);
});

test('source: matches id, name substring and aggregator origin', () => {
  assert.equal(m('source:bbc', base), true);
  assert.equal(m('source:world-news-bbc-world', base), true);
  assert.equal(m('source:reuters', base), false);
  assert.equal(m('source:reuters', { ...base, origin: { name: 'Reuters', domain: 'reuters.com' } }), true);
});

test('folder: matches path and nested folders', () => {
  assert.equal(m('folder:"World News"', base), true);
  assert.equal(m('folder:"World News"', sa), true);
  assert.equal(m('folder:"World News/South Africa"', sa), true);
  assert.equal(m('folder:"World News/South Africa"', base), false);
  assert.equal(m('folder:video', video), true);
});

test('type:', () => {
  assert.equal(m('type:video', video), true);
  assert.equal(m('type:video', base), false);
  assert.equal(m('type:article', base), true);
  assert.equal(m('type:audio', { ...base, type: 'podcast' }), true);
});

test('is: read state, starred, later, new, tagged', () => {
  assert.equal(m('is:read', base), true);
  assert.equal(m('is:unread', base), false);
  assert.equal(m('is:unread', sa), true, 'negative timestamp is a tombstone');
  assert.equal(m('is:unread', video), true);
  assert.equal(m('is:starred', video), true);
  assert.equal(m('is:later', sa), true);
  assert.equal(m('is:saved', sa), true);
  assert.equal(m('is:new', video), true);
  assert.equal(m('is:new', base), false);
  assert.equal(m('is:tagged', video), true);
  assert.equal(m('is:bogus', base), false);
});

test('has: media, transcript, content, image', () => {
  assert.equal(m('has:media', video), true);
  assert.equal(m('has:media', base), false);
  assert.equal(m('has:transcript', video), true);
  assert.equal(m('has:content', base), true);
  assert.equal(m('has:image', base), false);
  assert.equal(m('has:video', video), true);
});

test('numeric comparisons cred, imp, size, pop, opens', () => {
  assert.equal(m('cred>60', base), true);
  assert.equal(m('cred<40', base), false);
  assert.equal(m('cred<40', sa), true);
  assert.equal(m('cred>=85', base), true);
  assert.equal(m('cred<=84', base), false);
  assert.equal(m('imp>70', base), true);
  assert.equal(m('imp>70', video), false);
  assert.equal(m('size>2', base), true);
  assert.equal(m('size>2', sa), false, 'missing cluster counts as size 1');
  assert.equal(m('size=1', sa), true);
  assert.equal(m('cred:>60', base), true);
  assert.equal(m('opens>3', base), true);
  assert.equal(m('pop>10', base), false);
});

test('after: and before: with absolute dates and relative spans', () => {
  assert.equal(m('after:2026-12-03', base), true);
  assert.equal(m('after:2026-12-03', video), false);
  assert.equal(m('before:2026-12-03', video), true);
  assert.equal(m('before:2026-12-03', base), false);
  assert.equal(m('after:1d', base), true);
  assert.equal(m('before:1d', video), true);
  assert.equal(m('after:12h', video), false);
  assert.equal(m('after:not-a-date', base), true, 'invalid date is ignored');
});

test('date: today, yesterday, week, month', () => {
  assert.equal(m('date:today', base), true);
  assert.equal(m('date:today', sa), false);
  assert.equal(m('date:yesterday', sa), true);
  assert.equal(m('date:week', video), true);
  assert.equal(m('date:month', video), true);
  assert.equal(m('date:2026-12-02', video), true);
  assert.equal(m('date:week', { ...base, published: iso(new Date(2026, 10, 1)) }), false);
});

test('OR between terms and precedence (OR binds tighter than AND)', () => {
  assert.equal(m('type:video OR tag:markets', video), true);
  assert.equal(m('type:video OR tag:markets', sa), true);
  assert.equal(m('type:video OR tag:markets', base), false);
  // climate AND (sky OR rand)
  assert.equal(m('climate sky OR rand', base), false);
  assert.equal(m('blue sky OR rand', video), true);
  assert.equal(m('a | type:video', video), true);
  const ast = parseQuery('a b OR c');
  assert.equal(ast.type, 'and');
  assert.equal(ast.children[1].type, 'or');
});

test('negation of text, groups and NOT keyword', () => {
  assert.equal(m('-climate', base), false);
  assert.equal(m('-climate', video), true);
  assert.equal(m('-(type:video OR tag:markets)', base), true);
  assert.equal(m('-(type:video OR tag:markets)', video), false);
  assert.equal(m('NOT type:video', video), false);
  assert.equal(m('(climate OR sky) cred>60', video), true);
});

test('unknown fields degrade to text; other fields', () => {
  assert.equal(m('foo:bar', base), false);
  assert.equal(m('lang:en', base), true);
  assert.equal(m('flag:clickbait', sa), true);
  assert.equal(m('flag:clickbait', base), false);
  assert.equal(m('author:doe', base), true);
});

test('invalid input never throws', () => {
  const junk = ['"', '((', ')))', '-', '- -', 'OR', 'OR OR a', 'tag:', 'cred>', 'cred>abc', '"unterminated phrase',
    '-(', '((((((((((((((((((((((((((((((a', 'is:', ':::', null, undefined, 42, {}, '\u0000\u0001', 'a'.repeat(5000), '-"x"', 'title:"'];
  for (const q of junk) {
    assert.doesNotThrow(() => parseQuery(q), `parse ${String(q).slice(0, 20)}`);
    assert.doesNotThrow(() => matchItem(parseQuery(q), base, ctx));
    assert.doesNotThrow(() => matchItem(parseQuery(q), {}, {}));
  }
  assert.equal(m('"unterminated phrase', base), false);
  assert.doesNotThrow(() => matchItem(parseQuery('climate'), null, ctx));
});

test('tokenize recognises quotes inside fields', () => {
  const t = tokenize('title:"rate cut" -tag:sport');
  assert.equal(t[0].field, 'title'); assert.equal(t[0].value, 'rate cut');
  assert.equal(t[1].neg, true); assert.equal(t[1].field, 'tag');
});

test('astToQuery round-trips', () => {
  for (const q of ['climate -tag:sport', 'type:video OR tag:markets', 'cred>60 imp>=70', 'title:"rate cut"', '-(a OR b) c']) {
    const a1 = parseQuery(q); const a2 = parseQuery(astToQuery(a1));
    assert.deepEqual(a2, a1, q);
  }
});

test('compileQuery and textTerms', () => {
  const f = compileQuery('tag:news climate');
  assert.equal(f(base, ctx), true);
  assert.deepEqual(textTerms(parseQuery('climate title:budget tag:x')), ['climate', 'budget']);
});

test('filter builder model <-> query', () => {
  const q = modelToQuery({ text: 'climate', tags: ['ai', 'tech'], notTags: ['crypto'], types: ['video'], cred: 60, imp: 0, size: 3, hasMedia: true, read: 'unread', starred: true });
  assert.equal(q, 'climate (tag:ai OR tag:tech) -tag:crypto type:video cred>=60 size>=3 has:media is:unread is:starred');
  const back = queryToModel(q);
  assert.deepEqual(back.tags, ['ai', 'tech']);
  assert.deepEqual(back.notTags, ['crypto']);
  assert.deepEqual(back.types, ['video']);
  assert.equal(back.cred, 60); assert.equal(back.size, 3); assert.equal(back.text, 'climate');
  assert.equal(back.read, 'unread'); assert.equal(back.starred, true); assert.equal(back.hasMedia, true);
  assert.equal(back.rest, '');
  assert.equal(modelToQuery(back), q);
  const odd = queryToModel('a OR b folder:"World News" before:7d');
  assert.deepEqual(odd.folders, ['World News']);
  assert.equal(odd.rest, '(a OR b) before:7d');
  assert.equal(activeCount(back), 10);
  assert.equal(modelToQuery({ folders: ['World News/South Africa'] }), 'folder:"World News/South Africa"');
  assert.doesNotThrow(() => queryToModel('(((')); 
});
