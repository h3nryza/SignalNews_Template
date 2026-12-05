# Building SignalNews: a news reader that lives in one YAML file

*4 December 2026 · about 18 minutes to read*

I used Feedly for years, then Inoreader, and both left me with the same itch. They're good readers wrapped around things I didn't want: an account, a subscription, an algorithm deciding what I should see first, and my reading history sitting on somebody else's server. What I actually wanted was smaller. A list of things I follow, collected once a day, presented well on my phone in the morning and on a wide monitor at work. Read-only. Mine.

So I built SignalNews. It's live at [h3nryza.github.io/SignalNews](https://h3nryza.github.io/SignalNews/), the code is at [github.com/h3nryza/SignalNews](https://github.com/h3nryza/SignalNews), and this post is the story of how it works, where it broke, and what I'd do differently. It's a technical post. You'll see real config, real error messages and a few bugs I'm slightly embarrassed about.

One thing up front, because it shaped everything else: I didn't type most of this code. I directed a team of AI agents (Claude, running as a manager that delegated to specialist sub-agents) and acted as the product owner. That turned out to be a fascinating way to build software, and I'll spend a section on it near the end. But the architecture decisions are what make the project interesting, so let's start there.

## The shape of the thing

The core idea is boring on purpose. Nothing runs while you read.

A collector runs once a day at 04:00 UTC. It reads a file called `feeds.yaml`, fetches every source, works out which stories are the same story told by different outlets, scores each item, and writes plain JSON files. A static web app reads those files. That's it. No database, no API server, no login.

The diagram below shows the whole pipeline. The yellow box is the only thing you ever edit.

![SignalNews architecture: feeds.yaml drives a daily collector that writes day-sharded JSON, which a static app serves from GitHub Pages or a container](images/architecture.svg)

Because the output is static, the same build runs in two places. On GitHub Pages, a scheduled Actions workflow does the collecting and publishes the site for free. In a container, a small Node server serves the same files, runs the collector on its own timer, and adds the two things a static host can't do: syncing your read state between devices and saving subscription changes from the browser.

You might be wondering why not just use a framework and a database like everyone else. Fair question. The answer is cost and longevity. A static site on GitHub Pages costs nothing, has no server to patch, and still works in five years when I've forgotten how it was deployed. The container exists for people who'd rather host it themselves, and it's the same code with a thin server on top.

## One file to rule the subscriptions

Here's a trimmed `feeds.yaml`. Folders nest, tags inherit down the tree, and each source says what it is:

```yaml
settings:
  title: SignalNews
  retention_days: 30          # keep 30 or 90 days of items

rules:
  - name: AI
    match: "\\b(AI|LLMs?|Claude|OpenAI|Gemini)\\b"
    add_tags: [ai]

folders:
  - name: World News
    tags: [news]
    sources:
      - name: BBC World
        url: https://feeds.bbci.co.uk/news/world/rss.xml
    folders:
      - name: South Africa
        tags: [south-africa]
        sources:
          - name: Daily Maverick
            url: https://www.dailymaverick.co.za/dmrss/
  - name: Video
    sources:
      - name: Veritasium
        type: youtube
        channel: "@veritasium"
```

The Daily Maverick item ends up tagged `news` and `south-africa` without you writing either on it. The Veritasium entry doesn't need a feed URL at all; the collector resolves `@veritasium` to a channel ID by reading the channel page, then uses YouTube's own RSS feed.

YAML has one trap that bit us early and will bite you too. Inside double quotes, `\b` isn't a regex word boundary. It's a backspace character. So `"\b(AI)\b"` silently matches nothing. You need `"\\b(AI)\\b"` or single quotes. The user guide warns about it, and I'd still like the validator to catch it one day.

Not everybody wants to write YAML, though, so there's a visual builder at `builder.html`. You paste anything (a URL, `@handle`, `r/subreddit`, `owner/repo` or a plain search term) and it tells you what it detected, which feed it will read, and whether that's likely to work. It also imports OPML, the export format Feedly and Inoreader both use, and Google Takeout's YouTube `subscriptions.csv`, so moving over takes about a minute. When you're done it copies the YAML for you and opens GitHub's editor on the right file.

## The collector, and everything that refuses to be collected

The collector is plain Node with four dependencies: `fast-xml-parser`, `cheerio`, `js-yaml` and `sanitize-html`. Each source type has an adapter. RSS, Atom, RDF and JSON Feed are detected from the content rather than the URL, because the URL lies more often than you'd think. Websites without a feed go through a ladder: look for `<link rel="alternate">`, then try `/feed`, `/rss`, `/atom.xml` and friends, then the sitemap, then any CSS selectors you supplied, and finally a heuristic that picks out headline-looking links inside `<article>` and `<main>`.

Every source runs in isolation. One broken feed reports an error in the summary table and the run carries on. A full run of 27 sources takes about 12 seconds on a GitHub runner and keeps roughly 750 stories.

That's the happy path. The interesting part was the sources that fought back, because they taught me the most about the real internet:

- News24 answers automated requests with a Cloudflare "Just a moment" challenge (HTTP 403).
- BusinessTech returned 403 to GitHub's servers but worked fine from my laptop.
- SABC News serves an incomplete TLS certificate chain. Browsers patch that up by fetching the missing certificate; Node doesn't, so the request fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`.
- Reddit rate-limits shared cloud IP addresses with 429s.

The SABC one confused me for a good ten minutes, because it worked locally. My laptop sits behind a corporate proxy that re-signs every certificate, which hid the broken chain completely. It only failed once it ran on GitHub. If you ever see "works on my machine, fails in CI" with TLS errors, check whether your machine is quietly rewriting certificates.

The fix for all four was the same, and I'm fond of it. Google News has a search feed, and `site:news24.com` as a query gives you that outlet's headlines through Google's servers, which nobody blocks. It's a downgrade (you lose the summary, and links go through a Google redirect), but a working downgrade beats a red error every morning.

What I really wanted, though, was to stop discovering this the hard way. So the builder now warns you as you type. Paste `https://www.news24.com` and you get a "Likely blocked on GitHub" panel with a one-click "Follow through Google News instead". The warnings come from two places: a short curated list of known offenders, and the actual errors from the last daily run, which the builder reads from `data/index.json`. If a site starts blocking tomorrow, the builder knows by breakfast.

### Keeping history without bloating the repository

The first version committed the collected data to `main` every day. That works, and it would have grown the repository by a few megabytes a day forever. Git keeps every version of every file, so a 30-day rolling window still accumulates years of history.

The fix is an orphan branch called `data`. Each daily run restores the previous files from it, merges in the new items, prunes anything older than the retention window, and force-pushes the result as a single commit with no parents. The branch always holds exactly one commit. History is preserved where it matters (in the data) and discarded where it doesn't (in git).

## Same story, many outlets

This is the feature I cared about most. When a story matters, several outlets cover it, and seeing that is more useful than any "trending" algorithm. Every story row has a coverage strip: a line of outlet marks with a count, like "5 outlets". Tap it and you see each outlet's version side by side.

Finding those groups is a clustering problem, and the naive version is quadratic. Compare every headline with every other headline and 10,000 items means 50 million comparisons. Instead, the collector normalises each headline (lowercase, strip punctuation and accents, drop stopwords and news filler like "live" and "watch", trim " - Reuters"-style suffixes, light stemming), builds an inverted index from tokens to items, and only compares items that share rare tokens. Then it applies this rule:

```js
if (shared >= 3 && (jac >= 0.45 || (shared >= 4 && ov >= 0.7 && jac >= 0.33))) {
  // same story: link these two items
}
```

In plain English, two headlines are the same story if they share at least three meaningful words and either overlap heavily overall (Jaccard similarity of 0.45 or more) or share four words where one headline is mostly contained in the other. Both items also have to be published within 72 hours of each other, and a cluster can't stretch beyond 96 hours. Without that cap, "Fed holds rates" in March would eventually chain its way to "Fed holds rates" in June.

On 10,000 synthetic items this takes about 150 ms on a laptop and 600 ms on a GitHub runner. I'll take it.

One subtlety matters a lot. "Outlets" means distinct publishers, not distinct feeds. If Google News surfaces a Reuters story and Hacker News links to the same Reuters article, that's one outlet, not two. Aggregator items carry an `origin` field with the real publisher's domain, and the count uses that.

### Credibility, without pretending to detect fake news

The original brief asked whether the app could "determine if it's an important story or fake news". I'll be blunt: no software can tell you whether a story is true from its headline, and anything that claims to is selling something. What SignalNews does instead is show its working.

Every item gets two scores from 0 to 100, plus plain-language reasons. Credibility starts from the outlet's reputation tier (wire services and public broadcasters high, unknown sites in the middle, a short list of documented fabricators and satire sites at the bottom). It then adjusts for headline signals like "you won't believe" or shouting in capitals, and rewards corroboration by other credible outlets. Importance mixes corroboration, recency (a 24-hour half-life), the source's weight, and popularity signals like Hacker News points.

The reader shows the numbers and the reasons together: "Reported by 5 independent outlets", "High-credibility source (BBC World)", "Headline uses clickbait phrasing". Underneath there's a small line that I think is the most important sentence in the interface: *Signals are automated heuristics, not a verdict.*

The heuristics have real limits, and the docs list them. Wire copy republished by thirty outlets looks like thirty sources. An outlet missing from the reputation list scores as "unknown", which isn't the same as "bad". And the first version flagged 16 of 40 Daily Maverick headlines as sensational, because their house style starts headlines with all-caps labels like "LEVEL 2:". The headline check now strips those labels before looking for shouting. That one came from looking at real data, which is the only way you find bugs like it.

### The rule that hid every Veritasium video

My favourite bug. After launch I noticed the Video folder had Fireship and Kurzgesagt but never Veritasium. The collector said it fetched them:

```
video-veritasium   youtube   ok   4   1263
1 ok, 0 failed, 26 skipped | 0 items retained in 0 days
```

Four items fetched, zero kept. What do you think was eating them?

It wasn't YouTube, retention or deduplication. It was this rule, which I'd added myself to keep sponsored posts out of the news:

```yaml
- name: No sponsored content
  match: "\\b(sponsored|advertorial|partner content)\\b"
  action: hide
```

Rules match against the title and the summary, and almost every YouTube description includes "This video is sponsored by…". The rule was working perfectly. It was just answering a different question from the one I meant to ask.

The fix was to let rules say where to look:

```yaml
- name: No sponsored content
  match: "\\b(sponsored|advertorial|partner content)\\b"
  in: title
  action: hide
```

Run it again and the same command prints `3 items retained in 3 days`. The fourth video was older than 30 days, which is correct. A regression test pins the behaviour now: a video whose description mentions a sponsor survives, and a headline starting "Sponsored:" doesn't.

## The reader: no framework, on purpose

The web app is about 9,400 lines of JavaScript in native ES modules, and there's no build step. That sounds like a stunt, so let me justify it. A static news reader doesn't need a virtual DOM; it needs to render a list fast on a mid-range phone and stay out of the way. Without a bundler there's nothing to upgrade, nothing to configure, and the files you edit are the files the browser runs. The trade-off is that I wrote small helpers (an escaping `html` template tag, a tiny router) instead of importing them. I'd make the same call again for an app this size, and I wouldn't for something three times bigger.

A few decisions did most of the work.

Data loads in day-sized pieces. The collector shards items by publication date, so "Today" fetches one small file and "Last 30 days" fetches thirty. Article bodies live in separate content files that only load when you open a story. Compressed, the index is 2.5 KB and a full day of stories about 33 KB.

All the pure logic lives in `web/js/lib/` with no DOM access, which means it runs under Node's built-in test runner. The query language is the best example. You can type this into the search box:

```
tag:ai cred>60 -source:techcrunch date:week
```

That shows AI stories from the last seven days with a credibility above 60, excluding TechCrunch. The parser turns it into a small syntax tree and a matcher tests each item. There's also a visual filter builder that writes the same query string, so people who don't like typing operators never have to see them.

Sync was the part I expected to be hard, and it was simpler than I feared. Your state (read, starred, read-later, your own tags, saved searches) is one JSON object in `localStorage`, and every flag carries the timestamp of its last change. Merging two devices is per key: the later write wins. "Mark as unread" is stored as a timestamped zero (a tombstone) rather than a deletion, so it can beat an older "read" from another device. The same `mergeState` function runs in the browser and on the container server, and it never throws, whatever junk you feed it. You can sync through your own container, a private GitHub Gist, or by exporting a file.

### Listen

The Listen queue reads articles aloud with the browser's own speech engine, which costs nothing and works offline. It picks the best voice it can find, preferring names containing "Natural", "Neural", "Premium" or "Enhanced", because those are usually the neural voices on that platform.

There's one non-obvious problem. Chrome stops speaking after about 15 seconds of a single utterance, without an error. You just get silence. The workaround is to split text into chunks of at most 220 characters at sentence boundaries and queue them one after another:

```js
export function chunkText(text, max = 220) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) || [clean];
  // ...join sentences until the next one would pass `max`
}
```

Podcast episodes play their real audio in the same queue, and the Media Session API puts the controls on your lock screen.

## Design: from "looks like Claude" to a departure hall

The first design had warm cream paper, a terracotta accent, serif headlines and a navy sidebar. I thought it looked tasteful. The first thing I said when I saw it in my browser was that it looked like Claude made it, and I was right. That palette is the default "tasteful AI" look in 2026, and it's everywhere.

To fix it properly I installed [Impeccable](https://github.com/pbakaus/impeccable), a design skill and detector for AI coding agents, and ran its detector against the old pages. It said this, verbatim:

```
[cream-palette] cream/beige page background rgb(245, 241, 232)
  → A warm cream or beige page background has become the default "tasteful"
    AI surface, reached for by reflex.
[overused-font] font-family: 'Instrument Sans
[low-contrast] 1.2:1 (need 4.5:1) — text #e9e4d8 on #fffdf8
5 anti-patterns found.
```

Fair cop on all counts. The redesign followed Impeccable's process for replacing a visual world rather than polishing the old one. It landed on railway departure boards: signal-yellow furniture, plain grey and white "timetable sheets", one station blue for actions in light mode, and near-black boards with yellow highlights in dark mode. The coverage strip became a stopping pattern, with outlet marks on a route line and the expanded list reading like "calling at" stations. After the redesign the detector reports no findings on any page at four screen widths.

The typography got more attention than anything else. The UI uses Source Sans 3 and articles use Source Serif 4, both variable fonts. Here's a detail I didn't know: Google Fonts' builds of these families strip some OpenType features, including tabular figures and case-sensitive forms. Tabular figures keep columns of numbers and times aligned. Case-sensitive forms raise punctuation to sit properly between capitals. So the fonts are built from Adobe's upstream sources and subset to Latin and Latin Extended, about 86 KB for the UI face. Dark mode isn't just inverted colours either. Light text on a dark background looks heavier than it is, so weights drop by 20 to 30 units, letter-spacing on small text opens up slightly, and reading line-height goes from 1.65 to 1.72.

The layout got a rethink too. On a 2560-pixel monitor the first version showed a 460-pixel list and an enormous empty "pick a story" pane. Now the list fills the window until you open something. Wide screens get a front page with a large lead story, and the screen splits only when you're reading. Below 1280 pixels the sidebar collapses to icons, and below 700 you get a phone layout with a bottom tab bar. An end-to-end test drags a single browser window from 2560 pixels down to 320 in 160-pixel steps, with and without a story open, and fails if anything overflows or the layout gets stuck in the wrong mode.

## Privacy, analytics and POPIA

I wanted visit counts, so the site loads Google Tag Manager. But I didn't want that tag following every fork and self-hosted copy around, so the tag ID lives in `feeds.yaml` and only loads when the page's hostname matches the configured site. Containers, forks and localhost never call Google.

Two details are worth stealing if you do this yourself. First, the snippet Google shows you for Tag Manager isn't optional decoration. GTM's page-view triggers wait for a `gtm.js` start event, and a hand-trimmed snippet I was given lacked it:

```js
dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
```

Second, the reader is a single-page app that changes views through the URL hash, so a normal page-view tag only fires once per visit. The app pushes a `virtual_page_view` event on every route change, and a GTM History Change trigger can count those.

Under South Africa's Protection of Personal Information Act, and GDPR for European visitors, analytics cookies need informed, voluntary consent first. So analytics is opt-in. A consent banner offers "Allow" and "No thanks" as equally prominent buttons, Google Consent Mode starts with analytics storage denied, nothing loads until you say yes, and a browser sending Global Privacy Control never sees the banner at all. There's a plain-language privacy notice at `privacy.html`. I'm not a lawyer, and the notice says what's collected rather than pretending to be legal advice.

## Shipping it safely

Releases are automatic and driven by commit messages, using semantic-release. A commit starting `fix:` produces a patch version, `feat:` a minor one, and a `BREAKING CHANGE:` footer a major one. Each release builds the container image and scans it with Trivy, failing on any critical or high vulnerability with a known fix. Only then does it push for amd64 and arm64 with an SBOM and a signed provenance attestation, tagged `1.2.2`, `1.2`, `1` and `latest`. Every push to `main` that doesn't produce a release still publishes an `edge` image, so the main branch is always pullable.

The first Trivy scan of the image found 7 fixable high-severity issues in Alpine's busybox and OpenSSL, plus about 25 in the copy of npm that ships inside the Node base image. The app doesn't use npm at runtime, so the fix was `apk upgrade` and deleting npm, npx, corepack and yarn from the final image stage. That took the result to zero vulnerabilities at every severity.

Secrets are scanned twice over: Gitleaks and TruffleHog both read the full git history on every push and pull request, and again weekly. Trivy also checks the filesystem, the Dockerfile and the built image for secrets. GitHub's own secret scanning with push protection, CodeQL and Dependabot are switched on as well. They're free for public repositories, so there's no reason not to.

One supply-chain story changed how the pipeline runs Trivy. In March 2026 attackers force-pushed almost every release tag of `aquasecurity/trivy-action` to credential-stealing code (advisory GHSA-69fq-xp46-6x23). Anyone using `@v0.x` in a workflow ran the malware without changing a line. So SignalNews doesn't use that action at all. Trivy runs from the official container image pinned by its SHA-256 digest, which can't be moved after the fact. Every other third-party action is pinned to a full commit SHA with the version in a comment, and Dependabot bumps those pins weekly.

Dependabot earned its keep within the hour. Its first pull request upgraded `js-yaml` from version 4 to 5, and CI went red immediately:

```
SyntaxError: The requested module 'js-yaml' does not provide an export named 'default'
```

Version 5 dropped the default export. The fix was a one-line change in four files, from `import yaml from 'js-yaml'` to `import * as yaml from 'js-yaml'`, which works with both versions. The full suite passed against both before the fix went in. That's the whole point of automated updates: a breaking change shows up as a failed check on a pull request, not a broken site at 4 a.m.

## How it was built: a manager of agents

Now the unusual part. I ran this project as a product owner directing a team of AI agents. One Claude instance on the most capable model acted as the manager (I called it Yoda, because every agent got a Star Wars name). It never wrote features itself. It wrote the plan, the contracts and the shared pieces, then delegated to specialists, choosing a model for each job:

| Agent | Job | Model |
|---|---|---|
| Han Solo | Collector and source adapters | Sonnet |
| Obi-Wan Kenobi | Clustering and credibility scoring | Sonnet |
| Leia Organa | Reader app, sync, sharing, Listen | Opus |
| Padmé Amidala | YAML builder and import | Sonnet |
| R2-D2 | Workflows, container, release pipeline | Sonnet |
| K-2SO | Integration testing and bug hunting | Sonnet |
| Ahsoka Tano | Design review and the redesign | Opus |
| C-3PO | Documentation | Haiku |

Five of them worked at the same time in the same repository on the first day. That only worked because of one decision: the manager wrote `docs/architecture.md` before anyone started. It defined the exact shape of `feeds.yaml`, every field of a news item, the files on disk, the sync state format and the function signatures that crossed boundaries. "Han writes `validateConfig(obj)` and it returns `{ config, errors, warnings }`; Padmé's builder imports it." Agents built against the contract, not against each other's half-finished code. When one finished before the other, a fallback kept things running until the real module landed.

Every agent appended a short press release to `docs/log.md` when it shipped something, and the site's What's new page and weekly digest are generated from that log. The public page strips the agent names and in-character quotes, because readers care what changed, not who changed it.

It wasn't all smooth, and the failures are the useful part. Parallel agents running browser tests against a shared test server produced the worst kind of bug: a test that passed locally and failed in CI. The sidebar said a folder had 60 unread stories and the list said 59. It took a while to see that the sync request from an earlier test was landing between reading the badge and reading the list. On a fast laptop it always landed first; on a slower CI runner it didn't. The app was right in the end, and the test was racing it. The fix was to wait for the network to go quiet before reading anything. And the same digging turned up a real bug: the list header didn't refresh after a sync merge.

The other lesson is about verification. Agents report with total confidence, and their reports are mostly right. "Mostly" is the problem. The manager checked every claim it could: it opened screenshots, re-ran test suites, curled the live site and read the CI logs. Several real issues came out of that checking and not from any report: the misaligned phone header icons, the empty lead tile when the top story had no picture, and the rule that was hiding Veritasium. If you try this way of working, budget as much effort for checking as for building.

## What still doesn't work

There's a page for this, [`docs/problems.md`](problems.md), and I'd rather point you at it than pretend everything is finished. The short version:

- YouTube no longer serves caption files to servers without a browser-issued token, so transcript support exists in code but is switched off on GitHub.
- YouTube's channel feeds only list a channel's latest 15 uploads.
- Spotify needs free API keys before Spotify shows work.
- Gist sync hasn't been tested against a real account yet.

None of those block the main job, which is reading the news in the morning without anybody else's algorithm in the way.

## If you remember one thing

Make the boring architecture choice and spend the effort where people feel it. SignalNews is a cron job that writes JSON files. Everything good about it sits on top of that: the coverage strip, the honest trust panel, the warnings before you add a blocked site, and the typography that's comfortable at 6 a.m. Those are where the hours went, and that's the right ratio.

If you want to run your own, the [Getting Started guide](getting-started.md) has you reading in two minutes with Docker, or on your own GitHub Pages site in about ten.
