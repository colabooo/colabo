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
- **Time per slide** → `rules.json#pace.secondsPerSlide.ir`.
- **Mix** → `recipes.json#ir.mix`.

## Words
- **Budget** → `rules.json#words.max.ir`, target `words.target.ir`.
- **Titles.** Label titles are fine (`words.labelTitle`) when the verdict line under them states the result: "Up 18% YoY", "3Q YoY 35.9%↑".

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| highlights | `metric-grid`, `metric-grid-4`, `kpi-verdict` | The quarter at a glance (study §5.2 R6 summary page) |
| section-body | `kpi-verdict`, `exhibit`, `table-clean`, `chart-focus` | Label + verdict + 2–5 bars with the current period highlighted and value labels at the ends (§5.2 R1, R2, R4, R5) |
| close | `closing` | IR contact. 감사합니다 is allowed here (`closing.thanksOnly.ir`) |

## Themes
- `night`, `daylight` and `ledger` ship with gradients (phase V3-3); until then `setTheme` refuses them, so take the next theme listed.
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
