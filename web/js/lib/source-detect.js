// Shared, pure source-type detection used by the collector (Node) and the
// builder page (browser). No DOM, no network.
//
// detectSource(input)  -> partial source object { type, ...type keys, name? }
// feedUrlFor(source)   -> deterministic feed URL, or null when the type needs
//                         network resolution (e.g. YouTube @handle, podcast search,
//                         plain website autodiscovery).
// SOURCE_TYPES         -> metadata for UIs and validation.

export const SOURCE_TYPES = {
  rss:          { label: 'RSS / Atom / JSON Feed', keys: ['url'], example: 'https://example.com/feed.xml' },
  website:      { label: 'Website (auto-discover or scrape)', keys: ['url', 'selectors'], example: 'https://example.com' },
  sitemap:      { label: 'Sitemap', keys: ['url'], example: 'https://example.com/sitemap.xml' },
  youtube:      { label: 'YouTube channel or playlist', keys: ['channel', 'playlist'], example: '@veritasium' },
  podcast:      { label: 'Podcast', keys: ['url', 'search'], example: 'The Daily New York Times' },
  spotify:      { label: 'Spotify show', keys: ['show'], example: '4rOoJ6Egrf8K2IrywzwOMk' },
  reddit:       { label: 'Reddit', keys: ['subreddit', 'url'], example: 'technology' },
  hackernews:   { label: 'Hacker News', keys: ['query'], example: 'frontpage' },
  github:       { label: 'GitHub releases', keys: ['repo'], example: 'anthropics/claude-code' },
  mastodon:     { label: 'Mastodon account', keys: ['handle'], example: '@user@mastodon.social' },
  bluesky:      { label: 'Bluesky account', keys: ['handle'], example: 'name.bsky.social' },
  'google-news':{ label: 'Google News search', keys: ['query'], example: 'climate policy' },
  substack:     { label: 'Substack newsletter', keys: ['url'], example: 'https://name.substack.com' },
  medium:       { label: 'Medium author or publication', keys: ['url'], example: 'https://medium.com/@name' },
};

const FEEDISH = /(\.(rss|xml|atom|rdf)(\?|$)|\/(feed|rss|atom)(\/|\.|\?|$)|feeds?\.|\/feeds?\/|format=(rss|atom|json)|\.json(\?|$)|feedburner)/i;

function toUrl(input) {
  try {
    const s = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(s);
    if (!u.hostname.includes('.')) return null;
    return u;
  } catch { return null; }
}

const host = (u) => u.hostname.replace(/^(www\.|m\.|mobile\.)/, '').toLowerCase();

/** Detect a source from whatever the user pasted (URL, handle, search text). */
export function detectSource(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return null;

  // Handles without URLs
  let m;
  if ((m = input.match(/^@?([\w.-]+)@([\w-]+(\.[\w-]+)+)$/))) {
    return { type: 'mastodon', handle: `@${m[1]}@${m[2]}`, name: `@${m[1]}` };
  }
  if ((m = input.match(/^@?([\w-]+(\.[\w-]+)*\.bsky\.social)$/i))) {
    return { type: 'bluesky', handle: m[1].toLowerCase(), name: m[1] };
  }
  if ((m = input.match(/^r\/([\w]+)$/i))) {
    return { type: 'reddit', subreddit: m[1], name: `r/${m[1]}` };
  }
  if ((m = input.match(/^@([\w.-]{3,})$/))) {
    return { type: 'youtube', channel: `@${m[1]}`, name: m[1] };
  }
  if ((m = input.match(/^(UC[\w-]{22})$/))) {
    return { type: 'youtube', channel: m[1] };
  }
  if ((m = input.match(/^([\w.-]+)\/([\w.-]+)$/)) && !input.includes('.')) {
    return { type: 'github', repo: `${m[1]}/${m[2]}`, name: `${m[2]} releases` };
  }

  const u = toUrl(input);
  if (!u || /\s/.test(input)) {
    // Free text: most likely a podcast or news search.
    return { type: 'google-news', query: input, name: `Google News: ${input}`, alternatives: [{ type: 'podcast', search: input }] };
  }

  const h = host(u);
  const path = u.pathname;

  if (h === 'youtube.com' || h === 'youtu.be' || h === 'music.youtube.com') {
    const list = u.searchParams.get('list') || u.searchParams.get('playlist_id');
    if (list) return { type: 'youtube', playlist: list };
    const cid = u.searchParams.get('channel_id');
    if (cid) return { type: 'youtube', channel: cid };
    if ((m = path.match(/^\/channel\/(UC[\w-]{22})/))) return { type: 'youtube', channel: m[1] };
    if ((m = path.match(/^\/(@[\w.-]+)/))) return { type: 'youtube', channel: m[1], name: m[1].slice(1) };
    if ((m = path.match(/^\/(c|user)\/([\w.-]+)/))) return { type: 'youtube', channel: `https://www.youtube.com/${m[1]}/${m[2]}`, name: m[2] };
    return { type: 'youtube', channel: u.href };
  }
  if (h === 'open.spotify.com' && (m = path.match(/\/show\/([\w]+)/))) {
    return { type: 'spotify', show: m[1] };
  }
  if (h === 'podcasts.apple.com' || h === 'pca.st' || h === 'pocketcasts.com') {
    return { type: 'podcast', url: u.href };
  }
  if (h.endsWith('reddit.com')) {
    if ((m = path.match(/^\/r\/([\w]+)/i))) return { type: 'reddit', subreddit: m[1], name: `r/${m[1]}` };
    if ((m = path.match(/^\/(u|user)\/([\w-]+)/i))) return { type: 'reddit', url: `https://www.reddit.com/user/${m[2]}/.rss`, name: `u/${m[2]}` };
  }
  if (h === 'news.ycombinator.com' || h === 'hnrss.org') {
    return { type: 'hackernews', query: 'frontpage', name: 'Hacker News' };
  }
  if (h === 'github.com' && (m = path.match(/^\/([\w.-]+)\/([\w.-]+)/))) {
    return { type: 'github', repo: `${m[1]}/${m[2].replace(/\.git$/, '')}`, name: `${m[2]} releases` };
  }
  if (h === 'bsky.app' && (m = path.match(/^\/profile\/([\w.:-]+)/))) {
    return { type: 'bluesky', handle: m[1], name: m[1] };
  }
  if ((m = path.match(/^\/@([\w.]+)\/?$/)) && !h.includes('medium.com')) {
    // Most likely a Mastodon / fediverse profile URL.
    return { type: 'mastodon', handle: `@${m[1]}@${h}`, name: `@${m[1]}` };
  }
  if (h === 'news.google.com') {
    const q = u.searchParams.get('q');
    if (q) return { type: 'google-news', query: q, name: `Google News: ${q}` };
    return { type: 'rss', url: u.href };
  }
  if (h.endsWith('.substack.com')) return { type: 'substack', url: `https://${u.hostname}`, name: h.split('.')[0] };
  if (h === 'medium.com' || h.endsWith('.medium.com')) return { type: 'medium', url: u.href };
  if (/sitemap[\w-]*\.xml$/i.test(path)) return { type: 'sitemap', url: u.href };
  if (FEEDISH.test(u.href)) return { type: 'rss', url: u.href };
  return { type: 'website', url: u.href, name: h };
}

/** Deterministic feed URL, or null if the collector must resolve it over the network. */
export function feedUrlFor(src) {
  const t = src?.type;
  switch (t) {
    case 'rss': case 'sitemap': return src.url ?? null;
    case 'youtube': {
      if (src.playlist) return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(src.playlist)}`;
      const c = src.channel ?? '';
      const m = String(c).match(/(UC[\w-]{22})/);
      if (m) return `https://www.youtube.com/feeds/videos.xml?channel_id=${m[1]}`;
      if (src.url && /feeds\/videos\.xml/.test(src.url)) return src.url;
      return null;
    }
    case 'reddit': {
      if (src.subreddit) return `https://www.reddit.com/r/${src.subreddit}/.rss`;
      return src.url ?? null;
    }
    case 'hackernews': {
      const q = (src.query ?? 'frontpage').trim();
      const known = ['frontpage', 'newest', 'best', 'ask', 'show', 'jobs', 'polls', 'bestcomments'];
      if (known.includes(q)) return `https://hnrss.org/${q}?points=${src.min_points ?? (q === 'frontpage' ? 0 : 50)}`.replace('?points=0', '');
      return `https://hnrss.org/newest?q=${encodeURIComponent(q)}`;
    }
    case 'github': {
      if (!src.repo) return src.url ?? null;
      const kind = src.kind ?? 'releases';
      return `https://github.com/${src.repo}/${kind === 'commits' ? 'commits' : kind}.atom`;
    }
    case 'mastodon': {
      const m = String(src.handle ?? '').match(/^@?([\w.]+)@([\w.-]+)$/);
      return m ? `https://${m[2]}/@${m[1]}.rss` : (src.url ?? null);
    }
    case 'bluesky': {
      const h = String(src.handle ?? '').replace(/^@/, '');
      return h ? `https://bsky.app/profile/${h}/rss` : (src.url ?? null);
    }
    case 'google-news': {
      const q = src.query ?? '';
      const hl = src.lang ?? 'en';
      const gl = src.region ?? 'ZA';
      return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
    }
    case 'substack': return src.url ? `${src.url.replace(/\/+$/, '')}/feed` : null;
    case 'medium': {
      if (!src.url) return null;
      const u = toUrl(src.url);
      if (!u) return null;
      if (u.pathname.startsWith('/feed/')) return u.href;
      if (host(u) === 'medium.com') return `https://medium.com/feed${u.pathname.replace(/\/+$/, '')}`;
      return `https://${u.hostname}/feed`;
    }
    case 'podcast': return src.url && !/podcasts\.apple\.com/.test(src.url) ? src.url : null;
    default: return null; // website, spotify, auto: need network
  }
}

/** Lower-case slug used for ids. */
export function slugify(s) {
  return String(s ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'source';
}
