# Layouts

Content shape → layout. Ids are the app's built-in component ids. Components take the deck's type scale: in a shown deck (keynote, launch) they set type at stage sizes and centre short text; in a read deck (report, ir, review) small and dense; and a short row (numbers, steps, dates) steps its type up until it fills the room under the title.

How an insert works (`insertComponent` with `text`, and `images` for image slots):
- **(required)** slots must be filled: an insert without one fails and names it. Every other text slot you leave out is **not drawn** (no sample text is left behind). Fill every item in one insert: layouts with repeated items draw only the items you give.
- **Options** are slots that take a value, not words: `focus` / `current` (the lit item's number, 1 = first; `0` lights none — pick it on purpose, the default lights the first or last), `recommend` / `recommended` (the option or tier set apart), `variant` (`inset`), `gradient` (a theme gradient's name), `bar-n` (a bar's relative length), `now-at`, `spec-n-at` ("x,y", fractions of the picture).
- **`chart`** takes tab-separated rows: a header (the category label, then each series' name), then a category and its values per row (`"구분\t건수\n현재\t416\n도입 후\t192"`). **`table`** takes tab-separated rows likewise (first row the header).
- **`title`** on a body layout draws the slide's title over it in the recipe's title style (y 64, or 60 in a read deck where a report page's topic sits; the title role, up to two lines), the same place, size and face on every layout of the deck, and lays the block out under it: no hand-built title text.
- **`source`** draws a small source line on the foot line (y 664–692, flush left at x 80, the slide number's baseline: every component puts it in the same place); give every data layout one (e.g. "자료: 물류팀 현황(2026년 10월)").
- **Placing**: `x`, `y` and `w` place the body. Page furniture a component draws in the head and foot bands (`source`, `footnote`, `page-number`, `section-label`) stays in its band, and when you later move or resize the group with `update` (the result says what stayed; `"bands":"move"` on the op takes it along). A layout that fills the slide (a full-bleed photo or panel) takes no `x`, `y` or `w`.
- **`image`** on `cover`, `statement-center` and `closing-line` puts the photo full-bleed behind the words under a scrim the app sets as light as the words allow; do not hand-build a scrim or a panel.
- **`credit`** on every layout that takes a photo (`image-full`: its `label`) sets the photo's credit ("사진: NASA, 퍼블릭 도메인") at caption size on the foot line, beside the photo and never on it: right of a source line when there is one, in the head band (right) when the foot line holds a cover's presenter and date. A source that names where a figure came from stays in `source`; who took the photo goes in `credit`.
- **`anchor`** (`top`, `bottom`, `left`, `right`) keeps that side of the main photo when its box crops it (a 3:2 photo in a 16:9 box loses about a quarter of its height, half from the top and half from the bottom; the insert result says how much and from where when it is 15% or more). No crop arithmetic.
- **Replacing** (`replace`: a placed group's id or name) re-runs it in place: slots you leave out keep their words, a table or chart its data, a photo its picture and crop (and the scrim is set again for the words); `"none"` for a slot leaves it off (`"support":"none"`, `"step-2-body":"none"`), and `images: {"image":"none"}` takes the photo away. Options (`focus`, `size`…) are the call's own: a replace that sets `focus` lights that item alone.
- **Limits** (`KO / EN, lines`) are the most a slot holds before the fitter has to drop below the role's minimum size. "KO" counts Hangul syllables plus spaces; "EN" counts characters. `outline` with `components: true` lists every slot, image slot, required slot and limit too, and the two agree (`kb.test.ts` checks this page against the components).
- Sizes and budgets live in [`numbers.md`](numbers.md) (generated from the app's rules and type scale).

## Open, turn, close

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Deck opener | `cover`: in shown decks the title is centred, no hairline, no meta row | `title` (required) · `subtitle` · `label` (event or series) · `meta-left` · `meta-right` (read and talk decks) · image `image` (a photo behind it all) · `credit` · `anchor` | Report-style meta rule and presenter line on a keynote cover |
| Opener with a visual | `cover-image` | `title` (required) · `subtitle` · `label` · `meta-left` · image `image` (right half) · `credit` · `anchor` | A decorative stock picture in `image` |
| Section opener, shown deck | `feature-name` | `kicker` 12 / 24 · `name` 14 / 28, 1 · `gradient` | Writing a sentence instead of a name |
| Section opener, read or pitch deck | `section` / `section-panel` | `title` (required for section-panel) · `number` · `subtitle` (section-panel) · `next-1..3` (section: what comes next) | A section every 2 slides |
| Return to the agenda | `agenda-progress` (centred in shown decks, a ruled list in the others) | `item-1..7` 18 / 36, 1 · `current` · `title` (a small label) · `page-1..7` (talk and read decks) | More than 7 items; all items the same colour |
| The end, shown deck | `closing-line` | `line` (required) 28 / 56, 2 · `availability` 20 / 40 · `url` · image `image` · `credit` · `anchor` | "감사합니다", "Q&A" or "Thank you" alone |
| The end, read deck | `closing` | `message` (required) · `who-1..3` · `step-1..3` · `when-1..3` · `contact` | Steps without an owner or a date |

## One claim, one number, one name

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| A claim of up to `align.centerMaxWords` | `statement-center` | `claim` (required) 24 / 40, 2 · `support` 40 / 80, 1 · `accent` (which line of the claim is in the accent: 1, 2, or 0 for none) · `size` (the most px the claim takes) · `source` · image `image` · `credit` · `anchor` | Three lines centred; a long support paragraph |
| A lead-in with its payoff | `statement-center` with `claim` as two lines: the second (the payoff) is set in the accent for you; a two-line claim that is all set-up, or whose first line is the point, takes `accent` 0 or 1 | same | Accent on both lines; the accent on a set-up line |
| A claim, centred when short (up to `align.centerMaxWords`), on the left when longer | `statement` | `claim` (required) · `label` · `support` · `accent` (a line of the claim in the accent: 1, 2; default none) · `size` · `source` | Using it for a list |
| One number that matters | `hero-stat` (absorbs `big-number`) | `number` 8 / 8 · `caption` 28 / 48, 1 · `footnote` 60 / 100 (its source; `source` is accepted too) · `size` (the most px the number takes) | Two numbers on one hero slide; no footnote for a claim |
| A number as the result of the diagram before it | `hero-stat` inserted with `"over":"previous"`: the previous slide's elements are copied underneath, dimmed (`emphasis.dimOpacity`) | same | Dimming to 50% so the diagram competes |
| Two to four numbers | `metric-grid-2`, `metric-grid`, `metric-grid-4` | `metric-1..4` (`metric-1` required) · `label-1..4` (what each measures; a second line is its context, muted) · `focus` · `size` (the most px the numbers take: hold them at one size across slides) · `title` (the slide's title, laid out with the row under it) · `source` | Four numbers on a keynote slide (use a hero-stat per number) |
| A quotation | `quote` | `quote-text` (required) · `attribution` · `mark` (the quotation mark, drawn for you) · `source` · `title` (the slide's title, in the recipe's title style) | Invented quote, or one without a name |
| A quotation with a person's photo | `quote-portrait` | `quote-text` (required) · `attribution` · image `photo` · `credit` | Colour photo in a black-and-white deck |
| A quotation over a place or scene | `quote-on-image` | `quote-text` 40 / 80, 3 · `attribution` 20 / 40 · image `image` (the scrim is part of it) · `credit` · `anchor` | Text on a busy photo without a scrim |
| A point not to miss | `callout` | `heading` (required) · `body` · `title` (the slide's title, in the recipe's title style) | Used as decoration on every slide |

## Product, screen, image

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| A product (cut-out PNG) presented alone | `product-stage` | `kicker` 12 / 24 · `label` 16 / 32, 2 · image `image` (a cut-out PNG; the theme's bloom behind it when it has one) | Drawing a device frame; adding a shadow and a glow together |
| A detail of a product with spec callouts | `spec-callout` | `spec-1..3-label` 10 / 16 · `spec-1..3` 14 / 28, 2 · `spec-n-at` · image `image` | More than 3 callouts; leader lines crossing |
| When and how it is available | `availability` | `kicker` 10 / 20 · `when` 12 / 20, 1 · image `image` (lineup) | A price and three dates on one slide |
| A real screen of the product | `screenshot` | `title` (required) · `caption` · image `image` | Screenshot shrunk to fit with unreadable UI |
| One part of a screen | `screen-zoom` | `label` 16 / 32 · `title` · image `image` (full) · image `zoom` (same picture; crop it to the part) | Zoom without the context screen; two zooms |
| A person, place or product photo with a little text | `split-image` | `title` (required) · `label` · `body` · `variant` (`inset`: the photo inside the margins, so page furniture stays readable) · image `image` · `credit` · `anchor` · `size` (the most px the title takes; a shown deck sets it at stage size) | Text half longer than the image half deserves |
| Atmosphere, a place | `image-full` | `caption` (required) · `label` (the credit) · image `image` · `anchor` · `credit` (fills `label`) | Caption over the photo without the band |
| Two or three cases | `image-grid` | `caption-1..3` (`caption-1` required) · `sub-1..3` · image `image-1..3` · `credit` · `title` (the slide's title, in the recipe's title style) | Mixed photo treatments |
| The team | `team` | `name-1..4` (`name-1` required) · `role-1..4` · image `photo-1..4` · `credit` · `title` (the slide's title, in the recipe's title style) | Initial tiles in place of photos in a finished deck |
| The team without photos | `team-list` | `name-1..6` (`name-1` required) · `credential-1..6` · `title` (the slide's title, in the recipe's title style) | Initials or icons in place of the photos you do not have |

## Several items

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Everything we announced (recap) | `recap-grid` | `item-1..18` 14 / 28, 1 · `title` | Adding descriptions; using it mid-deck |
| Four to six features, each with a short line | `bento` | `hero-title` (required) · `hero-body` · `tile-1..4-title` · `tile-1..4-body` · `title` (the slide's title, in the recipe's title style) | Text-only tiles on every summary (reads as a dashboard of cards) |
| A list where one item is being discussed | `focus-list` | `item-1..11` 24 / 48, 1 · `focus` · `figure` (a number, left) · `title` (the slide's title; the list takes the room under it) · `source` | All items at full strength; a focus-list with three items (use `label-list`) |
| Three or four principles or points | `label-list` | `heading` (required) · `item-1..4` · `item-n-body` · `title` (the slide's title, in the recipe's title style) | Five or more items |
| An order of steps | `process` | `step-1..4` (`step-1` required) · `step-n-body` · `num-n` (the numerals, drawn for you) · `focus` · `title` (the slide's title, laid out with the row under it) · `source` | Six steps (split, or use a step run) |
| Years or quarters | `timeline-years` | `year-1..5` (`year-1` required; `date-n` is accepted too) · `event-1..5` · `current` · `now` (a marker's label) with `now-at` (the item it follows) · `title` (the slide's title, laid out with the row under it) · `source` | Equal weight on every year with no current span or "now" |
| A diagram explained step by step | the `stepRun` op on its slide: a copy per step, the part in `focus` lit and the rest dimmed (`dim` 0 for an add build) | — | More than `deck.stepRun.max` copies; changing the layout between steps |

## Comparison and data

| Content shape | Layout | Slots (limit KO / EN, lines) | Common misuse |
|---|---|---|---|
| Two options | `comparison` | `left-1..3`, `right-1..3` (`left-1`, `right-1` required; `left-body` / `right-body` spread over the rows) · `left-title` · `right-title` · `recommend` (1 or 2: that option on a panel) · `title` (the slide's title, in the recipe's title style) | Five rows per side |
| Before and after | `before-after` | `before`, `after` (both required: a figure with its unit, or a short sentence; a second line goes to the note) · `before-note` · `after-note` · `before-label` · `after-label` · `source` · `title` (the slide's title, in the recipe's title style) | The "after" not visibly stronger |
| Us against alternatives, by feature | `feature-matrix` | `feature-1..4` (`feature-1` required) · `head-feature` · `head-1..3` · `mark-n-n` ("●" / "–") · `title` (the slide's title, in the recipe's title style) | Invented competitor names; check marks in colour everywhere |
| Generations or options on one measure (shown deck) | `bar-compare` | `title` 20 / 40 · `name-1..4` 16 / 32 · `sub-1..4` 12 / 20 · `value-1..4` 10 / 16 · `bar-n` · `focus` · `source` | Axis numbers; more than 4 rows |
| A chart and its conclusion | `chart-focus`: in shown decks the takeaway is the title and the chart runs full width with no axis | `takeaway` (required) · `chart` (required) · `focus` · `note` · `unit` (shown decks) · `source` · `title` (the slide's title, in the recipe's title style) | A takeaway that restates the chart title |
| Two breakdowns of one measure side by side (channel and category mix) | `chart-pair`: horizontal bars, one value scale and plots that start and end alike, so equal values draw at equal lengths | `chart-1` (required) · `chart-2` (required) · `chart-1-title` · `chart-2-title` · `focus-1` · `focus-2` (the second chart stays grey unless given: one accent) · `unit` · `source` · `title` (the slide's title, in the recipe's title style) | Two charts added by hand with the same max: each plot starts after its own labels, so the bars still differ (lint chart-scale) |
| An exhibit in a read deck (consulting style) | `exhibit` | `exhibit-label` 10 / 16 · `chart-title` 30 / 60 · `title` (required: the action title, `words.actionTitle`) · `chart` (required) · `focus` · `unit` · `notes` · `source` · `page-number` (drawn for you) | Label title; missing unit |
| A KPI with its verdict (IR style) | `kpi-verdict` | `metric-label` 16 / 32 · `verdict` (required) 30 / 50, 2 · `chart` (required) · `focus` · `unit` · `note` · `source` · `section-label` · `deck-name` (optional) · `page-number` (drawn for you); the chart runs from under the unit line to y 640 beside a 320px note | Verdict that does not match the chart; `page-furniture` on top of it (its section label and number are drawn twice) |
| Prices or plans | `pricing` | `tier-1..3` 10 / 20 · `includes-n` 20 / 40 · `price-n` (`tier-1`, `price-1` required; at most 8 characters) · `recommended` (the tier framed) · `source` · `title` (the slide's title, in the recipe's title style) | Accent-filled recommended tier (the frame is a rule) |
| Figures to compare | `table-clean` (figure columns right-aligned; table `columnAlign` sets each column) | `table` (required: tab-separated, ≤ `table.rows.max` rows) · `table-emphasis` (the column framed, 1 = first: the current period) · `table-columns` (relative widths, "2,3,3,4") · `table-align` ("left,right,right") · `source` · `title` (the slide's title, in the recipe's title style) | Vertical rules; centred numbers |
| Positioning | `matrix-2x2` | `x-label` · `y-label` · `q1..4` · `us-label` · `item-1..3-label` · `title` (the slide's title, in the recipe's title style) | Our dot is the only labelled one |
| Key–value facts | `spec-list` | `key-1..4` · `value-1..4` (`key-1`, `value-1` required) · `source` · `title` (the slide's title, in the recipe's title style) | Sentences as values |
| A Korean report page | `report-page` | `title` (required) · `headline` · `body` (several lines: 개조식 bullets; one: prose) or `table` (tab-separated) with `table-emphasis` · `table-columns` · `table-align` as table-clean · `section-label` · `deck-name` (optional) · `source` · `page-number` (drawn for you). Body area: x 80, y 244 (36px under a two-line head), w 1120, to y 632 (h 388). With `body` filled, a metric grid (or another row layout, or a chart) inserted with no y or h shares the area: figures on top, bullets under them (the summary pattern; either order) | Headline missing; body over the read budget; `page-furniture` on top of it |
| Contents of a talk or read deck | `agenda` | `item-1..5` (`item-1` required) · `number-n` (drawn for you) · `focus` · `title` (the slide's title, in the recipe's title style) | An agenda in a short shown deck |

## Furniture

| Content shape | Layout | Slots | Common misuse |
|---|---|---|---|
| Section, deck name, page number on read-deck pages | `page-furniture` | `section-label` · `deck-name` · `page-number` (always the live slide number, whatever you pass or if you leave it out; "none" leaves it off) | On keynote / launch slides (the recipe's Furniture line in `numbers.md`: page numbers) |
| One small deck mark on shown-deck slides | `deck-mark` | `mark` 12 / 24 (top-left or top-right, fixed) | Changing corners between slides |
| The deck's sections across the top | `agenda-tracker` | `item-1..5` (the current one in the text colour) | In a keynote or launch deck |

## Using them well (round one)

- **Fill a read page.** A row layout (`spec-list`, `comparison`, `metric-grid*`, `table-clean`, `closing`, `process`, `timeline-years`) takes `h` in `insertComponent`: its rows open up to fill that height from `y` (row pitch and air grow up to the text size above and below each row; a single row of numbers or steps steps its type up inside the deck's scale and sits centred in the box; when its type is already as large as its widest item allows, the result says how much of the box it fills). Inserted on a `report-page` whose `body` and `table` were left out, it fills the body area (y 244–632) by itself. A single row given the body area sits low enough in it to reach the balance line (lint `vertical-balance`). A block that still ends high is too little for a page: add the two or three lines that explain it as the page's bullets (they then share the body area with it), or merge the page with its neighbour.
- **Pick the lit item yourself.** `focus` / `current` / `recommended` default to an item (the first, or a chart's last category; with several series its last series, the current period — `focus` may name a series); say which one the slide is about, or `0` for none.
- **Give data layouts a source**: metric grids, charts, tables, processes and timelines take `source`; a pitch or read deck needs one on every figure (lint `missing-source`).
- **A photo behind words goes in the `image` slot** of `cover`, `statement-center` or `closing-line` (or use `quote-on-image`, `split-image`, `image-full`): the scrim is set from the photo and the words, as light as contrast allows (the words switch to light on a dark photo, dark on a bright one, when that needs far less scrim). Pick a photo with a calm, even area (sky, water, a plain wall, soft focus) where the words go: letters crossing lit windows, city lights, branches or a flock of birds stay hard to read under any scrim. When the photo is wider or taller than the slide, the insert slides its crop to put the calmest part under the words; when the words still sit on a busy part, the result says so and names the photo's calmer side, and lint `text-on-image` says it too (`photo.busy.edge`, `photo.busy.share`): edges as large as a letter's strokes count (branches, window frames, birds), points of light do not (a star field is calm), and a source or credit on the foot line is held to contrast only; crop to that side (`anchor`, or `update` the image's `crop`) when the box has slack that way, else move the words or use `split-image`.
- **Change words, keep the style**: `update` with `props.text` (a number slot keeps its half-size unit); do not delete and re-insert to fix a word.
- **Add a slot, or re-fit after a big text change**: `insertComponent` with `"replace":"<the group's id or name>"` and only the slots that change (`{"op":"insertComponent","slide":3,"component":"hero-stat","replace":"hero-stat","text":{"footnote":"자료: …"}}`). It re-runs the component in its place in one undo step: the slots you leave out keep their words, the group keeps its id, name and z-order, a fixed-place layout keeps where you put it. A slot left out at insert does not exist (`update` cannot add it); this is how to add it.
- **Render after images.** `render` fails with `render_incomplete` rather than return a picture with a photo or the background missing: nothing went wrong in the deck; render that slide again (if it keeps failing, save, and ask the user to restart Colabo).
