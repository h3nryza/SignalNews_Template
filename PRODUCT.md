# SignalNews - product brief

**What it is.** A personal, read-only news desk. One YAML file lists what you follow:
news sites, blogs, YouTube channels, podcasts, Reddit, Hacker News, GitHub releases,
Mastodon, Bluesky and plain websites without feeds. A collector gathers everything
once a day and publishes a static site (GitHub Pages) or runs in a container.

**Who uses it.** One person (or a small team sharing a repo) who used Feedly or
Inoreader and wants the good parts without an account, ads or lock-in. They read on a
phone over coffee, on a tablet on the couch and on a laptop at work - often the same
story on two devices, so read state syncs.

**Jobs, in order.**
1. See what matters today in under a minute (Briefing: important + corroborated first).
2. Skim a folder, tag or saved search fast; open, read, share or save for later.
3. Know whether to trust a story: how many outlets ran it, source credibility, clickbait signals - with the reasons shown, not a black box.
4. Watch, listen to and read transcripts of video and podcasts; queue items and have them read aloud.
5. Manage subscriptions by editing YAML, or build it visually and commit it.

**Surfaces and modes.** Reader (`index.html`) - Operate. Builder (`builder.html`) -
Operate. News board / newsletter (`news.html`) - Read.

**Principles.** Fast on a mid-range phone. Thumb-reachable on mobile. Keyboard-first
on desktop (j/k, o, s, m, /, ?). Honest labels: credibility is a heuristic and says so.
No accounts and no ads. The only third-party script is an optional Google Tag Manager tag (`settings.gtm_id`) that loads only on the owner's own site address, can be switched off in Settings, and respects Global Privacy Control.
