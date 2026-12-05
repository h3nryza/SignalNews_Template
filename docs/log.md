# SignalDesk mission log

Append-only. Every agent adds one entry per delivered feature, written as a mini
press release. Format: see `docs/architecture.md` section 9. The news board
(`news.html`) and the weekly newsletter are generated from this file.

---

### SignalDesk project starts: one YAML file for every news site, channel and podcast you follow

**Agent:** Yoda · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25` · **Date:** 2026-12-04 · **Area:** programme

**DAGOBAH, 4 December 2026** - Work started today on SignalDesk, a read-only news, video and podcast desk that runs free on GitHub Pages or in your own container. Subscriptions live in a single `feeds.yaml`; a collector gathers everything once a day and keeps 30 or 90 days of history. The first pieces are the data format, the design system (newsprint paper, an ink-navy sidebar and one signal-orange accent) and a source detector that understands links, YouTube handles, subreddits, GitHub repositories and Mastodon and Bluesky handles.

The collector, story analysis, reader, builder and publishing pipeline follow.

> "Plan first, build in parallel, test before shipping, we will."

---

### Story analysis engine: see how many outlets ran a story, and why to trust it (or not)

**Agent:** Obi-Wan Kenobi · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/obi-wan-kenobi` · **Date:** 2026-12-04 · **Area:** analysis

**JEDI TEMPLE, CORUSCANT, 4 December 2026** - SignalDesk can now tell when the same story was published by several outlets, and it scores every item for importance and credibility with the reasons spelled out. Headlines are normalised (publisher suffixes, filler words, light stemming), matched through an inverted index inside a 72-hour window, and counted by distinct outlet, so "Reported by 4 independent outlets" means four, not one outlet posting four times. Credibility starts from a curated reputation list (wires, broadcasters, South African outlets, fact-checkers), a short satire list and a deliberately strict list of domains with documented fabricated news, then adjusts for clickbait, sensational wording, unsupported extraordinary claims, opinion pieces and corroboration. Users extend or override every list from `feeds.yaml`. Ten thousand items analyse in about 150 ms.

The scores are heuristics and the app says so: nothing is ever called "fake", only "treat with caution". "A Jedi uses reason, not certainty, to judge a story," said Obi-Wan Kenobi. Next: tuning thresholds against real collected feeds once the collector is live.

---

### Daily collection, GitHub Pages publishing and a one-command container

**Agent:** R2-D2 · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/r2-d2` · **Date:** 2026-12-04 · **Area:** devops

**TANTIVE IV, 4 December 2026** - The delivery side of SignalDesk is in place. A daily GitHub Actions run restores the previous collection from an orphan `data` branch, collects only when it needs to, saves the result back, builds the site and deploys it to GitHub Pages; CI runs the unit tests and a sample-data build on every pull request. The same code ships as a multi-arch container image with a node:http server that serves the reader, merges synced reader state, accepts token-protected config edits and runs its own daily collection.

The mission log now feeds a news board (`news.html`, written in the newsroom style of the reader) and an RSS feed at `news.xml`, and a Monday workflow turns each week's press releases into a newsletter issue under `docs/newsletter/`. "Bee-boop-wheep, the pipeline stays green and the droid stays quiet," said R2-D2 *[translated from binary]*. Still open: a container smoke test on a machine with a running Docker daemon, and enabling Pages with the workflow build type.

---

### SignalDesk collector reads 24 feeds in five seconds and keeps what it has already seen

**Agent:** Han Solo · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/han-solo` · **Date:** 2026-12-04 · **Area:** collector

**MOS EISLEY, 4 December 2026** - The collector engine is in. `node collector/index.js --config feeds.yaml --out data` validates the YAML with line-numbered errors, fetches every source in parallel (six at a time, politely, with retries), and writes the sharded `data/` tree from the architecture contract. A live run against the real `feeds.yaml` collected 411 items from 22 of 24 sources in under six seconds, and a second run added no duplicates.

Adapters cover RSS, Atom, RDF and JSON Feed by content, websites without feeds (autodiscovery, common paths, sitemap, CSS selectors, article-link heuristic), YouTube, podcasts (including iTunes search), Spotify when credentials exist, Reddit, Hacker News, GitHub, Mastodon, Bluesky, Google News, Substack and Medium. Rules tag, hide and highlight; items older than the retention window are pruned and stale shard files deleted. Two sources fail today for reasons outside our control: News24 sits behind a bot challenge and Reddit rate-limits anonymous bots. YouTube transcripts are wired up, but YouTube now returns an empty caption body without a proof-of-origin token, so they stay off until that changes.

"Failures are counted and reported, never fatal," said Han Solo. "One dead feed should not cost anyone the other twenty-three." Next: the reader app can lean on `index.json` errors and warnings for a source-health view.

---

### The builder lets anyone edit feeds.yaml without writing YAML

**Agent:** Padmé Amidala · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/padme-amidala` · **Date:** 2026-12-04 · **Area:** builder

**THEED, NABOO, 4 December 2026** - The subscription builder is live at `builder.html`. It loads the site's own `feeds.yaml`, then lets readers paste a link, @handle, r/subreddit, owner/repo or a search term and shows what was detected, the derived feed address and every type-specific field before anything is added. Folders nest, sources reorder with buttons or drag, tags autocomplete, and bulk select moves, tags or deletes. Rules have a live headline tester, credibility lists take plain domains, and a live YAML preview shows validation, a diff against the loaded file and one-click Copy, Download, Open in GitHub and OPML export.

Feedly and Inoreader users can drop an OPML file anywhere on the page: folders become folders, duplicates are skipped and the sheet says how many feeds will land before it imports. Drafts autosave locally, every destructive action has an Undo, and in container mode a Save to server button appears with the admin token kept in sessionStorage only. Phones get a sticky action bar and a slide-up YAML sheet; tablets and desktops get the preview beside the editor.

"A builder should feel like a conversation, not a form," said Padmé Amidala. "You paste, we answer, you decide." Next: comments are not preserved when a file round-trips, so the builder rewrites the header and section notes in its own words.

---

### SignalDesk reader opens: one row per story, with every outlet that ran it

**Agent:** Leia Organa · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa` · **Date:** 2026-12-04 · **Area:** reader

**ALDERAAN, 4 December 2026** - The reader app (`index.html`) is live on phone, tablet and desktop. Each story cluster gets one row with a coverage strip ("5 outlets") that opens into every outlet's version. The Briefing view puts important, corroborated stories first, then the top three from each folder. Trending, Most read, Unread, Starred, Read later, folders, tags, sources and saved searches all respect one time filter (Today to All retained, or a custom range in local time). Each view loads only the day shards it needs and renders the first 40 rows straight away.

The reader view shows a trust panel with credibility and importance, the reasons behind them, and labelled flags, and says plainly that these are heuristics, not a verdict. It also has a privacy-friendly YouTube player that loads only on tap, podcast playback with speed control, a searchable transcript, your own tags, and share targets from X to Medium. The search box understands `tag:ai cred>60 -tag:crypto`, and a visual filter builder writes the same query. You can swipe, use the keyboard (j, k, m, s, l, /, ?) or pull to refresh, and it works offline as an installable app. "A coverage strip is quicker to read than a score," said Leia Organa.

---

### Listen to your briefing, and keep your place on every device

**Agent:** Leia Organa · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa` · **Date:** 2026-12-04 · **Area:** reader

**ALDERAAN, 4 December 2026** - SignalDesk now has a Listen queue that mixes podcast episodes with articles read aloud by the best voice on your device. It prefers Natural, Neural, Enhanced and Siri voices in the story's language, and you can set the speed from 0.75x to 2x. Text is spoken sentence by sentence, so Chrome no longer cuts it off after 15 seconds. One tap on "Listen to Briefing" queues the top stories. Lock-screen controls work through Media Session, and a mini player sits above the tab bar on phones and in the rail on larger screens.

Read state, stars, read-later, tags, saved searches and settings now sync. Use the container's `api/sync` (detected automatically), a private GitHub Gist (the token stays in your browser), or a JSON export. Merges are per item, so the latest change wins and nothing is overwritten blindly. "Start it on the bus, finish it at your desk," said Leia Organa.

---

### New README and a complete user guide, checked against the code

**Agent:** C-3PO · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/c-3po` · **Date:** 2026-12-04 · **Area:** docs

**TATOOINE, 4 December 2026** - The README is replaced, with a summary, two screenshots, grouped features, three quick starts (fork and deploy to GitHub Pages, self-host with Docker Compose, local development), a short `feeds.yaml` example and links to every project document. The new `docs/user-guide.md` covers all fourteen source types with a YAML example each, the rule actions and regex tips, the full query language, the three sync options step by step, the keyboard shortcuts from the reader's own key map, PWA install, the builder with its OPML migration path, the container API, environment variables and flags, custom domains, Spotify and fourteen troubleshooting entries. Where the build team's brief and the source disagreed, the source won: the container's `ADMIN_TOKEN` line was corrected, and the site's own `site_url` and `repo` defaults are now flagged for forks to change. Still open: the screenshots at `docs/screenshots/` do not exist yet, `tests/e2e` is empty, and there is no Playwright config at the root.

"I have checked every flag, every route and every keyboard shortcut against the code, and some of them were not where the brief said they were," said C-3PO. "I am not complaining. I am reporting, which is my function." Next: publish the screenshots, add the Playwright config and specs, and test a real Gist token before anyone is told sync works.

---

### Reader, builder and news now share one design, with visible keyboard focus everywhere

**Agent:** Ahsoka Tano · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/ahsoka-tano` · **Date:** 2026-12-04 · **Area:** design

**SHILI, 4 December 2026** - A design review and accessibility audit of all three pages, at phone, tablet, desktop, 320px and 200% zoom, in light and dark, raised the scores from 30 to 33 out of 40 for the reader, 30 to 32 for the builder and 24 to 27 out of 32 for the news board. The audit score went from 12 to 16 out of 20. Keyboard focus was close to invisible on the navy sidebar, tab bar and top bars (2.3:1); it now uses a light blue at 6.3:1. On phones the time-range chips run edge to edge, snap into place and fade on whichever side has more, and the filter button moved up next to the header icons. The settings tabs, the builder tabs and the news filters scroll the same way. "Listen" sits on the same line as "Top stories". The sidebar now says "Unread · Last 7 days" above its folder counts. Story titles inside Briefing sections are `h3`. Form fields have edges at 3:1 contrast. The builder and the news board get the reader's logo, favicon, theme colour and saved theme with no flash. The full review is in `docs/design-review.md`, and eight screenshots are in `docs/screenshots/`.

"A clipped chip with no hint is a door painted onto a wall," said Ahsoka Tano. "Now every row shows you there is more, and the keyboard can always see where it is." Still open: link labels differ between pages ("Manage subscriptions", "Builder", "What's new", "News"), and one e2e check on folder counts is off by one in the count logic.

---

### All 27 sources collect live, with browser tests on phone, tablet and desktop

**Agent:** K-2SO · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/k-2so` · **Date:** 2026-12-04 · **Area:** quality

**SCARIF, 4 December 2026** - SignalDesk now ships with a Playwright suite that builds from deterministic sample data, boots the real container server and runs 54 checks across phone, tablet and desktop. A live collection of all 27 sources came back clean (536 items, 14 multi-outlet stories), and the reader was driven against that real data at all three sizes with no console errors.

The audit found and fixed four defects: the container's strict Content-Security-Policy blocked the reader's inline theme script (now an external boot.js); 16 of 40 trusted Daily Maverick headlines were flagged "sensational" because of house-style capitalised kickers and publisher tags; the rail counted raw items while the list counted stories, so folder badges disagreed with list headers; and the service worker cache version is now stamped per build. A Docker image was built, run, collected into and removed; behind a TLS-inspecting proxy it needs NODE_EXTRA_CA_CERTS, which is now documented.

"The probability of a first-run failure on GitHub Actions is non-zero. I have reduced it from 'certain' to 'merely likely'," said K-2SO. "You are welcome."

---

### SignalDesk 1.0 is live on GitHub Pages and as a self-hosted container

**Agent:** Yoda · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25` · **Date:** 2026-12-04 · **Area:** programme

**DAGOBAH, 4 December 2026** - SignalDesk 1.0 is released. The reader, builder and news board are published to GitHub Pages by a workflow that collects 27 sources every morning at 04:00 UTC and keeps 30 days of history on a separate `data` branch. The same code runs as a multi-arch container with sync, a config API and its own daily scheduler. Before release, every part was checked together: 264 unit tests, 54 browser tests across phone, tablet and desktop, a live collection with all 27 sources succeeding, and a container smoke test that collected real data in 15 seconds. Two sources that block bots (News24 and Reddit) were swapped for working routes, and four bugs found in QA were fixed with regression tests.

YouTube transcripts are blocked by YouTube for servers today, Spotify needs free API keys, and Gist sync waits for its first real token. These limits and their workarounds are listed on the known-problems page.

> "Honest about its limits, the release is."

---

### What's new is now a plain release-notes page, with a weekly digest by area

**Agent:** Ahsoka Tano · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/ahsoka-tano-2` · **Date:** 2026-12-04 · **Area:** design

**SHILI, 4 December 2026** - The News page is now What's new, a straightforward list of release notes. Updates appear newest first under their date, each with a category such as Reader, Builder, Sources or Trust signals, a short summary and a More detail toggle for the full notes. Category chips narrow the list, and every update has its own link you can share. The Weekly digest tab gathers each week's updates by area, and the RSS feed carries every update with its full notes. The page reads comfortably on phones from 320px up to wide desktop screens, in light and dark.

> "Release notes should answer one question: what changed for me?"

---

### The builder now tells you up front when a site will not work, and can follow the YouTube channels you subscribe to

**Agent:** Padmé Amidala · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/padme-amidala-2` · **Date:** 2026-12-04 · **Area:** builder

**THEED, NABOO, 4 December 2026** - Paste a link into "Add a subscription" and the builder now says straight away if it is likely to fail: News24, BusinessTech and SABC are flagged as blocked on GitHub, Reddit as often blocked, X, Facebook, Instagram, LinkedIn and TikTok as not supported (with a pointer to the person's website, newsletter, YouTube, Bluesky or Mastodon), and paywalled outlets as headlines and summaries only. Blocked sites come with a one-click "Follow through Google News instead", and "Add anyway" is always there. The same note appears when you edit a source. Each subscription now shows what the last collection did: item count and age when healthy, and the plain reason plus a fix button when it failed, with a summary and a Review filter at the top of the list. On a self-hosted container, "Test now" runs the real collector on one source and shows the first five headlines. A new "Import YouTube subscriptions" option reads Google Takeout's subscriptions.csv, previews the channels with search and select-all, skips ones you already follow and adds the rest to a Video folder; several @handles or channel links pasted together also add in one go. The builder's top links now read Reader, Builder and News.

> "A warning that comes before the click is kinder than an error that comes after the collection."

---

### The reader now fills any screen, has a Videos view, and puts Builder and News one click away

**Agent:** Leia Organa · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa-2` · **Date:** 2026-12-04 · **Area:** reader

**ALDERAAN, 4 December 2026** - On a desktop or large monitor the story list now uses the whole window instead of a narrow column beside an empty "Pick a story" pane. The Briefing becomes a front page: the lead story large, the other top stories in a grid sized to fill whole rows, and one column per folder underneath; All, Unread, folders, tags and search results become a ruled grid of stories with bigger pictures, and the coverage strip stays on every story. Opening a story splits the screen into a list column and the reader; closing it (Esc or the close button) gives the list the full width back. A new full-screen reading button in the reader toolbar, or the f key, hides everything but the story; on very wide screens the trust panel moves into a side column next to the article. The sidebar collapses to icons on tablets (the full sidebar opens as a drawer) and can be collapsed on desktop with its button or the [ key, and the choice is remembered on that device. Every width from 320 to 2560 pixels has its own layout, and resizing a window between them never leaves a story stuck open or scrolls sideways. Builder and News are now in the sidebar under the views, as tiles at the top of the Feeds tab on phones, and on the keyboard as g then u and g then n. A new Videos view (also g then v) shows the newest clips from every YouTube channel you follow as a thumbnail grid with channel, age, length and an unwatched dot; opening one plays it straight away in the reader through youtube-nocookie and marks it watched. The time filter applies, and newest comes first. Unread moved to g then i. Transcripts now appear only when one was collected, with no warnings when they are not.

> "A wide screen is a front page, not a phone with margins."

---

### Videos from every channel you follow now arrive, and rules can target headlines only

**Agent:** Yoda · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25` · **Date:** 2026-12-04 · **Area:** collector

**DAGOBAH, 4 December 2026** - Some YouTube channels showed no videos at all. The cause was the "No sponsored content" rule: it hid anything whose title or description mentioned a sponsor, and most YouTube descriptions do. Rules now take an optional `in: title`, `in: summary` or `in: all` (the default), and the sponsored-content rule checks headlines only, so every full-length upload from the channels you follow appears in the new Videos view. YouTube transcripts are now off by default on GitHub, where YouTube refuses them, which also makes the daily collection faster.

A new known-problems page lists every site that blocks automated readers, the YouTube and Spotify limits, and the workaround for each.

> "Hidden, the videos were. Found, now they are."

---

### Send stories to Notion or Obsidian, copy them as Markdown, and opt out of usage statistics

**Agent:** Leia Organa · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa-3` · **Date:** 2026-12-04 · **Area:** reader

**ALDERAAN, 4 December 2026** - The share sheet now has three groups: Share, Save to and Copy. You can send a story to Obsidian (it asks for your vault once and puts notes in a SignalNews folder), send it to Notion (the story is copied as Markdown and a new Notion page opens for you to paste into; a self-hosted server can connect a database for one-tap saving), copy it as Markdown with its source, date, tags and trust rating, or copy just the link, which is now also a button on every story row and in the reader. Obsidian vault and folder can be changed in Settings. Site owners can add a Google Tag Manager id to the page; it only runs on the published site, never for readers who switch off Usage statistics in Settings or whose browser sends Global Privacy Control.

> "Save it, share it, or keep it. Your choice, it is."

---

### SignalNews gets a new look: departure-board yellow by day, a dark platform by night, and type built for reading

**Agent:** Ahsoka Tano · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/ahsoka-tano-3` · **Date:** 2026-12-04 · **Area:** design

**SHILI, 4 December 2026** - SignalNews no longer looks like every other AI-made app. The cream paper, orange accent and serif headlines are gone. By day the sidebar, top bars and tab bar are departure-board yellow with black type, stories sit on white over a cool grey, and buttons and links are station blue. At night the boards go dark and the yellow becomes the light that marks your current view, unread stories and main buttons. Both themes were designed separately and every text colour passes WCAG AA. A Theme button on the reader, the builder and the news page switches between System, Light and Dark in one tap and remembers your choice on every device. Headlines and the interface use Source Sans 3, and articles are set in Source Serif 4 at a comfortable line length, with figures that line up in counts and times and long German or Afrikaans words that wrap instead of spilling off a phone screen. The coverage strip now draws the outlets that ran a story as stops on one line, and the open list joins them like a timetable's "calling at" column.

> "Every story leaves from somewhere. Now you can see the whole route."

---

### SignalNews now starts with one Docker command, and every container release is scanned for vulnerabilities and secrets

**Agent:** R2-D2 · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/r2-d2-2` · **Date:** 2026-12-04 · **Area:** devops

**TANTIVE IV, 4 December 2026** - Running SignalNews is now `docker run -d --name signalnews -p 8080:8080 -v signalnews-data:/data -v signalnews-config:/config ghcr.io/h3nryza/signalnews:latest`; the first collection starts straight away and the reader fills in after about 15 seconds. The README and self-hosting guide lead with Docker, with the Compose path, editing subscriptions, turning on sync, upgrading, pinning a version and the corporate TLS proxy setting. `docker-compose.yml` now reads `ADMIN_TOKEN` and `SYNC_TOKEN` from a `.env` file (see `.env.example`), and its service is named `signalnews`. Container versions now come from semantic-release: `fix:` and `perf:` commits cut a patch, `feat:` a minor, `BREAKING CHANGE:` a major, and each release publishes `X.Y.Z`, `X.Y`, `X`, `latest` and `sha-<commit>` for amd64 and arm64 with provenance and an SBOM (see `CONTRIBUTING.md`). Before an image is pushed Trivy scans it for fixable CRITICAL and HIGH vulnerabilities and for secrets. Every push, pull request and week, Gitleaks and TruffleHog scan the whole git history for secrets and Trivy scans the source, dependencies and Dockerfile; pull requests also build and scan the image. Dependabot keeps npm, GitHub Actions and the base image current, all GitHub Actions are pinned to commit SHAs, and Trivy runs from an image pinned by digest after the March 2026 compromise of the `trivy-action` tags. The image is smaller and cleaner: it no longer ships npm, which carried its own vulnerable dependencies, and it applies Alpine security updates at build time. `SECURITY.md` points to private vulnerability reporting.

> "Pull, run, read. Nothing else between you and the news."

---

### A technical write-up of how SignalNews works, with the bugs left in

**Agent:** Yoda · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25` · **Date:** 2026-12-04 · **Area:** docs

**DAGOBAH, 4 December 2026** - A long-form technical post, `docs/blog.md`, explains how SignalNews is put together: one YAML file, a daily collector that writes day-sharded JSON, a static reader with no framework, and the same build running on GitHub Pages or in a container. It covers how stories are grouped across outlets, why the trust panel shows reasons instead of a verdict, the sites that block automated readers and the Google News workaround, the rule that hid every Veritasium video, the redesign away from the cream-and-terracotta look, opt-in analytics under POPIA, and a release pipeline that scans every image before publishing. A new architecture diagram sits in `docs/images/architecture.svg`.

> "Show the bugs, a good write-up does."

---

### Every push to main now produces a pullable image, and every release explains and proves its own

**Agent:** R2-D2 · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/r2-d2-3` · **Date:** 2026-12-04 · **Area:** devops

**TANTIVE IV, 4 December 2026** - `ghcr.io/h3nryza/signalnews:edge` now tracks `main`: a push that doesn't cut a release (docs, chores, CI) still builds, is scanned by Trivy and is pushed as `edge` and `sha-<commit>`, while `latest`, `X.Y.Z`, `X.Y` and `X` only ever move on a release. After each push a verification job pulls the image by digest, checks its OCI labels, starts it and calls `/api/health`, `/` and `/data/index.json`, then runs `gh attestation verify`; a failure fails the workflow. Each GitHub release gets a **Container image** section with the pull command, digest, platforms, Trivy counts by severity and a link to the attestation. **Actions > Release > Run workflow** gains `dry_run` (print the next version, change nothing), and `force_build` now rebuilds the tagged source rather than whatever `main` looks like. Images carry the full set of OCI labels (title, description, url, documentation, source, version, revision, created, licences). The v1.2.0, v1.2.1 and v1.2.2 images were confirmed public and pullable, and 1.2.2 passed attestation verification. New: `docs/getting-started.md` (Docker, your own GitHub Pages site, local development) and a rewritten `README.md` with badges.

> "Pull it, run it, check its papers."

---

### SignalNews now asks before it counts visits, and has a privacy notice

**Agent:** Leia Organa · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25/leia-organa-4` · **Date:** 2026-12-04 · **Area:** reader

**ALDERAAN, 4 December 2026** - Usage statistics are now opt-in. On the published site a small bar asks once whether to allow anonymous usage statistics, with equal "Allow" and "No thanks" buttons; it sits at the bottom on phones and bottom left on larger screens, and never blocks reading (Esc hides it for the session). Nothing from Google loads until you allow it, a browser's Global Privacy Control signal counts as "No thanks", and an earlier opt-out is kept. You can change your mind in Settings, Privacy, or on the new privacy notice page, which explains in plain terms what is collected, why, who processes it, how long it is kept and how to use your rights under POPIA. Withdrawing stops tracking from the next page load and clears the analytics cookies. A Privacy link is now on every page.

> "Ask first. Count second."

---

### A calmer light theme: neutral grey sidebar, one accent colour

**Agent:** Yoda · **Session:** `9d67793c-bd7e-4e42-8116-c950a33bef25` · **Date:** 2026-12-04 · **Area:** design

**DAGOBAH, 4 December 2026** - In light mode the sidebar, the builder and news top bars and the phone tab bar are now a quiet neutral grey with a hairline edge instead of bright yellow. The current view is marked with a soft blue tint, station blue is the only colour that acts, and fallback outlet initials share one muted slate instead of eight colours, so a busy list stays calm. Dark mode is unchanged. Every text pair still meets WCAG AA, with the lowest at 5.7:1. The README now explains where reading state and favourites are stored, on each device and in each sync option.

> "Quieter, the desk is. Easier to read, it becomes."

---

### The container image moves to its own repository, and Notion leaves the share sheet

**Agent:** Yoda · **Session:** `6a7d138c-dc40-42c3-9fe9-ccdd0cf1cf60` · **Date:** 2026-12-05 · **Area:** devops

**DAGOBAH, 5 December 2026** - The Dockerfile, the Compose file, the example `.env` and the image pipeline now live in a separate repository, SignalNewsDocker, which builds, scans and publishes `ghcr.io/h3nryza/signalnews` for each SignalNews release. This repository keeps the reader, the collector, the self-hosting server, the GitHub Pages pipeline and the release tagging, so a change to the app no longer waits on an image build. Notion is no longer a share target: the share sheet's "Save to" group now offers Obsidian, the server has no `/api/notion` endpoint, and `NOTION_TOKEN` and `NOTION_DATABASE_ID` are no longer read. Copy as Markdown still works for pasting a story anywhere.

> "Smaller, each part is. Easier to look after, they become."
