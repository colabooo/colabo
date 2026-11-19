---
name: colabo-deck
description: Use when the user asks to make, edit or improve slides, a deck, a presentation or a PPT and the Colabo MCP tools (mcp__colabo__*) are available. Sets the working order for building decks live in the Colabo app.
---

# Building decks in Colabo

Per-recipe guidance (sequence, pacing, words, layouts by beat, open and close, motion) is in `kb/recipes/<recipe>.md`; the final review list is `kb/checklist.md`. Numbers live in colabo-design's `kb/numbers.md`.

The user is watching the Colabo window while you work. Every `apply` is animated with your cursor and is one undo step for them. Work like a careful designer sitting next to them, not like a generator.

## Order of work

1. **Understand before drawing.** Ask (or infer from what they gave you) the audience, the one thing the audience should remember, and two things that decide everything else: **will it be shown (watched while someone talks) or read (sent, printed, read alone)**, and **how long is the talk**. That picks the recipe: shown — `keynote` (talks), `launch` (a product or feature), `pitch`, `editorial`, `lesson`; read — `report` (Korean business reports), `ir` (earnings, investors), `review` (internal business reviews). If either is unclear and matters, ask one short question first.
2. **Outline in text first.** Read `kb/recipes/<recipe>.md` (sequence, pacing, words, layouts by beat, open and close). Size the deck by time, not content: `outline` shows "≈ A–B slides for N minutes" once you have set `minutes`; a 15-minute keynote is 30–60 slides, not 10 — tell the user the count up front. In a shown deck one idea becomes several slides (the claim, then its number, then the screen), each carrying a few words; the rest of what you would say goes in the slide's notes. Propose the slides as a numbered list in chat with the layout id beside each. Shown decks: each entry is the name or number on the slide (the sentence goes to notes). Read decks: each entry is the page's conclusion (an action title, or a label + verdict). Check the rhythm and the recipe's mix (statement / evidence / breather shares in `kb/numbers.md`, within ±0.15): no layout twice in a row, no composition more than `deck.compositionRun.max` in a row, a section every `deck.sectionEvery`. Wait for a yes or edits unless the user told you to just go.
3. **Set the theme once.** `{"op":"setTheme","preset":"noir","recipe":"keynote","minutes":15}`: one of the recipe's themes that fits the subject, then change only the accent if the subject needs its own colour (see colabo-design). Do not restyle per slide. Use layouts outside the recipe only for a reason.
4. **Build one slide at a time.** One `apply` per slide with a clear label ("Building slide 3: pricing"). Then `render` that slide and look at it. Fix what is wrong before the next slide. Order: the cover first, then the first content slide (it fixes what the accent means; in a shown deck make it the first number slide), then a section slide, then the rest — the deck's face is set before the bulk.
5. **Respect lint.** `apply` returns lint warnings for the slides you touched. Fix overflow, contrast, overlap and off-canvas warnings immediately. The others are judgement calls — fix them unless you have a reason; `vertical-balance`, `weak-hierarchy` and `small-text` mean the slide will look dull, so recompose it (see colabo-design) rather than nudging boxes. Fix warnings on elements you made; for elements the user made, tell them instead of changing them.
6. **Finish with a pass.** `outline` the whole deck (its layouts: no repeats in a row; furniture as the recipe says), `lint` it (no slide argument), `render` any slide you have not looked at since its last change, go through `kb/checklist.md` and fix every line that is a no, then `deck_save` if the user gave a path. If the user wants a file, `export` it (pptx for editing in PowerPoint, pdf for sharing) and pass on the font warning: recipients without the bundled fonts see substitutes unless they install them (`export` with `fonts: true` saves the files and licences beside the PPTX).

## Rules

- Never say a slide is done without having rendered it after your last change.
- Name every element you add (`title`, `subtitle`, `chart-caption`, `step-2`). Same role on two slides → same name, so the user can morph between them later.
- Group elements that belong together (a card's box, icon and caption) with `group` so the user moves them as one; animate the group, not its children (only top-level elements animate or morph). Children keep slide coordinates; groups, tables and charts cannot be rotated.
- `ungroup` puts a group's children back in its place (and drops the group's animations). `add` with `"parent":"<group>"` puts a new element inside that group; `index` is then its z place among the group's children.
- Names are unique across the whole slide, groups and their children included. When you `add` a whole group, children whose names are taken are renamed (`card` → `card-2`); read the outline for the names you got.
- Keep batches small (≤ 15 ops). Big batches are hard for the user to follow and to undo.
- If a call fails with `user_editing`, the user is working on that element — do something else and come back. With `paused_by_user`, stop and wait for them. With `interrupted`, read `outline` again before continuing. With `stale`, the user changed that element (or slide) after you last read it: call `outline` or `slide_get`, keep their change, and redo your edit on top of it.
- If a call fails with `app_timeout`, the rest of the error says what happened. `not run`: it was cancelled in Colabo's queue and will never run; retry it. `still running`: Colabo is still working on it and may finish it; do not resend it — call `outline` (it answers at once, as do `slide_get`, `lint` and `screenshot`) and read its `Running:` line, or the `Finished after app_timeout:` line once it ended. If `render`, `screenshot` or `export` fails with `window_hidden`, the Colabo window is covered or the screen is locked; ask the user to bring it to the front, then retry.
- Do not delete or rewrite things the user made unless they asked. Elements marked `locked` in the outline were locked by the user; leave them in place.
- If `apply` fails with `locked`, ask the user to unlock; you may lock (`"locked":true`) but never unlock.
- The outline's first line (`Viewing: slide 3 [s_x]; selected: ...; editing: ...`) tells you what "this slide" or "this box" means when the user says it.
- Put long explanations in slide `notes` (`updateSlide`), not on the slide. In a shown deck that is most of what you would say: the slide carries `words.target` words, the notes the rest.
- Open fast and close on an action: a cover, then straight to the first idea (no agenda slide in a shown deck under 10 minutes); the last slide says what happens next. Shown decks carry no page numbers, no section labels and no Q&A or thank-you slide.

## Components

- Before hand-building a slide, look for a layout: the `apply` description lists the built-ins in three kinds — whole-slide layouts (cover, statement, section, closing, report page, image layouts: insert on an empty slide), body layouts (under a content title at y 64) and page furniture; `outline` with `components: true` adds the user's own (`my-…`). `insertComponent` it with `text` filled (and `images`, absolute paths, for its image slots), then adjust it like any group (it is an ordinary group, named after the component). A `w` scales it with its type, so render a small one.
- Colabo lays an inserted component's text out with the deck's fonts and steps a slot (with its row, e.g. every `step-N`) to a denser variant and smaller type until it fits, inside the same op. When even the smallest size does not fit, the `apply` result has a `Text fit:` block naming the slot (`op[2] insertComponent "process": slot "step-2" still overflows its box at the smallest size`): shorten that text, split it over two slides or pick a layout with room for it — do not shrink it further by hand.
- Components are a start, not a template. Use one where the content has that shape, change what the content needs, and keep varying layouts; never build a whole deck out of them.
- When you built a group well that the user will reuse (their card, header, chart frame), offer to keep it; `saveComponent` it when they agree or asked, with a plain name. Never save or delete the user's components unasked. For a Figma frame, see colabo-figma.

## Images, tables and charts

The `apply` tool's `ops` description lists every op with an example and the image, table and element fields; read it there rather than guessing.

- Render after adding or replacing images, then export the requested format. The toolbar, canvas file drop and system image paste are also available to the user; the Inspector provides Fit, percentage crop fields and Replace.
- In the editor, double-click a cell to type; Tab/Shift+Tab visits visible cells, Esc selects the cell and a second Esc selects the table. Shift-click extends the cell range. Inspector supplies row/column changes, merge/unmerge, cell fill, header and total rows, lines (grid, between rows, header and foot, none), column alignment, cell padding and current cell text styles. Drag row or column boundaries to resize (one undo per gesture). Native editable tables are exported to PPTX.

### Charts
- `{ type: "chart", kind: "bar" | "line" | "pie", categories: [...], series: [{ name, values: [...] }] }`. Each `values` has one number per category. Optional: `horizontal` (bar), `donut` (pie), `legend`, `labels`, series `color` (bar and line only), `highlight`: category names (those keep the series colour, the rest recede to grey) or series names (those keep their colour, the other series recede, each its own grey).
- A pie (donut too) takes exactly one series; its values must be ≥ 0 and sum to more than 0. Slice colours are automatic and series `color` is ignored.
- Use only numbers the user gave you or that have a source you can name. Never invent figures to fill a chart.
- One message per chart, and put the conclusion in the slide title ("Q4 revenue doubled"), not "Revenue chart".
- After adding a chart, `render` the slide and check the axis and labels read clearly.

## Visual fallback

Prefer `apply` for document changes and keep the outline → apply → render → lint workflow above. When an editor interaction needs the visible UI: `screenshot` → inspect actual coordinates → one `pointer` action → `screenshot` → verify the result. Coordinates are viewport CSS pixels from the top-left; the native title bar is excluded. `move`/`click` use `x,y`, `click` optionally uses `clicks:2`, `drag` uses `from:{x,y},to:{x,y}`, and `type` uses `text` after activating a supported text target. The virtual pointer owns its target and caret without moving the user's OS pointer or taking focus. Native dialogs are unsupported; use deck/export tools for files. Respect pause and physical editing errors as above.
