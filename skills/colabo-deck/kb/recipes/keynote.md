# Keynote

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `keynote`. Type scale: `show`.

## Use when
- A talk on stage or on a call: an idea, a body of work, a technical story.
- The audience listens to a person. The slides are what they glance at.
- Not when the deck will be read without the speaker (use `report`, `review` or `ir`).

## Sequence
1. `open`: cover (with a photo: `cover` with its `image` slot — the photo full-bleed behind the title, the scrim set for you — or `cover-image`).
2. `premise`: the change or the problem, in one claim or one number.
3. Each section repeats `section-open` → `section-body` → optional `section-close`.
4. Optional `recap`.
5. `close`.

Beat-by-beat layouts are in [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `keynote`.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.keynote`, aim `pace.aim.keynote`: `outline` turns them into the count for your `minutes` (the one place the count comes from).
  - Most of them are one-claim or one-number slides, and step builds of one diagram (a step run counts once).
  - A slower audience (a public talk for all ages): the slow end of the range.
- **Mix** → the mix in `numbers.md` (Recipes → keynote; outline reports the deck's).
  - Statements and numbers about half.
  - Evidence (screens, charts) about a third.
  - Breathers (image, section, quote) the rest.
- **Repeats.** No composition more than `deck.compositionRun.max.keynote` times in a row. A step run counts once (`deck.stepRun.max`).

## Words
- **Budget** → `words.max.keynote`; aim for `words.target.keynote`. Everything else goes in notes.
- **Statements** → `words.statement.max`.
- **Centring.** Centre when the statement is within `align.centerMaxWords`.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| premise | `statement-center`, `hero-stat` | Keynotes open on one claim or one number at full size |
| section-open | `feature-name`, `section-panel`, `agenda-progress` | A section begins with its name alone or with the agenda showing the current item lit; in a one-background deck the opener is `section-panel` (the inverted panel), which reads as a new section on a light theme where `surface` does not |
| section-body | `screen-zoom`, `screenshot`, `focus-list`, `bar-compare`, `hero-stat`, `split-image`, `image-full`, `chart-focus` (show variant) | Evidence is a real screen, a stripped chart or a number; lists are focus lists |
| recap | `recap-grid` | Names only, no descriptions |
| close | `closing-line` | One line to remember and where to go next |

## Themes
- **Choice.** `night` or `noir` for a dark stage, `daylight` for a light stage or a hall whose lights stay on (and when the room is not known), `graphite` for developer topics on a dark stage.
- **The accent.** It marks the one thing each slide is about, and the same kind of thing all through the deck. A statement's payoff line and a hero number may share it: both are "the line to remember" (fine side by side, one per slide).
- **Two backgrounds.** A deck may alternate dark and light by section (`deck.backgroundStates.max`). Never alternate per slide.

## Open and close
- **Open.** The cover goes straight to the premise. No agenda under 10 minutes.
- **Close.** End on what to remember plus where to go next (availability, URL, QR). No "감사합니다", "Thank you" or "Q&A" slide unless the user asks (colabo-deck says how).

## Motion
- **Between slides.** Cut between ordinary slides; use `fade` 300–400 ms into a section opener.
- **Focal element.** In a keynote the slide is the build: a cut to a `hero-stat` or a `statement-center` brings its number or claim in at once, which is the entrance. Components are groups and only top-level elements animate (PowerPoint cannot animate inside a group either), so do not ungroup a component to animate its parts: it stops being a component (`replace` no longer re-fits it).
  - To fade the whole component in, animate its group (`fade`, `motion.entrance.duration`, `withPrevious` so it plays as the slide opens).
  - For a supporting line that follows on the next click: a two-step `stepRun` with `"dim":0` (step 1 lights the number or claim, step 2 adds the caption or support). Use it for a reveal you want to say aloud, not on every number slide.
- **Lists and diagrams.** A step run (copies that light one more part; `dim` focus). Step runs cut (`transition` none): with the fade into sections that is the deck's two kinds (`motion.transitionTypes.max`).
- Animations before the first click (`withPrevious`, `afterPrevious`) play as the slide opens.
- **Never.** No fly, spin or zoom on text.

## Do / Don't
- **Do** put one number on a slide at hero size. Its context goes in a one-line caption and its source in a footnote.
- **Do** dim the previous diagram and set the number over it when the number is the diagram's result.
- **Do** show the real product screen on a stage panel and zoom into the part you are talking about.
- **Don't** put page numbers or section labels on slides. At most use `deck-mark` in one corner (the recipe's Furniture line in `numbers.md`).
- **Don't** use axes and gridlines on charts. Use direct labels and a highlight (`chart.axis.keynote`).
- **Don't** fill a bento with text-only tiles. Each tile needs a picture or a number.
- **Don't** use more than one gradient or glow per slide, and none on data (`gradient.*`, `glow.*`).
