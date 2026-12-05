# Design review: critique, audit and polish (4 December 2026)

Reviewer: Ahsoka Tano (design). Method: impeccable `critique` + `audit` + `polish`, run as a single
delegated pass (no sub-agents and no `impeccable` CLI, so there is no detector scan). Checked with
Playwright screenshots at 320, 390x844, 820x1180 and 1440x900 in light and dark, at 720x450 for
200% zoom, with `prefers-reduced-motion`, and with real long headlines and source names injected.
States covered: Briefing, All stories, story open, filter builder, share sheet, settings, Listen and
mini player, Feeds, Search, Saved, no-results, builder Sources/add/Rules/Trust/Settings, news front
page, issue archive and a single issue.

## Scores

Nielsen heuristics, 0-4 each. News is a Read surface, so error prevention (5) and error recovery (9)
are n/a there.

| Surface | Before | After | What moved it |
|---|---|---|---|
| Reader (`index.html`) | 30/40 | 33/40 | Consistency 2→3 (shared lockup, focus, controls), recognition 3→4 (scroll affordance, legible count scope), aesthetic 3→3 with the Listen row fixed |
| Builder (`builder.html`) | 30/40 | 32/40 | Consistency 2→3 (brand, select, input edges, theme override), recognition 3→4 (phone tabs show they scroll) |
| News board (`news.html`) | 24/32 | 27/32 | Consistency 2→3 (brand, focus), match 3→4 (filter rows no longer clip their own label), plus theme without a flash |

Technical audit (a11y, performance, theming, responsive, integrity, 0-4 each): **12/20 → 16/20**
(a11y 2→3, theming 3→4, responsive 2→3, integrity 2→3, performance 3→3).

## Findings, ranked

| ID | P | Where | Finding | Status |
|---|---|---|---|---|
| F1 | P1 | Reader, rail + tab bar; builder top bar | The focus ring used `--focus` #1f4fd1 on the ink-navy furniture: **2.3:1**, effectively invisible to keyboard users (WCAG 2.4.7 / 1.4.11) | Fixed: new `--focus-on-rail` (#7aa2ff, 6.3:1) applied to `.rail, .tabbar, .topbar, .actionbar, .bar, .toast-region`; the phone Feeds page (rail on paper) goes back to the paper focus colour |
| F2 | P1 | Reader phone, time range | Chip row clipped at the right edge ("All"/"Custom" hidden) with a weak fade and a hard left edge once scrolled; the 40px filter button squeezed it further | Fixed: filters moved up beside the header icons, so the row is full-bleed; new shared `.edge-fade` (scroll-snap plus a fade on whichever edge has more, driven by a CSS scroll timeline; a static right fade where unsupported) |
| F3 | P1 | Phone Briefing | "Listen" wrapped onto its own line under "Top stories" | Fixed: `.section__head` is a two-column grid; the title and action share row 1 at every width, the subtitle sits under the title |
| F4 | P2 | Reader rail | Folder/tag counts gave no scope, so "World News 117" read as contradicting "70 stories" | Fixed: Folders heading now says "Unread · Last 7 days" (follows the range, with a tooltip); each count carries hidden " unread" text (replaces an `aria-label` on a `<span>`, which screen readers ignore). K-2SO has switched the counts to stories |
| F5 | P2 | Reader list | Story titles were `h2` inside `h2` Briefing sections | Fixed: `h3` inside sections, `h2` in flat lists (`list.js`, also on in-place row refresh) |
| F6 | P2 | All pages | Three brand lockups (reader SVG mark, builder CSS dot, news serif text only) | Fixed: one `.brandmark` SVG + sans wordmark in all three bars; brandmark styles moved to `base.css` |
| F7 | P2 | Builder, news | No favicon, apple-touch-icon, manifest or `theme-color`; the builder ignored the reader's manual theme and news applied it after first paint (flash) | Fixed: same head block on all pages; `boot.js` loaded on all three and now also rewrites `theme-color` when the theme is set by hand |
| F8 | P2 | All forms | Input/select edges were 1.9:1 (light) and 1.7:1 (dark) against their ground (WCAG 1.4.11) | Fixed: new `--border-input` (#938a79 light 3.4:1, #646d7e dark 3.3:1) on `.input/.select/.textarea`, the reader sort box and the builder chip input |
| F9 | P2 | Builder | Native select chevrons beside the reader's custom ones | Fixed: the `.select` chevron moved from `app.css` to `base.css` |
| F10 | P2 | Reader, dark | Error toast: white on `--bad` #f07466 is 2.8:1 | Fixed: text uses `--surface` (6.0:1 dark, 6.5:1 light), matching the builder's `.toast--bad` |
| F11 | P2 | Settings sheet, builder phone tabs, news filter rows | Same clipped-scroller problem as F2 (settings "Help", builder "Settings" tab hidden); news rows snapped past their own "Area" label | Fixed: `.edge-fade` + `scroll-padding-inline` on all three |
| F12 | P2 | Reader desktop | The search placeholder was cut off mid-example ("Search or filter, e.g.") in the 460px list | Fixed: "Search or filter"; the filter sheet already teaches the syntax |
| F13 | P2 | Touch | Below 44px on phones: chips 40, "See all" 32, rail "+" 32, builder page links 36, news "Open this release" 32 | Fixed: chips keep a 40px look with a 44px hit area; the rest are 44px on `pointer: coarse` |
| F14 | P3 | Reader | Rail tags are cut off at the bottom of the rail scroll area on 900px-tall desktops | Open (it scrolls; acceptable) |
| F15 | P3 | Reader phone | The Feeds page title shows the site title ("SignalNews") rather than "Feeds" | Open |
| F16 | P3 | Cross-page | Link names differ: the reader rail says "Manage subscriptions" and "What's new", the builder bar says "What's new", the news bar says "Builder" and "News" | Open: left alone so e2e accessible names stay stable; pick one set in a later pass |
| F17 | P3 | Reader at 200% zoom (720x450) | The sticky list header takes about 45% of the viewport height | Open: consider collapsing the header on scroll above the phone breakpoint too |

## Verified after the pass

- Contrast, computed from the token values in both themes: every text pair is 4.5:1 or better
  (`--text-3` is 4.8:1 on the darkest light well); badges and semantic soft pairs are 4.5:1 or
  better; the focus ring is 3:1 or better on paper, wells and navy.
- No horizontal page overflow at 320, 390, 720 or 1440 px with a 170-character headline, an
  unbroken 50-character word and a 70-character source name; headlines wrap and source names
  ellipsize.
- Reduced motion: the edge fade still tracks scroll (it is scroll-driven, not timed); sheets and
  toasts snap.
- Phone keyboard order follows the visual order: skip link, mark all read, settings, filters, time range.
- `npm test` passes (264). The e2e suite (`tests/e2e`) passes apart from one K-2SO regression
  test for folder badges (an off-by-one between the item count and the cluster count, which is
  count logic, not markup).

## Files changed

`web/css/tokens.css` (2 new tokens), `web/css/base.css` (input edge, chip hit area, navy focus,
brandmark, `.edge-fade`, shared select), `web/css/app.css`, `web/css/builder.css`,
`web/css/news.css`, `web/index.html`, `web/builder.html`, `web/news.html`, `web/js/boot.js`
(theme-color), `web/js/list.js` (heading level), `web/js/rail.js` (count scope),
`web/js/settings.js` (one class). Screenshots: `docs/screenshots/`.

## Redesign: Departure hall (4 December 2026)

The "wire desk" look (cream newsprint `#f5f1e8`, terracotta accent `#c2410c`, Newsreader
serif headlines, Instrument Sans UI) read as a generic AI house style and was replaced,
not polished. Layout, navigation, controls, copy, behaviour and accessible names are
unchanged. New world (full system in `DESIGN.md`): departure-poster yellow furniture with
ink type, platform-grey ground, white sheets and one station blue in light; near-black
boards where departure yellow becomes the action colour in dark. Type: Source Sans 3 for
every UI role and headline, Source Serif 4 (optical sizing) for reading, both variable and
self-built with full OpenType features. Signature move: the coverage strip as a stopping
pattern, outlet marks threaded on a route line, the open list joined by the same line.
New: a one-tap Theme button (System, Light, Dark) on all three pages.

Process: Impeccable 4.13.2, `context`, then `concept-seed --scope direction --mode operate
--replace-world` (degraded roll, telemetry off, no challengers): it assigned candidate 3 of
seven (railway timetable and station information design), seed reference
`seed:8e6ec06df523ef1b`, recorded in `.impeccable/surfaces/web-index-html.md`. Run as a
subagent, so the decision page and the finish reviewer were replaced by the brief and an
in-thread review against the direction contract.

**Detector, before** (Yoda's baseline, 1280x800):
`[cream-palette]` on index, builder and news; `[overused-font] Instrument Sans` in
`tokens.css`; `[low-contrast] 1.2:1 #e9e4d8 on #fffdf8` in `index.html`.

**Detector, after:** `impeccable detect` on `http://localhost:4192/`, `/builder.html` and
`/news.html` at 1280x800, 2560x1300, 390x844 and 320x700, and on `web/`: no findings, exit 0.
One documented ignore in `.impeccable/config.json`: `content-hidden-at-rest` on
`builder.html` at phone widths, where the feeds.yaml preview is a closed bottom sheet
until the Preview action opens it (a dialog at rest, not a failed reveal; it predates
this redesign).

**Contrast (computed, WCAG 2.x):**

| Pair | Light | Dark |
|---|---|---|
| body text on surface | 18.1:1 | 14.9:1 |
| tertiary text on ground | 5.7:1 | 7.4:1 |
| rail text on rail | 11.3:1 | 16.8:1 |
| rail secondary text on rail | 6.5:1 | 9.0:1 |
| button text on accent | 7.1:1 | 12.4:1 |
| link on surface | 7.8:1 | 12.0:1 |
| credible / caution / doubtful / info badge | 5.2 / 5.4 / 5.6 / 5.5:1 | 7.8 / 7.2 / 5.9 / 7.7:1 |
| form-control edge on surface | 3.9:1 | 3.8:1 |
| focus ring on surface / on rail | 7.1 / 11.3:1 | 8.6 / 9.7:1 |
| source-mark initials (worst) | 5.9:1 | 9.2:1 |

Looked at in light and dark at 320, 390x844, 820x1180, 1440x900 and 2560x1300: Briefing
front page, a story with the trust panel open, the coverage list open, Videos, the Feeds
page, the builder with the News24 blocked-site warning, and the news board. Long German
and Afrikaans headlines and numbers wrap without overflow at every width. Fixed on the
way: the phone list header now keeps the subtitle on one line under the title and icons,
and the story header no longer widens to a long word at 320px. Screenshots in
`docs/screenshots/` are replaced.
