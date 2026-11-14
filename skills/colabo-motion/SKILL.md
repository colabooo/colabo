---
name: colabo-motion
description: Use when adding animations, slide transitions or morphs to a Colabo deck (setAnimations, setTransition), or when the user asks for motion, builds, "make it move" or "animate this".
---

# Motion in Colabo

Motion should explain, not decorate. Every animation must answer "what does this help the audience follow?" If you can't answer, don't add it.

## When to animate
- **Reveal in speaking order.** Steps of a process, items the presenter talks through one by one, a chart's key bar after the context. One click = one new idea.
- **Show change.** Before/after, a number that moves, a layout that reorganises — use a **morph transition**: duplicate the slide, keep element `name`s the same, change position/size/colour on the second slide, and set `setTransition` to `morph` on the second slide.
- **Point at something.** One emphasis (`pulse`) on the thing the presenter is about to talk about.

## When not to
- Titles, logos, page furniture: never animate them.
- Not every slide. Most slides need no element animation at all; a quiet `fade` transition between sections is enough.
- No `spin`, no `zoom` on text, no `fly` for more than one element per slide, no exit animations unless something must disappear to make room.

## Defaults that look professional
- Entrance: `fade` 300–500 ms, or `float` 400 ms for a list. Exit: `fade` 250 ms.
- Several items on one click: first `onClick`, the rest `afterPrevious` with `delay` 80–120 ms (a quick stagger), not all at once and not one click each unless the presenter talks between them.
- Transitions: `fade` 300–400 ms between sections, `morph` 600–800 ms for change, `push` only for a sequence that moves forward in space. Never mix more than two transition types in a deck.
- Total motion on one slide under ~1.5 s per click.

## How
1. Build and check the slide content first (`render` without `step`).
2. `setAnimations` with the full list for the slide, in speaking order. Targets by element name.
3. `render` with `step: 0`, `1`, … to check each click state looks right on its own (nothing important hidden too long, nothing overlapping mid-sequence).
4. Tell the user how many clicks the slide now has.
