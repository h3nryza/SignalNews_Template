# SignalNews - design system

**World: the departure hall.** SignalNews reads like a station's departure boards:
what is leaving now, from which platforms, and whether it runs on time. By day the
furniture is a quiet neutral grey with ink type, the ground is platform grey and the
stories sit on white timetable sheets; station blue is the only colour that acts. At night the boards go dark and departure
yellow becomes the light that marks what matters. The world lends four things only:
type, palette, density and one signature move. Layout, navigation and every control
stay standard web controls.

Replaced on 4 December 2026: the "wire desk" world (cream newsprint, ink-navy rail,
signal-orange accent, Newsreader + Instrument Sans). Its cream ground, serif headlines
and clay accent read as a generic AI house style, so none of them survive.

**Signature move - the coverage strip as a stopping pattern.** Every corroborated
story shows who else ran it. The outlet marks sit on one route line like stations
(`.coverage__marks::before`), with the count set bold, e.g. "**5** outlets". Opened,
the list of versions is the "calling at" column: each outlet is a stop and the same
line joins them top to bottom (`.versions::before`). Corroboration is the product's
core truth, so it is drawn, not hidden in a badge. Trending sorts by it.

## Type

Typography carries the product, so it has its own system. Files are in `web/fonts/`,
rules in `web/css/tokens.css`.

| Role | Face | Why |
|---|---|---|
| UI, labels, data, headlines | **Source Sans 3** (variable 200-900, roman + true italic) | A gothic in the News Gothic / Franklin line, built for interfaces. Large, open counters stay legible at 13px; default figures are tabular, so counts and times align; `case`, `frac`, `zero`, `onum` and small caps are all there. One family carries every UI role, from 12px tab labels to 40px titles. |
| Reading (article body, release notes, digest intros) | **Source Serif 4** (variable 200-900, optical size 8-60, roman + italic) | Its designed companion: matching x-height and rhythm next to Source Sans. Optical sizing gives the text cut at 19px and sharper detail in pull quotes. |
| Code | system monospace stack | Code only, never as decoration. |

Both are Adobe's open-source upstream variable fonts (OFL), subset with fontTools to
Latin + Latin Extended-A/B + Latin Extended Additional + punctuation, currency and
arrows, keeping every OpenType feature the UI uses. Google's builds strip `case` and
`tnum`, which is why the files are self-built. A smart-dropout `prep` and `gasp`
table is added for clean rendering of unhinted variable outlines on Windows.
Sizes: sans 86 KB (+68 KB italic), serif 208 KB (+211 KB italic). Only
`source-sans-3.woff2` is preloaded; the serif loads with the first article. All four
files are precached by the service worker. Metric-matched fallback faces
(`size-adjust`, `ascent-override`) keep the swap from reflowing the page.

Not chosen: Instrument Sans, Inter, Roboto, Geist, Space Grotesk, Plus Jakarta Sans
(the detector flags them as overused); Newsreader, Fraunces, Lora (the serif
headline look this redesign removes); Barlow and Fira Sans (static weights only);
Public Sans and Atkinson Hyperlegible Next (fewer OpenType features).

**Scale (fixed rem, UI).** Source Sans has a small x-height (0.478 em), so steps sit
a little larger than a system scale:

| Token | rem | px | Used for |
|---|---|---|---|
| `--fs-xs` | 0.8125 | 13 | badges, meta in tight spots, caps labels |
| `--fs-sm` | 0.875 | 14 | row meta, hints, chips |
| `--fs-md` | 0.9375 | 15 | buttons, summaries, nav |
| `--fs-base` | 1 | 16 | body UI, section titles |
| `--fs-lg` | 1.1875 | 19 | sheet titles, small headlines, news prose |
| `--fs-xl` | 1.4375 | 23 | note titles, phone view title |
| `--fs-2xl` | 1.875 | 30 | view titles |
| `--fs-3xl` | 2.5 | 40 | display |

Row titles 18px (`--title-size`, 16px compact), lead story 24px, the wide-front-page
lead `clamp(1.5rem, ..., 2.25rem)` against its container, story title 30 / 38 / 44px
by width. Headlines are bold sans with `--track-head` (-0.008em) or
`--track-display` (-0.018em), `text-wrap: balance` on titles and `pretty` on body.

**Reading column.** Article body is Source Serif 4 at 19px, line-height 1.65,
68ch measure (`--measure`), old-style proportional figures, `font-optical-sizing:
auto`, `hanging-punctuation: first allow-end` (Safari), `text-wrap: pretty`.
Hyphenation is on only below 700px (`hyphenate-limit-chars: 10 4 4`). Headings
inside an article switch back to the sans. Tables and captions use lining figures.

**Long words and numbers.** Titles break long compounds with
`hyphens: auto; hyphenate-limit-chars: 12 5 5` and `overflow-wrap: break-word`, so
"Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz" or
"ontwikkelingsbeplanningsverslae" wrap at 320px without overflow (checked at 320, 390
and 1440 in both themes). Counts, times, durations and scores use `tabular-nums`;
running text uses `proportional-nums`. All-caps labels (`.rail__h`, `.divider`,
`.np__kind`, `.next-card__label`, the `.caps` utility) turn on `case` and open
tracking to `--track-caps` (0.07em).

**Per-theme tuning.** Weights are tokens (`--fw-420` ... `--fw-700`). Light text on a
dark ground halates and reads heavier, so the dark theme lowers every weight above
regular by 20-30 units (600 → 580, 700 → 670), sets the reading weight to 380, adds
0.008em tracking to UI text, relaxes headline tracking and raises reading
line-height to 1.72.

## Colour (tokens in `web/css/tokens.css`)

Strategy: restrained by day, committed by night. In light the furniture (rail, builder
and news top bars, phone tab bar and action bar) is neutral grey with a hairline edge
(`--rail-edge`), content sits on grey and white, and station blue marks the current
view, actions and unread. Changed on 4 December 2026 after feedback that the departure
yellow and the many accent colours looked loud; dark mode is unchanged. One action colour per theme. State colours carry meaning only and always
come with a text label or icon. Colours are authored in OKLCH and stored as hex.

| Role | Light ("day concourse") | Dark ("night platform") |
|---|---|---|
| `--bg` ground | `#eff1f4` platform grey | `#0f1113` |
| `--surface` sheets | `#ffffff` | `#16181c` |
| `--surface-sunk` wells | `#e7eaed` | `#0a0c0f` |
| `--rail` furniture | `#e9ebee` neutral grey, edge `#d3d7dc` | `#07080a` |
| `--rail-current` current view | `#dce6fb` blue tint, `#12409f` text (7.4:1) | `#f7cd3a` yellow plate, ink text |
| `--text` / `--text-2` / `--text-3` | `#13161b` / `#41454c` / `#5b5f67` | `#e9ebee` / `#bdc1c6` / `#9da2a8` |
| `--accent` action, selection, unread | `#1b4fc3` station blue | `#f7cd3a` departure yellow |
| `--accent-ink` links | `#1548bc` | `#f8d14f` |
| `--focus` focus ring | `#1b4fc3` (5.9:1 on the rail) | `#7fb7ff` |
| `--ok` credible | `#1d7339` on `#dff6e2` | `#75d291` on `#192f1f` |
| `--warn` caution | `#905211` on `#ffedd3` | `#f2a866` on `#3b2612` |
| `--bad` doubtful | `#b32322` on `#ffe7e4` | `#fb817a` on `#40201d` |
| `--info` info | `#00678a` on `#def2fc` | `#84c5e4` on `#152c37` |
| `--selection` | `#c9dafc` | `#5d4b0c` |
| `--ink` toasts, video frames | `#14161a` | `#24272a` |

Fallback source marks (shown when a site icon is missing or icons are off) are one muted
slate `#59616c` with white initials in light (6.3:1), so a list never turns into a
rainbow. Dark keeps eight network line tints with ink initials.

**Contrast (WCAG 2.x, computed).**

| Pair | Light | Dark |
|---|---|---|
| text on surface / bg | 18.1 / 16.0 | 14.9 / 15.8 |
| text-2 on surface / bg | 9.6 / 8.5 | 9.8 / 10.5 |
| text-3 on surface / bg / sunk | 6.4 / 5.7 / 5.3 | 6.9 / 7.4 / 7.6 |
| rail-text on rail / rail-2 | 11.3 / 9.3 | 16.8 / 14.0 |
| rail-text-2 on rail / rail-2 | 6.5 / 5.4 | 9.0 / 7.5 |
| current-view text on its plate | 12.6 | 12.4 |
| accent-text on accent (buttons) | 7.1 | 12.4 |
| accent-ink (links) on surface / bg | 7.8 / 6.9 | 12.0 / 12.8 |
| accent as a UI mark on surface / bg | 7.1 / 6.3 | 11.6 / 12.4 |
| ok / warn / bad / info on their soft fill | 5.2 / 5.4 / 5.6 / 5.5 | 7.8 / 7.2 / 5.9 / 7.7 |
| ok / warn / bad / info on surface | 5.9 / 6.2 / 6.6 / 6.4 | 9.6 / 8.9 / 7.2 / 9.4 |
| form-control edge (border-input) on surface / bg | 3.9 / 3.5 | 3.8 / 4.1 |
| focus ring on surface / rail | 7.1 / 11.3 | 8.6 / 9.7 |
| text on selection | 13.9 | 7.1 |
| source-mark initials, worst of 8 | 5.9 | 9.2 |

## Theme

Light and dark are both designed, not inverted. The theme follows the system and can
be overridden in one tap from every page: the **Theme** button in the reader's rail
footer (and in the phone list header), the builder top bar and the news bar. It
cycles System → the opposite of the system look → the other theme → System, and is
stored in `prefs.theme` inside the synced state (`signaldesk:state:v1`), so it
follows you across pages and devices. `web/js/boot.js` applies it before first paint;
`web/js/theme.js` drives the buttons and the `theme-color` metas (`#e9ebee` light,
`#07080a` dark).

## Brand mark

A timetable: an hour bar, three departures and the next one lit. Ink tile with a blue
lit departure on the day rail, yellow tile on the night rail (`--brand-tile`,
`--brand-ink`, `--brand-dot`). Favicon and app icons are the ink tile with a light mark
and blue dot (`web/favicon.svg`, `web/icon-192.png`, `web/icon-512.png`, rendered from SVG).

## Layout

* Phone (< 700px): single column list, bottom tab bar (Briefing, Feeds, Search, Saved,
  Listen), reader opens as a full-screen sheet with swipe-back. The list header keeps
  title and icons on one line, the subtitle runs underneath.
* Tablet (700-1100px): icon rail + list, reader replaces list or splits in landscape.
* Desktop (> 1100px): rail (folders, tags, saved searches) + list + reader pane.
* 44px minimum touch targets. Safe-area insets respected.
* Radii are signage corners: 4 / 6 / 10px, pills for chips only.

## Components (base.css)

`.btn`, `.btn--primary`, `.btn--ghost`, `.icon-btn`, `.chip` (toggle with
`aria-pressed`), `.input`, `.select`, `.badge` (`--ok`, `--warn`, `--bad`, `--info`),
`.sheet` (dialog / bottom sheet), `.toast` (ink panel), `.skeleton`, `.kbd`,
`[data-theme-toggle]`. Icons: inline SVG sprite (`web/icons.svg`), 1.75px stroke,
24px grid. No emoji as icons.

## Motion

150-220ms, ease-out-expo. Motion shows state changes only (sheet open, item marked
read, toast). `prefers-reduced-motion` turns it off.
