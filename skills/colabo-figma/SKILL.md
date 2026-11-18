---
name: colabo-figma
description: Use when the user wants a Figma frame, design or component brought into a Colabo deck ("use my Figma slide", "rebuild this frame in Colabo", a figma.com link) and the Colabo MCP tools (mcp__colabo__*) are available. Rebuilds the frame as editable Colabo elements, from Figma's MCP tools when the agent has them, otherwise from a PNG of the frame and Figma's copied CSS.
---

# Figma frames into Colabo

Colabo cannot open Figma files. You read the frame's layers and rebuild them with `apply`, so the result is ordinary editable text, shapes and groups that export to PowerPoint the same way. Follow colabo-deck for the working order and colabo-design for the rules.

## Get the frame
Two inputs are needed: the **layers** (type, name, box relative to the frame, text, font size, weight, line height, colours, back-to-front order) and a **picture** of the frame to compare against.

- **With Figma MCP tools** (names like `mcp__figma__…`; they differ between servers and versions, so go by each description): the structure of a node (layer tree with boxes), its design details (text, styles, fills), a screenshot, and its variables. A figma.com link carries the file key and `node-id` (`node-id=12-345` is node `12:345`). Figma's local desktop MCP server needs a Dev or Full seat on a paid plan (on the free Starter plan Figma shows an upgrade dialog instead); the remote server must be connected to the agent by the user. Never accept upgrade or payment dialogs for the user.
- **Without them** (the common case), ask the user for:
  1. the frame as a PNG at 1x (Export panel at 1x, or right-click → Copy/Paste as → Copy as PNG, which is 2x: scale it down), saved to a path they give you;
  2. the frame selected → right-click → Copy/Paste as → **CSS (all layers)** pasted into chat or a file (Korean UI: 복사 형식 → CSS(모든 레이어)). It needs no Dev Mode. Each block is one layer, back to front, headed by its layer name in a comment, with `left`, `top`, `width`, `height` relative to the frame, `font-*`, `line-height`, `color` and `background` (fill). "Copy as SVG" helps only for vector shapes: its text is outlined to paths.
  Without the CSS, a layer list (type, name, x, y, w, h, text, size, weight, colours) works the same. With only the PNG you can measure boxes from it, but say the result is approximate.
- If you can operate the user's desktop and they agree, you may select the frame and run those copy commands yourself. Read only: select, zoom and copy; never edit their file.
- Leave out hidden layers. Groups, auto-layout and nested frames: check every box against the PNG, since nesting is easy to misread.

## Map
- **Scale** with one factor `k = min(1280 / frameW, 720 / frameH)` (1440×810 → 0.8889, 1920×1080 → 0.6667), centred if the aspect differs. Multiply x, y, w, h, font sizes, radii and stroke widths by `k` (strokes at least 1). Keep one decimal; fractional boxes and sizes render and export fine, and rounding a 12.9 px size to 13 shifts every line end.
- **Text, vertically.** Colabo text boxes have no inset and draw each line 1.2 × size tall with the glyphs centred, as Figma centres them in its `line-height` L. For a single line put the box at `y' = k · (y + (L − 1.2 · size) / 2)`; it then lands within 1 px of Figma. Height `h = 1.2 · size' · lines + 2`.
- **Text, horizontally.** A box that exactly hugs its text in Figma (auto width) gets the room it could use (up to the column edge or the next element); a fixed-width box keeps `k · w`. `align` from `text-align`; a label centred on a circle stays a separate text element with the circle's box, `align: center` and `verticalAlign: middle`: shape text is inset 9.6 px each side, so "HF" in a 36 px circle would wrap.
- **Font.** Use the theme font (Pretendard, bundled) unless the Figma family is one of Colabo's bundled fonts (Inter, Geist, JetBrains Mono, Paperlogy, MaruBuri, Instrument Serif, Black Han Sans): then set it as the theme's heading (`setTheme` fonts.heading, titles with run `font: "heading"`) when the frame uses it for titles, or as run `font` otherwise; a font without a bundled match takes the bundled one with the same role, and you tell the user. Do not name other Figma fonts (the app would fall back to a system font and the PPTX would name a missing font). Weight → `weight` (100–900) when the font has it, else the nearest; line height → paragraph `lineHeight` = line-height / font size; letter spacing → run `tracking` = letter-spacing % × 10. Pretendard runs narrower than Figma: Latin about 6% narrower than Inter, Korean about 13% narrower than Figma's Hangul fallback (Inter has no Hangul). So lines end earlier and multi-line text may wrap later; Korean wraps by whole words (keep-all, also in PPTX). Where line breaks matter, make the box about 0.88 · k · w or break into paragraphs where Figma broke.
- **Shapes.** Rectangle → `rect` (`roundRect` + `radius` for corners; one radius only). A rectangle 1–2 px thick (rule, divider, underline) → a `line` through its middle: horizontal `x' = k·x, y' = k·(y + h/2), w' = k·w, h' = 0`, vertical likewise, `stroke {color, width}`. Ellipse → `ellipse`. Line → `line`. A frame or group with a fill → a `rect` behind its children.
- **Images and vectors.** Image fills, photos, complex vectors, gradients, masks, blurs and blend modes: a PNG of that node at its box (`image`, absolute path). SVG is refused. Ask the user to export that layer as PNG if your tools cannot.
- **Colour.** If the frame keeps to a small palette (background, text, a muted grey, one accent, a light rule grey), set it once with `setTheme` and `theme.colors` only (`bg`, `text`, `muted`, `accent1`, `surface` for the light grey; no `preset`, so the font stays): the slide then uses tokens, re-themes as a component and exports as PowerPoint theme colours. Text on an accent fill → `bg`. One-off colours stay #hex. With no clear palette, use #hex throughout and say so. Translucent fills → `#rrggbbaa` or `opacity`.
- **Names.** Name by role in kebab-case, never by content: Figma names text layers after their text ("두 회사" → `title`), and shapes "Rectangle"/"Ellipse" (→ `rule`, `divider`, `nvidia-badge`). The same role on two slides gets the same name, so they can morph.
- **Structure.** Add back to front (the CSS order), ≤ 15 ops per `apply`. Group what belongs together even if Figma did not (a badge and its label, a column), with a role name. Put the source in the slide `notes` ("Rebuilt from Figma frame '02 · 두 회사'").

## Compare
`render` the slide and compare it with the frame PNG, then fix and render again until boxes, sizes, colours and line breaks agree within about 2 px. Ways to compare:
- In Colabo: add the PNG on top (`{"type":"image","name":"figma-overlay","path":"/abs/frame.png","x":0,"y":0,"w":1280,"h":720,"fit":"fill","opacity":0.5}`), `render`, read the doubled edges, then `delete` it.
- With Python and Pillow: scale the PNG to 1280×720, make an RGB image of the render's grey in red and the frame's grey in green and blue (red = only in Figma, cyan = only in Colabo), next to the two originals; the ink bounding box per line gives width ratios.
Do not chase glyph-width differences that come from the font; fix positions, sizes, colours, wrapping and missing layers.

## Lint on someone else's design
`apply` lints what you built. Fix warnings the import caused: overflow, off-canvas, overlap, and near-align you introduced by rounding. Warnings that are the design itself (`small-text` and `text-density` from a dense design scaled down, `contrast` of a brand colour, `weak-hierarchy`, `vertical-balance`, near-align from a deliberate optical offset) stay: rebuild faithfully, then list them for the user with the fix you would make (for example a darker accent for AA contrast, body text at 24 px) and apply it only if they agree.

## Say what did not carry over
After the compare, tell the user in one short list what is approximate or missing: the font substitution and its narrower set (when the Figma font is not bundled), per-corner radii, effects and gradients baked into images, auto-layout and constraints (now fixed boxes), component instances (now plain groups), and any text that rewrapped. Do not claim a pixel-perfect copy.

## Reuse
If the user will reuse a block (a card, a header, a comparison), `saveComponent` its group with a plain name, when they agree or asked. Insert it into a deck with a dark preset and `render` once: tokens re-theme (a `bg` label on an `accent1` badge stays readable), but a `surface` hairline almost disappears on a dark background.

## Rules
- Never invent content to fill gaps in the frame; leave a marked placeholder and say so.
- Keep each element editable when Colabo has a matching type; use an image only for what it cannot draw. If the user only wants the look, place the PNG as one image and say plainly that it is a picture, not editable text.
- If the frame breaks colabo-design, rebuild it faithfully first, then point out the problem and offer the fix instead of silently redesigning it.
