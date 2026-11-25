# Report

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `report`. Type scale: `read`.

## Use when
- Korean business reports (보고서형), management meetings, public-sector briefings.
- Decks that are read, printed or sent, often without a presenter.

## Sequence
1. `open`
2. `summary`: the conclusion first (두괄식).
3. Optional `agenda`.
4. Per section: `section-open` → 3–6 evidence pages.
5. `close`: the decisions requested.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.report`.
- **Mix** → the mix in `numbers.md` (Recipes → report; outline reports the deck's). Evidence dominates.
- **Repeats.** Repeating `report-page` is expected (`deck.compositionRun.max` does not apply).
- **How many pages.** Nobody presents this deck, so do not size it by minutes: size it by findings — one page per finding (a figure with its verdict), plus the cover, the summary, a section opener per section and the close. Typically a monthly report 6–10 pages, a quarterly results review for a management meeting 10–16, a half-year or annual review 16–24. Tell the user the count with the outline.

## Words
- **Budget** → `words.max.report`, target `words.target.report`.
- **Every evidence page has a head message.** That is a verdict line, or an action title (`verdict.required`).
- **Bullets say what the figures do not.** Why a figure moved, what follows from it, what to watch; a bullet that repeats the chart's or the row's numbers in words is cut (lint cannot tell: read them against the figures), and a page left with no bullets gives its block the whole body area.
- **Bullets.** 개조식: end in ~함, ~임 or a noun. One level only, as `list: "bullet"` paragraphs (`report-page` sets several `body` lines as bullets for you).
- **A page carries enough to fill it.** A read page holds a figure block and the two or three lines that explain it, or two related blocks (a table and the chart of its key row, a metric row and its reasons); a lone pair of numbers or three bullets is half a page. Put a body layout in the report page's body area (x 80, y 244, w 1120, h 388: to y 632) — `report-page` without `body` fills it for you, `insertComponent` with `h` anywhere else — and merge two thin neighbouring pages into one (lint `vertical-balance` stops read pages short of 77% of the height). **Figures and their reasons on one page (the summary, a finding with its figures).** Give the `report-page` its bullets (`body`) and insert a `metric-grid` (or add a chart) with no `y` or `h`: the two share the body area by themselves, the figures on top and the bullets under them with their spacing opened to fill the rest; either order works (a grid first, then `insertComponent report-page` with `replace` and `text.body`). Three figures and three bullets under the head message is the read deck's summary page. When the chart's share draws its bars thin, re-run it with `replace` and `"h"` alone: it takes that height and the bullets the rest.
- **One thing in colour on every page.** A chart lights its bar, a figures row its number; on a table or a key–value page name the row the head message is about (`focus`), on a comparison the option you recommend (`recommend`), on a process the step that comes next (`focus`).

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| summary | `report-page`, `metric-grid` | Korean reports put the conclusion first |
| section-body | `report-page`, `kpi-verdict`, `exhibit`, `table-clean`, `chart-focus` | Label + head message + evidence + unit + source |
| close | `closing` | Owner, item, date |

## Themes
- **Choice.** `report`, `ledger`, `forest`, `harbor`.

## Open and close
- **Open.** A cover with the organisation (`meta-left`) and the date (`meta-right`) in its meta row; its `label` names the kind of document or the meeting, not the organisation again (the same words in both are drawn once). No date given: the month the deck is made ("2026년 11월"), or the meeting it is for when the user named it; no presenter: the organisation or team alone. Say what you put there in the hand-over.
- **Close.** The decisions requested, each with an owner and a due date. No owner or date given: do not invent them — write what kind of decision it is (승인 요청, 합의 요청) and when it will be taken as the user said it ("다음 달 운영위원회"), and tell the user what is missing.
- **Sources of the user's own data.** When the figures are the user's own and no document was named, a plain label is right ("자료: 회사 내부 집계", "자료: 4분기 계획"); tell the user which labels you supplied.

## Motion
- **Transitions and builds.** None (the recipe's Motion line in `numbers.md`).

## Do / Don't
- **Do** put the unit on every chart (`chart.unitLine.report`) and a source on every evidence page.
- **Do** keep section label, page number and source at the same coordinates on every page.
- **Don't** set a label title with nothing under it.
- **Don't** let body text go under `type.body.min.report`.
