# Layouts

Content shape → layout. Ids are the app's built-in component ids; **NEW** marks one that ships in a later phase and does not exist yet. Components take the deck's type scale: in a shown deck (keynote, launch) they set type at stage sizes and centre short text; in a read deck (report, ir, review) they set it small and dense.

How to read the limits:
- **Limits** are the most a slot holds before the fitter has to drop below the role's minimum size. "KO" counts Hangul syllables plus spaces; "EN" counts characters. Lines are at the slot's largest size.
- Where a component knows its limits, `outline` with `components: true` lists them too, and the two agree.
- A slot you do not fill keeps its English sample text; fill it or delete that child (lint `placeholder-text`).
- Sizes and budgets live in [`rules.json`](numbers.md) and [`type-scale.json`](numbers.md).

## Open, turn, close

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Deck opener, shown deck | `cover`: in shown decks the title is centred, no hairline, no meta row | `title` 24 / 40, 2 · `subtitle` 34 / 60, 1 · `label` 24 / 40 | Report-style meta rule and presenter line on a keynote cover |
| Deck opener, read deck | `cover` | `label`, `title` 24 / 40, 2 · `subtitle` · `meta-left` · `meta-right` 30 / 48 | Leaving the date or organisation out |
| Opener with a visual | `cover-image` | `title` 22 / 36, 3 · `image` | A decorative stock picture in `image` |
| Section opener, shown deck | `feature-name` | `kicker` 12 / 24 · `name` 14 / 28, 1 (2 max) · `gradient` (a theme gradient's name, e.g. hero: paints the name) | Writing a sentence instead of a name |
| Section opener, read or pitch deck | `section` / `section-panel` | `number` · `title` 16 / 32, 2 · `subtitle` 40 / 70 | A section every 2 slides |
| Return to the agenda | `agenda-progress` (centred in shown decks, left in the others) | `item-1..7` 18 / 36 each, 1 · `current` (the item now) | More than 7 items; all items the same colour |
| The end, shown deck | `closing-line` | `line` 28 / 56, 2 · `availability` 20 / 40 · `url` | "감사합니다", "Q&A" or "Thank you" alone |
| The end, read deck | `closing` | `message` 40 / 80, 2 · `step-1..3` (who / what / when) · `contact` | Steps without an owner or a date |

## One claim, one number, one name

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| A claim of up to `align.centerMaxWords` | `statement-center` | `claim` 24 / 40, 2 · `support` 40 / 80, 1 | Three lines centred; a long support paragraph |
| A longer claim, or one in a read deck | `statement` | `label` · `claim` 36 / 60, 3 · `support` 50 / 90, 2 | Using it for a list |
| A lead-in with its payoff | `statement-center` with `claim` as two paragraphs; give the payoff's run `color: "accent1"` yourself (the component does not) | same | Accent on both lines |
| One number that matters | `hero-stat` (absorbs `big-number`) | `number` 8 / 8 chars incl. unit · `caption` 28 / 48, 1 · `footnote` 60 / 100 | Two numbers on one hero slide; no footnote for a claim |
| A number as the result of the diagram before it | `hero-stat` inserted with `"over":"previous"`: the previous slide's elements are copied underneath, dimmed (`emphasis.dimOpacity`) | same | Dimming to 50% so the diagram competes |
| Two to four numbers | `metric-grid-2`, `metric-grid`, `metric-grid-4` | `metric-n` 6 / 7 · `label-n` 20 / 36, 2 · `source` | Four numbers on a keynote slide (use a hero-stat per number) |
| A quotation | `quote` | `quote-text` 60 / 110, 3 · `attribution` | Invented quote, or one without a name |
| A quotation with a person's photo | `quote-portrait` | `photo` · `quote-text` 50 / 90 · `attribution` | Colour photo in a black-and-white deck |
| A quotation over a place or scene | `quote-on-image` | `image` · `quote-text` 40 / 80, 3 · `attribution` 20 / 40 · the scrim is part of it | Text on a busy photo without a scrim |
| A point not to miss | `callout` | `heading` 20 / 40 · `body` 50 / 90 | Used as decoration on every slide |

## Product, screen, image

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| A product (cut-out PNG) presented alone | `product-stage` | `image` (a cut-out PNG) · `kicker` 12 / 24 · `label` 16 / 32, 2 · the theme's bloom behind it when the theme has one | Drawing a device frame; adding a shadow and a glow together |
| A detail of a product with spec callouts | `spec-callout` | `image` (bleeds off the right edge) · `spec-1..3-label` 10 / 16 (the small spec) · `spec-1..3` 14 / 28, 2 (the name) | More than 3 callouts; leader lines crossing |
| When and how it is available | `availability` | `kicker` 10 / 20 · `when` 12 / 20, 1 · `image` (lineup) | A price and three dates on one slide |
| A real screen of the product | `screenshot` | `title` · `caption` 40 / 80 · `image` | Screenshot shrunk to fit with unreadable UI |
| One part of a screen | `screen-zoom` | `image` (full) · `zoom` (same asset; crop it to the part) · `label` 16 / 32 · `focus` rectangle (move it onto the part) · optional `title` | Zoom without the context screen; two zooms |
| A person, place or product photo with a little text | `split-image` | `title` 30 / 50, 3 · `body` 80 / 140 · `image` | Text half longer than the image half deserves |
| Atmosphere, a place | `image-full` | `image` · `caption` 40 / 80 · `label` | Caption over the photo without the band or scrim |
| Two or three cases | `image-grid` | `image-1..3` · `caption-1..3` 24 / 48, 2 | Mixed photo treatments |
| The team | `team` | `photo-1..4` · `name-n` 8 / 24 · `role-n` 20 / 40, 2 | Initial tiles in place of photos in a finished deck |
| The team without photos | `team-list` | `name-n` (name and role) · `credential-n` (track record, a line or two) | Initials or icons in place of the photos you do not have |

## Several items

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Everything we announced (recap) | `recap-grid` | `item-1..18` 14 / 28 each, 1 (3 columns) · optional `title` | Adding descriptions; using it mid-deck |
| Four to six features, each with a visual or number | `bento` (put an image or a number in the tiles yourself; a rework with a slot in every tile is still to come) | `hero-title` 14 / 28 · `hero-body` 40 / 80 · `tile-n-title` 12 / 24 · `tile-n-body` 30 / 60 · `tile-n-image` | Text-only tiles (reads as a dashboard of cards) |
| A list where one item is being discussed | `focus-list` | `item-1..11` 24 / 48 each, 1 · `focus` (the lit item's number) · optional `figure` (a number, left) | All items at full strength; a focus-list with three items (use `label-list`) |
| Three or four principles or points | `label-list` | `heading` 20 / 40 · `item-n` 16 / 32 · `item-n-body` 50 / 90 | Five or more items |
| An order of steps | `process` | `step-n` 12 / 24 · `step-n-body` 40 / 70 · `num-n` | Six steps (split, or use a step run) |
| Years or quarters | `timeline-years`: quarter labels ("26 Q3") fit; optional `now` marker between two items | `year-n` 8 / 8 · `event-n` 30 / 50, 2 · `now` (its label) · `now-at` (the item it follows) | Equal weight on every year with no "now" |
| A diagram explained step by step | the `stepRun` op on its slide: a copy per step, the part in `focus` lit and the rest dimmed (`dim` 0 for an add build) | — | More than `deck.stepRun.max` copies; changing the layout between steps |

## Comparison and data

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Two options | `comparison` | `title-n` 16 / 32 · `item-n` 30 / 60 | Five rows per side |
| Before and after | `before-after` | `before-label` · `before` 40 / 80 · `after-label` · `after` 40 / 80 | The "after" not visibly stronger |
| Us against alternatives, by feature | `feature-matrix` | `head-feature` · rows 20 / 40 | Invented competitor names; check marks in colour everywhere |
| Generations or options on one measure (shown deck) | `bar-compare` | `title` 20 / 40 · `name-1..4` 16 / 32 · `sub-1..4` 12 / 20 · `value-1..4` 10 / 16 · `bar-1..4` (the bar's relative length, a number) · `focus` (the lit row) | Axis numbers; more than 4 rows |
| A chart and its conclusion | `chart-focus`: in shown decks the takeaway is the title, the chart full width with no axis and its value on the highlight only (optional `unit`) | `takeaway` 40 / 70 · `note` 60 / 110 · `source` · chart | A takeaway that restates the chart title |
| An exhibit in a read deck (consulting style) | `exhibit` | `exhibit-label` 10 / 16 · `title` (action title, `words.actionTitle`) · `chart-title` (the metric) 30 / 60 · `unit` · chart (replace its data, or delete it and add a table) · `notes` · `source` | Label title; missing unit |
| A KPI with its verdict (IR style) | `kpi-verdict` | `metric-label` 16 / 32 · `verdict` 30 / 50, 2 · `unit` · chart (replace its data) · `note` · `source` | Verdict that does not match the chart |
| Prices or plans | `pricing` | `tier-1..3` name 10 / 20 · price 8 / 10 · `includes-n` 20 / 40 (≤ 4 each) · `recommended` index | Accent-filled recommended tier (use a rule frame) |
| Figures to compare | `table-clean` (figure columns right-aligned; table `columnAlign` sets each column) | `table` (tab-separated, ≤ `table.rows.max` rows) · `source` | Vertical rules; centred numbers |
| Positioning | `matrix-2x2` | axes, `q1..q4`, `item-n` | Our dot is the only labelled one |
| Key–value facts | `spec-list` | `key-n` 10 / 24 · `value-n` 30 / 60 | Sentences as values |
| A Korean report page | `report-page` | `section-label` · `title` · `headline` 60 / 110, 2 · `body` or `table` · `source` · page number | Headline missing; body over the read budget |

## Furniture

| Content shape | Layout | Slots | Common misuse |
|---|---|---|---|
| Section, deck name, page number on read-deck pages | `page-furniture` | `section-label`, `deck-name`, page-number field | On keynote / launch slides (`recipes.json#<id>.furniture.pageNumber`) |
| One small deck mark on shown-deck slides | `deck-mark` | `mark` 12 / 24 (top-left or top-right, fixed) | Changing corners between slides |
