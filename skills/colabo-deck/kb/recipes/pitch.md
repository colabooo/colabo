# Pitch

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `pitch`. Type scale: `talk`.

## Use when
- Raising money or selling: presented live, then usually sent as a file (colabo-deck: presented, then sent).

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

Past about 12 slides, a `section-open` (`section`, `section-panel`) before each group of beats: problem–solution, traction–market, model–team–plan (colabo-design: a section every 4–8 slides).

The order follows the Sequoia outline.

## Pacing and mix
- **Time per slide** → `rules.json#pace.secondsPerSlide.pitch`.
- **Length.** From the time (outline's estimate with `minutes` set); count only the time the slides are on screen, not the discussion. A 3-minute demo-day pitch is 5–7.
- **Mix** → `recipes.json#pitch.mix`.

## Words
- **Budget** → `rules.json#words.max.pitch`, target `words.target.pitch`.
- **Titles.** Conclusion sentences (`words.actionTitle`), not labels such as "Market".

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| problem | `statement`, `hero-stat` | One claim the investor can repeat |
| traction | `hero-stat`, `kpi-verdict`, `chart-focus` | Growth shown as one highlighted series with its verdict |
| competition | `matrix-2x2`, `feature-matrix` | Positioning without invented competitor names |
| model | `table-clean` or `spec-list` (a `pricing` layout where `outline` with `components: true` lists one) | How money is made, in figures |
| close | `closing` | Amount, use of funds, next step with dates |

## Themes
- **Choice.** `cobalt` (poster energy), `forest` (finance, health), `marigold` (consumer, events), `tomato` (food, retail). These are suggestions: a B2B or infrastructure pitch may take `harbor` or `graphite`. Light themes for a TV in a lit meeting room.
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
- **Don't** fill the team with initial tiles in the final deck. With the people's photos, `team`; with names but no photos, a names-and-credentials list (`spec-list`: name as key, credentials as value, or a names layout where the components list one); with only facts about the team (12명, 31곳), a number slide (`metric-grid`). Never invent names.
