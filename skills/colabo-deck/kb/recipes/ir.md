# IR

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `ir`. Type scale: `read`.

## Use when
- Earnings releases, investor updates, investor days.
- Figures with a verdict, read on screen or as a PDF by analysts.

## Sequence
1. `open`
2. Optional `disclaimer`.
3. `highlights`: KPIs with verdicts.
4. Per segment or metric: optional `section-open` → `section-body`.
5. Optional `outlook`.
6. `close`: IR contact.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.ir`.
- **Mix** → the mix in `numbers.md` (Recipes → ir; outline reports the deck's).
- **How many pages.** Nobody presents this deck, so do not size it by minutes: size it by findings — one page per finding (a figure with its verdict), plus the cover, the highlights, a section opener per segment when there are several and the close. Typically a quarterly earnings deck 12–20 pages, a short investor update 6–10. Tell the user the count with the outline.

## Words
- **Budget** → `words.max.ir`, target `words.target.ir`.
- **Titles.** Label titles are fine (`words.labelTitle`) when the verdict line under them states the result: "Up 18% YoY", "3Q YoY 35.9%↑".
- **A page carries enough to fill it.** A read page holds a figure block and the two or three lines that explain it, or two related blocks (a table and the chart of its key row, a metric row and its reasons); a lone pair of numbers or three bullets is half a page. Put a body layout in the report page's body area (x 80, y 244, w 1120, h 388: to y 632) — `report-page` without `body` fills it for you, `insertComponent` with `h` anywhere else — and merge two thin neighbouring pages into one (lint `vertical-balance` stops read pages short of 77% of the height). **Figures and their reasons on one page (the summary, a finding with its figures).** Give the `report-page` its bullets (`body`) and insert a `metric-grid` (or add a chart) with no `y` or `h`: the two share the body area by themselves, the figures on top and the bullets under them with their spacing opened to fill the rest; either order works (a grid first, then `insertComponent report-page` with `replace` and `text.body`). Three figures and three bullets under the head message is the read deck's summary page.
- **One thing in colour on every page.** A chart lights its bar, a figures row its number; on a table or a key–value page name the row the head message is about (`focus`), on a comparison the option you recommend (`recommend`), on a process the step that comes next (`focus`).
- **Sources of the user's own data.** When the figures are the user's own and no document was named, a plain label is right ("자료: 회사 내부 집계", "자료: 4분기 계획"); tell the user which labels you supplied.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| highlights | `metric-grid`, `metric-grid-4`, `kpi-verdict` | The quarter at a glance |
| section-body | `kpi-verdict`, `exhibit`, `table-clean`, `chart-focus` | Label + verdict + 2–5 bars with the current period highlighted and value labels at the ends |
| close | `closing` | IR contact. 감사합니다 is allowed here (`closing.thanksOnly.ir`) |

## Themes
- **Choice.** `ledger` (current period `accent1`, prior period `accent2`, declines `accent3`), `report`, `harbor`.
- **Segment hues.** Up to `color.accentHues.max.ir` hues, one per segment, kept for the whole deck.

## Open and close
- **Open.** Period, company and date on the cover.
- **Close.** The contact, and nothing else to read.

## Motion
- **Transitions and builds.** None.

## Do / Don't
- **Do** write units under the title or at the chart's top-left: '단위: 십억 원', '$ in billions' (`chart.unitLine.ir`).
- **Do** put YoY on the latest bar or in the verdict, not on every bar (`chart.valueLabels.ir`).
- **Do** frame the current-period column of a table with a rule, or give it `surface`.
- **Don't** use gradients, shadows or 3D on figures.
- **Don't** use a pie with more than `chart.pie.maxSlices` slices.
