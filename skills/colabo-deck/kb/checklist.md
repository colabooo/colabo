# Deck review checklist

Run this on a finished deck, after `lint` (deck-wide) and after rendering every slide.

- **Format.** Every line is a yes/no question. "Yes" is the pass.
- **Lint column.** It names the rule that checks the line automatically. "—" means a person or the agent judges it by looking at the render. Lint reads the deck's data, not the picture, so every line is also checked by eye in the renders.
- **Numbers.** They come from [`numbers.md`](../../colabo-design/kb/numbers.md) by key, for the deck's recipe.

## Plain decks (the default)

Run these first on a deck in recipe `plain`. The lists after them still apply where they do not say otherwise: a plain deck has no section openers (D6), no furniture (D9), and its sources in the notes (S14).

| # | Check | Lint |
|---|---|---|
| P1 | No lines, dividers or thin bars anywhere? | `decor-line` |
| P2 | No text under 20px, the sources slide included? | `small-print` |
| P3 | Nothing in the corners or the head and foot bands: no date, unit, section name, page number or source line? | `page-meta` |
| P4 | No ①②③, 01/02/03 or other counters? | `index-mark` |
| P5 | No cards, grey boxes or frames around text? | `boxed-text` |
| P6 | Nothing Bold or heavier; no mono or letter-spaced capital labels? | `heavy-type`, `shouty-copy` |
| P7 | No shadows, gradients, icons or emoji? | `effect-slop`, `gradient-use`, — |
| P8 | Every slide's sources are in its notes as "출처: …", and a `plain-sources` slide ends the deck if it needs a list? | — |
| P9 | Every content slide has one explaining sentence (`explain`), from the user or their material? | — |
| P10 | One idea a slide, and nothing was shrunk to fit: a slot that did not fit was split onto another slide? | `text-density` |
| P11 | Every title is a short label, at most three lines, broken by meaning, at x 80 in the same size and weight on every slide? Its y differs, because the title block is centred on the middle of the slide. | — |
| P12 | At most one accent colour, meaning the same thing on every slide? | `accent-uses`, `accent-hues` |

## Deck level

| # | Check | Lint |
|---|---|---|
| D1 | The deck has a recipe, and it matches how the deck will be used ("shown" or "read")? | — |
| D2 | The slide count fits the talk length (`pace.secondsPerSlide`), if a length was given; a read deck nobody presents has one page per finding and no two thin pages side by side? | — (outline shows the estimate) |
| D3 | The first slide is a cover and the last is a closing that asks for something or says what happens next? | `closing-empty` |
| D4 | No layout is used twice in a row, except inside a step run? | `layout-repeat`, `step-run` |
| D5 | Shown decks: no composition repeats more than `deck.compositionRun.max` times in a row? | `composition-run` |
| D6 | A section opener (or the lit agenda) appears every `deck.sectionEvery` content slides? | `deck-rhythm` |
| D7 | The deck uses no more than `deck.backgroundStates.max` backgrounds, and more than one? | `deck-rhythm` |
| D8 | The accent means one thing across the whole deck, and the deck uses no more than `color.accentHues.max` hues? | `accent-hues` |
| D9 | Furniture follows the recipe? Page numbers and section labels only where the recipe's Furniture line in `numbers.md` says, both on every content page of a read deck (a deck name optional), once each, and at the same coordinates on every slide | `furniture-mismatch`, `furniture-drift` |
| D10 | All photos share one treatment (all colour or all black-and-white)? | `photo-treatment` |
| D11 | Only theme fonts are used? | `font-count`, `font-unknown` |
| D12 | Reading just the titles and verdict lines in order tells the story? | — |
| D13 | Transitions follow the recipe's Motion line in `numbers.md`, and the deck uses at most `motion.transitionTypes.max` kinds, the cut included (step runs cut)? | `transition-types` |
| D14 | Nothing imitates a company's identity (logos, characters, signature gradients, typefaces, exact compositions)? | — |

## Slide level

| # | Check | Lint |
|---|---|---|
| S1 | The slide has exactly one focal element, clearly the largest? | `weak-hierarchy` |
| S2 | Shown decks: the focal text is at least `type.focal.min` and at least `type.focalRatio.min` × the next text (a next text already at its reading floor passes)? | `focal-size`, `weak-hierarchy` |
| S3 | Words are within `words.max` for the recipe (furniture, table cells, step numerals and item markers such as ① excluded; a Korean 어절 is a word; each apply result shows the count)? | `text-density` |
| S4 | A statement is within `words.statement.max`, and centred when within `align.centerMaxWords`? | `text-density`, — |
| S5 | Evidence slides state their conclusion: an action title, or a label title with a verdict or headline? | `label-title`, `kpi-verdict` |
| S6 | Shown and talk decks: text the audience reads is at least `type.body.min` (a label explaining a number, a step's line, a caption that is the slide's only words included), a supporting line under a statement or number at least `type.support.min`, a kicker or cover label at least `type.kicker.min`; furniture, credits, sources, units and axis text at least `type.caption.min`? | `small-text` |
| S7 | Korean lines break by meaning, titles have two lines at most, and no lone 어절 sits on the last line? | `ko-orphan` |
| S8 | Korean line height is the type scale's value for the role (`numbers.md`) (fitter-set, not overridden) and never below `ko.lineHeight.min`? | `display-leading` |
| S9 | The accent marks one thing (`color.accentUsesPerSlide.max`), and that thing is the point of the slide? | `accent-uses`, `accent-area` |
| S10 | Emphasis uses colour, dimming or size only? No boxes, underlines, shadows or exclamation marks for emphasis | — |
| S11 | There is at most one gradient, it sits on an allowed layout, it is not on data, and it has no purple-band stops? | `gradient-use`, `ai-palette` |
| S12 | Text on a photo or gradient passes `contrast.text.min` against what is behind it (a scrim or band), and no page furniture sits on a photo? Words over a photo sit on a calm, even area of it, not across lit windows, lights or birds (lint says the photo is too busy)? | `text-on-image` |
| S13 | Every chart highlights one category or series, has no legend for a single series, and follows `chart.axis` and `chart.valueLabels`; two charts on one measure side by side share one scale and one plot length (`chart-pair`)? | `chart-legend`, `chart-axis`, `chart-scale` |
| S14 | Read decks: every chart has a unit line, and every chart or key number has a source? | `unit-missing`, `missing-source` |
| S15 | The chart has no more than `chart.categories.max` categories, and a pie no more than `chart.pie.maxSlices` slices? | —, `pie-slices` |
| S16 | The table uses horizontal rules only, has figures right-aligned and no more than `table.rows.max` rows? | — |
| S17 | Images are real (supplied or captured), none upscaled past `image.upscale.max`, and no empty slots remain? | `image-upscale`, `image-slot` |
| S18 | Screens are not inside drawn device frames, and a zoom shows its context? | — |
| S19 | Nothing overflows, overlaps or leaves the canvas? | `text-overflow`, `text-overlap`, `off-canvas` |
| S20 | The content fills the slide: no dead band at the bottom or on the right where it ran out (a read page reaches `layout.balance.min` with a figure and its explanation, or two blocks)? | `vertical-balance` |
| S23 | No component sample text is left ("Source: name, date", "What this step involves")? | `placeholder-text` |
| S24 | The items of one row or list are one size, and one role (every statement, every hero number) is one size across the deck? | `sibling-size`, `role-size` |
| S25 | No slop tells: at most one drop shadow and none on a text card, no shouting in capitals or repeated exclamation marks, equal left and right margins, even gaps between same-size items? | `effect-slop`, `shouty-copy`, `side-margins`, `uneven-gap` |
| S21 | Builds use only add or focus (`dim`), in speaking order, within `motion.clickBudget` per click? | — |
| S22 | No figures, quotes, customers or logos have been invented, and the hand-over names every figure you derived, every label you supplied (sources, cover date, presenter) and every assumption? | — |
