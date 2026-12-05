#!/usr/bin/env node
// Deterministic sample data for development and e2e tests (architecture.md section 4).
//   node scripts/sample-data.mjs [--out data] [--days 35] [--now 2026-12-04T09:00:00Z] [--seed 42]
// Same --now + --seed => byte-identical output. Default --now is the latest 04:00 UTC run.

import { mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return acc;
}, []));
const OUT = path.resolve(String(args.out || 'data'));
const DAYS = Math.max(1, Math.min(120, Number(args.days) || 35));
const SEED = Number(args.seed) || 42;
const NOW = (() => {
  if (args.now && args.now !== true) return new Date(args.now);
  // like the real daily run: the most recent 04:00 UTC collection
  const d = new Date(); d.setUTCHours(4, 0, 0, 0);
  if (d.getTime() > Date.now()) d.setUTCDate(d.getUTCDate() - 1);
  return d;
})();

// ---------- seeded PRNG ----------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rnd = mulberry32(SEED);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const chance = (p) => rnd() < p;
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const slug = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

// ---------- sources (mirrors feeds.yaml) ----------
const FOLDERS = [
  { name: 'World News', tags: ['news'], sources: [
    { name: 'BBC World', type: 'rss', site: 'https://www.bbc.co.uk/news', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', tags: ['world'], cred: 88 },
    { name: 'The Guardian World', type: 'rss', site: 'https://www.theguardian.com/world', url: 'https://www.theguardian.com/world/rss', tags: ['world'], cred: 84 },
    { name: 'Al Jazeera', type: 'rss', site: 'https://www.aljazeera.com', url: 'https://www.aljazeera.com/xml/rss/all.xml', tags: ['world'], cred: 78 },
    { name: 'NPR News', type: 'rss', site: 'https://www.npr.org', url: 'https://feeds.npr.org/1001/rss.xml', tags: ['world', 'us'], cred: 86 },
    { name: 'Google News - Top stories', type: 'google-news', site: 'https://news.google.com', url: 'https://news.google.com/rss/search?q=world+news', tags: ['world'], cred: 60, aggregator: true },
  ], folders: [
    { name: 'South Africa', tags: ['south-africa'], sources: [
      { name: 'News24', type: 'rss', site: 'https://www.news24.com', url: 'https://feeds.news24.com/articles/news24/TopStories/rss', tags: [], cred: 76 },
      { name: 'Daily Maverick', type: 'rss', site: 'https://www.dailymaverick.co.za', url: 'https://www.dailymaverick.co.za/dmrss/', tags: [], cred: 80, error: 'HTTP 503 Service Unavailable after 3 attempts' },
      { name: 'BusinessTech', type: 'rss', site: 'https://businesstech.co.za', url: 'https://businesstech.co.za/news/feed/', tags: ['business'], cred: 66 },
    ] },
  ] },
  { name: 'Technology', tags: ['tech'], sources: [
    { name: 'Hacker News', type: 'hackernews', site: 'https://news.ycombinator.com', url: 'https://hnrss.org/frontpage', tags: [], cred: 62, aggregator: true },
    { name: 'The Verge', type: 'rss', site: 'https://www.theverge.com', url: 'https://www.theverge.com/rss/index.xml', tags: [], cred: 74 },
    { name: 'Ars Technica', type: 'rss', site: 'https://arstechnica.com', url: 'https://feeds.arstechnica.com/arstechnica/index', tags: [], cred: 82 },
    { name: 'TechCrunch', type: 'rss', site: 'https://techcrunch.com', url: 'https://techcrunch.com/feed/', tags: [], cred: 72 },
    { name: 'r/technology', type: 'reddit', site: 'https://www.reddit.com/r/technology', url: 'https://www.reddit.com/r/technology/.rss', tags: [], cred: 45, aggregator: true },
  ], folders: [
    { name: 'Developer', tags: ['dev'], sources: [
      { name: 'GitHub Blog', type: 'rss', site: 'https://github.blog', url: 'https://github.blog/feed/', tags: [], cred: 80 },
      { name: 'Claude Code releases', type: 'github', site: 'https://github.com/anthropics/claude-code', url: 'https://github.com/anthropics/claude-code/releases.atom', tags: ['ai', 'releases'], cred: 85 },
      { name: 'Simon Willison', type: 'website', site: 'https://simonwillison.net', url: 'https://simonwillison.net/atom/everything/', tags: ['ai'], cred: 82 },
    ] },
  ] },
  { name: 'Business', tags: ['business'], sources: [
    { name: 'Moneyweb', type: 'rss', site: 'https://www.moneyweb.co.za', url: 'https://www.moneyweb.co.za/feed/', tags: ['south-africa', 'markets'], cred: 74 },
    { name: 'Google News - JSE', type: 'google-news', site: 'https://news.google.com', url: 'https://news.google.com/rss/search?q=JSE+OR+rand+OR+SARB', tags: ['south-africa', 'markets'], cred: 60, aggregator: true },
  ] },
  { name: 'Video', tags: ['video'], sources: [
    { name: 'Veritasium', type: 'youtube', site: 'https://www.youtube.com/@veritasium', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCHnyfMqiRRG1u-2MsSQLbXA', tags: ['science'], cred: 80 },
    { name: 'Fireship', type: 'youtube', site: 'https://www.youtube.com/@Fireship', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA', tags: ['dev'], cred: 70 },
    { name: 'Kurzgesagt', type: 'youtube', site: 'https://www.youtube.com/@kurzgesagt', url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsXVk37bltHxD1rDPwtNM8Q', tags: ['science'], cred: 82 },
  ] },
  { name: 'Podcasts', tags: ['podcast'], sources: [
    { name: 'The Daily', type: 'podcast', site: 'https://www.nytimes.com/column/the-daily', url: 'https://feeds.simplecast.com/54nAGcIl', tags: ['news'], cred: 84 },
    { name: 'Lex Fridman Podcast', type: 'podcast', site: 'https://lexfridman.com/podcast', url: 'https://lexfridman.com/feed/podcast/', tags: ['ai', 'science'], cred: 70 },
    { name: 'Darknet Diaries', type: 'podcast', site: 'https://darknetdiaries.com', url: 'https://feeds.megaphone.fm/darknetdiaries', tags: ['security'], cred: 78 },
  ] },
];

const sources = [];
function walk(folders, parentPath = '', parentTags = []) {
  return folders.map((f) => {
    const p = parentPath ? `${parentPath}/${f.name}` : f.name;
    const tags = [...new Set([...parentTags, ...(f.tags || [])])];
    const ids = [];
    for (const s of f.sources || []) {
      const id = slug(`${p} ${s.name}`);
      const host = new URL(s.site).hostname.replace(/^www\./, '');
      sources.push({
        id, name: s.name, type: s.type, url: s.url, siteUrl: s.site,
        icon: `https://www.google.com/s2/favicons?domain=${host}&sz=64`,
        folder: p, tags: [...new Set([...tags, ...(s.tags || [])])],
        credibility: s.cred, weight: 1,
        status: s.error ? 'error' : 'ok', error: s.error || null,
        lastFetched: NOW.toISOString(), itemCount: 0,
        _aggregator: !!s.aggregator, _host: host,
      });
      ids.push(id);
    }
    return { name: f.name, path: p, children: walk(f.folders || [], p, tags), sources: ids };
  });
}
const folderTree = walk(FOLDERS);
const S = Object.fromEntries(sources.map((s) => [s.name, s]));
const pool = (...names) => names.map((n) => S[n]).filter(Boolean);
const WORLD = pool('BBC World', 'The Guardian World', 'Al Jazeera', 'NPR News', 'Google News - Top stories');
const SA = pool('News24', 'BusinessTech', 'Moneyweb', 'Google News - JSE', 'BBC World');
const TECH = pool('The Verge', 'Ars Technica', 'TechCrunch', 'Hacker News', 'r/technology', 'BBC World');
const MARKETS = pool('Moneyweb', 'Google News - JSE', 'BusinessTech', 'News24');

// ---------- story banks ----------
const F = {
  country: ['Brazil', 'Kenya', 'Japan', 'Germany', 'India', 'Mexico', 'Indonesia', 'Nigeria', 'Canada', 'Chile', 'Poland', 'Vietnam', 'Egypt', 'Australia'],
  city: ['Geneva', 'Nairobi', 'Jakarta', 'Brussels', 'Lima', 'Seoul', 'Accra', 'Lisbon', 'Doha', 'Manila'],
  company: ['Anthropic', 'OpenAI', 'Google', 'Apple', 'Microsoft', 'Nvidia', 'Samsung', 'Mozilla', 'Cloudflare', 'Meta', 'Arm', 'Valve'],
  sacity: ['Cape Town', 'Johannesburg', 'Durban', 'Gqeberha', 'Pretoria', 'Bloemfontein', 'East London'],
  n: ['12', '40', '150', '2,300', '18', '7', '600', '95'],
  rate: ['6.75', '7', '7.25', '7.5'],
  pct: ['0.25', '0.5', '1.2', '3.1', '4.6', '7', '12'],
  lang: ['Rust', 'Go', 'Python', 'TypeScript', 'Zig', 'Kotlin', 'Swift'],
};
const fill = (s, memo = null) => s.replace(/\{(\w+)\}/g, (_, k) => {
  if (memo && memo[k]) return memo[k];
  const v = pick(F[k] || [k]);
  if (memo) memo[k] = v;
  return v;
});

const WORLD_STORIES = [
  ['Climate talks in {city} end with deal on adaptation finance', 'Negotiators in {city} agree adaptation fund after all-night session', 'What the {city} climate deal means for poorer nations'],
  ['{country} holds snap election as coalition collapses', '{country} heads to the polls after government falls', 'Live: {country} election results as counting continues'],
  ['Earthquake of magnitude 6.{n} strikes off coast of {country}', 'Tsunami warning lifted after strong quake near {country}', '{country} quake: rescuers search collapsed buildings'],
  ['UN Security Council meets over escalating border clashes', 'Border clashes prompt emergency UN session', 'Why the latest border fighting worries diplomats'],
  ['{country} central bank surprises markets with rate cut', '{country} cuts interest rates for first time in two years', 'Rate cut in {country} lifts regional currencies'],
  ['Record heat forces school closures across {country}', 'Heatwave in {country}: temperatures pass 45C', 'Schools shut as {country} swelters in record heat'],
  ['WHO declares end to regional cholera emergency', 'Cholera emergency over, says World Health Organization', 'How the cholera outbreak was contained'],
  ['Ceasefire talks resume in {city} with new proposal', 'Mediators table fresh ceasefire plan in {city}', 'Ceasefire negotiators return to {city}'],
  ['Floods displace thousands in northern {country}', '{country} floods: thousands evacuated as rivers burst banks', 'Aid agencies scale up response to {country} floods'],
  ['Leaders sign treaty to protect high-seas biodiversity', 'High-seas treaty reaches ratification threshold', 'Ocean treaty enters into force: what changes'],
  ['{country} unveils plan to phase out coal by 2035', 'Coal exit: {country} sets 2035 deadline', '{country} coal phase-out plan draws mixed reaction'],
  ['Wildfires prompt evacuations near {city}', 'Firefighters battle blazes on outskirts of {city}', '{city} wildfire: residents told to leave'],
];
const SA_STORIES = [
  ['Eskom suspends load-shedding as winter reserves improve', 'Load-shedding paused for {n} days, says Eskom', 'Why Eskom can keep the lights on this week'],
  ['SARB holds repo rate steady at {rate}% citing inflation risk', 'Reserve Bank keeps rates unchanged', 'Repo rate decision: what it means for your bond'],
  ['{sacity} water outages to last until Friday, metro says', '{sacity} residents face extended water cuts', 'Water crisis: {sacity} metro outlines repair plan'],
  ['Matric results: pass rate climbs to record high', 'Class of 2026 posts record matric pass rate', 'Top districts named as matric results released'],
  ['Transnet port backlog eases as new cranes come online', 'Durban port congestion drops sharply', 'Transnet says port turnaround times improving'],
  ['Petrol price set to drop by {n} cents next week', 'Fuel price relief expected at month-end', 'Motorists to pay less for petrol in December'],
  ['Springboks name squad for end-of-year tour', 'Rassie names {n} uncapped players in Bok squad', 'Bok squad announcement: the surprises'],
  ['Parliament passes revised electricity regulation bill', 'Electricity bill clears National Assembly', 'New electricity law opens grid to private generators'],
];
const TECH_STORIES = [
  ['{company} releases new AI model with longer context window', '{company} launches next-generation LLM', 'Hands-on with {company}’s new model'],
  ['EU opens investigation into {company} app store rules', 'Brussels probes {company} over DMA compliance', '{company} faces EU antitrust inquiry'],
  ['Critical vulnerability in popular VPN appliances under active attack', 'Zero-day in VPN gateways exploited, CISA warns', 'Patch now: VPN flaw exploited in the wild'],
  ['{company} announces layoffs affecting {n} staff', '{company} cuts jobs in restructuring', '{company} confirms job cuts'],
  ['Ransomware attack disrupts hospital systems across {country}', 'Hospitals in {country} hit by ransomware', 'Ransomware gang claims hospital breach in {country}'],
  ['{company} unveils custom chip to rival Nvidia', 'New {company} AI accelerator promises lower costs', '{company} enters AI chip race'],
  ['{lang} {n}.0 released with faster compiler', 'What’s new in {lang} {n}.0', '{lang} hits a major milestone'],
  ['Undersea cable cut slows internet across East Africa', 'East Africa internet outage traced to cable damage', 'Repair ship dispatched to fix subsea cable'],
  ['{company} settles privacy lawsuit for ${n} million', 'Privacy case: {company} agrees to pay out', '{company} privacy settlement approved'],
  ['Open-source maintainers push back on AI scraping', 'Projects block AI crawlers after traffic spike', 'Why open-source sites are blocking bots'],
];
const SINGLE_TECH = [
  'Show HN: I built a static news reader that runs on GitHub Pages', 'The hidden cost of microservices', 'Ask HN: What are you reading this week?',
  'SQLite as an application file format, revisited', 'A visual guide to how CPUs predict branches', 'Why we moved off Kubernetes',
  'The unreasonable effectiveness of plain text', 'Postgres 18 query planner improvements explained', 'Notes on building a tiny vector database',
  'How a single typo took down a CDN for 40 minutes', 'Writing a ray tracer in a weekend, in {lang}', 'The rise and fall of the browser plug-in',
];
const CLICKBAIT = [
  'You won’t believe what this {company} engineer found in the source code',
  'This one weird battery trick will change how you charge your phone FOREVER',
  'SHOCKING: Scientists finally admit what they’ve been hiding about Wi-Fi',
  'Experts stunned as {company} quietly deletes feature everyone loved',
];
const SATIRE = [
  'Area man confident he could run central bank after watching one video',
  'Nation’s routers declare four-day work week',
  'Tech CEO announces plan to disrupt the concept of Tuesday',
];
const LOWCRED = [
  'Leaked memo proves grid collapse planned for next month, insiders claim',
  'Miracle supplement reverses ageing, says study nobody can find',
  'Secret plan to replace all cash by January, anonymous source reveals',
];
const VIDEOS = {
  Veritasium: [['HeQX2HjkcNo', 'Math Has a Fatal Flaw'], ['bHIhgxav9LY', 'The Riddle That Seems Impossible Even If You Know The Answer'], ['cUzklzVXJwo', 'The Most Radioactive Places on Earth'], ['yCsgoLc_fzI', 'Why No One Has Measured The Speed Of Light']],
  Fireship: [['rv4LlmLmVWk', '100+ Web Development Things you Should Know'], ['lHhRhPV--G0', 'Rust in 100 Seconds'], ['5C_HPTJg5ek', 'Rust for the impatient'], ['UVwDvcpdVTI', 'Go in 100 Seconds']],
  Kurzgesagt: [['JQVmkDUkZT4', 'What Happens If You Destroy A Black Hole?'], ['F1Hq8eVOMHs', 'Why Are You Alive – Life, Energy & ATP'], ['ulCdoCfw-bY', 'What If We Detonated All Nuclear Bombs at Once?'], ['Pj-h6MEgE7I', 'The Immune System Explained']],
};
const PODCASTS = {
  'The Daily': ['The election that changed everything', 'Inside the climate deal', 'A strange new kind of bank run', 'The fight over the high seas', 'What the jobs report really says'],
  'Lex Fridman Podcast': ['#{n} – On the future of programming languages', '#{n} – Physics, consciousness and AI', '#{n} – Building robots that learn', '#{n} – The history of the internet'],
  'Darknet Diaries': ['Ep {n}: The insider', 'Ep {n}: Password spraying the planet', 'Ep {n}: The hospital hack', 'Ep {n}: Social engineering a bank'],
};
const DEV_POSTS = {
  'GitHub Blog': ['How we scaled Actions runners for {n}x more jobs', 'Copilot code review is now generally available', 'Secret scanning now covers {n} more token types', 'The state of open source security in 2026'],
  'Claude Code releases': ['v2.{n}.0', 'v2.{n}.1', 'v2.{n}.2'],
  'Simon Willison': ['Notes on prompt injection in agentic tools', 'Building a tiny LLM tool with uv and SQLite', 'Weeknotes: datasette plugins and a new CLI', 'Things I learned about structured outputs'],
};
const ORIGINS = [
  { name: 'Reuters', domain: 'reuters.com', cred: 90 }, { name: 'AP News', domain: 'apnews.com', cred: 90 },
  { name: 'Bloomberg', domain: 'bloomberg.com', cred: 85 }, { name: 'Financial Times', domain: 'ft.com', cred: 86 },
  { name: 'IOL', domain: 'iol.co.za', cred: 66 }, { name: 'Business Day', domain: 'businesslive.co.za', cred: 78 },
];
const HN_DOMAINS = ['github.com', 'lwn.net', 'blog.cloudflare.com', 'arstechnica.com', 'sqlite.org', 'jvns.ca', 'danluu.com', 'nature.com'];

const PARA = [
  'Officials said on {weekday} that the decision followed weeks of talks and would be reviewed within {n} days.',
  'Analysts cautioned that the figures were preliminary and could be revised as more data became available.',
  'The announcement was welcomed by industry groups, although critics argued it did not go far enough.',
  '“We have been clear from the start about what is needed,” a spokesperson said in a statement.',
  'Similar measures introduced elsewhere had mixed results, according to researchers who studied them.',
  'The move comes after a period of uncertainty that weighed on households and small businesses.',
  'Opposition parties called for an independent review and said they would raise the matter in parliament.',
  'Independent experts said the long-term effects would depend on how the plan is implemented.',
  'Earlier this year, a similar proposal stalled after disagreements over funding and oversight.',
  'Local residents described a mood of cautious optimism, but said they wanted to see results quickly.',
  'The organisation said it would publish the full report, including its methodology, next month.',
  'Several companies have already said they will adjust their plans in response.',
];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
F.weekday = WEEKDAYS;

function articleBody(title, summary, paras = 6) {
  const ps = [summary, ...shuffle(PARA).slice(0, paras - 1).map((p) => fill(p))];
  const html = ps.map((p, i) => (i === 3 ? `<blockquote><p>${esc(p)}</p></blockquote>` : `<p>${esc(p)}</p>`));
  if (paras > 4) html.splice(2, 0, `<h2>What happens next</h2>`);
  if (chance(0.3)) html.push('<ul><li>Key dates will be confirmed later this week.</li><li>Public comment closes in 30 days.</li><li>A review is scheduled for next year.</li></ul>');
  return { html: html.join('\n'), text: ps.join('\n\n') };
}
function transcriptFor(title) {
  const lines = [];
  let t = 0;
  for (let i = 0; i < 28; i++) {
    t += int(6, 18);
    const mm = String(Math.floor(t / 60)).padStart(2, '0'); const ss = String(t % 60).padStart(2, '0');
    lines.push(`[${mm}:${ss}] ${fill(pick([
      'So the question we are asking today is deceptively simple.', 'Let me show you what happens when we change one variable.',
      'This is where most people get it wrong, and honestly I did too.', 'Here is the experiment set up in the lab.',
      'If you remember nothing else, remember this graph.', 'Now, the numbers here are surprising: about {n} percent.',
      `And that brings us back to ${title.toLowerCase()}.`, 'Thanks to everyone who supports the channel.',
      'The physics says one thing, but intuition says another.', 'Let us zoom in on the details for a moment.',
    ]))}`);
  }
  return lines.join('\n');
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function summaryFor(title, topic, memo = null) {
  return fill(pick({
    world: ['{country} and partners say the agreement is a first step, with details to follow in the coming weeks.', 'The development follows months of pressure and could affect millions of people across the region.', 'Officials said the situation was evolving and urged people to follow local guidance.'],
    sa: ['The announcement affects households across the country and comes ahead of the festive season.', 'Officials said the change would take effect from Monday, with a review in the new year.', 'Business groups welcomed the news but warned that structural problems remain.'],
    tech: ['The company says the change rolls out to all users over the next few weeks.', 'Security researchers urge administrators to patch immediately as exploitation spreads.', 'The update brings performance improvements and a long list of fixes.'],
    markets: ['The rand firmed against the dollar while bond yields eased in early trade.', 'Investors are watching inflation data due later this week.', 'The JSE all-share index closed {pct}% higher.'],
  }[topic] || ['More details are expected later today.']), memo);
}

// ---------- generation ----------
const items = []; const content = {};
const MS_DAY = 86400000;
const todayUTC = Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate());

function addItem(day, src, o) {
  const dayStart = todayUTC - day * MS_DAY;
  const maxT = day === 0 ? NOW.getTime() - 5 * 60000 : dayStart + MS_DAY - 60000;
  const published = new Date(Math.min(maxT, o.at ?? dayStart + Math.floor(rnd() * (maxT - dayStart)))).toISOString();
  const url = o.url || `${src.siteUrl.replace(/\/$/, '')}/${slug(o.title).slice(0, 48)}-${int(10000, 99999)}`;
  const id = sha(url);
  const fetched = new Date(Math.min(NOW.getTime(), Date.parse(published) + int(1, 6) * 3600000)).toISOString();
  const it = {
    id, sourceId: src.id, title: o.title, url,
    author: o.author === undefined ? (chance(0.7) ? pick(['Lerato Mokoena', 'James Okafor', 'Sofia Alvarez', 'Hannah Becker', 'Priya Nair', 'Tom Whitfield', 'Ana Costa']) : null) : o.author,
    summary: o.summary ?? summaryFor(o.title, o.topic, o.memo),
    image: o.image === undefined ? (chance(0.45) ? `data/media/${int(1, 12)}.svg` : null) : o.image,
    published, fetched,
    type: o.type || 'article',
    tags: [...new Set([...src.tags, ...(o.tags || [])])],
    media: o.media || null,
    hasContent: o.hasContent ?? true,
    hasTranscript: !!o.transcript,
    lang: 'en',
    popularity: o.popularity || null,
    origin: o.origin || null,
    cluster: null,
    scores: null,
    highlight: !!o.highlight,
    _src: src, _flags: o.flags || [], _topic: o.topic, _day: day,
  };
  if (/\b(AI|LLM|model|OpenAI|Anthropic|Claude)\b/i.test(o.title)) it.tags.push('ai');
  if (/vulnerab|ransomware|zero-day|breach|hack/i.test(o.title)) it.tags.push('security');
  if (/rand|rate|JSE|petrol|inflation|markets?/i.test(o.title)) it.tags.push('markets');
  it.tags = [...new Set(it.tags)];
  if (it.hasContent) {
    const body = articleBody(o.title, it.summary, o.type === 'discussion' ? 3 : int(4, 7));
    content[id] = { html: body.html, text: body.text, transcript: o.transcript || null };
  } else if (o.transcript) {
    content[id] = { html: null, text: null, transcript: o.transcript };
    it.hasContent = false;
  }
  items.push(it);
  return it;
}

function story(day, bank, srcPool, topic, maxSize = 6) {
  const memo = {};
  const variants = pick(bank).map((v) => fill(v, memo)); // same country/company across outlets
  const size = Math.min(srcPool.length, maxSize, Math.max(1, Math.round(Math.pow(rnd(), 1.6) * maxSize)));
  const srcs = shuffle(srcPool).slice(0, size);
  const base = todayUTC - day * MS_DAY;
  const maxT = day === 0 ? NOW.getTime() - 10 * 60000 : base + MS_DAY - 60000;
  const t0 = base + Math.floor(rnd() * (maxT - base) * 0.7);
  const cid = `c-${sha(`${day}-${variants[0]}`).slice(0, 6)}`;
  const highlight = /^Live:/.test(variants[0]) || chance(0.04);
  const members = srcs.map((src, i) => {
    const origin = src._aggregator && src.type === 'google-news' ? pick(ORIGINS) : null;
    return addItem(day, src, {
      title: variants[i % variants.length], topic, memo, at: Math.min(maxT, t0 + i * int(10, 140) * 60000), origin,
      highlight, hasContent: src.type !== 'google-news',
    });
  });
  if (members.length > 1) {
    const ids = [...new Set(members.map((m) => m.sourceId))];
    for (const m of members) m.cluster = { id: cid, size: ids.length, sources: ids };
  }
}

for (let day = DAYS - 1; day >= 0; day--) {
  rnd = mulberry32(SEED * 1000 + day);
  const scale = day === 0 ? Math.max(0.35, (NOW.getTime() - todayUTC) / MS_DAY) : 1;
  const n = (k) => Math.max(1, Math.round(k * scale));
  for (let i = 0; i < n(5); i++) story(day, WORLD_STORIES, WORLD, 'world');
  for (let i = 0; i < n(3); i++) story(day, SA_STORIES, SA, chance(0.4) ? 'markets' : 'sa', 4);
  for (let i = 0; i < n(4); i++) story(day, TECH_STORIES, TECH, 'tech', 5);
  // Hacker News discussions with popularity
  for (let i = 0; i < n(3); i++) {
    const t = fill(pick(SINGLE_TECH)); const pts = int(40, 1400); const dom = pick(HN_DOMAINS);
    addItem(day, S['Hacker News'], { title: t, topic: 'tech', type: 'discussion', origin: { name: dom, domain: dom },
      url: `https://news.ycombinator.com/item?id=${int(40000000, 49999999)}`, popularity: { score: pts, label: `${pts} points · ${int(10, 600)} comments` }, image: null, author: null });
  }
  // Reddit posts, sometimes clickbait
  if (chance(0.8)) {
    const bait = chance(0.35);
    const ups = int(200, 42000);
    addItem(day, S['r/technology'], { title: fill(bait ? pick(CLICKBAIT) : pick(SINGLE_TECH)), topic: 'tech', type: 'post', image: null, author: null,
      popularity: { score: ups, label: `${ups >= 1000 ? `${(ups / 1000).toFixed(1)}k` : ups} upvotes` }, flags: bait ? ['clickbait', 'sensational'] : [] });
  }
  // aggregator satire / low-credibility (every few days)
  if (day % 4 === 1) addItem(day, S['Google News - Top stories'], { title: pick(SATIRE), topic: 'world', hasContent: false, origin: { name: 'The Onion', domain: 'theonion.com' }, flags: ['satire'], image: null });
  if (day % 5 === 2) addItem(day, S['Google News - JSE'], { title: pick(LOWCRED), topic: 'sa', hasContent: false, origin: { name: 'Daily Exposé Network', domain: 'dailyexpose-network.info' }, flags: ['low-credibility-source', 'unverified-claim', 'sensational'], image: null, author: null });
  // Business singles
  for (let i = 0; i < n(2); i++) addItem(day, pick(MARKETS), { title: fill(pick(['Rand firms as dollar weakens ahead of US data', 'JSE closes {pct}% higher led by miners', 'Inflation eases to {pct}% in latest print', 'Banks lift profit guidance on strong lending', 'Retail sales beat expectations in October'])), topic: 'markets' });
  // Developer
  if (chance(0.6)) { const src = S[pick(['GitHub Blog', 'Simon Willison'])]; addItem(day, src, { title: fill(pick(DEV_POSTS[src.name])), topic: 'tech' }); }
  if (day % 3 === 0) addItem(day, S['Claude Code releases'], { title: `v2.${60 - Math.floor(day / 3)}.${int(0, 3)}`, type: 'release', topic: 'tech', image: null, author: null,
    summary: 'Bug fixes and improvements: faster startup, better MCP error messages, and a new /review command.' });
  // YouTube
  if (chance(0.55)) {
    const ch = pick(Object.keys(VIDEOS)); const [vid, vt] = pick(VIDEOS[ch]); const tr = chance(0.6);
    const views = int(80000, 4000000);
    addItem(day, S[ch], { title: vt, topic: 'tech', type: 'video', image: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${vid}&d=${day}`, author: ch,
      summary: `A new video from ${ch}: ${vt.toLowerCase()}. Chapters and sources in the description.`,
      media: { kind: 'youtube', url: `https://www.youtube.com/watch?v=${vid}`, embedUrl: `https://www.youtube-nocookie.com/embed/${vid}`, duration: int(300, 1500), thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` },
      popularity: { score: views, label: `${(views / 1e6 >= 1 ? `${(views / 1e6).toFixed(1)}M` : `${Math.round(views / 1000)}k`)} views` },
      hasContent: false, transcript: tr ? transcriptFor(vt) : null });
  }
  // Podcasts
  if (chance(0.5)) {
    const show = pick(Object.keys(PODCASTS)); const title = fill(pick(PODCASTS[show]));
    addItem(day, S[show], { title, topic: 'world', type: 'podcast', image: null, author: show,
      summary: `${title}. In this episode we dig into the story behind the headlines, with guests and listener questions.`,
      media: { kind: 'audio', url: `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${int(1, 16)}.mp3`, embedUrl: null, duration: int(1200, 5400), thumbnail: null },
      hasContent: true });
  }
}

// ---------- analysis (simplified stand-in for collector/lib/analysis.js) ----------
for (const it of items) {
  const src = it._src;
  const size = it.cluster?.size || 1;
  const flags = new Set(it._flags);
  const reasons = [];
  let cred = it.origin?.domain ? (ORIGINS.find((o) => o.domain === it.origin.domain)?.cred ?? src.credibility) : src.credibility;
  if (flags.has('satire')) { cred = 15; reasons.push('Satire site (theonion.com) – not news'); }
  if (flags.has('low-credibility-source')) { cred = 18; reasons.push(`Low-credibility domain (${it.origin.domain})`); }
  if (flags.has('unverified-claim')) reasons.push('Relies on anonymous or unverifiable sources');
  if (flags.has('clickbait')) { cred -= 25; reasons.push('Clickbait headline pattern ("You won’t believe", ALL CAPS)'); }
  if (flags.has('sensational')) cred -= 5;
  if (size >= 2) { flags.add('corroborated'); cred += Math.min(10, size * 2); reasons.unshift(`Reported by ${size} independent sources`); }
  else if (!flags.has('satire')) { flags.add('single-source'); reasons.push('Only one source has reported this so far'); }
  if (cred >= 80 && !flags.has('satire')) { flags.add('trusted-source'); reasons.push(`High-credibility source (${it.origin?.name || src.name})`); }
  if (!it.author && it.type === 'article') { cred -= 3; reasons.push('No author listed'); }
  if (it.highlight) { flags.add('breaking'); reasons.push('Matches rule “Breaking news”'); }
  if (/what .* means|why /i.test(it.title) && chance(0.3)) flags.add('opinion');
  const ageH = (NOW.getTime() - Date.parse(it.published)) / 3600000;
  let imp = 25 + Math.min(5, size - 1) * 9 + (src.credibility - 60) / 3 + (it.highlight ? 12 : 0) + int(-6, 10);
  if (it.popularity) imp += Math.min(14, Math.log10(1 + it.popularity.score) * 3.5);
  if (flags.has('satire') || flags.has('low-credibility-source')) imp -= 15;
  if (ageH > 24 * 20 && chance(0.05)) flags.add('old-news');
  const impReasons = [];
  if (size >= 3) impReasons.push(`Covered by ${size} outlets`);
  if (it.popularity) impReasons.push(`Popular: ${it.popularity.label}`);
  it.scores = { importance: clamp(imp), credibility: clamp(cred), flags: [...flags], reasons: [...reasons, ...impReasons] };
  if (!it.cluster) it.cluster = { id: `c-${it.id.slice(0, 6)}`, size: 1, sources: [it.sourceId] };
}

// ---------- write ----------
await rm(path.join(OUT, 'items'), { recursive: true, force: true });
await rm(path.join(OUT, 'content'), { recursive: true, force: true });
await mkdir(path.join(OUT, 'items'), { recursive: true });
await mkdir(path.join(OUT, 'content'), { recursive: true });
await mkdir(path.join(OUT, 'media'), { recursive: true });

const byDay = new Map();
for (const it of items) {
  const key = it.published.slice(0, 10);
  if (!byDay.has(key)) byDay.set(key, []);
  byDay.get(key).push(it);
  const s = sources.find((x) => x.id === it.sourceId); s.itemCount++;
}
const strip = (it) => { const { _src, _flags, _topic, _day, ...rest } = it; return rest; };
const days = [];
for (const key of [...byDay.keys()].sort().reverse()) {
  const list = byDay.get(key).sort((a, b) => b.published.localeCompare(a.published));
  await writeFile(path.join(OUT, 'items', `${key}.json`), JSON.stringify({ date: key, items: list.map(strip) }));
  const c = {}; for (const it of list) if (content[it.id]) c[it.id] = content[it.id];
  await writeFile(path.join(OUT, 'content', `${key}.json`), JSON.stringify(c));
  days.push({ date: key, count: list.length, items: `items/${key}.json`, content: `content/${key}.json` });
}

// abstract duotone thumbnails for sample articles (dev only)
const PALETTES = [['#1d2b3a', '#7f9fc2'], ['#29435c', '#e9c46a'], ['#2f3e46', '#84a98c'], ['#3b3f45', '#c9ced6'], ['#14213d', '#8ecae6'], ['#2e2a35', '#b3a9d4']];
for (let i = 1; i <= 12; i++) {
  const [a, b] = PALETTES[i % PALETTES.length];
  const r = mulberry32(i * 77);
  const shapes = Array.from({ length: 5 }, () => `<circle cx="${Math.round(r() * 400)}" cy="${Math.round(r() * 240)}" r="${Math.round(30 + r() * 120)}" fill="${b}" fill-opacity="${(0.15 + r() * 0.5).toFixed(2)}"/>`).join('');
  await writeFile(path.join(OUT, 'media', `${i}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" width="400" height="240"><rect width="400" height="240" fill="${a}"/>${shapes}<rect y="200" width="400" height="40" fill="${a}" fill-opacity=".35"/></svg>`);
}

const tagCounts = new Map();
for (const it of items) for (const t of it.tags) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
const index = {
  version: 1,
  generatedAt: NOW.toISOString(),
  title: 'SignalNews',
  retentionDays: DAYS <= 30 ? 30 : 90,
  siteUrl: 'https://h3nryza.github.io/SignalNews/',
  repo: 'h3nryza/SignalNews',
  days,
  folders: folderTree,
  sources: sources.map(({ _aggregator, _host, ...s }) => s),
  tags: [...tagCounts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
  stats: { items: items.length, sources: sources.length, clusters: new Set(items.filter((i) => i.cluster.size > 1).map((i) => i.cluster.id)).size, durationMs: 48211 },
  errors: sources.filter((s) => s.status === 'error').map((s) => ({ sourceId: s.id, message: s.error })),
};
await writeFile(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
console.log(`sample-data: ${items.length} items over ${days.length} days, ${sources.length} sources -> ${path.relative(process.cwd(), OUT) || '.'}`);
