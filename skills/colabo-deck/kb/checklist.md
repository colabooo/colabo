# Deck review checklist

Run this on a finished deck, after `lint` (deck-wide) and after rendering every slide.

- **Format.** Every line is a yes/no question. "Yes" is the pass.
- **Lint column.** It names the rule that checks the line automatically. *(new)* marks a rule proposed in spec v3 §4.5. "—" means a person or the agent judges it by looking at the render.
- **Numbers.** They come from [`rules.json`](../../colabo-design/kb/numbers.md) and [`recipes.json`](../../colabo-design/kb/numbers.md) by key, for the deck's recipe.

## Deck level

| # | Check | Lint |
|---|---|---|
| D1 | The deck has a recipe, and it matches how the deck will be used ("shown" or "read")? | — |
| D2 | The slide count fits the talk length (`pace.secondsPerSlide`), if a length was given? | — (outline shows the estimate) |
| D3 | The first slide is a cover and the last is a closing that asks for something or says what happens next? | `closing-empty` *(new)* |
| D4 | No layout is used twice in a row, except inside a step run? | `layout-repeat` (changed), `step-run` *(new)* |
| D5 | Shown decks: no composition repeats more than `deck.compositionRun.max` times in a row? | `composition-run` *(new)* |
| D6 | A section opener (or the lit agenda) appears every `deck.sectionEvery` content slides? | `deck-rhythm` |
| D7 | The deck uses no more than `deck.backgroundStates.max` backgrounds, and more than one? | `deck-rhythm` |
| D8 | The accent means one thing across the whole deck, and the deck uses no more than `color.accentHues.max` hues? | `accent-hues` *(new)* |
| D9 | Furniture follows the recipe? Page numbers and section labels only where `recipes.json#<id>.furniture` says, and at the same coordinates on every slide | `furniture-mismatch` *(new)*, `furniture-drift` |
| D10 | All photos share one treatment (all colour or all black-and-white)? | `photo-treatment` *(new)* |
| D11 | Only theme fonts are used? | `font-count`, `font-unknown` |
| D12 | Reading just the titles and verdict lines in order tells the story? | — |
| D13 | Transitions follow `recipes.json#<id>.motion`, and the deck uses at most two transition types? | — |
| D14 | Nothing imitates a company's identity (logos, characters, signature gradients, typefaces, exact compositions)? | — |

## Slide level

| # | Check | Lint |
|---|---|---|
| S1 | The slide has exactly one focal element, clearly the largest? | `weak-hierarchy` (changed) |
| S2 | Shown decks: the focal text is at least `type.focal.min` and at least `type.focalRatio.min` × the next text? | `focal-size` *(new)*, `weak-hierarchy` |
| S3 | Words are within `words.max` for the recipe (furniture excluded)? | `text-density` (changed) |
| S4 | A statement is within `words.statement.max`, and centred in shown decks when within `align.centerMaxWords`? | `text-density`, — |
| S5 | Evidence slides state their conclusion: an action title, or a label title with a verdict or headline? | `label-title`, `kpi-verdict` *(new)* |
| S6 | Main text is at least `type.body.min`, and captions at least `type.caption.min`? | `small-text` (changed) |
| S7 | Korean lines break by meaning, titles have two lines at most, and no lone 어절 sits on the last line? | `ko-orphan` |
| S8 | Korean line height is the `type-scale.json` value for the role (fitter-set, not overridden) and never below `ko.lineHeight.min`? | `display-leading` (changed) |
| S9 | The accent is used in one place, and that place is the point of the slide? | `accent-area`, — |
| S10 | Emphasis uses colour, dimming or size only? No boxes, underlines, shadows or exclamation marks for emphasis | — |
| S11 | There is at most one gradient, it sits on an allowed layout, it is not on data, and it has no purple-band stops? | `gradient-use` *(new)*, `ai-palette` |
| S12 | Text on a photo or gradient passes `contrast.text.min` against what is behind it (a scrim or band)? | `text-on-image` *(new)* |
| S13 | Every chart highlights one category or series, has no legend for a single series, and follows `chart.axis` and `chart.valueLabels`? | `chart-legend`, `chart-axis` *(new)* |
| S14 | Read decks: every chart has a unit line, and every chart or key number has a source? | `unit-missing` *(new)*, `missing-source` (changed) |
| S15 | The chart has no more than `chart.categories.max` categories, and a pie no more than `chart.pie.maxSlices` slices? | `chart-series`, `pie-slices` |
| S16 | The table uses horizontal rules only, has figures right-aligned and no more than `table.rows.max` rows? | — |
| S17 | Images are real (supplied or captured), none upscaled past `image.upscale.max`, and no empty slots remain? | `image-upscale`, `image-slot` |
| S18 | Screens are not inside drawn device frames, and a zoom shows its context? | — |
| S19 | Nothing overflows, overlaps or leaves the canvas? | `text-overflow`, `text-overlap`, `off-canvas` |
| S20 | Lower content is balanced: no dead band where the content ran out? | `vertical-balance` |
| S21 | Builds use only add or focus (`dim`), in speaking order, within `motion.clickBudget` per click? | — |
| S22 | No figures, quotes, customers or logos have been invented? | — |
