# Review

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `review`. Type scale: `read`.

## Use when
- Internal weekly or monthly business reviews, project status reports, post-mortems.
- Short, dense, read before or during a meeting.

## Sequence
1. `open`
2. `verdict`: on track or off track, and why, first.
3. `body`: the evidence, one metric or workstream per slide.
4. Optional `risks`.
5. `close`: decisions and owners.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.review`.
- **Mix** → the mix in `numbers.md` (Recipes → review; outline reports the deck's).
- **How many pages.** Nobody presents this deck, so do not size it by minutes: size it by findings — one page per finding (a figure with its verdict), plus the cover, the verdict and the close. Typically a weekly status 4–6 pages, a monthly business review 6–10, a post-mortem 8–12. Tell the user the count with the outline.

## Words
- **Budget** → `words.max.review`, target `words.target.review`.
- **Head messages.** Every chart or table slide has a verdict (`verdict.required.review`).
- **A page carries enough to fill it.** A read page holds a figure block and the two or three lines that explain it, or two related blocks (a table and the chart of its key row, a metric row and its reasons); a lone pair of numbers or three bullets is half a page. Put a body layout in the report page's body area (x 80, y 244, w 1120, h 388: to y 632) — `report-page` without `body` fills it for you, `insertComponent` with `h` anywhere else — and merge two thin neighbouring pages into one (lint `vertical-balance` stops read pages short of 77% of the height). **Figures and their reasons on one page (the summary, a finding with its figures).** Give the `report-page` its bullets (`body`) and insert a `metric-grid` (or add a chart) with no `y` or `h`: the two share the body area by themselves, the figures on top and the bullets under them with their spacing opened to fill the rest; either order works (a grid first, then `insertComponent report-page` with `replace` and `text.body`). Three figures and three bullets under the head message is the read deck's summary page.
- **One thing in colour on every page.** A chart lights its bar, a figures row its number; on a table or a key–value page name the row the head message is about (`focus`), on a comparison the option you recommend (`recommend`), on a process the step that comes next (`focus`).
- **Sources of the user's own data.** When the figures are the user's own and no document was named, a plain label is right ("자료: 회사 내부 집계", "자료: 4분기 계획"); tell the user which labels you supplied.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| verdict | `statement`, `metric-grid`, `kpi-verdict` | The reader needs the answer before the detail |
| body | `kpi-verdict`, `chart-focus`, `table-clean`, `before-after`, `timeline-years`, `focus-list` | Plan vs actual with the gap highlighted |
| risks | `label-list`, `table-clean` | Risk, owner, next step |

## Themes
- **Choice.** `ledger`, `report`, `forest`, `graphite`.

## Open and close
- **Open.** The cover names the period and the team.
- **Close.** Close on decisions needed, each with an owner and a date. No owner or date given: write what kind of decision it is (승인 요청, 합의 요청) and when, as the user said it; tell the user what is missing.

## Motion
- **Transitions and builds.** None.

## Do / Don't
- **Do** show plan vs actual as a highlighted series, with the gap in the verdict.
- **Do** keep page numbers and the same furniture on every page.
- **Don't** use statement slides as filler. A review is read for its facts.
