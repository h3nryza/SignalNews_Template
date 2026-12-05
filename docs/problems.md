# Known problems

Issues that affect what SignalNews can collect or do, why they happen, and what to
do about them. Fixed items move to the bottom with the date they were fixed.

Last reviewed: 4 December 2026.

## Open

### The old site address stopped working after the rename

The repository was renamed from `Claude_SignalDesk` to `SignalNews`. GitHub
redirects the repository URL, but not GitHub Pages project sites, so
`https://h3nryza.github.io/Claude_SignalDesk/` now returns 404. Use
https://h3nryza.github.io/SignalNews/ and reinstall the app from there if you
installed it on a phone. Read and starred state carries over (same browser origin).
The old container image `ghcr.io/h3nryza/signaldesk` is no longer updated; pull
`ghcr.io/h3nryza/signalnews` instead.

### Sites that block automated readers

Some sites refuse requests from servers, including GitHub's. The daily collection
runs on GitHub, so these sources fail there even though they work in your browser.
The builder warns you when you add one.

| Site | What happens | Workaround in `feeds.yaml` |
|---|---|---|
| News24 (`news24.com`) | Cloudflare "Just a moment" challenge (HTTP 403) | Followed through Google News (`query: "site:news24.com"`) |
| BusinessTech (`businesstech.co.za`) | HTTP 403 for GitHub's servers | Followed through Google News; the direct feed works when self-hosted |
| SABC News (`sabcnews.com`) | The site sends an incomplete TLS certificate chain, which strict clients reject | Followed through Google News |
| Reddit (`reddit.com`) | HTTP 429 / 403 for shared server addresses | Use Lobsters or Hacker News, or self-host (home connections usually work) |
| X / Twitter, Facebook, Instagram, LinkedIn, TikTok | No public feeds; logged-in pages only | Not supported. Follow the person's site, newsletter or YouTube channel instead |

Google News results link through a Google redirect and only carry the headline
and outlet, not the article summary.

### YouTube transcripts

YouTube no longer serves caption files to servers without a browser-issued
"proof of origin" token. The transcript code is in place, but every request from
GitHub is refused, so `settings.transcripts` is now `false` by default. New videos
from every channel you follow still arrive daily with thumbnails and an
in-app player. When self-hosting on a home connection you can try
`transcripts: true`; YouTube may still refuse.

### YouTube feeds show at most 15 recent videos per channel

YouTube's channel feed only lists a channel's latest 15 uploads. Channels that
post many Shorts can push longer videos out of that window. Shorts are skipped.

### Spotify needs free API keys

Spotify has no public feeds. Spotify shows work once you add a free Spotify app's
credentials as repository secrets `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`
(or container environment variables). Without them, Spotify sources show as
"skipped". Most podcasts on Spotify also publish a normal RSS feed; use
`type: podcast` with `search:` to find it through the free Apple Podcasts directory.

### GitHub Gist sync not tested with a real account yet

Syncing read state through a private Gist is built and unit-tested, but has not
been exercised end to end against a real token. Container sync and file
export/import are tested.

### Site icons come from Google's favicon service

Source icons load from `google.com/s2/favicons`, which tells Google which sites
you follow. Turn this off in Settings → "Show site icons". Planned fix: the
collector downloads icons so the reader makes no third-party requests.

### Builder does not keep your comments

Saving from the builder rewrites `feeds.yaml`. Values and structure are kept;
comments you wrote by hand are replaced with the builder's own section comments.


### Self-hosted API is open unless you set tokens

On a container, `GET /api/config` (your subscription list) is readable by anyone
who can reach the port, and `/api/sync` is open until `SYNC_TOKEN` is set. Set
`SYNC_TOKEN` and `ADMIN_TOKEN` in `.env` (copy `.env.example`), or keep the container on
a private network.

### Credibility signals are heuristics

Scores use source reputation tiers, headline wording and how many independent
outlets ran a story. Wire copy republished by many outlets looks like many
sources, outlets missing from the reputation list count as "unknown" (not
"bad"), and only headlines are analysed. The app shows the reasons for every
score so you can judge for yourself.

## Fixed

| Date | Problem | Fix |
|---|---|---|
| 2026-12-04 | Container image needed to be made public | `ghcr.io/h3nryza/signalnews` pulls anonymously; every release image is scanned, attested and smoke-tested |
| 2026-12-04 | Videos from some channels (e.g. Veritasium) never appeared | The "No sponsored content" rule matched sponsor mentions in video descriptions; rules can now target `in: title` and that rule does |
| 2026-12-04 | Adding a feed gave no warning when the site blocks automated readers | The builder warns as you add a source, suggests a working alternative and shows each source's last collection result |
| 2026-12-04 | The News page showed who made each change | News shows plain release notes and a weekly digest; authorship stays in the internal log |
| 2026-12-04 | Desktop layout left most of a wide screen empty | Reader layout reworked to fill the window and adapt continuously from phone to wide desktop |
| 2026-12-04 | Unread count in the list header did not update after a sync | Header recalculates after every sync merge |
| 2026-12-04 | Daily Maverick headlines falsely flagged "sensational" | House-style capitalised labels are ignored by the headline check |
| 2026-12-04 | Reader's theme script blocked by the container's security policy | Moved to an external script |
