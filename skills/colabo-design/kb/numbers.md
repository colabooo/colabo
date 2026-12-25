# Numbers

Generated from the app's `src/kb/rules.json`, `type-scale.json` and `recipes.json` (`npm run gen:kb`); do not edit by hand. The prose cites these as `` `key` `` (a rule) or `key.<recipe>` (that recipe's entry).

Words (unit "words"): what lies between two spaces. In Korean that is an 어절: "출생아 수(2024)" is two words, "우리가 하는 일" three; a bracket counts with the word it touches, so "증설(예산 3억 원)" is three. A mark with no letter or digit (a dash, a slash), a circled numeral ("①") and the item marker that starts a line ("1.", "(2)") are not words; the same figure inside a line is ("rose to 12." is four words). Text-density counts every word outside the furniture bands (the head band y 0–64 and the foot line from y 620: section label, page number, sources, credits) — titles, head messages, labels with their context lines, step descriptions, captions — and leaves out table cells (data; a table is held to `table.rows.max` rows) and a component's step numerals ("01", "02").

## Per recipe

"–": the rule does not apply to that recipe. A deck without a recipe uses the `none` column where a rule has one (see the next table), else today's defaults.

| key | plain | keynote | launch | pitch | editorial | lesson | report | ir | review | unit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `words.max` | 70 | 12 | 12 | 30 | 30 | 40 | 70 | 80 | 60 | words |
| `words.target` | 40 | 6 | 6 | 20 | 20 | 25 | 50 | 50 | 40 | words |
| `type.focal.min` | 40 | 64 | 64 | 56 | 56 | 48 | 32 | 32 | 32 | px |
| `type.focalRatio.min` | 1 | 2.5 | 2.5 | 2 | 2 | 1.8 | 1.3 | 1.3 | 1.3 | ratio |
| `type.body.min` | 24 | 28 | 28 | 22 | 22 | 22 | 18 | 16 | 18 | px |
| `type.support.min` | 24 | 36 | 36 | 28 | 28 | 28 | – | – | – | px |
| `type.kicker.min` | 24 | 28 | 28 | 22 | 22 | 22 | – | – | – | px |
| `type.caption.min` | 20 | – | – | – | – | – | – | – | – | px |
| `color.accentHues.max` | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 5 | 2 | count |
| `deck.layoutRepeat.max` | 0 | – | – | – | – | – | – | – | – | count |
| `deck.compositionRun.max` | 0 | 3 | 3 | 3 | 3 | 4 | – | – | – | count |
| `deck.sectionEvery` | 0–0 | – | – | – | – | – | – | – | – | count |
| `layout.nearAlign` | no | – | – | – | – | – | – | – | – | flag |
| `title.labelWarn` | no | – | – | – | – | – | – | – | – | flag |
| `layout.balance.min` | 70 | 70 | 70 | 70 | 70 | 70 | 77 | 77 | 77 | percent-of-height |
| `layout.reach.min` | 0 | – | – | – | – | – | – | – | – | percent-of-width |
| `pace.secondsPerSlide` | 30–90 | 15–30 | 15–30 | 30–90 | 40–90 | 60–120 | 60–180 | 60–180 | 60–180 | seconds |
| `pace.aim` | 60 | 24 | 24 | 60 | 60 | 90 | 120 | 120 | 120 | seconds |
| `chart.axis` | minimal | none | none | minimal | minimal | full | minimal | none | full | mode |
| `chart.valueLabels` | all | focus | focus | all | all | all | all | ends | all | mode |
| `chart.labelAll.max` | 5 | 5 | 5 | 5 | 5 | 5 | – | – | – | count |
| `chart.categories.max` | 8 | 5 | 5 | 8 | 8 | 10 | 12 | 8 | 12 | count |
| `chart.unitLine` | yes | no | no | yes | yes | yes | yes | yes | yes | flag |
| `verdict.required` | no | no | no | no | no | no | yes | yes | yes | flag |
| `closing.thanksOnly` | no | – | – | – | – | – | – | yes | – | flag |
| `plain.decorLine.thickness.max` | 4 | – | – | – | – | – | – | – | – | px |
| `plain.smallPrint.min` | 20 | – | – | – | – | – | – | – | – | px |
| `plain.pageMeta.size.max` | 22 | – | – | – | – | – | – | – | – | px |
| `plain.pageMeta.corner` | 800–110 | – | – | – | – | – | – | – | – | px |
| `plain.indexMark.size.min` | 28 | – | – | – | – | – | – | – | – | px |
| `plain.boxedText.size.min` | 120–40 | – | – | – | – | – | – | – | – | px |
| `plain.boxedText.inside.min` | 0.8 | – | – | – | – | – | – | – | – | ratio |
| `plain.weight.max` | 600 | – | – | – | – | – | – | – | – | count |
| `plain.labelTracking.min` | 40 | – | – | – | – | – | – | – | – | em/1000 |

## Fixed values and bands

| key | value | unit |
| --- | --- | --- |
| `words.statement.max` | latin 12, hangul 9 | words |
| `words.actionTitle` | latin 8–18, hangul 6–14 | words |
| `words.labelTitle` | latin 1–8, hangul 2–5 | words |
| `ko.tracking` | display -10, title -10, body 0 | em/1000 |
| `ko.unitScale` | 0.5 | ratio |
| `align.centerMaxWords` | latin 8, hangul 7 | words |
| `margin.left` | 54–88 | px |
| `color.accentUsesPerSlide.max` | 1 | count |
| `color.accentArea.max` | 25 | percent-of-area |
| `contrast.text.min` | normal 4.5, large 3 | contrast |
| `emphasis.dimOpacity` | min 0.2, default 0.3, max 0.35 | opacity |
| `deck.backgroundStates.max` | 3 | count |
| `deck.stepRun.max` | 6 | count |
| `layout.doubleRule.gap` | 32 | px |
| `chart.pie.maxSlices` | 6 | count |
| `chart.series.max` | 4 | count |
| `table.rows.max` | 8 | count |
| `image.upscale.max` | 1.5 | ratio |
| `photo.busy.range` | 60 | luminance |
| `photo.busy.edge` | 14 | luminance |
| `photo.busy.share` | 0.2 | ratio |
| `radius.max` | shape 8, image 12, stage 24 | px |
| `gradient.perSlide.max` | 1 | count |
| `gradient.stops.max` | 3 | count |
| `gradient.allowedLayouts` | cover yes, section yes, statement yes, statement-center yes, feature-name yes, hero-stat yes, product-stage yes, quote-on-image yes, image-full yes, closing-line yes, recap-grid yes | flag |
| `glow.perSlide.max` | 1 | count |
| `motion.entrance.duration` | 300–500 | ms |
| `motion.exit.duration` | 200–300 | ms |
| `motion.transition.duration` | fade 300–400, morph 600–800 | ms |
| `motion.followDelay` | 150–250 | ms |
| `motion.transitionTypes.max` | 2 | count |
| `motion.clickBudget` | 1500 | ms |
| `ko.lineHeight.min` | display 1.15, statement 1.3, title 1.25, body 1.4, none 1.2 | line-height |
| `effect.shadows.perSlide.max` | 1 | count |
| `copy.caps.words.max` | 3 | words |
| `copy.caps.labelSize.max` | 24 | px |
| `copy.exclaim.perSlide.max` | 1 | count |
| `margin.side.tolerance` | 16 | px |
| `layout.gap.tolerance` | 8 | px |

Decks without a recipe: `words.max` 40, `words.target` 30, `type.body.min` 19, `type.caption.min` 14, `deck.layoutRepeat.max` 1, `deck.sectionEvery` 4–8, `layout.nearAlign` yes, `title.labelWarn` yes, `layout.balance.min` 70, `layout.reach.min` 55.

## Type scales

Recipe → scale: plain talk, keynote show, launch show, pitch talk, editorial talk, lesson talk, report read, ir read, review read; no recipe: talk. Cells: size px · weight · line height · tracking (em/1000). Heading-font roles (hero, display, statement, title) take the theme's heading weights. Component slots set these for you; the fitter steps a slot down inside its role's range.

### show

| role | Latin | Hangul | use |
| --- | --- | --- | --- |
| hero | 200–280 · theme weight · 0.9 · -30 | 160–240 · theme weight · 1 · -20 | one key number on a hero-stat / big-number slide (unit run at ko.unitScale) |
| display | 88–120 · theme weight · 1 · -20 | 72–104 · theme weight · 1.18 · -10 | cover title, section title, feature-name |
| statement | 64–88 · theme weight · 1.1 · -10 | 64–80 · theme weight · 1.4 · -10 | a one-claim sentence (statement, statement-center, quote) |
| title | 48–56 · theme weight · 1.05 · -10 | 44–52 · theme weight · 1.3 · -10 | content slide title (action or label title) |
| lead | 36–48 · 500 · 1.15 · 0 | 36–44 · 500 · 1.4 · 0 | verdict / head message, subtitle, the line under a statement or a hero number (type.support.min), product label |
| body | 28–32 · 400 · 1.3 · 0 | 28–30 · 400 · 1.5 · 0 | running text, list items, table body |
| label | 28–32 · 500 · 1.2 · 0 | 28–32 · 500 · 1.4 · 0 | kickers over headings, a cover's label, a closing URL, chips (shown and talk decks: read text, at type.kicker.min); table header and furniture in read decks |
| caption | 16–18 · 400 · 1.35 · 0 | 16–18 · 400 · 1.45 · 0 | source, notes, image captions |
| data | 28–28 · 500 · 1.2 · 0 | 28–28 · 500 · 1.3 · 0 | chart value labels and axis text |

### talk

| role | Latin | Hangul | use |
| --- | --- | --- | --- |
| hero | 160–200 · theme weight · 1 · -20 | 128–200 · theme weight · 1 · -10 | one key number on a hero-stat / big-number slide (unit run at ko.unitScale) |
| display | 88–128 · theme weight · 0.95 · -20 | 72–112 · theme weight · 1.2 · -10 | cover title, section title, feature-name |
| statement | 56–88 · theme weight · 1 · -20 | 56–88 · theme weight · 1.4 · -10 | a one-claim sentence (statement, statement-center, quote) |
| title | 44–56 · theme weight · 1.05 · -10 | 44–56 · theme weight · 1.3 · -10 | content slide title (action or label title) |
| lead | 28–32 · 600 · 1.2 · 0 | 28–32 · 600 · 1.4 · 0 | verdict / head message, subtitle, the line under a statement or a hero number (type.support.min), product label |
| body | 22–24 · 400 · 1.4 · 0 | 22–24 · 400 · 1.55 · 0 | running text, list items, table body |
| label | 22–24 · 500 · 1.2 · 0 | 22–24 · 500 · 1.4 · 0 | kickers over headings, a cover's label, a closing URL, chips (shown and talk decks: read text, at type.kicker.min); table header and furniture in read decks |
| caption | 16–18 · 400 · 1.35 · 0 | 16–18 · 400 · 1.45 · 0 | source, notes, image captions |
| data | 22–22 · 400 · 1.2 · 0 | 22–22 · 400 · 1.3 · 0 | chart value labels and axis text |

### read

| role | Latin | Hangul | use |
| --- | --- | --- | --- |
| hero | 64–96 · theme weight · 1 · -20 | 64–96 · theme weight · 1 · -10 | one key number on a hero-stat / big-number slide (unit run at ko.unitScale) |
| display | 64–96 · theme weight · 1.05 · -10 | 56–88 · theme weight · 1.3 · -10 | cover title, section title, feature-name |
| statement | 40–56 · theme weight · 1.15 · -10 | 40–56 · theme weight · 1.35 · -10 | a one-claim sentence (statement, statement-center, quote) |
| title | 32–40 · theme weight · 1.15 · -10 | 32–40 · theme weight · 1.3 · -10 | content slide title (action or label title) |
| lead | 24–28 · 700 · 1.25 · 0 | 24–28 · 700 · 1.4 · 0 | verdict / head message, subtitle, the line under a statement or a hero number (type.support.min), product label |
| body | 18–20 · 400 · 1.45 · 0 | 18–20 · 400 · 1.6 · 0 | running text, list items, table body |
| label | 14–16 · 600 · 1.2 · 0 | 14–16 · 600 · 1.4 · 0 | kickers over headings, a cover's label, a closing URL, chips (shown and talk decks: read text, at type.kicker.min); table header and furniture in read decks |
| caption | 14–14 · 400 · 1.35 · 0 | 14–14 · 400 · 1.45 · 0 | source, notes, image captions |
| data | 16–18 · 400 · 1.2 · 0 | 16–18 · 400 · 1.3 · 0 | chart value labels and axis text |

## Recipes

### plain

the default: any talk, class presentation or report shown on a screen and sent as a file. Scale talk; themes plain; mix statement 0.15 / evidence 0.8 / breather 0.05.

- `open` 1–1: `plain-cover`
- `body` 2–40: `plain-list`, `plain-numbers`, `plain-bars`, `plain-table`, `plain-statement`, `plain-image`, `plain-code`, `plain-diagram`, `plain-free` — one composition repeated: the title on the left third, the content on the right two thirds
- `close` 0–1: `plain-statement`
- `sources` 0–1: `plain-sources` — the sources in full; each slide's own go in its notes
- Length: aim 1 slide a minute of talk (0.7 for an audience that needs a slower pace, 2 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 56px holds about 26 Hangul characters, spaces included (41 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition none; builds none.
- Furniture: page numbers no, section label no, deck mark no, source notes.
- Backgrounds: 1 (the page background only).

### keynote

conference talks and tech keynotes: an idea or a body of work presented on stage. Scale show; themes night, noir, daylight, graphite; mix statement 0.45 / evidence 0.3 / breather 0.25.

- `open` 1–1: `cover`, `cover-image` — show variant: centred title, no meta row; with a photo, cover-image or a full-bleed photo under a scrim
- `premise` 1–3: `statement-center`, `statement`, `hero-stat` — the problem or the change in one claim or one number
- `section-open` (repeats per section) 1–1: `feature-name`, `section-panel`, `agenda-progress`, `section`
- `section-body` 3–10: `statement-center`, `hero-stat`, `screenshot`, `screen-zoom`, `focus-list`, `bar-compare`, `chart-focus`, `split-image`, `image-full`, `quote`, `process` — alternate claim → evidence → breather; step runs count once
- `section-close` 0–1: `statement-center`, `hero-stat`
- `recap` 0–1: `recap-grid`, `bento`
- `close` 1–1: `closing-line` — the one line to remember + where to go next
- Length: aim 2.5 slides a minute of talk (2 for an audience that needs a slower pace, 4 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 52px holds about 28 Hangul characters, spaces included (39 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition none, into sections fade; builds speaking-order (entering focal element fades ~400ms; supporting line 150–250ms later; lists and diagrams by focus (dim) steps).
- Furniture: page numbers no, section label no, deck mark yes, source when-data.
- Backgrounds: 2 (dark and light by section, or the section openers on the inverted panel (section-panel: the text colour full-bleed, its words in the background colour); surface sits too close to bg to mark a section on a light theme).

### launch

product or feature launches: what it is, what it does, how good it is, when you can have it. Scale show; themes daylight, night, noir, tomato; mix statement 0.4 / evidence 0.35 / breather 0.25.

- `open` 1–1: `cover`, `image-full`
- `why` 1–2: `statement-center`, `hero-stat`
- `reveal` 1–2: `product-stage`, `feature-name`, `screenshot` — the product alone, name and one line
- `feature-open` (repeats per section) 1–1: `feature-name`
- `feature-body` 2–6: `screen-zoom`, `screenshot`, `spec-callout`, `hero-stat`, `bar-compare`, `before-after`, `split-image`
- `availability` 1–2: `availability`, `pricing`
- `recap` 0–1: `recap-grid`, `bento`
- `close` 1–1: `closing-line`
- Length: aim 2.5 slides a minute of talk (2 for an audience that needs a slower pace, 4 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 52px holds about 28 Hangul characters, spaces included (36 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition none, into sections fade; builds speaking-order (product reveal may take a 600–800ms morph from a cropped detail to the whole).
- Furniture: page numbers no, section label no, deck mark yes, source when-data.
- Backgrounds: 2 (light for software, dark for hardware/premium sections).

### pitch

investor and sales decks presented live (and sent afterwards). Scale talk; themes cobalt, forest, marigold, tomato; mix statement 0.3 / evidence 0.5 / breather 0.2.

- `open` 1–1: `cover`, `cover-image`
- `section-open` (repeats per section) 0–1: `section-panel` — past about 12 slides, before each group of beats (problem–solution, traction–market, model–team–plan); the accent panel, not section, whose next lines are small on the page's own ground
- `problem` 1–2: `statement`, `statement-center`, `hero-stat`
- `solution` 1–2: `split-image`, `screenshot`, `product-stage`
- `why-now` 0–1: `statement`, `chart-focus`, `timeline-years`
- `traction` 1–3: `hero-stat`, `metric-grid`, `chart-focus`, `kpi-verdict`
- `market` 1–1: `metric-grid-2`, `chart-focus`, `hero-stat`
- `competition` 1–1: `matrix-2x2`, `feature-matrix`
- `model` 1–1: `pricing`, `spec-list`, `process`
- `team` 1–1: `team`, `team-list`, `metric-grid` — photos, names without photos, or facts only: the metric-grid with its variant lead when the deck has one already
- `plan` 0–1: `timeline-years`, `metric-grid`
- `close` 1–1: `closing` — the ask (amount, use) and the next step with dates
- Length: aim 1 slide a minute of talk (0.7 for an audience that needs a slower pace, 2 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 56px holds about 26 Hangul characters, spaces included (34 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition fade 300 ms, into sections fade; builds sparing (no element animation in the version that is sent).
- Furniture: page numbers yes, section label yes, deck mark no, source required.
- Backgrounds: 3 (bg, accent panel for sections, surface for the ask).

### editorial

talks, humanities, annual reports, culture. Scale talk; themes paper, ink, moss, stone; mix statement 0.3 / evidence 0.3 / breather 0.4.

- `open` 1–1: `cover-image`, `cover`
- `section-open` (repeats per section) 1–1: `section`, `feature-name`
- `section-body` 3–8: `split-image`, `quote-portrait`, `quote-on-image`, `label-list`, `image-full`, `statement`, `image-grid`, `chart-focus` — alternate a text slide and an image slide
- `close` 1–1: `closing-line`, `closing`
- Length: aim 1 slide a minute of talk (0.7 for an audience that needs a slower pace, 1.5 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 56px holds about 23 Hangul characters, spaces included (36 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition fade 400 ms, into sections fade; builds sparing.
- Furniture: page numbers no, section label yes, deck mark no, source when-data.
- Backgrounds: 2 (bg and surface; photos do the rest).

### lesson

teaching and workshops. Scale talk; themes moss, marigold, cobalt, daylight; mix statement 0.25 / evidence 0.5 / breather 0.25.

- `open` 1–1: `cover`
- `goals` 1–1: `label-list`, `agenda-progress`
- `section-open` (repeats per section) 1–1: `section`, `agenda-progress`
- `section-body` 3–7: `process`, `label-list`, `image-grid`, `comparison`, `before-after`, `focus-list`, `screenshot`, `chart-focus`, `statement`
- `recap` 1–1: `label-list`, `recap-grid` — every 5–7 slides
- `close` 1–1: `closing` — assignment and next session
- Length: aim 0.7 slides a minute of talk (0.5 for an audience that needs a slower pace, 1 at most), a step run once; `outline` says the count for your `minutes` once they are set.
- Titles: one line at 56px holds about 23 Hangul characters, spaces included (34 Latin); a longer one takes two lines (break it yourself) or steps down, to 44px at least.
- Motion: transition fade 300 ms, into sections fade; builds speaking-order.
- Furniture: page numbers yes, section label yes, deck mark no, source when-data.
- Backgrounds: 2 (bg and one section state).

### report

Korean business reports, public sector, management meetings (보고서형). Scale read; themes report, ledger, forest, harbor; mix statement 0.1 / evidence 0.8 / breather 0.1.

- `open` 1–1: `cover` — organisation and date in the meta row
- `summary` 1–1: `report-page`, `metric-grid` — the conclusion first (두괄식)
- `agenda` 0–1: `agenda`, `agenda-progress`
- `section-open` (repeats per section) 1–1: `section-panel`, `agenda-progress`
- `section-body` 3–6: `report-page`, `table-clean`, `chart-focus`, `kpi-verdict`, `exhibit`, `metric-grid`, `spec-list`, `comparison`
- `close` 1–1: `closing` — decisions requested: owner, item, date
- Titles: one line at 40px holds about 36 Hangul characters, spaces included (51 Latin); a longer one takes two lines (break it yourself) or steps down, to 32px at least.
- Motion: transition none; builds none.
- Furniture: page numbers yes, section label yes, deck mark no, source required.
- Backgrounds: 2 (bg for pages, inverted panel for sections).

### ir

earnings releases, investor updates, investor days (read decks with figures). Scale read; themes ledger, report, harbor; mix statement 0.1 / evidence 0.85 / breather 0.05.

- `open` 1–1: `cover` — period, company, date
- `disclaimer` 0–1: `report-page` — forward-looking statements, small type allowed
- `highlights` 1–2: `metric-grid`, `metric-grid-4`, `kpi-verdict`
- `section-open` (repeats per section) 0–1: `agenda-progress`, `section-panel`
- `section-body` 2–8: `kpi-verdict`, `exhibit`, `table-clean`, `chart-focus`, `report-page` — one segment or metric per slide; current period in accent1, prior in accent2
- `outlook` 0–1: `report-page`, `spec-list`, `timeline-years`
- `close` 1–1: `closing` — IR contact; 감사합니다 allowed (closing.thanksOnly)
- Titles: one line at 40px holds about 36 Hangul characters, spaces included (51 Latin); a longer one takes two lines (break it yourself) or steps down, to 32px at least.
- Motion: transition none; builds none.
- Furniture: page numbers yes, section label yes, deck mark no, source required.
- Backgrounds: 1 (one background; segments differ by tab colour, not page colour).

### review

internal reviews: weekly / monthly business reviews, project status, post-mortems. Scale read; themes ledger, report, forest, graphite; mix statement 0.15 / evidence 0.75 / breather 0.1.

- `open` 1–1: `cover`
- `verdict` 1–1: `statement`, `metric-grid`, `kpi-verdict` — on track / off track and why, first
- `body` 2–10: `kpi-verdict`, `chart-focus`, `table-clean`, `comparison`, `before-after`, `timeline-years`, `focus-list`, `report-page`
- `risks` 0–1: `label-list`, `table-clean`
- `close` 1–1: `closing` — decisions and owners
- Titles: one line at 40px holds about 36 Hangul characters, spaces included (51 Latin); a longer one takes two lines (break it yourself) or steps down, to 32px at least.
- Motion: transition none; builds none.
- Furniture: page numbers yes, section label yes, deck mark no, source required.
- Backgrounds: 1 (one background).

