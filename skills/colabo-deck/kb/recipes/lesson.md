# Lesson

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `lesson`. Type scale: `talk`.

## Use when
- Teaching, workshops, onboarding sessions.

## Sequence
1. `open`
2. `goals`
3. Per section: `section-open` → `section-body`, with a `recap` every 5–7 slides.
4. `close`: the assignment and the next session.

## Pacing and mix
- **Time per slide** → `rules.json#pace.secondsPerSlide.lesson`.
- **Mix** → `recipes.json#lesson.mix`.

## Words
- **Budget** → `rules.json#words.max.lesson`, target `words.target.lesson`.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| section-open | `agenda-progress` | Learners need to see where they are (study §4.2: the agenda returns lit) |
| section-body | `process`, `focus-list`, `comparison`, `before-after`, `screenshot`, `image-grid` | Step by step, one item in focus |
| recap | `label-list` | Three or four takeaways in the learners' words |

## Themes
- `night`, `daylight` and `ledger` ship with gradients (phase V3-3); until then `setTheme` refuses them, so take the next theme listed.
- **Choice.** `moss`, `marigold`, `cobalt`, `daylight`.

## Open and close
- **Open.** Open on what learners will be able to do.
- **Close.** Close on the assignment, the deadline and the next session.

## Motion
- **Transitions.** `fade` 300 ms.
- **Builds.** In speaking order, using focus steps.

## Do / Don't
- **Do** number pages. Learners refer back to them.
- **Don't** put a whole procedure on one slide. Use a step run.
