// Pure helpers for the mission log (docs/log.md) -> news entries -> weekly issues.
// No I/O here; scripts/build.mjs and scripts/newsletter.mjs do the reading and writing.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

const FIELD_RE = /\*\*\s*(Agent|Session|Date|Area)\s*:\s*\*\*\s*([^·|\n]*?)\s*(?=(?:[·|]\s*\*\*)|$)/gi;

function cleanValue(v) {
  return String(v ?? '').replace(/^[`'"\s]+|[`'"\s]+$/g, '').trim();
}

/** Normalise odd date spellings to YYYY-MM-DD; returns '' when hopeless. */
export function normaliseDate(raw) {
  const s = cleanValue(raw);
  let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/);
  if (m) {
    const mi = MONTHS.findIndex((n) => n.toLowerCase().startsWith(m[2].slice(0, 3).toLowerCase()));
    if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

/**
 * Parse docs/log.md. Tolerant: missing meta fields become '', entries without a
 * headline are dropped, stray `---` rules and CRLF line endings are fine.
 * @returns {{headline:string, agent:string, session:string, date:string, area:string, dateline:string, bodyMd:string}[]}
 */
export function parseLog(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let cur = null;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && line.match(/^#{3}\s+(.+?)\s*#*\s*$/);
    if (h) {
      cur = { headline: h[1].replace(/\*\*|__/g, '').trim(), lines: [] };
      blocks.push(cur);
    } else if (!inFence && (/^#{1,2}\s/.test(line) || /^#{3,6}\s*$/.test(line))) {
      cur = null; // a new top-level section ends the entry
    } else if (cur) {
      cur.lines.push(line);
    }
  }

  const entries = [];
  for (const b of blocks) {
    if (!b.headline) continue;
    // drop trailing rules/blank lines
    while (b.lines.length && /^\s*(-{3,}|\*{3,}|_{3,})?\s*$/.test(b.lines[b.lines.length - 1])) b.lines.pop();
    let i = 0;
    while (i < b.lines.length && !b.lines[i].trim()) i++;
    let meta = {};
    // meta line: first non-empty line that contains an **Agent:**-style field
    const metaIdx = b.lines.findIndex((l, idx) => idx >= i && /\*\*\s*(Agent|Date|Area|Session)\s*:/i.test(l));
    let rest = b.lines;
    if (metaIdx >= 0 && metaIdx - i <= 3) {
      const metaLine = b.lines[metaIdx];
      for (const m of metaLine.matchAll(FIELD_RE)) meta[m[1].toLowerCase()] = cleanValue(m[2]);
      rest = [...b.lines.slice(0, metaIdx), ...b.lines.slice(metaIdx + 1)];
    }
    let body = rest.join('\n').replace(/^\s*\n+/, '').replace(/\s+$/, '');
    let dateline = '';
    const dl = body.match(/^\*\*([^*\n]{3,120}?)\*\*\s*[-–—:]\s*/);
    if (dl) {
      dateline = dl[1].trim();
      body = body.slice(dl[0].length);
    }
    const date = normaliseDate(meta.date) || normaliseDate(dateline);
    entries.push({
      headline: b.headline,
      agent: meta.agent || 'Unknown',
      session: meta.session || '',
      date,
      area: (meta.area || 'programme').toLowerCase(),
      dateline,
      bodyMd: body,
    });
  }
  return entries;
}

function pad(n) { return String(n).padStart(2, '0'); }

/** ISO-8601 week of a YYYY-MM-DD date (UTC arithmetic). */
export function isoWeekOf(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return { year, week, key: `${year}-W${pad(week)}` };
}

/** Monday and Sunday (YYYY-MM-DD) of an ISO week. */
export function isoWeekRange(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const mondayW1 = new Date(jan4);
  mondayW1.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1));
  const start = new Date(mondayW1);
  start.setUTCDate(mondayW1.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const f = (x) => x.toISOString().slice(0, 10);
  return { start: f(start), end: f(end) };
}

/** Group entries (any order) by ISO week; weeks newest first, entries newest first. */
export function groupByIsoWeek(entries) {
  const map = new Map();
  for (const e of entries) {
    const w = isoWeekOf(e.date);
    if (!w) continue;
    if (!map.has(w.key)) map.set(w.key, { ...w, ...isoWeekRange(w.year, w.week), entries: [] });
    map.get(w.key).entries.push(e);
  }
  const weeks = [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
  for (const w of weeks) {
    // stable: later log position first within the same date
    w.entries = w.entries.map((e, i) => [e, i]).sort((a, b) => (a[0].date === b[0].date ? b[1] - a[1] : a[0].date < b[0].date ? 1 : -1)).map((x) => x[0]);
  }
  return weeks;
}

// ---------------------------------------------------------------------------
// Public view of the log. docs/log.md is the internal record (agent, session,
// dateline, in-character quotes); everything a user sees goes through
// toPublicEntry() first.
// ---------------------------------------------------------------------------

/** Log `Area:` values -> user-facing category labels. */
export const CATEGORY_LABELS = {
  programme: 'Release',
  reader: 'Reader',
  builder: 'Builder',
  collector: 'Sources',
  analysis: 'Trust signals',
  design: 'Design',
  quality: 'Reliability',
  devops: 'Hosting & delivery',
  docs: 'Documentation',
};
const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);

export function categoryLabel(area) {
  const a = String(area || '').toLowerCase();
  if (CATEGORY_LABELS[a]) return CATEGORY_LABELS[a];
  return a ? a[0].toUpperCase() + a.slice(1).replace(/[-_]+/g, ' ') : 'Release';
}

/** Sort key for categories: the fixed product order first, then alphabetical. */
export function categoryRank(area) {
  const i = CATEGORY_ORDER.indexOf(String(area || '').toLowerCase());
  return i < 0 ? CATEGORY_ORDER.length : i;
}

/** Crew names that must never reach a public surface (plus every parsed `agent`). */
export const CREW_NAMES = ['Yoda', 'Han Solo', 'Obi-Wan Kenobi', 'Leia Organa', 'Padmé Amidala', 'R2-D2', 'K-2SO', 'Ahsoka Tano', 'C-3PO'];
// Words in crew names that are also ordinary English and must not match on their own.
const COMMON_WORDS = new Set(['solo', 'unknown', 'the', 'and']);

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nameMatcher(names) {
  const set = new Set();
  for (const n of names) {
    const full = String(n || '').trim();
    if (!full || full.toLowerCase() === 'unknown') continue;
    set.add(full);
    set.add(full.normalize('NFD').replace(/[̀-ͯ]/g, '')); // Padmé -> Padme
    for (const part of full.split(/\s+/)) if (part.length >= 3 && !COMMON_WORDS.has(part.toLowerCase())) set.add(part);
  }
  const alts = [...set].sort((a, b) => b.length - a.length).map(reEsc);
  // custom boundaries: names contain hyphens and digits (R2-D2, Obi-Wan)
  return alts.length ? new RegExp(`(?<![\\w-])(?:${alts.join('|')})(?![\\w-])`) : /(?!)/;
}

// Whole sentence goes: an in-character quote or its attribution.
const QUOTE_RULES = [
  /["”]\s*(?:said|says|adds|added|quipped|notes|noted)\b/i, // "...," said Yoda
  /\b(?:said|says)\s+(?:the\s+)?[A-Z][\w'’-]*/, //            said R2-D2
  /\*?\[translated from [^\]]*\]\*?/i,
  /^["“][^"“”]*["”]\s*$/, //                                  a sentence that is only a quotation
];

// Internal process that means nothing to a user. A trailing clause can be trimmed off.
const INTERNAL_RULES = [
  /\bagents?\b/i,
  /\bcrew\b/i,
  /\bsession(?:\s+ids?)?\b/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i, // session ids
  /\btasks\.md\b/i,
  /\bdocs\/(?:design-review|problems|architecture|log)\.md\b/i,
  /\bdocs\/screenshots\b/i,
  /\b(?:build|building|built|work)\s+in\s+parallel\b/i,
  /\b(?:team's|the)\s+brief\b/i,
  /\bscores?\b[^.]*\bout of \d+/i, //                         internal review scorecards
  /\baudit score\b/i,
];

// A sentence that opens like this is a stale internal to-do, not a change.
const TODO_OPENER = /^(?:next(?:\s+up)?|still\s+open|coming\s+next|up\s+next|todo|follow-ups?)\s*:/i;

// House vocabulary -> product vocabulary (headline and body).
const REWRITES = [
  [/,\s*written in the newsroom style of the reader/gi, ''],
  [/\bthe mission log\b/gi, 'the changelog'],
  [/\bmission log\b/gi, 'changelog'],
  [/\bpress releases\b/gi, 'updates'],
  [/\bpress release\b/gi, 'update'],
  [/\b(?:a\s+)?project news board\b/gi, 'a What’s new page'],
  [/\bnews board\b/gi, 'What’s new page'],
  [/\bnewsletter issue\b/gi, 'weekly digest'],
  // The product was renamed SignalDesk -> SignalNews; old log entries keep the old name.
  [/\bSignalDesk\b/g, 'SignalNews'],
];

function rewrite(s) {
  let out = s;
  for (const [re, to] of REWRITES) out = out.replace(re, to);
  // typographic apostrophes outside `code`: What's -> What’s
  return out.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part : part.replace(/(\w)'(\w)/g, '$1’$2'))).join('');
}

const ABBREV = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|Mr|Mrs|Ms|Dr|St|No)\.$/i;

/** Split a paragraph into sentences without breaking inside quotes or `code`. */
export function splitSentences(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const straight = (s.match(/"/g) || []).length;
  const trackQuotes = straight % 2 === 0;
  const out = [];
  let start = 0;
  let inQuote = false;
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '`') { inCode = !inCode; continue; }
    if (inCode) continue;
    let closesQuote = false;
    if (trackQuotes && c === '"') {
      if (!inQuote) { inQuote = true; continue; }
      inQuote = false; closesQuote = true;
    } else if (c === '“') { inQuote = true; continue; }
    else if (c === '”') { inQuote = false; closesQuote = true; }
    if (closesQuote) { if (!/[.!?]/.test(s[i - 1] || '')) continue; } // `,"` ends a quote, not a sentence
    else if (inQuote || !/[.!?]/.test(c)) continue;
    let j = i + 1;
    while (j < s.length && /[)\]*]/.test(s[j])) j++;
    if (j >= s.length) break;
    if (s[j] !== ' ') continue;
    if (!/[A-Z0-9"“`*(\[]/.test(s[j + 1] || '')) continue;
    if (c === '.' && ABBREV.test(s.slice(Math.max(0, i - 8), i + 1))) continue;
    out.push(s.slice(start, j).trim());
    start = j + 1;
  }
  const tail = s.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

function firstMatch(sentence, rules) {
  let best = -1;
  for (const re of rules) {
    const m = sentence.match(re);
    if (m && (best < 0 || m.index < best)) best = m.index;
  }
  return best;
}

/**
 * Clean one sentence. Returns the sentence, a shortened sentence (an internal
 * trailing clause cut off at "; " or ", so "), or '' when it has to go.
 */
function publicSentence(sentence, nameRe) {
  const s = sentence.trim();
  if (!s) return '';
  if (TODO_OPENER.test(s)) return '';
  if (QUOTE_RULES.some((re) => re.test(s))) return '';
  const rules = [...INTERNAL_RULES, nameRe];
  const at = firstMatch(s, rules);
  if (at < 0) return capitalise(s);
  // try to keep the user-facing part before an internal trailing clause
  const head = s.slice(0, at);
  const cut = Math.max(head.lastIndexOf('; '), head.lastIndexOf(', so '), head.lastIndexOf(' — '));
  if (cut < 30) return '';
  const kept = `${s.slice(0, cut).replace(/[\s,;:—-]+$/, '')}.`;
  return firstMatch(kept, rules) < 0 && !QUOTE_RULES.some((re) => re.test(kept)) ? capitalise(kept) : '';
}

// a rewrite can leave "the changelog ..." at the start of a sentence
const capitalise = (s) => s.replace(/^([*_]*)(the|a|an)\b/, (m, pre, w) => pre + w[0].toUpperCase() + w.slice(1));

function sanitiseMarkdown(md, nameRe) {
  let body = String(md ?? '').replace(/\r\n?/g, '\n');
  // a dateline left in the body ("**PLACE, 4 December 2026** - ")
  body = body.replace(/^\s*\*\*[^*\n]{3,120}?\*\*\s*[-–—:]\s*/, '');
  body = body.split('\n').filter((l) => !/^\s*>(?:\s|$)/.test(l)).join('\n');
  const paras = [];
  for (const raw of body.split(/\n{2,}/)) {
    const p = raw.trim();
    if (!p) continue;
    const kept = splitSentences(rewrite(p)).map((x) => publicSentence(x, nameRe)).filter(Boolean);
    if (kept.length) paras.push(kept);
  }
  return paras; // array of paragraphs, each an array of sentences
}

/**
 * Strip authorship and internal process from a parsed log entry.
 * @param entry  one result of parseLog() (or an already public entry; the function is idempotent)
 * @param opts   { names?: string[] } extra names to scrub (normally every parsed `agent`)
 * @returns {{headline:string, date:string, area:string, category:string, summaryMd:string, detailMd:string, bodyMd:string}}
 */
export function toPublicEntry(entry, { names = [] } = {}) {
  const e = entry || {};
  const nameRe = nameMatcher([...CREW_NAMES, ...names, e.agent].filter(Boolean));
  const paras = sanitiseMarkdown(e.bodyMd, nameRe);
  // summary: the first sentence, plus the second when the first is a short lead-in
  const first = paras[0] || [];
  let take = first.length ? 1 : 0;
  if (first.length > 1 && first[0].length < 90 && first[0].length + first[1].length <= 320) take = 2;
  const summaryMd = first.slice(0, take).join(' ');
  const rest = [first.slice(take), ...paras.slice(1)].filter((p) => p.length).map((p) => p.join(' '));
  const detailMd = rest.join('\n\n');
  let headline = rewrite(String(e.headline || '').trim());
  if (nameRe.test(headline)) headline = headline.replace(new RegExp(nameRe.source, 'g'), '').replace(/\s{2,}/g, ' ').replace(/^[\s:,-]+|[\s:,-]+$/g, '');
  const area = String(e.area || 'programme').toLowerCase();
  const out = {
    headline,
    date: e.date || '',
    area,
    category: categoryLabel(area),
    summaryMd,
    detailMd,
    bodyMd: [summaryMd, detailMd].filter(Boolean).join('\n\n'),
  };
  if (e.id) out.id = e.id;
  return out;
}

export function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

/**
 * parseLog() output -> public entries with stable ids, in log order.
 * Ids come from the original headline so links and feed guids survive copy edits to the rules.
 */
export function toPublicEntries(parsed) {
  const names = [...new Set(parsed.map((e) => e.agent).filter(Boolean))];
  const used = new Set();
  return parsed.map((e) => {
    let id = `${e.date || 'undated'}-${slug(e.headline)}`;
    while (used.has(id)) id += '-x';
    used.add(id);
    return { id, ...toPublicEntry(e, { names }) };
  });
}

function fmtDate(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : s;
}

function fmtRange(start, end) {
  const a = String(start).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const b = String(end).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!a || !b) return `${fmtDate(start)} to ${fmtDate(end)}`;
  if (a[1] !== b[1]) return `${fmtDate(start)} to ${fmtDate(end)}`;
  if (a[2] !== b[2]) return `${+a[3]} ${MONTHS[+a[2] - 1]} to ${fmtDate(end)}`;
  return `${+a[3]} to ${fmtDate(end)}`;
}

export function weekTitle(week) {
  return `SignalNews weekly digest — week of ${fmtDate(week.start)}`;
}

function list(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
function countWord(n) { return NUMBER_WORDS[n] || String(n); }

export function countBy(entries, key) {
  const m = new Map();
  for (const e of entries) m.set(e[key], (m.get(e[key]) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

/** Categories present in `entries`, in product order, with counts. */
export function categoriesOf(entries) {
  return countBy(entries, 'area')
    .map(([key, count]) => ({ key, label: categoryLabel(key), count }))
    .sort((a, b) => categoryRank(a.key) - categoryRank(b.key) || a.label.localeCompare(b.label));
}

/** Open items (`- [ ] ...`) from docs/tasks.md, in file order. Internal: never published. */
export function parseOpenTasks(tasksMd) {
  const out = [];
  let section = '';
  for (const line of String(tasksMd ?? '').split(/\r?\n/)) {
    const s = line.match(/^##\s+(.*)/);
    if (s) { section = s[1].trim(); continue; }
    const t = line.match(/^\s*[-*]\s+\[ \]\s+(.*)$/);
    if (t) {
      const m = t[1].match(/^(\S+)\s+(.*?)(?:\s+\(([^)]*)\))?\s*$/);
      out.push({ id: m ? m[1] : '', text: m ? m[2] : t[1], owner: m?.[3] || '', section });
    }
  }
  return out;
}

/** Breadth-first pick of open tasks: one per section, then a second per section, up to n. */
export function pickNext(tasks, n = 6) {
  const bySection = new Map();
  for (const t of tasks) {
    if (!bySection.has(t.section)) bySection.set(t.section, []);
    bySection.get(t.section).push(t);
  }
  const out = [];
  for (let round = 0; out.length < n; round++) {
    let any = false;
    for (const items of bySection.values()) {
      if (items[round]) { any = true; if (out.length < n) out.push(items[round]); }
    }
    if (!any) break;
  }
  return out;
}

/**
 * Markdown for one weekly digest. Entries may be raw parseLog() entries or public
 * ones; either way only public fields are printed.
 * @param week    result of groupByIsoWeek()[n]
 * @param entries the entries to print (normally week.entries)
 * @param opts    { siteUrl?: string }
 */
export function renderIssueMarkdown(week, entries = week.entries, opts = {}) {
  const pub = entries.map((e) => (e.agent !== undefined ? { id: e.id, ...toPublicEntry(e) } : e));
  const base = (opts.siteUrl || '').replace(/\/?$/, '/');
  const cats = categoriesOf(pub);
  const L = [];
  L.push(`# ${weekTitle(week)}`);
  L.push('');
  L.push('<!-- Generated from docs/log.md by scripts/newsletter.mjs. Edit the log, not this file. -->');
  L.push('');
  if (!pub.length) {
    L.push(`No updates shipped from ${fmtRange(week.start, week.end)}.`);
  } else {
    const n = pub.length;
    L.push(`${countWord(n)} ${n === 1 ? 'update' : 'updates'} shipped from ${fmtRange(week.start, week.end)}, `
      + `covering ${list(cats.map((c) => c.label))}. Each one links to its full notes on the What’s new page.`);
  }
  for (const c of cats) {
    L.push('');
    L.push(`## ${c.label}`);
    for (const e of pub.filter((x) => x.area === c.key)) {
      L.push('');
      L.push(`### ${e.headline}`);
      L.push('');
      const link = e.id ? ` [Full notes](${base}news.html#${e.id})` : '';
      L.push(`${e.summaryMd || e.bodyMd}${link}`.trim());
    }
  }
  L.push('');
  L.push('---');
  L.push('');
  L.push(`[All updates](${base}news.html) · [Subscribe via RSS](${base}news.xml)`);
  L.push('');
  return L.join('\n');
}

/** Minimal markdown -> HTML for log bodies (paragraphs, bold, italic, code, links). Escapes everything first. */
export function mdInlineToHtml(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return String(md ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => {
    let h = esc(p);
    h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>');
    h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    return `<p>${h.replace(/\n/g, ' ')}</p>`;
  }).join('\n');
}
