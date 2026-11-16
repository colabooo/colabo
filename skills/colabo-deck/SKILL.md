---
name: colabo-deck
description: Use when the user asks to make, edit or improve slides, a deck, a presentation or a PPT and the Colabo MCP tools (mcp__colabo__*) are available. Sets the working order for building decks live in the Colabo app.
---

# Building decks in Colabo

The user is watching the Colabo window while you work. Every `apply` is animated with your cursor and is one undo step for them. Work like a careful designer sitting next to them, not like a generator.

## Order of work

1. **Understand before drawing.** Ask (or infer from what they gave you) the audience, the one thing the audience should remember, and the length. If any of these is unclear and matters, ask one short question first.
2. **Outline in text first.** Propose slide titles as a numbered list in chat — one message per slide, written as a sentence that states the point ("Churn fell 18% after onboarding changes"), not a topic label ("Churn"). Wait for a yes or edits unless the user told you to just go.
3. **Set the theme once.** `setTheme` with an accent tied to the subject (see colabo-design). Do not restyle per slide.
4. **Build one slide at a time.** One `apply` per slide with a clear label ("Building slide 3: pricing"). Then `render` that slide and look at it. Fix what is wrong before the next slide.
5. **Respect lint.** `apply` returns lint warnings for the slides you touched. Fix overflow, contrast, overlap and off-canvas warnings immediately. The others are judgement calls — fix them unless you have a reason. Fix warnings on elements you made; for elements the user made, tell them instead of changing them.
6. **Finish with a pass.** `outline` the whole deck, `lint` it (no slide argument), `render` any slide you have not looked at since its last change, then `deck_save` if the user gave a path. If the user wants a file, `export` it (pptx for editing in PowerPoint, pdf for sharing) and mention any font warning.

## Rules

- Never say a slide is done without having rendered it after your last change.
- Name every element you add (`title`, `subtitle`, `chart-caption`, `step-2`). Same role on two slides → same name, so the user can morph between them later.
- Group elements that belong together (a card's box, icon and caption) with `group` so the user moves them as one; animate the group, not its children (only top-level elements animate or morph). Children keep slide coordinates; groups, tables and charts cannot be rotated.
- `ungroup` puts a group's children back in its place (and drops the group's animations). `add` with `"parent":"<group>"` puts a new element inside that group; `index` is then its z place among the group's children.
- Names are unique across the whole slide, groups and their children included. When you `add` a whole group, children whose names are taken are renamed (`card` → `card-2`); read the outline for the names you got.
- Keep batches small (≤ 15 ops). Big batches are hard for the user to follow and to undo.
- If a call fails with `user_editing`, the user is working on that element — do something else and come back. With `paused_by_user`, stop and wait for them. With `interrupted`, read `outline` again before continuing. With `stale`, the user changed that element (or slide) after you last read it: call `outline` or `slide_get`, keep their change, and redo your edit on top of it.
- Do not delete or rewrite things the user made unless they asked. Elements marked `locked` in the outline were locked by the user; leave them in place.
- `apply` refuses with `locked` any op that changes, moves, reorders, regroups or deletes a locked element or anything inside a locked group (and `deleteSlide` of a slide holding one). You may lock (`"locked":true`) but never unlock; ask the user to unlock it. Animations on a locked element are fine.
- The outline's first line (`Viewing: slide 3 [s_x]; selected: ...; editing: ...`) tells you what "this slide" or "this box" means when the user says it.
- Put long explanations in slide `notes` (`updateSlide`), not on the slide.

## Images

- Add an image with `{"op":"add","slide":0,"element":{"type":"image","name":"photo","path":"/absolute/photo.png","x":80,"y":120,"w":640,"h":360,"fit":"cover"}}`. Paths must be absolute and end in `.png`, `.jpg`, `.jpeg`, `.gif` or `.webp`, with matching image bytes. SVG is rejected; WebP is converted to PNG. This is an image-only read channel.
- Without dimensions, images keep their source ratio within 640px. Set `fit` to `cover` (default), `contain` or `fill`. Optional `crop:{l,t,r,b}` uses fractions (0–1), and opposite sides must sum to less than 1.
- Replace an image with `update` props `{"path":"/absolute/new.jpg"}`. Its box, fit, rotation, opacity and crop stay in place. To reuse an imported image, pass the `asset=` id from its outline line as `assetId`; image bytes are stored separately in `.colabo` and shared in PPTX.
- Render after adding or replacing images, then export the requested format. The toolbar, canvas file drop and system image paste are also available to the user; the Inspector provides Fit, percentage crop fields and Replace.

### Tables

- Add `{"op":"add","slide":0,"element":{"type":"table","name":"results","x":280,"y":240}}` for a 3×3 table at 720×240. Text uses 18px, top left, and 8px padding; the default stroke is 1px `muted`.
- `columns` are widths and `rows` are heights in px. `w`/`h` equal their sums; changing the box scales tracks, changing tracks recalculates the box.
- `cells` is a rectangular rows × columns array. Each cell has `paragraphs`, optional `fill`, `verticalAlign` (`top|middle|bottom`), `rowSpan`, `colSpan`. Spans start at the anchor, stay inside the table and never overlap. Covered slots must have `paragraphs: []` and no spans.
- Edit one visible cell with `{"op":"updateCell","target":"results","row":0,"col":0,"props":{"paragraphs":[{"runs":[{"text":"Region"}]}],"fill":"accent1"}}`. Indices are zero based; `props` accepts only paragraphs, fill, verticalAlign. Covered cells cannot be edited.
- Use `update` with the complete `cells` array (and columns/rows when inserting or deleting tracks) for structure and merges. Preserve all nonempty source paragraphs in row-major order in the merged anchor; unmerging retains anchor content. Never remove the final row or column. The same validated op path serves UI and MCP, and invalid batches change nothing.
- In the editor, double-click a cell to type; Tab/Shift+Tab visits visible cells, Esc selects the cell and a second Esc selects the table. Shift-click extends the cell range. Inspector supplies row/column changes, merge/unmerge, cell fill, table stroke and current cell text styles. Drag row or column boundaries to resize (one undo per gesture). Native editable tables are exported to PPTX.

### Charts
- `{ type: "chart", kind: "bar" | "line" | "pie", categories: [...], series: [{ name, values: [...] }] }`. Each `values` has one number per category. Optional: `horizontal` (bar), `donut` (pie), `legend`, `labels`, series `color` (bar and line only).
- A pie (donut too) takes exactly one series; its values must be ≥ 0 and sum to more than 0. Slice colours are automatic and series `color` is ignored.
- Use only numbers the user gave you or that have a source you can name. Never invent figures to fill a chart.
- One message per chart, and put the conclusion in the slide title ("Q4 revenue doubled"), not "Revenue chart".
- After adding a chart, `render` the slide and check the axis and labels read clearly.

## Visual fallback

Prefer `apply` for document changes and keep the outline → apply → render → lint workflow above. When an editor interaction needs the visible UI: `screenshot` → inspect actual coordinates → one `pointer` action → `screenshot` → verify the result. Coordinates are viewport CSS pixels from the top-left; the native title bar is excluded. `move`/`click` use `x,y`, `click` optionally uses `clicks:2`, `drag` uses `from:{x,y},to:{x,y}`, and `type` uses `text` after activating a supported text target. The virtual pointer owns its target and caret without moving the user's OS pointer or taking focus. Native dialogs are unsupported; use deck/export tools for files. Respect pause and physical editing errors as above.
