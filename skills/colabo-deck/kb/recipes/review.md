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
- **Time per slide** → `rules.json#pace.secondsPerSlide.review`.
- **Mix** → `recipes.json#review.mix`.

## Words
- **Budget** → `rules.json#words.max.review`, target `words.target.review`.
- **Head messages.** Every chart or table slide has a verdict (`verdict.required.review`).

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| verdict | `statement`, `metric-grid`, `kpi-verdict` | The reader needs the answer before the detail |
| body | `kpi-verdict`, `chart-focus`, `table-clean`, `before-after`, `timeline-years`, `focus-list` | Plan vs actual with the gap highlighted |
| risks | `label-list`, `table-clean` | Risk, owner, next step |

## Themes
- `night`, `daylight` and `ledger` ship with gradients (phase V3-3); until then `setTheme` refuses them, so take the next theme listed.
- **Choice.** `ledger`, `report`, `forest`, `graphite`.

## Open and close
- **Open.** The cover names the period and the team.
- **Close.** Close on decisions needed, each with an owner and a date.

## Motion
- **Transitions and builds.** None.

## Do / Don't
- **Do** show plan vs actual as a highlighted series, with the gap in the verdict.
- **Do** keep page numbers and the same furniture on every page.
- **Don't** use statement slides as filler. A review is read for its facts.
