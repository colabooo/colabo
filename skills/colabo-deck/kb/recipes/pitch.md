# Pitch

Status: changed. Data: [`recipes.json`](../../../colabo-design/kb/numbers.md) `pitch`. Scale: `talk`.

## Use when
- Raising money or selling: presented live, then usually sent as a file.

## Sequence
1. `open`
2. `problem`
3. `solution`
4. `why-now`
5. `traction`
6. `market`
7. `competition`
8. `model`
9. `team`
10. `plan`
11. `close` (the ask)

The order follows the Sequoia outline (study §5.4 R10).

## Pacing and mix
- **Time per slide** → `rules.json#pace.secondsPerSlide.pitch`.
- **Length.** A 10-minute pitch is 10–15 slides. A demo-day pitch is 5–7 (§5.4 R11).
- **Mix** → `recipes.json#pitch.mix`.

## Words
- **Budget** → `rules.json#words.max.pitch`, target `words.target.pitch`.
- **Titles.** Conclusion sentences (`words.actionTitle`), not labels such as "Market".

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| problem | `statement`, `hero-stat` | One claim the investor can repeat |
| traction | `hero-stat`, `kpi-verdict`, `chart-focus` | Growth shown as one highlighted series with its verdict (§5.2 R2) |
| competition | `matrix-2x2`, `feature-matrix` | Positioning without invented competitor names |
| model | `pricing`, `spec-list` | How money is made, in figures |
| close | `closing` | Amount, use of funds, next step with dates |

## Themes
- **Choice.** `cobalt` (poster energy), `forest` (finance, health), `marigold` (consumer, events), `tomato` (food, retail).
- **Cobalt titles.** Black Han Sans only at display size (`themes.json` cobalt change).

## Open and close
- **Open.** A cover with the company line and date.
- **Close.** The ask and the next step. Contact on the same slide.

## Motion
- **Transitions.** `fade` 300 ms.
- **Builds.** Only where the live version needs a reveal. The sent version should read without clicks.

## Do / Don't
- **Do** source every number (`recipes.json#pitch.furniture.source` = required).
- **Do** keep page numbers. Investors refer to "slide 7".
- **Don't** use three icon cards for the solution. Show the product.
- **Don't** fill the team with initial tiles in the final deck. Use photos or a names-and-credentials list.
