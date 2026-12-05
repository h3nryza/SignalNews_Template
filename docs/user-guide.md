# SignalNews user guide

This guide covers everything you need to run SignalNews: subscribing to sources, reading and filtering, sync, the builder, and self-hosting. If you are new, start with [Quick start](../README.md#quick-start) in the README, then come back here when you want to change something.

Contents:

- [Concepts](#concepts)
- [Subscriptions](#subscriptions)
- [Folders and tags](#folders-and-tags)
- [Rules](#rules)
- [Credibility lists](#credibility-lists)
- [Retention](#retention)
- [Reading](#reading)
- [Time filters](#time-filters)
- [Query language](#query-language)
- [Saved searches and your tags](#saved-searches-and-your-tags)
- [Trust panel](#trust-panel)
- [Sharing](#sharing)
- [Listen](#listen)
- [Sync](#sync)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Install as an app](#install-as-an-app)
- [Builder](#builder)
- [Self-hosting](#self-hosting)
- [Custom domain](#custom-domain)
- [Spotify](#spotify)
- [Troubleshooting](#troubleshooting)

## Concepts

**Sources** are the feeds, channels and accounts you follow. You list them in `feeds.yaml`, or build the file in the [builder](#builder).

**Collection** is the job that fetches every source and writes the stories to the site. It runs once a day. Changes to `feeds.yaml` take effect on the next collection.

**Stories** are the items a collection found. Each one belongs to a source. When several outlets publish the same story, SignalNews groups them into one row and shows the outlets in a coverage strip.

**Your state** is what you do in the reader: read, starred, read later, tags, saved searches and settings. It lives in your browser, and it syncs if you turn sync on (see [Sync](#sync)).

## Subscriptions

Each source is an entry under a folder's `sources:` list. Every source needs a `url`, or one of the type-specific keys shown below.

If you leave out `type`, SignalNews works it out from the URL (`type: auto`). Set `type` yourself when a URL is ambiguous, or when you use a type-specific key.

| Type | Key | Example value |
|---|---|---|
| `rss` | `url` | a feed URL (RSS, Atom, RDF or JSON Feed) |
| `website` | `url`, optional `selectors` | a site address without a feed |
| `sitemap` | `url` | a `sitemap.xml` address |
| `youtube` | `channel` or `playlist` | `@veritasium`, a `UC…` id, or a channel URL |
| `podcast` | `url` or `search` | a podcast feed, or a search term |
| `spotify` | `show` | a Spotify show id (needs credentials, see [Spotify](#spotify)) |
| `reddit` | `subreddit` or `url` | `technology` |
| `hackernews` | `query` | `frontpage`, `newest`, `ask`, or any search term |
| `github` | `repo`, optional `kind` | `anthropics/claude-code` |
| `mastodon` | `handle` | `@user@mastodon.social` |
| `bluesky` | `handle` | `name.bsky.social` |
| `google-news` | `query`, optional `lang` and `region` | `site:news24.com` |
| `substack` | `url` | `https://name.substack.com` |
| `medium` | `url` | `https://medium.com/@name` |

Every source also accepts these optional keys:

| Key | Meaning | Default |
|---|---|---|
| `name` | The name shown in the reader | feed title, then hostname |
| `id` | A stable id, used by `--only` and sync | generated from folder and name |
| `tags` | Tags added to every story from this source | none (folder tags also apply) |
| `enabled` | Set `false` to pause a source without deleting it | `true` |
| `max_items` | Most stories to keep from this source per run (1 to 500) | `settings.max_items_per_source` |
| `weight` | How much this source counts toward importance (0.5 to 3) | `1` |
| `credibility` | Your own 0 to 100 score for this source | built-in score |
| `full_text` | Fetch article pages for the full text (slower) | `false` |
| `transcripts` | Try YouTube transcripts for this source | `settings.transcripts` |

### RSS, Atom and JSON Feed

```yaml
- name: BBC World
  url: https://feeds.bbci.co.uk/news/world/rss.xml
  tags: [world]
```

### Website without a feed

SignalNews first looks for a feed link on the page, then tries common feed paths such as `/feed` and `/rss`, then a sitemap, and then guesses at article links. If the guess is wrong, give it CSS selectors:

```yaml
- name: Example Blog
  url: https://blog.example.com/
  selectors:
    item: article.post      # one block per article (required when you set selectors)
    title: h2 a
    link: h2 a
    summary: p.excerpt
    date: time
    image: img
```

### Sitemap

```yaml
- name: GroundUp
  type: sitemap
  url: https://www.groundup.org.za/sitemap.xml
```

### YouTube channel or playlist

```yaml
- name: Veritasium
  type: youtube
  channel: "@veritasium"     # or channel: UC... or a channel URL
  tags: [science]

- name: Course playlist
  type: youtube
  playlist: PLxxxxxxxxxxxxxxxxxxxxxxxx
```

Transcripts are best effort. YouTube currently blocks automated caption downloads from servers, so transcripts often do not appear. The reader handles this without errors.

### Podcast by feed or by search

```yaml
- name: Lex Fridman Podcast
  type: podcast
  url: https://lexfridman.com/feed/podcast/

- name: The Daily
  type: podcast
  search: "The Daily New York Times"   # resolved through the iTunes Search API
```

### Spotify show

```yaml
- name: Some Show
  type: spotify
  show: 4rOoJ6Egrf8K2IrywzwOMk        # the show id from its Spotify link
```

Without Spotify credentials, the source is marked `skipped` and the run continues. See [Spotify](#spotify).

### Reddit

```yaml
- name: r/technology
  type: reddit
  subreddit: technology
```

Reddit rate-limits the shared addresses that GitHub Actions uses, so Reddit sources work better on a self-hosted container.

### Hacker News

```yaml
- name: Hacker News
  type: hackernews
  query: frontpage         # frontpage, newest, best, ask, show, jobs, polls, bestcomments
  min_points: 50           # optional: hide low-point posts (defaults: 0 for frontpage, 50 otherwise)

- name: HN mentions of Rust
  type: hackernews
  query: rust              # any other value is a search
```

### GitHub releases, commits or tags

```yaml
- name: Claude Code releases
  type: github
  repo: anthropics/claude-code
  kind: releases           # releases (default), tags or commits
  tags: [ai, releases]
```

### Mastodon

```yaml
- name: Simon on Mastodon
  type: mastodon
  handle: "@user@mastodon.social"
```

### Bluesky

```yaml
- name: Some account
  type: bluesky
  handle: name.bsky.social
```

### Google News search

Use this for sites that block automated readers. SignalNews follows them through Google News instead. The `region` and `lang` keys set the edition (defaults: `ZA` and `en`).

```yaml
- name: News24 (via Google News)
  type: google-news
  query: "site:news24.com"

- name: JSE news
  type: google-news
  query: "JSE OR rand OR SARB"
  region: ZA
  lang: en
```

### Substack and Medium

```yaml
- name: Some newsletter
  type: substack
  url: https://name.substack.com

- name: Some writer
  type: medium
  url: https://medium.com/@name
```

## Folders and tags

Folders group sources and can nest to any depth. Tags set on a folder apply to every source inside it, including sources in subfolders. A source's own tags are added to the inherited ones.

```yaml
folders:
  - name: News
    tags: [news]               # every source below gets "news"
    sources:
      - name: BBC World
        url: https://feeds.bbci.co.uk/news/world/rss.xml
        tags: [world]          # this story gets "news" and "world"
    folders:
      - name: South Africa
        tags: [south-africa]   # and so does everything in here
        sources:
          - name: IOL
            url: https://iol.co.za/rss
```

In the reader, the folder tree in the sidebar (or the Feeds tab on a phone) shows counts for each folder. Click a folder to see its stories, including subfolders.

## Rules

Rules run when a story is collected. Each rule is a regular expression that is tested against the story's **title and summary**.

```yaml
rules:
  - name: AI
    match: '\b(AI|LLMs?|GPT-?\d*|Claude|OpenAI|Anthropic)\b'
    add_tags: [ai]                 # action defaults to "tag"

  - name: Security
    match: '\b(CVE-\d+|ransomware|breach|zero-day)\b'
    add_tags: [security]

  - name: Breaking
    match: '^(breaking|live)\b'
    action: highlight              # ranks the story higher

  - name: No sponsored content
    match: '\b(sponsored|advertorial)\b'
    action: hide                   # the story is dropped and never stored
```

| `action` | What happens |
|---|---|
| `tag` (default) | Adds every tag in `add_tags` to the story. The rule needs `add_tags`. |
| `highlight` | Marks the story as highlighted, which raises its importance. Highlighted stories also match `is:highlight`. |
| `hide` | Drops the story at collection time. It does not appear anywhere. |

Tips for writing rules:

- **Quote the pattern in single quotes.** In YAML, `"\b"` in double quotes becomes a backspace character, not a word boundary. Use `'\b(AI)\b'`, or double the backslash inside double quotes: `"\\b(AI)\\b"`.
- **Matching is case-insensitive.** `ai` also matches "AI" and "Ai". To match a short word only, add word boundaries: `\bAI\b`.
- **An invalid pattern is ignored silently.** If a rule never fires, test the pattern in the builder's rule tester first. The builder runs the same matching against a headline you type.
- **Rules change the next collection, not existing stories.** After you edit a rule, wait for the next collection, or run one now.

## Credibility lists

The collector scores credibility partly from domain lists. You can extend them:

```yaml
credibility:
  trusted: [reuters.com, apnews.com]     # raises the score of stories from these outlets
  untrusted: [example-content-farm.com]  # lowers it
  satire: [theonion.com]                 # flags stories as satire
```

Enter plain domains, without `https://` or `www.`. Your lists add to the built-in lists. To set one source's score directly, use `credibility: 0` to `100` on that source. This is a hint, not a verdict. See [Trust panel](#trust-panel).

## Retention

```yaml
settings:
  retention_days: 30    # 30 or 90 are the usual choices; any value from 1 to 365 works
```

Each story is kept for `retention_days` from its publication date (in UTC). Stories older than that are deleted at the next collection. The reader shows the retention window in Settings > Collection.

Keeping more days makes the site and the data it downloads larger. A 90-day window is fine for a laptop, and 30 days suits a phone on a metered connection.

## Reading

The sidebar on desktop, the bottom bar on a phone, and the rail on a tablet all show the same views.

| View | What you see |
|---|---|
| **Briefing** | The most important, corroborated stories first, then the top stories from each folder. Start here. |
| **All stories** | Everything in the time range, one row per story. |
| **Unread** | Stories you have not opened or marked read. |
| **Trending** | Stories that many outlets are covering right now, weighted toward recent ones. |
| **Most read** | Stories you open most often, then the ones with the most outside popularity (points or views). |
| **Starred** | Stories you starred. |
| **Read later** | Stories you saved to read later. |

Each view can be sorted by **Importance**, **Newest**, **Trending**, **Most read** or **Credibility**. SignalNews remembers the sort for each view.

Click a row to open the story. A row with several outlets has a coverage strip (for example "5 outlets"). Open it to see every outlet's version.

On a phone, swipe a story left to mark it read, and right to save it for later. Swipe right inside a story to go back. Pull down to refresh.

## Time filters

Every view respects one time filter:

- Today
- Yesterday
- Last 7 days
- Last 30 days
- All retained
- Custom range (in your local time)

The time filter also applies to folders, tags, sources and saved searches.

## Query language

Type in the search box (or press `/`) to filter the current view. Terms combine with AND, so `climate policy` finds stories that contain both words. The query language also works in the visual filter builder (press `f`), which writes the same query for you.

| Syntax | Meaning | Example |
|---|---|---|
| `word` | Matches title, summary, author, source name, origin or tags | `climate` |
| `"exact phrase"` | Matches the exact phrase | `"interest rates"` |
| `-term` or `!term` | Excludes stories that match | `-tag:sport` |
| `NOT term` | Same as `-term` | `NOT sponsored` |
| `a OR b` or `a \| b` | Either term | `tag:ai OR tag:security` |
| `( … )` | Groups terms | `(tag:ai OR tag:dev) -is:read` |
| `title:"budget"` | Matches the title only | `title:"budget"` |
| `author:name` | Matches the author | `author:smith` |
| `source:bbc` | Matches the source id, name, or the outlet a Google News or Hacker News story came from | `source:bbc` |
| `folder:News` | Matches a folder and its subfolders | `folder:"South Africa"` |
| `site:domain` | Matches the domain of the article link | `site:theverge.com` |
| `tag:ai` | Matches a tag, from the feed or from you | `tag:ai` |
| `tag:sec*` | Matches tags starting with `sec` | `tag:sec*` |
| `type:x` | `article`, `video`, `podcast`, `audio`, `post`, `release`, `discussion` | `type:video` |
| `is:x` | `unread`, `read`, `starred`, `later`, `saved` (starred or later), `highlight`, `new`, `tagged` | `is:unread` |
| `has:x` | `media`, `transcript`, `image`, `content`, `video`, `audio`, `tags`, `popularity` | `has:transcript` |
| `cred>60` | Credibility score (also `credibility`) | `cred>=70` |
| `imp>70` | Importance score (also `importance`) | `imp>70` |
| `size>2` | Number of outlets that ran the story (also `coverage`) | `size>=3` |
| `pop>100` | Outside popularity, such as points or views (also `popularity`) | `pop>100` |
| `opens>2` | How many times you opened the story | `opens>0` |
| `after:DATE` | Published on or after a date or span | `after:2026-12-01`, `after:3d` |
| `before:DATE` | Published before a date or span | `before:7d`, `before:2026-12-01` |
| `date:x` | `today`, `yesterday`, `week` (7 days), `month` (30 days), or a date `YYYY-MM-DD` | `date:yesterday` |
| `lang:en` | Language of the story | `lang:en` |
| `flag:x` | A flag from the trust panel | `flag:clickbait` |
| `id:…` | One story by id | `id:a1b2c3d4e5f6` |

Spans use a number and a unit: `h` (hours), `d` (days), `w` (weeks), `m` (30-day months), `y` (years). So `before:7d` means "more than seven days ago" and `after:2w` means "in the last two weeks".

Examples:

```text
climate -tag:sport tag:news source:bbc
is:unread cred>60 after:7d
tag:ai OR tag:security -is:read
"budget speech" title:budget
folder:"South Africa" has:media size>=2
```

Misspelled fields are treated as plain words, so `sourc:bbc` searches for the text "sourc:bbc". The search never fails on odd input.

## Saved searches and your tags

**Saved searches.** When your query is set, choose **Save** in the filter bar and give it a name. SignalNews pins it to the rail, and it syncs with your other state.

**Your tags.** Open a story and add a tag. Your tags work in the query language (`tag:mytag`) and show up on the story. They are part of your state, so they sync.

## Trust panel

Each story has a trust panel that shows:

- **Credibility** (0 to 100): how far the story can be trusted on the basis of the outlet and the headline.
- **Importance** (0 to 100): how much attention the story probably deserves.
- **Coverage**: how many outlets ran it, with their names.
- **Reasons**: the specific signals behind each score, written out in plain words.
- **Flags**: labelled signals such as `corroborated`, `single-source`, `trusted-source`, `low-credibility-source`, `satire`, `clickbait`, `sensational`, `opinion`, `breaking`, `unverified-claim`, `old-news`.

How the scores are made:

- **Credibility** starts from a score for the outlet (the built-in lists plus your own lists and any per-source score). It goes down for clickbait or sensational wording in the headline, satire sources, and missing author or date. It goes up when trusted outlets also report the story.
- **Importance** rises with the number of independent outlets, the source's weight and credibility, recency, popularity (points, views), and rule highlights.

**What the scores do not do.** They are automated heuristics. They do not check facts.

- A story that wire services republish across many outlets looks like many independent sources, even though it is one reporter's work.
- An outlet that is not on any list is shown as "unknown". That means the collector has no information, not that the outlet is bad.
- The headline-based signals only look at headlines, so a calm headline on a false story will score well.

Read the reasons, check the original, and use your own judgement.

## Sharing

Open a story and choose **Share**, or use the **Copy link** button on a story row or in the reader. The share sheet groups its targets:

- **Share:** X, Facebook, LinkedIn, Reddit, WhatsApp, Telegram, Bluesky, Mastodon, email, Hacker News and Medium. On devices that support it, **Share with another app** opens the system share sheet, which also lists apps such as Obsidian.
- **Save to:** **Obsidian**.
- **Copy:** **Copy link** and **Copy as Markdown**.

- **Mastodon** asks for your server address (for example `mastodon.social`) the first time, and remembers it on this device. Use **Change Mastodon server** in the same sheet to switch.
- **Medium** has no share link, so SignalNews copies the title and link to your clipboard and opens Medium's new-story page. Paste to publish.
- **Email** opens your mail app with the title, the link and the summary.
- **Copy as Markdown** copies the title, link, source, date, summary, tags and a "Trust: credibility N/100 (reasons)" line.

### Send to Obsidian

The first time, SignalNews asks for your vault name and a folder (default `SignalNews`). Leave the vault empty to use the vault you opened last. Both are remembered in this browser and can be changed under **Settings, Integrations**. The note opens in Obsidian through an `obsidian://new` link, and the Markdown is also copied to your clipboard. If Obsidian does not open, paste the note in by hand. Very long summaries are shortened so the link stays valid; the title and link are always kept.

## Analytics

SignalNews can load a Google Tag Manager (`GTM-…`) or Google Analytics 4 (`G-…`) tag so the site owner can see page views. It is configured in `feeds.yaml`:

```yaml
settings:
  site_url: https://your-name.github.io/your-repo/
  gtm_id: GTM-XXXXXXX   # or G-XXXXXXXXXX; leave out to turn analytics off
```

You can also set it in the Builder under **Settings, Analytics tag ID**. The build writes the id and the hostname of `site_url` into every page.

- **Host restriction.** The tag loads only when the page is served from the hostname in `site_url`. Local servers, containers, forks and test runs never send anything.
- **Opt-in consent.** Nothing loads until the visitor allows it. On the published site a small bar at the bottom asks once, with two equal buttons, **Allow** and **No thanks**. It never blocks reading, and **Esc** hides it for the session without deciding. The choice is stored in the browser as `signaldesk:consent:v1`. An older "off" switch from before this change is carried over as "No thanks".
- **Withdraw any time.** **Settings, Privacy, Usage statistics** shows Allowed, Not allowed or Unavailable (with the reason), and the privacy notice has the same control. Switching off stops tracking from the next page load and removes the `_ga` and `_ga_*` cookies on a best-effort basis.
- **Consent Mode v2.** Before the tag loads, SignalNews sets every Google consent type to denied (ad storage stays denied for good, since the site has no ads). **Allow** sends `analytics_storage: granted` and loads the tag.
- **Global Privacy Control.** If the browser sends the signal, it counts as "No thanks": no bar, no tag, and the switch shows Unavailable.
- **Privacy notice.** `privacy.html` explains what is processed, why, Google's role and the cross-border transfer, retention, cookies and POPIA rights. Review its wording, and set data retention in Google Analytics to the minimum (2 months), before relying on it. It is not legal advice.
- **Single-page app.** The reader changes view with the URL hash, so SignalNews pushes a `virtual_page_view` event (with `page_path` and `page_title`) to `dataLayer` on every change. In Tag Manager, use a **History Change** trigger or a **Custom Event** trigger named `virtual_page_view` to record those views.
- **Forks.** If you fork SignalNews, change `gtm_id` to your own or delete the line, otherwise the original owner's id is configured on your copy (it still only loads on the host in your `site_url`).
- **Content Security Policy.** The container's policy allows `googletagmanager.com` and the Google Analytics hosts, so a self-hosted copy with its own `gtm_id` and a matching `site_url` works.

## Listen

Listen is a queue that plays podcast episodes and reads articles aloud.

- **Add a story** with **Add to Listen queue** in the story view, or press `p`. The headphones button on a story starts it playing straight away.
- **Listen to Briefing** on the Listen page queues today's top stories.
- **Podcast episodes** play their audio. **Articles** are read aloud by your device's voice.
- **Choose a voice** in Listen > Read-aloud voice. "Best available" picks the most natural voice for the story's language, in this order: Natural, Neural, Enhanced and Siri voices. Use **Test voice** to hear it.
- **Speed** runs from 0.75x to 2x. Changes apply straight away.
- **Lock-screen controls** work where the browser supports Media Session. A mini player stays above the bottom bar on a phone, and in the sidebar on larger screens.

The voices come from your browser and operating system. If the voice sounds robotic, install a better voice in your system's accessibility or speech settings, then reload SignalNews. Neural voices that run on the server are on the list for later.

## Sync

Sync keeps your read state, stars, read-later list, tags, saved searches and reader settings (theme, density, voice, speed) the same on every device. It does not sync your subscriptions. Those live in `feeds.yaml`.

There are three ways to sync. You can use any one, or combine them.

### Option 1: your own container (automatic)

Use this if you run SignalNews in the container (see [Self-hosting](#self-hosting)).

1. Open the reader on your server's address, for example `http://localhost:8080`.
2. Open **Settings > Sync**. You should see **Your SignalNews server: Detected**. If you do not, check that you opened the server address and not the GitHub Pages copy.
3. If the server has `SYNC_TOKEN` set, paste the same value into **Sync token** and choose **Save**. Leave it empty if the server has no token.
4. Check the status line. It shows **Synced** with the time of the last sync.

This option does not work on GitHub Pages, because the static site has no server to store your state.

### Option 2: a private GitHub Gist (new)

This option works anywhere, including GitHub Pages. It stores your state in a private gist in your own GitHub account.

1. Open **Settings > Sync > Private GitHub Gist**.
2. Choose the link to create a classic token. It has only the `gist` scope. Give it a name such as "SignalNews sync".
3. Copy the token and paste it into the GitHub token field. Choose **Connect**.
4. SignalNews creates a private gist named `signaldesk-sync.json` in your account, and syncs with it from then on.

The token is stored only in this browser, and it is sent only to `api.github.com`. To stop, choose **Disconnect** in the same panel. Revoke the token in GitHub if you no longer need it.

This is the newest sync option. It has not yet been tested against a live GitHub token. If it fails, Settings shows the reason. Use the file option below as a fallback.

### Option 3: export and import a file

Use this to move state by hand, for example from a phone to a laptop.

1. On the device you are moving from, open **Settings > Sync > File** and choose **Export**. The file is named `signalnews-state-YYYY-MM-DD.json`.
2. On the other device, open the same panel and choose **Import**. Pick the file.

Import merges the file into what is already there. Nothing is overwritten blindly. Each item keeps whichever change is newer.

### When sync runs

Sync runs when the app opens, when you come back to the tab, when your device reconnects, and a few seconds after you change something. **Sync now** in Settings runs it straight away. If a sync fails, a small dot appears in the navigation, and Settings shows the reason.

## Keyboard shortcuts

These work on a desktop with a keyboard. Press `?` in the app to see the same list.

| Key | Action |
|---|---|
| `j` / `k` | Next / previous story |
| `o` or `Enter` | Open the story |
| `Esc` | Close the story or dialog. In the search box, clears the search. |
| `m` | Mark read or unread |
| `s` | Star or unstar |
| `l` | Add to or remove from Read later |
| `p` | Add to the Listen queue |
| `v` | Open the original article in a new tab |
| `c` | Show the coverage (other outlets) |
| `Shift` + `A` | Mark all as read in this view |
| `r` | Check for new stories |
| `/` | Search |
| `f` | Open the filter builder |
| `g` then `b` | Go to Briefing |
| `g` then `a` | Go to All stories |
| `g` then `u` | Go to Unread |
| `g` then `t` | Go to Trending |
| `g` then `m` | Go to Most read |
| `g` then `s` | Go to Starred |
| `g` then `l` | Go to Read later |
| `?` | Show the shortcut list |

Shortcuts do nothing while you are typing in a field, and they wait while a dialog is open.

## Install as an app

SignalNews is a web app that you can install. The installed version opens in its own window and keeps the last collected stories for offline reading.

- **iPhone or iPad (Safari):** tap Share, then **Add to Home Screen**.
- **Android (Chrome):** open the menu and choose **Install app** or **Add to Home screen**.
- **Desktop (Chrome or Edge):** choose the install icon at the right of the address bar.

The app keeps a copy of its files so it opens quickly. After a new version is published, the next visit fetches it, but the page may keep showing the old version until you reload it. If something looks out of date, see [Troubleshooting](#troubleshooting).

## Builder

The builder (`builder.html`, or **Manage subscriptions** in Settings) lets you change your subscriptions without editing YAML. It loads the `feeds.yaml` that your site was built from. On a container, it loads the file the server is using.

### Add a source

1. Paste anything into the box: a web address, `@handle`, `r/subreddit`, `owner/repo`, or a search term.
2. The builder shows what it found: the type, the feed address it will use, and the fields for that type. Check them.
3. Pick a folder and add the source.

### Organise

- **Folders** nest. Create them, rename them, and move sources between them.
- **Reorder** sources with the buttons or by dragging.
- **Bulk select** several sources to move, tag or delete them together.
- **Tags** autocomplete from the tags you already use.
- **Undo** is offered after every destructive action.
- **Drafts** save automatically in this browser, so a closed tab does not lose your work.

### Rules and credibility

- The **rules** tab has a live headline tester. Type a headline and see which rules fire and what they would do.
- The **trust** tab edits the credibility lists. Enter plain domains.

### Settings

The settings tab sets the site title, retention and the **GitHub repository**. Set the repository (`you/your-repo`) so that **Open in GitHub** can open the right editor.

### Output and saving

The live YAML preview shows validation errors with line numbers, and a diff against the file you loaded. Then choose one of these:

- **Copy** the YAML and paste it over `feeds.yaml` in your repository.
- **Download** `feeds.yaml`.
- **Open in GitHub** to edit `feeds.yaml` in GitHub's web editor.
- **Export OPML** to take your subscriptions to another reader.
- **Save to server** (container only). See [Admin token](#admin-token).

Commit the change to `main`. A commit that changes `feeds.yaml` runs collection and redeploys the site on GitHub Pages. On a container, the next scheduled collection picks it up, or you can run one now with the API.

The builder rewrites the comments at the top of the file and the section notes in its own words. The settings, folders, sources and rules are kept.

### Migrate from Feedly or Inoreader

1. Export your subscriptions as OPML:
   - **Feedly:** Organize sources, then the OPML export option.
   - **Inoreader:** Preferences, then Import / Export.
2. Open `builder.html` and drop the `.opml` file anywhere on the page. You can also choose **Import OPML** from the start screen.
3. The builder shows how many feeds will come in. Folders become folders, and duplicates are skipped.
4. Review the list, then copy or download `feeds.yaml` and commit it.

Menu names in other readers change over time, so if you cannot find the export, check the reader's help for "OPML".

## Self-hosting

Self-hosting runs the same reader with a small server. The server serves the site, collects stories every day, stores your sync state, and accepts changes to `feeds.yaml`.

### Fast start

One command, no checkout needed:

```bash
docker run -d --name signalnews -p 8080:8080 \
  -v signalnews-data:/data -v signalnews-config:/config \
  ghcr.io/h3nryza/signalnews:latest
```

Open `http://localhost:8080`. The first collection starts immediately and takes about 15 seconds, so the reader fills in on its own. The image is built for amd64 and arm64 and is published for every release by [SignalNewsDocker](https://github.com/h3nryza/SignalNewsDocker), the repository that holds the Dockerfile and Compose file.

### Run with Docker Compose

```bash
curl -fsSLO https://raw.githubusercontent.com/h3nryza/SignalNewsDocker/main/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/h3nryza/SignalNewsDocker/main/.env.example && cp .env.example .env   # optional: tokens
docker compose up -d                 # start in the background
docker compose logs -f signalnews    # watch collection and requests
docker compose pull && docker compose up -d   # upgrade to the newest image
```

Compose reads `ADMIN_TOKEN` and `SYNC_TOKEN` from the `.env` file next to `docker-compose.yml`. The compose file has a health check and `restart: unless-stopped`.

**Pin a version.** `latest` follows every release. To stay on a line, change the image tag: `:1.2.0` is one exact release, `:1.2` takes patch fixes only, `:1` takes anything compatible. See [CONTRIBUTING.md](../CONTRIBUTING.md) for how commits become versions.

**Change what you follow.** Either open the builder, make your edits and press **Save to server** (needs `ADMIN_TOKEN`), or edit `feeds.yaml` in the config volume:

```bash
docker run --rm -it -v signalnews-config:/config alpine vi /config/feeds.yaml
```

The daily collection (and **Collect now** with the admin token) picks the change up:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:8080/api/collect
```

**Turn on sync.** Set `SYNC_TOKEN` in `.env` (generate with `openssl rand -hex 32`), run `docker compose up -d`, then enter the same token in the reader's sync settings on each device.

**Behind a corporate TLS proxy.** If every feed fails with `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, mount your proxy's root CA and tell Node about it: add `- ./corp-ca.pem:/certs/ca.pem:ro` under `volumes` and `NODE_EXTRA_CA_CERTS: /certs/ca.pem` under `environment` in `docker-compose.yml`. With `docker run`, use `-v $PWD/corp-ca.pem:/certs/ca.pem:ro -e NODE_EXTRA_CA_CERTS=/certs/ca.pem`.

Open `http://localhost:8080`. The container stores data in two named volumes:

| Volume | Holds |
|---|---|
| `/data` | Collected stories and your synced state |
| `/config` | `feeds.yaml`. The default file is copied here on first start. |

Set the time zone with `TZ`. The compose file uses `UTC`, and collection times are UTC anyway.

### Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8080` | Port the server listens on inside the container |
| `HOST` | `0.0.0.0` | Address to bind to (outside the container) |
| `ADMIN_TOKEN` | unset | Enables `POST /api/collect`, `PUT /api/config` and the builder's **Save to server** button. Unset means those actions are disabled. |
| `SYNC_TOKEN` | unset | Requires a token for `GET` and `PUT /api/sync`. Unset means anyone who can reach the port can read and change sync data. |
| `SPOTIFY_CLIENT_ID` | unset | Spotify app id (see [Spotify](#spotify)) |
| `SPOTIFY_CLIENT_SECRET` | unset | Spotify app secret |
| `CONFIG_PATH` | `/config/feeds.yaml` | Where the server reads `feeds.yaml` |
| `DATA_DIR` | `/data` | Where stories and sync state are stored |
| `DIST_DIR` | `/app/dist` | The built site the server serves |

To turn a token on, copy `.env.example` to `.env`, set `ADMIN_TOKEN` or `SYNC_TOKEN` to a long random value (`openssl rand -hex 32`), and run `docker compose up -d` again.

### Admin token

Admin actions need `Authorization: Bearer <ADMIN_TOKEN>`:

```bash
# Collect now (returns 202 while it runs; 409 if a run is already in progress)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:8080/api/collect

# Save a new feeds.yaml (returns 422 with line-numbered errors if it is invalid)
curl -X PUT -H "Authorization: Bearer $ADMIN_TOKEN" \
  --data-binary @feeds.yaml http://localhost:8080/api/config
```

In the builder, **Save to server** asks for the admin token. The token stays in `sessionStorage` for that tab only, so closing the tab forgets it.

### API endpoints

| Method and path | Auth | What it does |
|---|---|---|
| `GET /api/health` | none | Status, last and next collection time, and whether admin and sync protection are on. The reader uses this to detect the container. |
| `GET /api/sync` | `SYNC_TOKEN` if set | Your synced state |
| `PUT /api/sync` (or `POST`) | `SYNC_TOKEN` if set | Merges the state you send with what the server has, and returns the result |
| `POST /api/collect` | `ADMIN_TOKEN` | Starts a collection now |
| `GET /api/config` | none | Returns `feeds.yaml` as text |
| `PUT /api/config` | `ADMIN_TOKEN` | Validates and saves `feeds.yaml`. Send raw YAML, or JSON `{ "yaml": "…" }`. |

`GET /api/config` does not require a token, so anyone who can reach the port can read your subscriptions. Do not put secrets in `feeds.yaml`. Put the server behind a reverse proxy with HTTPS if it is reachable from the internet.

### Collection schedule

The container collects once a day at `settings.collect_time` (UTC, default `"04:00"`). The scheduler reads that value when it plans the next run, so restart the container after you change it.

### Run the server without Docker

If you want to run the server directly with Node.js 20 or newer:

```bash
npm ci
npm run build
node server/index.mjs --dist dist --data data --config feeds.yaml --port 8080
```

Flags:

| Flag | Meaning |
|---|---|
| `--dist` | The built site (default `dist`) |
| `--data` | The data folder (default `data`) |
| `--config` | The `feeds.yaml` file (default `feeds.yaml`) |
| `--port` | Port (default `8080`) |
| `--host` | Address to bind to (default `0.0.0.0`) |
| `--no-collect` | Do not run the daily collection |
| `--log` | Log every request |

### Run the collector by hand

The collector is a separate command that you can run without the server:

```bash
node collector/index.js --config feeds.yaml --out data
```

| Flag | Meaning |
|---|---|
| `--config` | The `feeds.yaml` file |
| `--out` | The folder to write `index.json`, `items/` and `content/` to |
| `--validate` | Check `feeds.yaml` and stop. Same as `npm run validate`. |
| `--only <sourceId>` | Collect one source only, for testing |
| `--concurrency N` | How many sources to fetch at once (default 6) |
| `--offline` | Fetch nothing. Every source is marked `skipped`, so the run only rebuilds what is already stored. |

The run prints a table with the status, item count and any error for each source.

## Custom domain

To serve SignalNews from your own domain on GitHub Pages:

1. In your repository, open **Settings > Secrets and variables > Actions > Variables**. Add a repository variable named `CUSTOM_DOMAIN`, with the domain and no `https://`, for example `news.example.com`.
2. Run **Collect & deploy** once. The build writes a `CNAME` file for Pages.
3. At your DNS provider, add a `CNAME` record for your domain that points to `<owner>.github.io`. For the original repository, that is `h3nryza.github.io`.
4. Open **Settings > Pages**, enter your domain under **Custom domain**, and wait for the DNS check. Then turn on **Enforce HTTPS**.

The reader then uses your domain for its links and the project news feed.

## Spotify

Spotify shows need a free Spotify developer app, because Spotify's API requires credentials even for public show data.

1. Create an app at the Spotify developer dashboard. Use any name and description.
2. Copy the **Client ID** and **Client secret**.
3. On GitHub, add them as repository secrets named `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` (**Settings > Secrets and variables > Actions > Secrets**).
4. On a container, set the same two names as environment variables.

Without these, Spotify sources show as `skipped` with a message, and everything else still collects.

## Troubleshooting

**A source shows an error.** Open **Settings > Collection**. It lists each failed source with its error. Common causes are a moved feed address, a site that blocks automated readers, or a rate limit. Fix the address in the builder, or set `enabled: false` to pause the source. To test one source, run the collector with `--only <sourceId> --out data-test`, so your real `data/` folder is left alone. Set an explicit `id` on a source if you want a stable id.

**Reddit sources fail or return nothing.** Reddit rate-limits the shared addresses that GitHub Actions uses. Run SignalNews on your own server, where Reddit usually works, or remove the Reddit sources.

**News24 does not collect.** News24 blocks automated readers with a bot challenge, so SignalNews follows it through Google News instead. The default `feeds.yaml` already does this. If you add News24 directly, expect it to fail.

**YouTube transcripts are missing.** YouTube currently blocks automated caption downloads from servers. Transcripts often do not appear, and the reader shows the video without one. This is a limit on YouTube's side, not a fault in your setup.

**The site has no stories yet.** Until the first collection, the published index is empty and marked as pending. On GitHub Pages, wait for the first **Collect & deploy** run to finish, or run it by hand. On a container, call `POST /api/collect` with the admin token, or wait for the scheduled time.

**The site or the app looks out of date after an update.** The app caches its files so it works offline. A new version is installed when you visit, but the page you have open keeps running the old version until you reload. Reload the page. For an installed app, close it completely and open it again. If the app still looks old, clear the site's data in your browser settings for that address.

**Sync says "The server needs a sync token".** The server has `SYNC_TOKEN` set. Paste the same value into **Settings > Sync > Sync token**.

**Sync says "GitHub rejected the token" or "refused access".** The token is wrong, has expired, or lacks the `gist` scope. Create a new classic token with only the `gist` scope, and connect again.

**Save to server says "Saving is disabled".** The server has no `ADMIN_TOKEN` set, so admin actions are off. Set it and restart the container.

**Save to server says "Wrong or missing admin token".** Re-enter the admin token in the builder.

**A rule never matches.** Check the pattern in the builder's rule tester. Single quotes around the pattern keep `\b` working in YAML. Remember that rules apply at collection time, so the change appears after the next collection.

**GitHub Pages shows 404 after the first deploy.** In **Settings > Pages**, set **Source** to **GitHub Actions**. The workflow publishes through Actions, so the default "deploy from a branch" setting will not work.

**Listen reads in a flat or robotic voice.** The voice comes from your device. Choose a different voice under Listen > Read-aloud voice, or install a better voice in your system's speech settings, and reload.

**Settings says "Not available here (this copy is a static site)".** You are on GitHub Pages, which has no server for container sync. Use the GitHub Gist or file option instead, or run the container.
