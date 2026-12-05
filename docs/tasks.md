# SignalNews - requirements, tasks and subtasks

Living plan. Tick boxes when done; add rows when scope changes. Owners are the
agents listed in the crew table; their work is announced in [log.md](log.md).

**Release 1.0 status (2026-12-04):** complete. 264 unit tests + 54 Playwright e2e tests (phone, tablet, desktop) green; live collection 27/27 sources; container image built and smoke-tested. Limits imposed by third parties (blocked sites, YouTube transcripts, Spotify keys) are tracked in [problems.md](problems.md).

**Status legend:** `[x]` done · `[ ]` open

## Crew (manager of managers)

| Agent | Role | Model | Owns |
|---|---|---|---|
| Yoda | Programme manager, architecture, contracts, integration, release | Opus | `docs/architecture.md`, `feeds.yaml`, `web/js/lib/source-detect.js`, tokens, release |
| Han Solo | Collector and source adapters | Sonnet | `collector/` (except analysis) |
| Obi-Wan Kenobi | Story analysis: clustering, importance, credibility / fake-news signals | Sonnet | `collector/lib/analysis.js`, `credibility-data.js` |
| Leia Organa | Reader app UX (mobile, tablet, desktop), sync, share, listen | Opus | `web/index.html`, `web/js/`, `web/css/app.css`, PWA |
| Padmé Amidala | YAML builder, OPML import/export | Sonnet | `web/builder.html`, `web/js/builder*.js`, `web/css/builder.css` |
| R2-D2 | DevOps: workflows, container, build, newsletter, news board | Sonnet | `.github/`, `server/`, `scripts/build.mjs`, `scripts/newsletter.mjs`, `web/news.html`, Docker |
| K-2SO | QA and integration: unit + e2e tests, live collection run, bug fixing | Sonnet | `tests/`, `playwright.config.mjs` |
| Ahsoka Tano | Design review (impeccable critique / audit / polish) at 3 breakpoints | Opus | design fixes across `web/css` |
| C-3PO | Documentation: README, user guide | Haiku | `README.md`, `docs/user-guide.md` |

---

## R1 Configuration (YAML)

- [x] R1.1 Single `feeds.yaml` with settings, rules, credibility lists, nested folders, sources (Yoda)
- [x] R1.2 Loader + validation with line-precise, human errors; `npm run validate` (Han)
- [x] R1.3 Folder tags inherited by sources; stable source ids (Han)
- [x] R1.4 Retention setting 30 / 90 days (Han)
- [x] R1.5 Rules: regex auto-tagging, hide, highlight (Han)

## R2 Sources ("track everything we can think of")

- [x] R2.1 RSS 0.9x/1.0/2.0, Atom, RDF, JSON Feed (Han)
- [x] R2.2 Websites without feeds: autodiscovery, common paths, sitemap, CSS selectors, heuristic links (Han)
- [x] R2.3 YouTube channels (@handle, id, URL) and playlists (Han)
- [x] R2.4 YouTube transcripts, best effort (Han) - code shipped; YouTube refuses servers today, off by default (see problems.md)
- [x] R2.5 Podcasts: RSS enclosures + free iTunes search resolution (Han)
- [x] R2.6 Spotify shows via free Web API client credentials, embeds (Han) - active once API keys are added (see problems.md)
- [x] R2.7 Reddit, Hacker News, GitHub releases, Mastodon, Bluesky, Google News search, Substack, Medium (Han)
- [x] R2.8 Shared URL -> type detection for collector + builder (Yoda)
- [x] R2.9 Polite HTTP: timeouts, retries, UA, concurrency limit, per-source error isolation (Han)

## R3 Collection and storage

- [x] R3.1 Collect once a day (GitHub cron + container scheduler) (R2-D2)
- [x] R3.2 Day-sharded JSON, retention pruning, dedupe across runs (Han)
- [x] R3.3 Persist history between runs on an orphan `data` branch (R2-D2)
- [x] R3.4 Content + transcripts stored separately, loaded on demand (Han)

## R4 Analysis

- [x] R4.1 Cross-source story clustering -> "published N times" (Obi-Wan)
- [x] R4.2 Importance score with reasons (Obi-Wan)
- [x] R4.3 Credibility / fake-news risk score with flags and reasons (Obi-Wan)
- [x] R4.4 Curated trusted / low-credibility / satire domain lists, user-extendable (Obi-Wan)

## R5 Reader UX (mobile, tablet, desktop)

- [x] R5.1 Responsive shell: phone bottom bar, tablet rail+list, desktop 3 panes (Leia)
- [x] R5.2 Briefing (important first), All, Trending (most published), Most read, Unread, Starred, Read later (Leia)
- [x] R5.3 Folder tree and tag navigation with counts (Leia)
- [x] R5.4 Time filters: today, yesterday, last week, last month, custom (Leia)
- [x] R5.5 Advanced filter: query language + visual filter builder + saved searches (Leia)
- [x] R5.6 User tags on items (Leia)
- [x] R5.7 Reader view with content, video embed, podcast player, transcript (Leia)
- [x] R5.8 Trust panel: credibility, importance, coverage strip, reasons (Leia)
- [x] R5.9 Share: native share, X, Facebook, LinkedIn, Medium, Reddit, WhatsApp, Telegram, Bluesky, Mastodon, email, copy link (Leia)
- [x] R5.10 Keyboard shortcuts, swipe gestures, pull to refresh (Leia)
- [x] R5.11 Light / dark / system theme, density setting (Leia)
- [x] R5.12 PWA: installable, offline cache of the last data (Leia)

## R6 Sync (cross-platform)

- [x] R6.1 Local state model with per-key last-writer-wins merge (Leia)
- [x] R6.2 Sync via container `/api/sync` (Leia + R2-D2)
- [x] R6.3 Sync via private GitHub Gist (Leia)
- [x] R6.4 Export / import state file (Leia)

## R7 Listen (text-to-speech, media)

- [x] R7.1 Listen queue mixing podcast audio and articles read aloud (Leia)
- [x] R7.2 Best available free voice: browser Web Speech API, ranked natural/neural voices, rate control (Leia)
- [x] R7.3 Media Session controls (lock screen) where supported (Leia)

## R8 Builder page

- [x] R8.1 Paste anything -> detected source with preview (Padmé)
- [x] R8.2 Folders, tags, rules, settings editing; live YAML preview + validation (Padmé)
- [x] R8.3 Load current `feeds.yaml`; copy, download, "Open in GitHub editor", container save (Padmé)
- [x] R8.4 OPML import (Feedly / Inoreader export) and OPML export (Padmé)

## R9 Delivery

- [x] R9.1 CI workflow: tests + build on every push / PR (R2-D2)
- [x] R9.2 Collect + deploy workflow to GitHub Pages (daily, on push, manual) (R2-D2)
- [x] R9.3 Container: Dockerfile, compose file, GHCR publish workflow (R2-D2)
- [x] R9.4 Container server: static, sync, config, scheduler, health (R2-D2)
- [x] R9.5 Custom domain support (`CNAME` from `CUSTOM_DOMAIN` repo variable) (R2-D2)
- [x] R9.6 Repo configured: Pages enabled (workflow build), first commit, push, site live (Yoda)

## R10 Project news

- [x] R10.1 `docs/log.md` append-only press-release log, Star Wars agent names (all)
- [x] R10.2 News board page built from the log (R2-D2)
- [x] R10.3 Weekly newsletter generated from the log (workflow + archive) (R2-D2)

## R11 Quality

- [x] R11.1 Unit tests: config, parsers, sources (fixtures), store/retention, analysis, query, sync merge, detection (all, K-2SO)
- [x] R11.2 E2E smoke at phone, tablet and desktop sizes (K-2SO)
- [x] R11.3 Live collection run against `feeds.yaml` (K-2SO)
- [x] R11.4 Design critique + accessibility audit + polish (Ahsoka)
- [x] R11.5 README + user guide (C-3PO)

## R12 Release 1.1 - user feedback (4 December 2026)

- [x] R12.1 Desktop fills the whole window; layout adapts continuously from 320px to 2560px; full-screen reading mode; collapsible rail (Leia)
- [x] R12.2 Builder and News shortcuts in every layout and on the keyboard (Leia)
- [x] R12.3 Videos view: newest clips from every followed YouTube channel (Leia)
- [x] R12.4 News page rebuilt as user-facing release notes and weekly digest, no authorship shown (Ahsoka)
- [x] R12.5 Builder warns when a source is likely blocked, firewalled or unsupported, with one-click alternatives and last-collection status (Padmé)
- [x] R12.6 Container "Test now" probe for a new source (Padmé)
- [x] R12.7 Import YouTube subscriptions from Google Takeout (Padmé)
- [x] R12.8 `docs/problems.md` lists every known problem and workaround (Yoda)
- [x] R12.9 Transcripts off by default on GitHub (Yoda)
- [x] R12.10 Rules can target `in: title | summary | all`; the sponsored-content rule no longer hides YouTube videos whose descriptions mention a sponsor (Yoda)

## R13 Rename and new visual identity (4 December 2026)

- [x] R13.1 Repository renamed to `h3nryza/SignalNews`; site moved to https://h3nryza.github.io/SignalNews/; product, docs, container image (`ghcr.io/h3nryza/signalnews`) and user agent renamed (Yoda)
- [x] R13.2 Browser storage keys kept stable so read state survives the rename (Yoda)
- [x] R13.3 Impeccable installed in the project (`.claude/skills/impeccable`, design-check hooks in `.claude/settings.local.json`, telemetry off) (Yoda)
- [x] R13.4 New colour world and type, designed with impeccable, replacing the cream/terracotta look; detector clean (Ahsoka)
- [x] R13.5 First-class light and dark themes with a one-tap toggle on every page (Ahsoka)

- [x] R13.6 Best-in-class typography for the UI, tuned separately for light and dark (Ahsoka)
- [x] R13.7 Local folder renamed to `SignalNews` (Yoda)

## R14 Release pipeline and security (4 December 2026)

- [x] R14.1 Container fast start: `docker run` one-liner and compose quick start first in the README (R2-D2)
- [x] R14.2 Semantic release from conventional commits drives versioned container images (R2-D2)
- [x] R14.3 Secrets scanned across the whole pipeline with two tools: Gitleaks and TruffleHog on full history (R2-D2)
- [x] R14.4 Trivy scans the container image (vulnerabilities and secrets) before publishing, plus filesystem and config scans (R2-D2)
- [x] R14.5 Dependabot version updates for npm, GitHub Actions and Docker (R2-D2)
- [x] R14.6 GitHub security features available free on public repositories enabled: secret scanning with push protection, Dependabot alerts and security updates, CodeQL default setup (extended), private vulnerability reporting (Yoda). Non-provider patterns and validity checks need a paid plan.
- [x] R14.7 All third-party actions pinned to commit SHAs (R2-D2)

## R15 Analytics and save-to integrations (4 December 2026)

- [x] R15.1 Google Tag Manager on every page, configured by `settings.gtm_id`, only on the site's own host, with an opt-out and Global Privacy Control respected (Leia)
- [x] R15.2 Send to Obsidian (obsidian:// URI) from the share sheet (Leia)
- [x] ~~R15.3 Send to Notion~~ removed on 5 December 2026: the share sheet no longer offers Notion and the server has no `/api/notion` endpoint
- [x] R15.4 Copy link and Copy as Markdown in the share sheet (Leia)

## R16 Consent, automated images and writing (4 December 2026)

- [x] R16.1 POPIA consent banner: analytics opt-in, Google Consent Mode v2 defaults denied, equal Allow / No thanks, withdrawal in Settings, Global Privacy Control honoured (Leia)
- [x] R16.2 Privacy notice at `privacy.html` with responsible party, data, cross-border transfer, cookies and POPIA rights (Leia)
- [x] R16.3 Edge image on every push to main; releases tagged X.Y.Z / X.Y / X / latest; post-publish verify job (pull by digest, smoke test, attestation); release notes list the image (R2-D2)
- [x] R16.4 Getting Started guide and rewritten README (R2-D2)
- [x] R16.5 Technical blog post `docs/blog.md` with architecture diagram (Yoda)

## Follow-ups found during the release

- [ ] Self-host favicons (collector downloads them) so the reader makes no requests to Google's favicon service; a setting already turns site icons off
- [x] Unify page link labels (Reader / Builder / News)
- [ ] Design review P3 items in [design-review.md](design-review.md): phone Feeds title, sticky header height at 200% zoom
- [ ] Make the GHCR package public after the first container publish (GitHub UI: Packages → signalnews → Package settings)
- [ ] Optional `GET /api/config` token check for private self-hosted setups
- [ ] Owner review of the privacy notice: Google Analytics retention set to 2 months, Information Officer contact for POPIA

## Later (not in this release)

- Server-side neural TTS (e.g. Piper in the container) for higher quality voices
- LLM summarisation / fact-check assist behind an optional API key
- Full-text search index (lunr / pagefind) across retained days
