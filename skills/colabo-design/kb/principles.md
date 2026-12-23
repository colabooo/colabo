# Principles

The distilled rules for decks Colabo builds. Imperative, one reason each, a measurable form where there is one. Numbers are not repeated here: `→ key` points at a rule or the type scales in [`numbers.md`](numbers.md), the source of truth (generated from the app).

## The house style comes first

0. **Build every new deck in the house style (theme and recipe `plain`) unless the user asks for another style.** White, black type, one grey; a short title on the left third with a sentence under it that explains the slide, the content on the right two thirds; Pretendard, SemiBold and Regular only; one idea a slide; no lines, boxes, small print, page furniture or counters; sources in the slide's notes. The owner sent decks back for exactly these things: "불필요한 작은 글씨, 이상한 줄 같은 거 없애고 Figma 기본 테마로 맞춰", "슬라이드 하나당 정보가 너무 많아. 적절히 슬라이드 잘라서 슬라이드당 정보 비율을 낮춰", "볼드는 쓰지 말고 세미볼드로. 그리고 설명은 그래도 좀 있어야지", "①같은 기호 전부 없애", "제목이 아닌 내용은 글자 너무 많이 키우진 마", "글씨체도 잘 쓰이는거 쓰게". → `plain.smallPrint.min`, `plain.weight.max`, `plain.decorLine.thickness.max` (lint `decor-line`, `small-print`, `page-meta`, `index-mark`, `boxed-text`, `heavy-type`)
   - The principles below that ask for rules, furniture, kickers, centred statements or a source line on the slide are for the other recipes.

## 0. Another style: first decide what kind of deck this is

1. **Decide "shown" or "read" before anything else** when the user asked for a style other than plain. A deck is either watched while someone talks (keynote, launch, pitch, editorial, lesson) or read on its own (report, IR, review). The two point in opposite directions on every number below.
   - shown: few words, huge type, centred statements, no page furniture, the conclusion is spoken.
   - read: the conclusion is written on the slide, small dense type, units and sources on every exhibit, furniture on every page.
   - → the type scale table in `numbers.md`, `words.max`
2. **Pick the recipe from that answer, then the theme from the recipe.** The recipe fixes beats, budgets, motion and furniture; see colabo-deck `kb/recipes/<id>.md`.
3. **Plan length in time, not slides.** slides ≈ minutes × 60 / seconds-per-slide. A 20-minute keynote is ~50 slides, not 10; the extra slides are one-idea slides and step builds, not more content. → `pace.secondsPerSlide`

## 1. One idea, one focal point

4. **One idea per slide; if a slide needs two headings, it is two slides.** The audience reads before it listens (3-second glance test).
5. **Every slide has exactly one focal element, clearly the largest.** A name, a number, a product, a chart.
   - shown decks: focal text ≥ `type.focal.min`, and focal / next text ≥ `type.focalRatio.min` — unless the next text is already at its reading floor (`type.body.min`, `type.support.min`, `type.kicker.min`): the floor wins, so a title over body text or a statement over its 36px line passes.
   - read decks: the verdict line is 1.3–1.5× the body (same key).
6. **Stay inside the word budget; overflow goes to speaker notes.** → `words.max`, `words.target`, `words.statement.max`
7. **Write the conclusion where the deck type puts it.**
   - shown: the slide shows the name or number; the sentence is said aloud and lives in notes.
   - read, consulting style: action title, a full sentence that states the point. → `words.actionTitle`
   - read, IR / Korean report style: a short label title plus a verdict or head-message line under it. → `words.labelTitle`, `verdict.required`
   - Never a label title alone on an evidence slide.

## 2. Type

8. **Use the recipe's scale, not one scale for every deck.** → the type scale tables in `numbers.md` (show, talk, read; the figures below are a summary of them)
   - shown: hero 200–280, display ~100, statement 64–88, body ≥ 28.
   - read: title 32–40, body 18–20, sources 14.
9. **Make the jump between levels big in shown decks and small in read decks.** Number : caption is about 6–7 : 1 on stage, verdict : body about 1.4 : 1 on paper. → `type.focalRatio.min`
10. **Hangul line height depends on weight and size.** → the Hangul faces of the type scale in `numbers.md`, lint floor `ko.lineHeight.min`
    - Heavy display (≥ 800, ≥ 72px): tight.
    - Medium–semibold statements (56–96px): open, about 1.4.
    - Report body: 1.6.
    - The fitter sets these; do not override them by hand.
11. **Break Korean lines by meaning, two lines at most for titles and statements; never one 어절 alone on the last line.** (lint `ko-orphan`)
12. **Numbers carry their unit at half size in the same run of type.** 1300만건, 4.6배, 38곳. → `ko.unitScale` (`plain-numbers` sets the unit at the number's size.)
13. **Labels take the body font, in sentence case.** Never capitals for sentences; Hangul labels use weight and colour instead.
14. **The theme owns fonts and heading weights.** Headings take `font: "heading"`. Bundled OFL fonts only; no company typeface, not even a look-alike pairing presented as theirs.

## 3. Alignment, space, composition

15. **Outside plain, centre a short statement, feature name or number alone on its slide; left-align everything longer.** (Plain sets everything left.) Every keynote studied centres its text-only slides, and a short claim set left in any deck ends a third of the way across the slide. → `align.centerMaxWords`
16. **Keep the left margin in the measured band and on the grid.** The app's 80px is inside it; content stays in y 64–640. → `margin.left`
17. **Do not repeat one composition more than a few slides in a row in shown decks.** Title-top-left + body block on slide after slide is the main "made by a generator" tell in our samples. Alternate statement, image, number and evidence slides. Read decks and plain are exempt: consistent pages are a virtue there. → `deck.compositionRun.max`
18. **Leave the space empty on purpose.** A bottom third left empty under a centred statement is fine. A content block that stops halfway down a title-and-body slide is not (lint `vertical-balance`, unchanged).

## 4. Colour and emphasis

19. **Use one accent, in one place per slide, meaning one thing across the deck.** → `color.accentUsesPerSlide.max`, `color.accentHues.max`
    - IR may give each business segment its own hue; the current period still gets the strongest.
20. **Emphasise by colour, dimming or size — never by boxes, underlines, shadows or exclamation.**
    - Dim the rest to about a third. → `emphasis.dimOpacity`
21. **Use a gradient only as a surface or one word, never on data, cards or buttons.** → `gradient.perSlide.max`, `gradient.stops.max`, `gradient.allowedLayouts`
    - Allowed: a background that brightens from one edge, a scrim under text on a photo, a soft bloom behind one product, one gradient-filled feature name.
    - No purple–blue anywhere (lint `ai-palette`).
22. **Use at most one glow per slide, behind one object.** → `glow.perSlide.max`
23. **Use at most three background states per deck.** Shown decks usually use two: dark and light, by section. → `deck.backgroundStates.max`

## 5. Evidence: charts, tables, units, sources

24. **Strip the chart to the claim.** → `chart.axis`, `chart.valueLabels`, `chart.categories.max`
    - Highlight one category or series; grey the rest.
    - Label directly instead of a legend.
    - In shown decks drop the axis and gridlines.
    - In IR, label the ends and the highlight only.
25. **Show the unit on every chart in read decks**: '단위: 억 원' or '$ in billions' under the title or at the chart's top-left. → `chart.unitLine`
26. **Give every chart and key number a source.** In read decks a missing source is a warning, not a note. A plain deck puts it in the slide's notes ("출처: …") and lists them on a `plain-sources` slide at the end. → the recipe's Furniture line in `numbers.md`: source
27. **Tables: horizontal rules only (plain: none), figures right-aligned, one emphasised row or column.** → `table.rows.max`
    - In Korean IR the current-period column may take a rule frame.
28. **Prefer a 2–5 bar comparison or a one-line chart to a crowded one.** Split the slide if there is more. → `chart.categories.max`

## 6. Images and products

29. **One image, large; let it bleed off an edge rather than float small.**
30. **Show the real product or screen.**
    - Outside plain, a screen sits on a stage panel with rounded corners; zoom into the part being discussed.
    - No device frames you draw yourself; real product photos only when the user supplies them.
31. **Put text on a photo only over a scrim or a solid band, and check contrast against what is actually behind it.** → `contrast.text.min` (lint `text-on-image`)
32. **Give photos one treatment per deck: all colour or all black-and-white.** (lint `photo-treatment`)
33. **Never stock, never invented.** An empty slot stays an empty slot until the user gives the real image (lint `image-slot`).

## 7. Pacing, builds, motion

34. **Build in speaking order using two moves only: add (a line, a step) or focus (the rest dims).**
    - Use a step run (`stepRun`: one item lit, the rest dimmed) or step slides; never fly, spin or bounce.
    - A step run is one slide for rhythm purposes. → `deck.stepRun.max`
35. **Show a number over the dimmed previous diagram when the number is that diagram's result.** It keeps the context and makes the number the focus.
36. **Default transitions per recipe.** → the recipe's Motion line in `numbers.md`, `motion.entrance.duration`, `motion.followDelay`
    - Shown decks cut between slides and let only the entering focal element move, about 0.4s, its supporting line about 0.2s later.
    - Read decks have no transitions at all.
37. **Return to the agenda before each section with the current item lit and the rest dimmed** (Korean conference practice), or open the section on its name alone (Apple practice). → `deck.sectionEvery`

## 8. Furniture

38. **Show no page numbers or section labels in keynote and launch; at most one small deck mark in a fixed corner.** No keynote studied numbers its slides. → the recipe's Furniture line in `numbers.md`
39. **In read decks, keep furniture (section label, page number, source) on every content page at the same coordinates.** (lint `furniture-drift`, unchanged)

## 9. Opening and closing

40. **Open fast: a cover, then straight to the first idea.** No agenda slide in a shown deck under 10 minutes.
41. **End on something to act on, not on thanks.** → `closing.thanksOnly` (lint `closing-empty`)
    - Shown decks: what is available when, the one line to remember, a URL or QR.
    - Read decks: the decision asked for, with owner and date.
    - Korean IR may close with 감사합니다 + contact; nothing else should.

## 10. Never

42. **Never use any of these.**
    - Centred bullet lists, emoji, icon-card triplets.
    - Purple–indigo gradients, 3D charts, donut dashboards.
    - Drop-shadowed content cards.
    - A different accent on every slide.
    - Page numbers on a keynote, a Q&A slide (unless the user asks; then do it well).
    - Invented figures, quotes or logos.
    - None of these appeared in any source studied.
43. **Never copy another company's identity.** That means its artwork, product imagery, logos, characters, wording, exact compositions, signature gradients, colour pairings or typefaces. Use the general pattern, expressed in Colabo's own themes.
