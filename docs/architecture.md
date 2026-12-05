# SignalNews architecture and contracts

SignalNews is a read-only news, video and podcast reader. Subscriptions live in one
YAML file (`feeds.yaml`). A collector runs once a day, writes static JSON, and a
static web app reads that JSON. The same code runs on GitHub Pages or in a container.

This document is the **contract** between the parts. If you change a shape here,
update every consumer and the tests.

## 1. Repository layout

```
feeds.yaml                     subscriptions + settings (the only file users edit)
collector/                     Node 20+ ESM collector (no build step)
  index.js                     CLI: --config feeds.yaml --out data [--validate] [--only <sourceId>] [--offline]
  lib/config.js                load + validate + normalise feeds.yaml
  lib/sources/<type>.js        one adapter per source type (see section 3)
  lib/normalize.js             raw entry -> Item, ids, summaries, sanitising
  lib/analysis.js              clustering, importance + credibility scoring
  lib/credibility-data.js      curated domain lists, clickbait lexicon
  lib/store.js                 merge with previous data, retention pruning, day sharding
  lib/http.js                  fetch with timeout, retries, UA, conditional requests
web/                           static app; served as-is (relative URLs only!)
  index.html                   reader app
  builder.html                 YAML builder / OPML import-export
  news.html                    project news board + weekly newsletter archive
  css/tokens.css base.css      shared design system (owned by the reader app)
  css/app.css builder.css news.css
  js/lib/*.js                  pure modules (no DOM) - unit-tested from Node
  js/*.js                      UI modules
  vendor/js-yaml.mjs           vendored ESM build of js-yaml
  manifest.webmanifest sw.js   PWA
server/index.mjs               container server: static files, /api/*, daily scheduler
scripts/build.mjs              assemble dist/ (web + data + news.json + feeds.yaml)
scripts/newsletter.mjs         docs/log.md -> weekly newsletter issues
scripts/sample-data.mjs        deterministic sample data for dev + e2e tests
tests/unit/**/*.test.mjs       node --test
tests/e2e/*.spec.mjs           Playwright smoke tests (mobile, tablet, desktop)
docs/                          tasks.md, log.md, architecture.md, newsletter/
```

**Relative URLs everywhere in `web/`.** GitHub Pages serves the site under
`/SignalNews/`; the container serves it under `/`. Never write `href="/..."`.

## 2. `feeds.yaml` schema

```yaml
settings:
  title: SignalNews                 # shown in the app header
  retention_days: 30                # 30 or 90 (any 1..365 accepted, warned if not 30/90)
  collect_time: "04:00"             # UTC, container scheduler (GitHub cron lives in the workflow)
  max_items_per_source: 40
  transcripts: true                 # try YouTube transcripts (best effort)
  full_text: false                  # fetch article pages for full text (slow; per-source override)
  site_url: https://h3nryza.github.io/SignalNews/
  repo: h3nryza/SignalNews   # used by builder "Open in GitHub" and sync hints

rules:                              # applied at collect time, in order
  - name: AI                         # free label
    match: "\\b(AI|LLM|GPT|Claude|OpenAI)\\b"   # JS regex, case-insensitive, title + summary
    add_tags: [ai]
  - name: No sponsored posts
    match: "sponsored|advertorial"
    in: title                       # title | summary | all (default all)
    action: hide                    # hide | highlight | (default) tag-only
  - name: Breaking
    match: "breaking"
    action: highlight

credibility:                        # extends the built-in lists in credibility-data.js
  trusted: [reuters.com, apnews.com]
  untrusted: []
  satire: [theonion.com]

folders:
  - name: News
    tags: [news]                    # inherited by every source in the folder (and subfolders)
    sources:
      - name: BBC World
        url: https://feeds.bbci.co.uk/news/world/rss.xml
        tags: [world]
    folders:                        # nesting allowed, any depth
      - name: South Africa
        sources: []
```

### Source fields

| field | meaning |
|---|---|
| `name` | display name (defaults to feed title, then hostname) |
| `id` | optional stable id; default = slug(folder path + name) |
| `type` | `auto` (default) or one of the types in section 3 |
| `url` | feed URL, site URL, channel URL, etc. Optional when a type-specific key is set |
| `tags` | list of tags; merged with inherited folder tags |
| `enabled` | default `true` |
| `max_items` | override `settings.max_items_per_source` |
| `weight` | importance multiplier, default `1` (0.5 .. 3) |
| `credibility` | 0..100 override for the source |
| `full_text` | fetch article pages for full text |
| `transcripts` | YouTube transcript override |
| type-specific | `channel` (`@handle`, `UC…` id or URL), `playlist`, `search` (podcast search term), `show` (Spotify show id), `subreddit`, `repo` (`owner/name`), `handle` (`@user@instance` / `name.bsky.social`), `query` (Google News / HN search), `selectors` (website scraping: `item`, `title`, `link`, `summary`, `date`, `image`) |

## 3. Source types

`rss` (RSS 0.9x/1.0/2.0, Atom, RDF, JSON Feed - auto-detected from content),
`website` (feed autodiscovery via `<link rel=alternate>`, then common paths
`/feed`, `/rss`, `/atom.xml`, `/index.xml`, then sitemap, then CSS `selectors`, then
heuristic article-link extraction), `sitemap`, `youtube` (channel/handle/playlist ->
`https://www.youtube.com/feeds/videos.xml?...`, optional transcript), `podcast`
(RSS with enclosures, or `search:` resolved through the free iTunes Search API),
`spotify` (show episodes via Spotify Web API client-credentials when the
`SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET` env vars exist; otherwise skipped with a
warning; items carry an embed URL), `reddit`, `hackernews` (hnrss.org),
`github` (releases/commits/tags atom), `mastodon`, `bluesky`, `google-news`
(search RSS), `substack`, `medium`.

Type detection from a URL is shared by the collector and the builder:
`web/js/lib/source-detect.js` (pure, no DOM, no fetch).

## 4. Collector output (`data/`)

All timestamps are ISO-8601 UTC strings. Items are sharded by the **UTC date of
`published`** (fallback `fetched`). Shards older than `retention_days` are deleted.

```
data/
  index.json
  items/2026-12-04.json
  content/2026-12-04.json
```

### `data/index.json`

```jsonc
{
  "version": 1,
  "generatedAt": "2026-12-04T04:00:12Z",
  "title": "SignalNews",
  "retentionDays": 30,
  "siteUrl": "https://…",
  "repo": "owner/name",
  "days": [ { "date": "2026-12-04", "count": 412, "items": "items/2026-12-04.json", "content": "content/2026-12-04.json" } ],   // newest first
  "folders": [ { "name": "News", "path": "News", "children": [ /* same shape */ ], "sources": ["news-bbc-world"] } ],
  "sources": [ {
      "id": "news-bbc-world", "name": "BBC World", "type": "rss",
      "url": "https://…/rss.xml", "siteUrl": "https://www.bbc.co.uk/news",
      "icon": "https://www.google.com/s2/favicons?domain=bbc.co.uk&sz=64",
      "folder": "News", "tags": ["news","world"],
      "credibility": 88, "weight": 1,
      "status": "ok",            // ok | error | skipped
      "error": null, "lastFetched": "…", "itemCount": 37
  } ],
  "tags": [ { "tag": "ai", "count": 51 } ],
  "stats": { "items": 4120, "sources": 32, "clusters": 210, "durationMs": 48211 },
  "errors": [ { "sourceId": "…", "message": "…" } ]
}
```

### `data/items/<date>.json`

```jsonc
{ "date": "2026-12-04", "items": [ Item, … ] }
```

```jsonc
// Item
{
  "id": "a1b2c3d4e5f6",            // 12-char hex sha1 of canonical url || guid
  "sourceId": "news-bbc-world",
  "title": "…",
  "url": "https://…",              // canonical, tracking params (utm_*, fbclid…) removed
  "author": "…" ,                  // or null
  "summary": "plain text ≤ 400 chars",
  "image": "https://…",            // or null
  "published": "2026-12-04T03:10:00Z",
  "fetched": "2026-12-04T04:00:03Z",
  "type": "article",               // article | video | podcast | post | release | discussion
  "tags": ["news","world","ai"],
  "media": null,                   // or { "kind": "youtube|audio|video|spotify", "url": "…", "embedUrl": "…", "duration": 1234, "thumbnail": "…" }
  "hasContent": true,              // content/<date>.json has html/text for this id
  "hasTranscript": false,
  "lang": "en",                    // or null
  "popularity": null,              // or { "score": 412, "label": "412 points" } (HN, Reddit, YouTube views…)
  "origin": null,                  // aggregators (Google News, HN, Reddit): { "name": "Reuters", "domain": "reuters.com" } of the linked article
  "cluster": { "id": "c-9f8e7d", "size": 3, "sources": ["news-bbc-world","tech-verge","…"] },
  "scores": {
    "importance": 72,              // 0..100
    "credibility": 81,             // 0..100
    "flags": ["corroborated"],     // see analysis section
    "reasons": ["Reported by 3 independent sources", "High-credibility source (BBC)"]
  },
  "highlight": false
}
```

### `data/content/<date>.json`

```jsonc
{ "a1b2c3d4e5f6": { "html": "<p>sanitised…</p>", "text": "plain text ≤ 20000 chars", "transcript": "…or null" } }
```

## 5. Analysis (`collector/lib/analysis.js`)

Distinct-source counting and credibility use `origin.domain` when present, else the
source's site hostname.

* **Clustering** - items that report the same story across *different* sources
  (title token similarity / shared canonical URL). `cluster.size` = number of
  distinct sources. This powers "published N times" and the Trending view.
* **Importance 0..100** - corroboration (cluster size), source weight + credibility,
  recency, popularity signal, rule highlights.
* **Credibility 0..100** - source reputation (curated + `feeds.yaml credibility`),
  clickbait / sensational headline signals, satire domains, missing author/date,
  corroboration by trusted sources. It is a heuristic and the UI says so.
* **Flags** (stable vocabulary): `corroborated`, `single-source`, `trusted-source`,
  `low-credibility-source`, `satire`, `clickbait`, `sensational`, `opinion`,
  `breaking`, `unverified-claim`, `old-news`.

## 6. Client state and sync

The reader stores per-user state in `localStorage` key `signaldesk:state:v1`:

```jsonc
{
  "v": 1, "updatedAt": 1733290000000, "deviceId": "…",
  "read":    { "<itemId>": 1733290000000 },   // timestamp = last change; value 0 = unread tombstone
  "starred": { "<itemId>": 1733290000000 },
  "later":   { "<itemId>": 1733290000000 },
  "userTags":{ "<itemId>": { "tags": ["x"], "t": 1733290000000 } },
  "opens":   { "<itemId>": 3 },               // read counts -> "Most read"
  "savedSearches": [ { "id": "…", "name": "AI, no crypto", "query": "tag:ai -tag:crypto", "t": … } ],
  "prefs": { "theme": "system", "density": "comfortable", "view": "list", "voice": null, "rate": 1, "t": … }
}
```

Merge = per-key last-writer-wins by timestamp (counts: max). Sync targets:
1. **Container** - `GET/PUT /api/sync` (optional bearer `SYNC_TOKEN`).
2. **GitHub Gist** - user pastes a token with `gist` scope; state saved to a private gist `signaldesk-sync.json`.
3. **File / link** - export/import JSON.

## 7. Query language (reader filter box)

```
climate -tag:sport tag:news source:bbc folder:News type:video
is:unread is:starred is:later has:media has:transcript
cred>60 cred<40 imp>70 size>2 after:2026-12-01 before:7d  date:today|yesterday|week|month
"exact phrase"   title:"budget"   OR between terms
```

Implemented in `web/js/lib/query.js` as `parseQuery(str) -> AST` and
`matchItem(ast, item, ctx) -> boolean`; pure and unit-tested.

## 8. Container API (`server/index.mjs`)

| route | |
|---|---|
| `GET /api/health` | `{ ok, mode: "container", lastCollect, nextCollect }` - the app uses this to detect container mode |
| `GET /api/sync` / `PUT /api/sync` | state blob (merge on server too) |
| `POST /api/collect` | trigger a collection now (needs `ADMIN_TOKEN`) |
| `GET /api/config` / `PUT /api/config` | read / replace `feeds.yaml` (PUT needs `ADMIN_TOKEN`, validated first) |
| everything else | static files from `dist/`, `data/` served at `data/` |

## 9. Project news

`docs/log.md` is append-only. Each entry is:

```markdown
---

### <Headline in press-release style>

**Agent:** Han Solo · **Session:** `<session id>` · **Date:** 2026-12-04 · **Area:** collector

**MOS EISLEY, 4 December 2026** - First paragraph: what shipped and why it matters.

Second paragraph: details and what's next, written for users.

> Optional one-line in-character quote from the agent.
```

`docs/log.md` is the internal record (agent, session, dateline). Everything
public - `news.html`, `news.json`, `news.xml` and the weekly digest - is passed
through `toPublicEntry()` in `scripts/lib/log-parser.mjs`, which removes the
agent, session, dateline and `> ` quote lines. Write headlines and paragraphs
about the product, never about the agents.

`scripts/newsletter.mjs` parses these blocks, groups by ISO week and writes
`docs/newsletter/<YYYY>-W<ww>.md`; `scripts/build.mjs` turns the same data into
`dist/news.json` for `news.html`.

## 10. Cross-module interfaces (built in parallel - code against these signatures)

```js
// web/js/lib/config-schema.js  (owner: Han Solo; used by collector + builder; pure, no I/O)
export function validateConfig(obj)  // obj = parsed YAML
  // -> { config, errors: [{ path: 'folders[0].sources[2].url', message }], warnings: [{ path, message }] }
  // config = normalised: { settings, rules, credibility, folders (tree), sources (flat, each with id, folder path, inherited tags, type) }

// collector/lib/analysis.js  (owner: Obi-Wan Kenobi; pure)
export function analyzeItems(items, { sourcesById, config, now })  // -> items with .cluster and .scores set (mutates and returns)
export function sourceCredibility(source, config)                  // -> 0..100 for index.json sources[].credibility
export function domainOf(urlString)                               // -> 'bbc.co.uk' (registrable-ish hostname, no www)

// web/js/lib/state.js  (owner: Leia Organa; pure; also imported by server/index.mjs)
export function emptyState(deviceId)
export function mergeState(a, b)   // -> merged state, per-key last-writer-wins, opens = max; never throws on junk input

// web/js/lib/source-detect.js  (owner: Yoda) - detectSource, feedUrlFor, slugify, SOURCE_TYPES
```
