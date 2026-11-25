---
name: colabo-motion
description: Use when adding animations, slide transitions or morphs to a Colabo deck (setAnimations, setTransition), or when the user asks for motion, builds, "make it move" or "animate this".
---

# Motion in Colabo

Motion should explain, not decorate. Every animation must answer "what does this help the audience follow?" If you can't answer, don't add it.

## When to animate
- **Reveal in speaking order.** Steps of a process, items the presenter talks through one by one, a chart's key bar after the context. One click = one new idea.
- **Show change.** Before/after, a number that moves, a layout that reorganises — use a **morph transition**: `duplicateSlide`, then on the copy change position, size or rotation (keep element `name`s), clear the copy's animations (`setAnimations` []), and `setTransition` `morph` on the copy. Morph animates position, size, rotation and opacity; text changes size without stretching (text that rewraps or changes cross-fades: the old copy fades out over the first half, the new one in over the second); in the app colour changes switch instantly; in the exported .pptx PowerPoint also morphs colour.
- **Point at something.** One emphasis (`pulse`) on the thing the presenter is about to talk about.

## When not to
- Titles, logos, page furniture: never animate them.
- Not every slide. Most slides need no element animation at all; a quiet `fade` transition between sections is enough.
- No `spin`, no `zoom` on text, no `fly` for more than one element per slide, no exit animations unless something must disappear to make room.

## Per recipe
The recipe sets the defaults (`kb/numbers.md`, each recipe's Motion line):
- **Shown decks** (keynote, launch): cut between slides (`none`), `fade` 300–400 ms only into a section opener. Only the entering focal element moves: `fade` over `motion.entrance.duration` (a hero number may `zoom`, 300–400 ms), its supporting line `withPrevious` with `motion.followDelay` — when they are separate top-level elements. A component (`hero-stat`, `statement-center`) is one group, and only top-level elements animate (in PowerPoint too): animate the group as a whole, or let the cut to the slide be the entrance; for a supporting line that comes on the next click use a two-step `stepRun` with `"dim":0`. Do not ungroup a component to animate its parts.
- **Read decks** (report, ir, review): no transitions and no builds at all.
- Builds come in two kinds only: **add** (a line or a step appears) and **focus** (one item lit, the rest dimmed to `emphasis.dimOpacity`). Never fly, spin or bounce.
- A focus build is a step run: `{"op":"stepRun","slide":…,"steps":[{"focus":["item-1"]},{"focus":["item-2"]}]}` makes a slide per step (the same in the app, PDF and PPTX); `"dim":0` hides the rest instead (an add build); `"transition":"morph"` moves between steps in shown decks (an agenda block re-centring). Keep a run to `deck.stepRun.max` steps.

## Defaults that look professional
- Entrance: `fade` 300–500 ms, or `float` 400 ms for a list. Exit: `fade` 250 ms.
- Several items on one click: first `onClick`, the rest `withPrevious` with `delay` 80–120 ms — each `withPrevious` delay counts from the previous item's start, so they cascade quickly. Use `afterPrevious` only when the next item should wait until everything before it has finished.
- Transitions: `fade` 300–400 ms between sections, `morph` 600–800 ms for change, `push` only for a sequence that moves forward in space. Never mix more than two transition types in a deck.
- Total motion on one slide under ~1.5 s per click.
- Lint `motion-duration` holds the timings to the tokens (`kb/numbers.md`): entrances `motion.entrance.duration`, exits `motion.exit.duration` (an exit's default is 250 ms; one kept from an older deck at 500 warns), `fade` and `morph` transitions `motion.transition.duration`.
- Easing is not yours to set: each effect has its own, the same in the app and the exported PowerPoint (element effects run as PowerPoint's presets, transitions and morph ease in and out). Pick the effect and the duration only.

## How
1. Build and check the slide content first (`render` without `step`).
2. `setAnimations` with the full list for the slide, in speaking order. Targets by element name.
3. `render` with `step: 0`, `1`, … to check each click state looks right on its own (nothing important hidden too long, nothing overlapping mid-sequence).
4. For a transition, `render` the slide with `transition` 0.25, 0.5 and 0.75: each is a paused frame of the presenter's own playback into that slide. Check a morph there (nothing stretched, text readable mid-way, nothing jumping); if it looks wrong, fix the pairing or use `fade`.
5. Tell the user how many clicks the slide now has.
