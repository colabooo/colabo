# Principles

The distilled rules for decks Colabo builds. Imperative, one reason each, a measurable form where there is one. Numbers are not repeated here: `→ key` points at [`rules.json`](numbers.md) or [`type-scale.json`](numbers.md), which are the source of truth. Evidence: study (plan repo research/2026-11-20-keynote-and-ir-deck-study.md) (sections in brackets). Where a rule replaces a line in a shipped skill, it says **Supersedes**.

## 0. First decide what kind of deck this is

1. **Decide "shown" or "read" before anything else.** A deck is either watched while someone talks (keynote, launch, pitch, editorial, lesson) or read on its own (report, IR, review). The two point in opposite directions on every number below. [§7.1]
   - shown: few words, huge type, centred statements, no page furniture, the conclusion is spoken.
   - read: the conclusion is written on the slide, small dense type, units and sources on every exhibit, furniture on every page.
   - → `type-scale.json#recipeScale`, `rules.json#words.max`
2. **Pick the recipe from that answer, then the theme from the recipe.** The recipe fixes beats, budgets, motion and furniture; see colabo-deck `kb/recipes/<id>.md`. [§7.1]
3. **Plan length in time, not slides.** slides ≈ minutes × 60 / seconds-per-slide. A 20-minute keynote is ~50 slides, not 10; the extra slides are one-idea slides and step builds, not more content. [§3.1, §4.2 H1] → `pace.secondsPerSlide`

## 1. One idea, one focal point

4. **One idea per slide; if a slide needs two headings, it is two slides.** The audience reads before it listens (3-second glance test). [§6 P1]
5. **Every slide has exactly one focal element, clearly the largest.** A name, a number, a product, a chart. [§7.2]
   - shown decks: focal text ≥ `type.focal.min`, and focal / next text ≥ `type.focalRatio.min`.
   - read decks: the verdict line is 1.3–1.5× the body (same key).
6. **Stay inside the word budget; overflow goes to speaker notes.** [§7.1] → `words.max`, `words.target`, `words.statement.max`
   - **Supersedes** colabo-design "At most ~30 words on a slide": the budget is now per recipe.
7. **Write the conclusion where the deck type puts it.** [§5.5 item 1]
   - shown: the slide shows the name or number; the sentence is said aloud and lives in notes.
   - read, consulting style: action title, a full sentence that states the point. → `words.actionTitle`
   - read, IR / Korean report style: a short label title plus a verdict or head-message line under it. → `words.labelTitle`, `verdict.required`
   - Never a label title alone on an evidence slide.
   - **Supersedes** colabo-design "Title as a sentence that states the point" for IR / review / report, where label + verdict is equally valid.

## 2. Type

8. **Use the recipe's scale, not one scale for every deck.** [§7.1] → `type-scale.json#scales.<show|talk|read>` (the figures below are a summary of that file)
   - shown: hero 200–280, display ~100, statement 64–88, body ≥ 28.
   - read: title 32–40, body 18–20, sources 14.
   - **Supersedes** the single role table in colabo-design §Type for keynote, launch, report, IR and review; pitch, editorial and lesson keep it.
9. **Make the jump between levels big in shown decks and small in read decks.** Number : caption is about 6–7 : 1 on stage, verdict : body about 1.4 : 1 on paper. [§3.1 K2, §4.2 H2, §5.5] → `type.focalRatio.min`
10. **Hangul line height depends on weight and size.** [§4.2 H2, H6, H8] → `type-scale.json` (Hangul faces), lint floor `ko.lineHeight.min`
    - Heavy display (≥ 800, ≥ 72px): tight.
    - Medium–semibold statements (56–96px): open, about 1.4.
    - Report body: 1.6.
    - The fitter sets these; do not override them by hand.
11. **Break Korean lines by meaning, two lines at most for titles and statements; never one 어절 alone on the last line.** [first study §3.9] (lint `ko-orphan`)
12. **Numbers carry their unit at half size in the same run of type.** 1300만건, 4.6배, 38곳. [§4.2 H2] → `ko.unitScale`
13. **Use capitals only for small Latin labels, tracked wide, in mono.** Never for sentences; Hangul labels use weight and colour instead. [§3.9 K11] → `type.labelCaps.tracking`
14. **The theme owns fonts and heading weights.** Headings take `font: "heading"`. Bundled OFL fonts only; no company typeface, not even a look-alike pairing presented as theirs. [§7.5]

## 3. Alignment, space, composition

15. **In shown decks, centre a short statement, feature name or number; left-align everything longer.** Every keynote studied centres its text-only slides. [§3.1, §4.3 item 3] → `align.centerMaxWords`
    - **Supersedes** colabo-design "Left-align text. Centre only a short title on a section or cover slide" for keynote and launch.
16. **Keep the left margin in the measured band and on the grid.** The app's 80px is inside it; content stays in y 64–640. [§4.3, §5.5 item 7] → `margin.left`
17. **Do not repeat one composition more than a few slides in a row in shown decks.** Title-top-left + body block on slide after slide is the main "made by a generator" tell in our samples. Alternate statement, image, number and evidence slides. Read decks are exempt: consistent pages are a virtue there. [spec v3 §2.1] → `deck.compositionRun.max`
18. **Leave the space empty on purpose.** A bottom third left empty under a centred statement is fine. A content block that stops halfway down a title-and-body slide is not (lint `vertical-balance`, unchanged).

## 4. Colour and emphasis

19. **Use one accent, in one place per slide, meaning one thing across the deck.** [§7.2 item 2] → `color.accentUsesPerSlide.max`, `color.accentHues.max`
    - IR may give each business segment its own hue; the current period still gets the strongest.
20. **Emphasise by colour, dimming or size — never by boxes, underlines, shadows or exclamation.** [§7.2 item 2]
    - Dim the rest to about a third. → `emphasis.dimOpacity`
21. **Use a gradient only as a surface or one word, never on data, cards or buttons.** [§7.2 item 6] → `gradient.perSlide.max`, `gradient.stops.max`, `gradient.allowedLayouts`
    - Allowed: a background that brightens from one edge, a scrim under text on a photo, a soft bloom behind one product, one gradient-filled feature name.
    - No purple–blue anywhere (lint `ai-palette`).
22. **Use at most one glow per slide, behind one object.** [§3.9 K11] → `glow.perSlide.max`
23. **Use at most three background states per deck.** Shown decks usually use two: dark and light, by section. [§3.1] → `deck.backgroundStates.max`

## 5. Evidence: charts, tables, units, sources

24. **Strip the chart to the claim.** [§7.2 item 3] → `chart.axis`, `chart.valueLabels`, `chart.categories.max`
    - Highlight one category or series; grey the rest.
    - Label directly instead of a legend.
    - In shown decks drop the axis and gridlines.
    - In IR, label the ends and the highlight only.
25. **Show the unit on every chart in read decks**: '단위: 억 원' or '$ in billions' under the title or at the chart's top-left. [§5.5 item 4] → `chart.unitLine`
26. **Give every chart and key number a source.** In read decks a missing source is a warning, not a note. [§5.5 item 4] → `recipes.json#<id>.furniture.source`
27. **Tables: horizontal rules only, figures right-aligned, one emphasised row or column.** [§5.5 item 5] → `table.rows.max`
    - In Korean IR the current-period column may take a rule frame.
28. **Prefer a 2–5 bar comparison or a one-line chart to a crowded one.** Split the slide if there is more. [§5.2 R1, R2; §3.1 K2] → `chart.categories.max`

## 6. Images and products

29. **One image, large; let it bleed off an edge rather than float small.** [§7.2 item 5, §6 P2]
30. **Show the real product or screen.** [§3.3, §3.7, §3.8]
    - A screen sits on a stage panel with rounded corners; zoom into the part being discussed.
    - No device frames you draw yourself; real product photos only when the user supplies them.
31. **Put text on a photo only over a scrim or a solid band, and check contrast against what is actually behind it.** [§7.2 item 6] → `contrast.text.min` (lint `text-on-image`)
32. **Give photos one treatment per deck: all colour or all black-and-white.** [first study §3.6] (lint `photo-treatment`)
33. **Never stock, never invented.** An empty slot stays an empty slot until the user gives the real image (lint `image-slot`).

## 7. Pacing, builds, motion

34. **Build in speaking order using two moves only: add (a line, a step) or focus (the rest dims).** [§7.2 item 7]
    - Use the `dim` emphasis or step slides; never fly, spin or bounce.
    - A step run is one slide for rhythm purposes. → `deck.stepRun.max`
35. **Show a number over the dimmed previous diagram when the number is that diagram's result.** It keeps the context and makes the number the focus. [§4.2 H2]
36. **Default transitions per recipe.** [§3.1 motion, §5.5 item 9] → `recipes.json#<id>.motion`, `motion.entrance.duration`, `motion.followDelay`
    - Shown decks cut between slides and let only the entering focal element move, about 0.4s, its supporting line about 0.2s later.
    - Read decks have no transitions at all.
37. **Return to the agenda before each section with the current item lit and the rest dimmed** (Korean conference practice), or open the section on its name alone (Apple practice). [§4.2 H1, H2, H6; §3.1] → `deck.sectionEvery`

## 8. Furniture

38. **Show no page numbers or section labels in keynote and launch; at most one small deck mark in a fixed corner.** No keynote studied numbers its slides. [§3.9, §4.3 item 8] → `recipes.json#<id>.furniture`
    - **Supersedes** colabo-design "insert `page-furniture` … on every content slide" for keynote, launch and editorial.
39. **In read decks, keep furniture (section label, page number, source) on every content page at the same coordinates.** (lint `furniture-drift`, unchanged)

## 9. Opening and closing

40. **Open fast: a cover, then straight to the first idea.** No agenda slide in a shown deck under 10 minutes. [§3.1, §4.3 item 9]
41. **End on something to act on, not on thanks.** [§7.2 item 9] → `closing.thanksOnly` (lint `closing-empty`)
    - Shown decks: what is available when, the one line to remember, a URL or QR.
    - Read decks: the decision asked for, with owner and date.
    - Korean IR may close with 감사합니다 + contact; nothing else should.

## 10. Never

42. **Never use any of these.**
    - Centred bullet lists, emoji, icon-card triplets.
    - Purple–indigo gradients, 3D charts, donut dashboards.
    - Drop-shadowed content cards.
    - A different accent on every slide.
    - Page numbers on a keynote, a Q&A slide.
    - Invented figures, quotes or logos.
    - None of these appeared in any source studied. [§7.4]
43. **Never copy another company's identity.** That means its artwork, product imagery, logos, characters, wording, exact compositions, signature gradients, colour pairings or typefaces. Use the general pattern, expressed in Colabo's own themes. [§7.5]
