// Query language for the reader filter box (architecture.md section 7). Pure, no DOM.
//
//   climate -tag:sport tag:news source:bbc folder:News type:video
//   is:unread is:starred is:later has:media has:transcript
//   cred>60 cred<40 imp>70 size>2 after:2026-12-01 before:7d date:today|yesterday|week|month
//   "exact phrase"  title:"budget"  a OR b  (grouping)
//
// Precedence: OR binds tighter than the implicit AND, so `a b OR c` = a AND (b OR c).
// parseQuery never throws: unknown fields and broken syntax degrade to text terms.

import { resolveRange, parseLocalDate, parseSpan, startOfLocalDay, addLocalDays, itemTime } from './dates.js';

export const FIELDS = ['tag', 'source', 'folder', 'type', 'is', 'has', 'title', 'after', 'before',
  'date', 'lang', 'flag', 'author', 'site', 'id'];
export const NUM_FIELDS = { cred: 'credibility', credibility: 'credibility', imp: 'importance', importance: 'importance',
  size: 'size', coverage: 'size', pop: 'popularity', opens: 'opens' };
export const IS_VALUES = ['unread', 'read', 'starred', 'later', 'saved', 'highlight', 'new', 'tagged'];
export const HAS_VALUES = ['media', 'transcript', 'image', 'content', 'video', 'audio', 'tags', 'popularity'];

const EMPTY = Object.freeze({ type: 'all' });

/** Lower-case, strip diacritics. */
export function fold(s) {
  return String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// ---------- tokenizer ----------
// token: { t: 'word'|'lp'|'rp'|'or', neg, field, op, value, quoted }
export function tokenize(input) {
  const s = String(input ?? '');
  const out = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(') { out.push({ t: 'lp' }); i++; continue; }
    if (c === ')') { out.push({ t: 'rp' }); i++; continue; }
    if (c === '|') { out.push({ t: 'or' }); i++; continue; }
    let neg = false;
    if ((c === '-' || c === '!') && i + 1 < n && !/\s/.test(s[i + 1])) {
      neg = true; i++;
      if (s[i] === '(') { out.push({ t: 'lp', neg: true }); i++; continue; }
    }
    // read a raw term (handling quotes anywhere in it)
    let raw = ''; let quoted = false; let value = null;
    while (i < n && !/\s/.test(s[i]) && s[i] !== ')' && !(s[i] === '(' && raw === '')) {
      if (s[i] === '"') {
        quoted = true; i++;
        let q = '';
        while (i < n && s[i] !== '"') { q += s[i]; i++; }
        if (i < n) i++; // closing quote (missing quote = rest of string)
        value = (value ?? '') + q;
        raw += `"${q}"`;
        continue;
      }
      if (quoted) { value += s[i]; raw += s[i]; i++; continue; }
      raw += s[i]; i++;
    }
    if (!raw) { if (neg) continue; i++; continue; }
    if (!neg && !quoted && (raw === 'OR' || raw === '||')) { out.push({ t: 'or' }); continue; }
    if (!neg && !quoted && raw === 'AND') continue;
    if (!quoted && raw === 'NOT') { out.push({ t: 'not' }); continue; }
    out.push(classify(raw, neg, quoted, value));
  }
  return out;
}

function classify(raw, neg, quoted, qvalue) {
  // numeric comparisons: cred>60, imp>=70, size>2, cred:>60
  const num = /^([a-z]+):?(>=|<=|>|<|=)(-?\d+(?:\.\d+)?)$/i.exec(raw);
  if (num && NUM_FIELDS[num[1].toLowerCase()]) {
    return { t: 'word', neg, field: NUM_FIELDS[num[1].toLowerCase()], op: num[2], value: Number(num[3]), quoted: false };
  }
  const fm = /^([a-z]+):(.*)$/is.exec(raw);
  if (fm) {
    const field = fm[1].toLowerCase();
    if (FIELDS.includes(field)) {
      let v = fm[2];
      if (v.startsWith('"')) v = qvalue ?? v.replace(/"/g, '');
      if (v === '') return { t: 'word', neg, field: null, value: raw, quoted: false };
      return { t: 'word', neg, field, value: v, quoted };
    }
  }
  return { t: 'word', neg, field: null, value: quoted && raw.startsWith('"') ? (qvalue ?? '') : raw, quoted: quoted && raw.startsWith('"') };
}

// ---------- parser (recursive descent) ----------
// AST: { type: 'all' } | { type: 'and', children } | { type: 'or', children } | { type: 'not', child }
//      | { type: 'term', field, op?, value, quoted }

export function parseQuery(input) {
  try {
    const tokens = tokenize(input);
    let pos = 0;
    const peek = () => tokens[pos];

    const parseAnd = (depth) => {
      const kids = [];
      while (pos < tokens.length) {
        const tk = peek();
        if (tk.t === 'rp') { if (depth > 0) break; pos++; continue; } // stray ')' ignored
        if (tk.t === 'or') { pos++; continue; } // dangling OR
        const node = parseOr(depth);
        if (node) kids.push(node);
      }
      return kids.length === 0 ? EMPTY : kids.length === 1 ? kids[0] : { type: 'and', children: kids };
    };

    const parseOr = (depth) => {
      const first = parseUnary(depth);
      const kids = first ? [first] : [];
      while (pos < tokens.length && peek().t === 'or') {
        pos++;
        if (pos >= tokens.length || peek().t === 'rp' || peek().t === 'or') continue;
        const next = parseUnary(depth);
        if (next) kids.push(next);
      }
      if (kids.length === 0) return null;
      return kids.length === 1 ? kids[0] : { type: 'or', children: kids };
    };

    const parseUnary = (depth) => {
      const tk = peek();
      if (!tk) return null;
      if (tk.t === 'not') {
        pos++;
        const child = parseUnary(depth);
        return child ? { type: 'not', child } : null;
      }
      if (tk.t === 'lp') {
        pos++;
        const neg = tk.neg;
        const inner = depth > 20 ? EMPTY : parseAnd(depth + 1);
        if (peek()?.t === 'rp') pos++;
        if (inner.type === 'all') return null;
        return neg ? { type: 'not', child: inner } : inner;
      }
      if (tk.t === 'word') {
        pos++;
        const term = toTerm(tk);
        if (!term) return null;
        return tk.neg ? { type: 'not', child: term } : term;
      }
      pos++;
      return null;
    };

    return parseAnd(0);
  } catch {
    return EMPTY;
  }
}

function toTerm(tk) {
  if (tk.field && NUM_FIELDS_VALUES.has(tk.field)) {
    return { type: 'term', field: tk.field, op: tk.op, value: tk.value };
  }
  const value = String(tk.value ?? '');
  if (!tk.field) {
    const v = fold(value).trim();
    if (!v) return null;
    return { type: 'term', field: 'text', value: v, quoted: !!tk.quoted };
  }
  return { type: 'term', field: tk.field, value: tk.field === 'title' ? fold(value) : value, quoted: !!tk.quoted };
}
const NUM_FIELDS_VALUES = new Set(Object.values(NUM_FIELDS));

// ---------- matching ----------
// ctx: { now: Date|number, state, sourcesById: Map|object, isNew(item) }
// state helpers: state.read/starred/later maps where value > 0 = on.

function getSource(ctx, id) {
  const m = ctx?.sourcesById;
  if (!m) return null;
  return typeof m.get === 'function' ? m.get(id) : m[id];
}
const on = (map, id) => typeof map?.[id] === 'number' && map[id] > 0;

function itemTags(item, ctx) {
  const tags = Array.isArray(item.tags) ? item.tags.map(fold) : [];
  const u = ctx?.state?.userTags?.[item.id]?.tags;
  if (Array.isArray(u)) for (const t of u) tags.push(fold(t));
  return tags;
}

function haystack(item, ctx) {
  const src = getSource(ctx, item.sourceId);
  return fold([item.title, item.summary, item.author, src?.name, item.origin?.name,
    ...(item.tags || []), ...(ctx?.state?.userTags?.[item.id]?.tags || [])].filter(Boolean).join(' \u0001 '));
}

function cmp(a, op, b) {
  if (typeof a !== 'number' || Number.isNaN(a)) return false;
  switch (op) {
    case '>': return a > b; case '<': return a < b; case '>=': return a >= b; case '<=': return a <= b;
    case '=': return a === b; default: return false;
  }
}

function dateBound(value, now, isBefore) {
  const v = String(value).trim().toLowerCase();
  const n = new Date(typeof now === 'number' ? now : (now ?? Date.now()));
  if (v === 'today') return startOfLocalDay(n).getTime();
  if (v === 'yesterday') return addLocalDays(startOfLocalDay(n), -1).getTime();
  const span = parseSpan(v);
  if (span !== null) return n.getTime() - span;
  const d = parseLocalDate(v);
  if (d) return d.getTime();
  const t = Date.parse(value);
  if (!Number.isNaN(t)) return t;
  return isBefore ? Infinity : -Infinity; // invalid -> no constraint
}

function matchTerm(term, item, ctx) {
  const f = term.field;
  const val = term.value;
  switch (f) {
    case 'text': {
      const h = haystack(item, ctx);
      if (term.quoted) return h.includes(val);
      return val.split(/\s+/).every((w) => h.includes(w));
    }
    case 'title': return fold(item.title).includes(val);
    case 'tag': {
      const v = fold(val);
      const tags = itemTags(item, ctx);
      if (v.endsWith('*')) return tags.some((t) => t.startsWith(v.slice(0, -1)));
      return tags.includes(v);
    }
    case 'source': {
      const v = fold(val);
      const src = getSource(ctx, item.sourceId);
      return fold(item.sourceId) === v || fold(item.sourceId).includes(v) || fold(src?.name).includes(v)
        || fold(item.origin?.name).includes(v) || fold(item.origin?.domain).includes(v);
    }
    case 'site': {
      const v = fold(val);
      try { return new URL(item.url).hostname.toLowerCase().includes(v) || fold(item.origin?.domain).includes(v); } catch { return false; }
    }
    case 'folder': {
      const v = fold(val).replace(/\/+$/, '');
      const src = getSource(ctx, item.sourceId);
      const p = fold(src?.folder || '');
      return p === v || p.startsWith(`${v}/`) || p.split('/').includes(v);
    }
    case 'type': {
      const v = fold(val);
      if (v === 'audio') return item.type === 'podcast' || item.media?.kind === 'audio';
      return fold(item.type) === v || (v === 'video' && item.media?.kind === 'youtube');
    }
    case 'lang': return fold(item.lang || '').startsWith(fold(val));
    case 'flag': return (item.scores?.flags || []).map(fold).includes(fold(val));
    case 'author': return fold(item.author).includes(fold(val));
    case 'id': return item.id === val;
    case 'is': {
      const v = fold(val); const st = ctx?.state;
      switch (v) {
        case 'unread': return !on(st?.read, item.id);
        case 'read': return on(st?.read, item.id);
        case 'starred': return on(st?.starred, item.id);
        case 'later': return on(st?.later, item.id);
        case 'saved': return on(st?.starred, item.id) || on(st?.later, item.id);
        case 'highlight': return !!item.highlight;
        case 'new': return typeof ctx?.isNew === 'function' ? !!ctx.isNew(item) : false;
        case 'tagged': return (st?.userTags?.[item.id]?.tags || []).length > 0;
        default: return false;
      }
    }
    case 'has': {
      const v = fold(val);
      switch (v) {
        case 'media': return !!item.media;
        case 'transcript': return !!item.hasTranscript;
        case 'image': return !!item.image || !!item.media?.thumbnail;
        case 'content': return !!item.hasContent;
        case 'video': return item.type === 'video' || ['youtube', 'video'].includes(item.media?.kind);
        case 'audio': return item.type === 'podcast' || item.media?.kind === 'audio';
        case 'tags': return (ctx?.state?.userTags?.[item.id]?.tags || []).length > 0;
        case 'popularity': return !!item.popularity;
        default: return false;
      }
    }
    case 'credibility': return cmp(item.scores?.credibility, term.op, val);
    case 'importance': return cmp(item.scores?.importance, term.op, val);
    case 'size': return cmp(item.cluster?.size ?? 1, term.op, val);
    case 'popularity': return cmp(item.popularity?.score ?? 0, term.op, val);
    case 'opens': return cmp(ctx?.state?.opens?.[item.id] ?? 0, term.op, val);
    case 'after': return itemTime(item) >= dateBound(val, ctx?.now, false);
    case 'before': return itemTime(item) < dateBound(val, ctx?.now, true);
    case 'date': {
      const map = { week: '7d', month: '30d', today: 'today', yesterday: 'yesterday', '7d': '7d', '30d': '30d' };
      const key = map[fold(val)];
      if (!key) {
        const d = parseLocalDate(val);
        if (!d) return true;
        const t = itemTime(item);
        return t >= d.getTime() && t < addLocalDays(d, 1).getTime();
      }
      const r = resolveRange(key, ctx?.now ? new Date(ctx.now) : new Date());
      const t = itemTime(item);
      return t >= r.from.getTime() && (!r.to || t < r.to.getTime());
    }
    default: return true;
  }
}

export function matchItem(ast, item, ctx = {}) {
  try {
    if (!ast || !item) return !!item;
    switch (ast.type) {
      case 'all': return true;
      case 'and': return ast.children.every((c) => matchItem(c, item, ctx));
      case 'or': return ast.children.some((c) => matchItem(c, item, ctx));
      case 'not': return !matchItem(ast.child, item, ctx);
      case 'term': return matchTerm(ast, item, ctx);
      default: return true;
    }
  } catch {
    return false;
  }
}

/** Convenience: compile once, match many. */
export function compileQuery(str) {
  const ast = parseQuery(str);
  return (item, ctx) => matchItem(ast, item, ctx);
}

export function isEmptyQuery(ast) { return !ast || ast.type === 'all'; }

/** Collect free-text terms (for highlighting matches). */
export function textTerms(ast, out = []) {
  if (!ast) return out;
  if (ast.type === 'term' && (ast.field === 'text' || ast.field === 'title')) out.push(ast.value);
  if (ast.children) ast.children.forEach((c) => textTerms(c, out));
  return out;
}

/** Quote a value for use in a query when needed. */
export function quoteValue(v) {
  const s = String(v ?? '');
  return /[\s"()]/.test(s) || s === '' ? `"${s.replace(/"/g, '')}"` : s;
}

const REV_NUM = { credibility: 'cred', importance: 'imp', size: 'size', popularity: 'pop', opens: 'opens' };

/** Serialise an AST back to query text (normalised form). */
export function astToQuery(ast, top = true) {
  if (!ast) return '';
  switch (ast.type) {
    case 'all': return '';
    case 'term': {
      if (REV_NUM[ast.field]) return `${REV_NUM[ast.field]}${ast.op}${ast.value}`;
      if (ast.field === 'text') return ast.quoted || /[\s()"]/.test(ast.value) ? `"${ast.value.replace(/"/g, '')}"` : ast.value;
      return `${ast.field}:${ast.quoted || /[\s()"]/.test(ast.value) ? `"${String(ast.value).replace(/"/g, '')}"` : ast.value}`;
    }
    case 'not': {
      const inner = astToQuery(ast.child, false);
      return ast.child.type === 'term' ? `-${inner}` : `-(${inner.replace(/^\(|\)$/g, '')})`;
    }
    case 'or': {
      const s = ast.children.map((c) => astToQuery(c, false)).join(' OR ');
      return top ? s : `(${s})`;
    }
    case 'and': {
      const s = ast.children.map((c) => astToQuery(c, false)).join(' ');
      return top ? s : `(${s})`;
    }
    default: return '';
  }
}
