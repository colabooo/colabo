---
name: colabo-figma
description: Use when the user wants a Figma frame, design or component brought into a Colabo deck ("use my Figma slide", "rebuild this frame in Colabo", a figma.com link) and the Colabo MCP tools (mcp__colabo__*) are available. Rebuilds the frame as editable Colabo elements through the Figma MCP tools.
---

# Figma frames into Colabo

Colabo cannot open Figma files. You read the frame with the Figma MCP tools and rebuild it with `apply`, so the result is ordinary editable text, shapes, images and groups (and exports to PowerPoint the same way). Follow colabo-deck for the working order and colabo-design for the rules; a faithful copy of a frame still has to lint clean.

## Before you start
- Look for Figma tools in your tool list (names like `mcp__figma__…` or `mcp__…figma…__…`). Use what is there; names and arguments differ between the Figma desktop and remote servers and between versions, so go by what each tool's description says it does. The ones you need, by purpose: the **structure** of a node (layer tree with ids, names, types, positions and sizes — often `get_metadata`), its **design details** (text, styles, fills, assets — often `get_design_context`), a **screenshot** of a node (often `get_screenshot`), and the **variables / styles** it uses (often `get_variable_defs`).
- No Figma tools: tell the user to connect Figma's MCP server (from the Figma desktop app or Figma's remote server; see Figma's help for their agent) and restart the agent, then stop. If they only want the look and not editable parts, they can export the frame from Figma as PNG and you place it with an image op (`{"op":"add","slide":0,"element":{"type":"image","name":"figma-frame","path":"/abs/frame.png","x":0,"y":0,"w":1280,"h":720,"fit":"contain"}}`); say plainly that this is a picture, not editable text.
- Get the frame: a figma.com link carries the file key and `node-id` (`node-id=12-345` is node `12:345`); with the desktop server, the user's current selection works too.

## Workflow
1. **Structure first.** Read the frame's layer tree. Note the frame size, every visible layer's box (relative to the frame), its type and layer name. Skip hidden layers.
2. **Screenshot.** Get a screenshot of the frame; it is your reference for the end.
3. **Map** each layer with the table below and plan the boxes: scale the frame to 1280×720 (or into the target box the user named) with one factor `k = min(1280 / frameW, 720 / frameH)`; every x, y, w, h and font size is multiplied by `k`, centred if the aspect differs. Round to whole px. A non-16:9 frame (a phone screen, a card) usually belongs inside a slide at its own aspect, not stretched.
4. **Theme.** If the frame's variables or styles define a palette (background, text, accent…), set it once with `setTheme` (`theme.colors` `bg`, `surface`, `text`, `muted`, `accent1`…, #hex values) and use the tokens. Otherwise use #hex on the elements. Fonts: Pretendard is the only bundled font; keep the Figma family as run `font` only if the user has it installed and wants it, else let the theme font stand in and say so.
5. **Build in small batches** (≤ 15 ops, back to front in z-order, one batch per region: background, then content, then labels). Name elements from layer names in kebab-case (`Hero Title` → `hero-title`); rename "Rectangle 12"-style names to their role. Group what Figma grouped (`group` with the layer's name).
6. **Compare.** `render` the slide and put it next to the Figma screenshot. Check positions, sizes, line breaks, colours and missing layers; fix and render again. Then follow lint (overflow first: Figma's text metrics differ, so a box may need a little more height).
7. **Reuse.** If the user will use the result again (a card, a header, a chart frame), `saveComponent` the top group with a plain name; it is then in their library for every deck (`outline` with `components: true`).

## Mapping
| Figma | Colabo |
|---|---|
| Frame, group, section, auto-layout | Absolute boxes at the computed positions (auto-layout resolves to fixed boxes; padding and gaps become coordinates). A frame with a fill or stroke → a `rect` shape behind its children; then `group` them |
| Text | `text` element: one paragraph per line break or paragraph, runs for mixed styles: `size` (×k), `bold` (weight ≥ 600), `italic`, `underline`, `color`; `align` from text-align. Vertical trim differs, so allow ~10% extra box height |
| Rectangle | `rect`, or `roundRect` / `radius` for corner radius (×k; Colabo has one radius for all corners) |
| Ellipse | `ellipse`; Line → `line` with `stroke {color, width}` |
| Solid fill / stroke | `fill`, `stroke {color, width}`; a fill with opacity → `#rrggbbaa` or element `opacity` |
| Drop shadow | `shadow {color, blur, x, y}` only if it carries meaning (colabo-design); other effects are dropped |
| Image fill, photo, complex vector, boolean, mask, gradient, blur, blend mode | Export that node as a PNG and place it as an `image` at its box. Use the asset files the Figma tools give you (download them to a local absolute path as their description says); SVG is refused by Colabo, so a vector needs a PNG: from the tools if they offer one, or ask the user to export that layer as PNG from Figma |
| Component instance | Rebuild what it shows; Colabo has no instance link. Save it with `saveComponent` if it repeats |
| Variables, colour styles | Theme tokens via `setTheme` when they form a palette, else #hex |
| Hidden layers, prototype links, constraints, interactions | Leave out |

## Say what did not carry over
After the compare step, tell the user in one short list what is approximate or missing, for example: fonts substituted, gradients or effects baked into images (no longer editable), per-corner radii averaged, auto-layout no longer responsive, text that rewrapped. Do not claim a pixel-perfect copy.

## Rules
- Never invent content to fill gaps in the frame; leave a marked placeholder and say so.
- Keep each element editable when Colabo has a matching type; use an image only for what it cannot draw.
- If the frame breaks colabo-design (tiny text, low contrast, three equal cards), rebuild it faithfully first, then point out the problem and offer the fix instead of silently redesigning it.
