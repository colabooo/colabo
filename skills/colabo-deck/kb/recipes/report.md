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
- **Time per slide** → `rules.json#pace.secondsPerSlide.report`.
- **Mix** → `recipes.json#report.mix`. Evidence dominates.
- **Repeats.** Repeating `report-page` is expected (`deck.compositionRun.max` does not apply).

## Words
- **Budget** → `rules.json#words.max.report`, target `words.target.report`.
- **Every evidence page has a head message.** That is a verdict line, or an action title (`verdict.required`).
- **Bullets.** 개조식: end in ~함, ~임 or a noun. One level only.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| summary | `report-page`, `metric-grid` | Korean reports put the conclusion first (first study §3.9) |
| section-body | `report-page`, `kpi-verdict`, `exhibit`, `table-clean`, `chart-focus` | Label + head message + evidence + unit + source (study §5.5) |
| close | `closing` | Owner, item, date |

## Themes
- `night`, `daylight` and `ledger` ship with gradients (phase V3-3); until then `setTheme` refuses them, so take the next theme listed.
- **Choice.** `report`, `ledger`, `forest`, `harbor`.

## Open and close
- **Open.** A cover with the organisation and the date.
- **Close.** The decisions requested, each with an owner and a due date.

## Motion
- **Transitions and builds.** None (`recipes.json#report.motion`).

## Do / Don't
- **Do** put the unit on every chart (`chart.unitLine.report`) and a source on every evidence page.
- **Do** keep section label, page number and source at the same coordinates on every page.
- **Don't** set a label title with nothing under it.
- **Don't** let body text go under `type.body.min.report`.
