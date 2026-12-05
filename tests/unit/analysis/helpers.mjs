export const NOW = new Date('2026-12-04T12:00:00Z');
export const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600e3).toISOString();

export const sources = [
  { id: 'bbc', name: 'BBC World', type: 'rss', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', siteUrl: 'https://www.bbc.co.uk/news' },
  { id: 'guardian', name: 'The Guardian', type: 'rss', url: 'https://www.theguardian.com/world/rss', siteUrl: 'https://www.theguardian.com' },
  { id: 'npr', name: 'NPR News', type: 'rss', url: 'https://feeds.npr.org/1001/rss.xml', siteUrl: 'https://www.npr.org' },
  { id: 'news24', name: 'News24', type: 'rss', url: 'https://feeds.news24.com/articles/news24/TopStories/rss', siteUrl: 'https://www.news24.com' },
  { id: 'gnews', name: 'Google News', type: 'google-news', url: 'https://news.google.com/rss/search?q=x', siteUrl: 'https://news.google.com' },
  { id: 'hn', name: 'Hacker News', type: 'hackernews', url: 'https://hnrss.org/frontpage', siteUrl: 'https://news.ycombinator.com' },
  { id: 'onion', name: 'The Onion', type: 'rss', url: 'https://theonion.com/rss', siteUrl: 'https://theonion.com' },
  { id: 'info', name: 'Infowars', type: 'rss', url: 'https://infowars.com/rss', siteUrl: 'https://www.infowars.com' },
  { id: 'blog', name: 'Some Blog', type: 'rss', url: 'https://someblog.example/feed', siteUrl: 'https://someblog.example' },
  { id: 'blog2', name: 'Other Blog', type: 'rss', url: 'https://otherblog.example/feed', siteUrl: 'https://otherblog.example' },
  { id: 'blog3', name: 'Third Blog', type: 'rss', url: 'https://third.example/feed', siteUrl: 'https://third.example' },
];
export const sourcesById = new Map(sources.map((s) => [s.id, s]));

let n = 0;
export function item(over = {}) {
  n++;
  return {
    id: over.id || 'i' + String(n).padStart(5, '0'),
    sourceId: 'bbc', title: 'Untitled story ' + n, url: 'https://example.test/a/' + n,
    author: 'A Writer', summary: '', published: hoursAgo(2), fetched: hoursAgo(1),
    type: 'article', tags: [], popularity: null, origin: null, highlight: false,
    ...over,
  };
}
export const analyze = async (items, config = { credibility: {} }, now = NOW) => {
  const { analyzeItems } = await import('../../../collector/lib/analysis.js');
  return analyzeItems(items, { sourcesById, config, now });
};
