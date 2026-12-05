import rss from './rss.js';
import website from './website.js';
import sitemap from './sitemap.js';
import youtube from './youtube.js';
import podcast from './podcast.js';
import spotify from './spotify.js';
import { substack, medium, mastodon, bluesky, github, reddit, hackernews, googleNews } from './simple.js';

const adapters = Object.fromEntries([rss, website, sitemap, youtube, podcast, spotify, substack, medium, mastodon, bluesky, github, reddit, hackernews, googleNews].map((a) => [a.type, a]));

export function getAdapter(type) {
  return adapters[type] ?? null;
}
export const ADAPTER_TYPES = Object.keys(adapters);
