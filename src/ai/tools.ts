// The MCP tool catalog `colabo mcp` advertises in tools/list. mcp.rs serves src/shared/tools.json, rendered
// from this file by `npm run gen:tools`; tools.test.ts fails when that file is stale or the examples drift.
import contract from "../shared/contract.json";
import { THEMES } from "../core/themes";
import { BUILTIN_COMPONENTS, slotsOf } from "../core/components";

const tool = <N extends string>(name: N, description: string, properties: object = {}, required: string[] = [], extra: object = {}) => ({
  name,
  description,
  inputSchema: { type: "object", properties, required, ...extra },
});

const slideRef = { type: ["string", "integer"], description: "Slide id or 0-based index" };
const coordinate = { type: "number", minimum: 0 };
const point = { type: "object", properties: { x: coordinate, y: coordinate }, required: ["x", "y"], additionalProperties: false };

export const APPLY_OPS = String.raw`Array of ops, applied in order. Every op with an example:
- add text (optional "index" = z-order insert position, default on top): {"op":"add","slide":0,"element":{"type":"text","name":"title","x":80,"y":64,"w":1120,"h":120,"paragraphs":[{"runs":[{"text":"Q3 results","size":56,"bold":true}]}]}}
- add shape: {"op":"add","slide":0,"element":{"type":"shape","geometry":"rect","x":80,"y":240,"w":400,"h":240,"fill":"accent1","radius":0}} — geometry: rect | roundRect | ellipse | triangle | line; stroke: {color, width}; fill defaults to accent1, or none when you give a stroke (an outline); shadow: {color, blur, x, y} (px; color usually a translucent #hex such as #00000040); shapes may also have paragraphs and verticalAlign (top | middle | bottom, default middle). Shape text is inset 9.6px left/right and 4.8px top/bottom (PowerPoint's default; a line's label has none); for more room, group a text element inside the shape.
- add image: {"op":"add","slide":0,"element":{"type":"image","name":"photo","path":"/absolute/photo.png","x":80,"y":240,"w":400,"h":240,"fit":"cover"}} — PNG, JPEG, GIF and WebP only; path must be absolute with matching extension and magic bytes. WebP is converted to PNG, SVG is rejected. Omitted dimensions keep the original aspect ratio within 640px. fit: cover (default) | contain | fill. crop: {l,t,r,b}, each 0–1; l+r and t+b must each be less than 1. Use update props {"path":"/absolute/replacement.jpg"} to replace an image, preserving its box, crop and fit. Imported bytes live in the .colabo archive, outside deck JSON; assetId reuses an already imported image.
- add table: {"op":"add","slide":0,"element":{"type":"table","name":"results","x":280,"y":240}} — defaults to 3×3, 720×240. columns are column widths and rows are row heights (px); w/h are their sums. cells is rows.length × columns.length, each cell {paragraphs, fill?, verticalAlign?, rowSpan?, colSpan?}. Merged regions may not overlap or extend outside the table; covered cells must have paragraphs:[] and no spans. Text defaults to 18px, top left, with 8px margins; stroke defaults to {color:"muted",width:1}. update w/h scales tracks; update columns/rows recomputes w/h. To change structure/merge, update the full columns/rows/cells together; preserve nonempty paragraphs in the merged anchor. Do not delete the last row or column.
- updateCell: {"op":"updateCell","target":"results","row":0,"col":0,"props":{"paragraphs":[{"runs":[{"text":"Region"}]}],"fill":"accent1","verticalAlign":"middle"}} — zero-based visible anchor only, never a covered cell; props may contain paragraphs, fill, verticalAlign. AI and UI use the same validation and failed batches are atomic.
- update: {"op":"update","target":"title","props":{"y":80}} — target = element id or name (pass slide if the name exists on several slides); a prop set to null removes it; id and type cannot be changed.
- delete: {"op":"delete","target":"e_ab12cd"}
- reorder: {"op":"reorder","target":"title","index":0} (index = z-order, 0 = back)
  delete and reorder also accept "slide" to disambiguate a name used on several slides.
- group: {"op":"group","targets":["card-1","card-2"],"name":"cards"} — targets on one slide with the same parent (optional "slide"); the group takes the topmost target's z place and its id is in Created; the targets' animations are removed. ungroup: {"op":"ungroup","target":"cards"} — children go back to the group's place; its animations are removed. Groups nest. Children keep slide coordinates; a group's x/y/w/h is the union of its children: update x/y moves them all, w/h scales them (font sizes stay). Groups, tables and charts cannot be rotated (PowerPoint draws tables and charts unrotated); groups have no children prop in update. add with "parent":"cards" puts an element inside a group ("index" is then within the group); add may also take a whole {"type":"group","children":[...]}. delete/reorder/update work on children (reorder index within the parent); deleting a group's last child deletes the group. Animation targets and morph pairs are top-level elements only (animate the group, not a child).
- insertComponent: {"op":"insertComponent","slide":0,"component":"quote","x":80,"y":240,"w":960,"text":{"quote-text":"The words, as they were said","attribution":"Name, role"}} — adds a ready-made group (its id is in Created; it is an ordinary group afterwards, named by the built-in id or by the name the user gave their component). x, y default to the component's own place; w scales it keeping the aspect, type included (render to check a small one); text fills text slots (child names), keeping each slot's style, "\n" starts a paragraph. Optional name and index (z place). Colours are theme tokens, so a component takes this deck's theme. Look for a fitting component before hand-building a common pattern, but vary layouts across slides. Built-in components (id: what it is; size; text slots): ${BUILTIN_COMPONENTS.map((c) => `${c.id} (${c.use}; ${c.w}×${c.h} at ${c.x},${c.y}; ${slotsOf(c).join(", ")})`).join("; ")}. The user's own components (ids my-…) and this list with places: outline with components: true.
- saveComponent: {"op":"saveComponent","target":"pricing-card","name":"Pricing card"} — saves an element (usually a group you built well and the user will reuse) to the user's component library, kept across decks with its images; the result names the new my-… id. The deck does not change and it is no undo step. name: 1–60 characters, no control characters.
- addSlide: {"op":"addSlide","index":1,"background":"bg"}
- deleteSlide: {"op":"deleteSlide","slide":2}
- duplicateSlide: {"op":"duplicateSlide","slide":0} — copies a slide (new ids, same element names) — the starting point for a morph; optional "index" (default: right after the source). The new slide id is in Created. Animations and the transition are copied too — usually setAnimations [] on the copy before morphing.
- moveSlide: {"op":"moveSlide","slide":"s_x","index":0}
- updateSlide: {"op":"updateSlide","slide":0,"props":{"background":"surface","notes":"..."}}
- setAnimations: {"op":"setAnimations","slide":0,"animations":[{"target":"title","kind":"entrance","effect":"fade"},{"target":"step-1","kind":"entrance","effect":"float","trigger":"withPrevious","delay":100}]} — replaces the slide's whole list, in playback order; pass an animation's existing id to keep it (animation ids are shown by slide_get). kind: entrance | emphasis | exit. effect: entrance/exit → appear, fade, fly, wipe, zoom, float; emphasis → pulse, spin, grow. from (fly, wipe): left | right | top | bottom. trigger: onClick (default) | withPrevious (starts with the previous item, plus its own delay) | afterPrevious (starts after everything before it in that click has finished, plus its own delay). delay/duration in ms (delay default 0; duration default 500, appear 0).
- setTransition: {"op":"setTransition","slide":1,"transition":{"effect":"morph","duration":700}} — effect none | fade | push | wipe | morph; morph animates elements with the same name from the previous slide; from for push/wipe. duration in ms (default 400; morph 700, none 0).
- setTheme with a built-in theme: {"op":"setTheme","preset":"harbor","theme":{"colors":{"accent1":"#2ab3a3"}}} — preset sets bg, surface, text, muted, accent1–3 and fonts (tokens you added stay); optional theme then overrides parts of it. Start from the preset whose mood fits the subject and change the accent only if the subject needs it. Presets: ${THEMES.map((p) => `${p.id} (${p.mood})`).join("; ")}.
- setTheme without preset merges into the current theme: {"op":"setTheme","theme":{"colors":{"accent1":"#0f766e"},"fonts":{"body":"Pretendard"}}} — all text in the app uses fonts.body unless a run sets font; fonts.heading only goes into the exported PPTX theme, so give title runs "font" to change their face.
Element fields: id (generated), name (unique per slide, groups included; optional, defaults to text-1, shape-1, …), x, y, w, h (default 64, 64, 400, 100), rotation (deg), opacity (0–1), locked (set by the user; you may set locked:true but never unlock — any op that would change, reorder, group, ungroup or delete a locked element, anything inside a locked group, a group holding one, or a slide holding one fails with "locked: '<name>' is locked by the user; …"; setAnimations on it is fine). Text: paragraphs[{align: left|center|right, runs[{text, bold, italic, underline, color, size, font}]}], verticalAlign top|middle|bottom. Colors are theme tokens (bg, surface, text, muted, accent1, or any token you add with setTheme) or #hex; setTheme color values must be #hex.
Validated atomically before anything changes; if playback is stopped by the user midway, earlier ops stay applied and the error says so. A batch is one undo step for the user. Errors start with op[i] (the failing op index) and usually suggest the fix. The result lists the created ids, a deck summary (slide count, deleted slides) and the outline of only the slides this batch changed, added or moved; call outline to see the rest.`;

export const TOOLS = [
  tool("deck_new", "Start a new empty deck (fails with unsaved_changes if the current deck has unsaved edits; save first or ask the user)."),
  tool("deck_open", "Open a .colabo file.", { path: { type: "string", description: "Absolute path ending in .colabo" } }, ["path"]),
  tool("deck_save", "Save the deck to a .colabo file. path is required the first time. Once the document has a path, saving to a different path writes a copy; the user's document keeps its own path. Replacing another existing file requires overwrite: true, which replaces it permanently; pass it only with the user's explicit OK.", {
    path: { type: "string", description: "Absolute local path ending in .colabo" },
    overwrite: { type: "boolean", description: "Permanently replace an existing file other than the current deck; only with the user's explicit OK" },
  }),
  tool("outline", "Compact text listing of every slide and element (ids, names, boxes, text, locked, image asset ids). The first line says which slide the user is viewing and what they have selected or are editing — use it for \"this slide\" or \"the selected box\". Answers at once, even while an earlier call is still running; then a \"Running:\" line names that call (apply with its op progress), and a \"Finished after app_timeout:\" line reports, once, how a call that timed out ended. Cheap; call it before editing. With components: true it lists the component library instead: built-in and the user's own components (id, name, place, size, text slots) for insertComponent.", {
    components: { type: "boolean", description: "true: list the component library instead of the deck" },
  }),
  tool("slide_get", "Full JSON of one slide. slide = slide id or 0-based index.", { slide: slideRef }, ["slide"]),
  tool("apply", "Apply a batch of edit ops to the deck, animated with your cursor.", {
    ops: { type: "array", items: { type: "object" }, description: APPLY_OPS },
    label: { type: "string", description: "Short present-tense description shown next to your cursor, e.g. 'Adding title'" },
  }, ["ops", "label"]),
  tool("lint", "Design checks for one slide (id or 0-based index) or the whole deck: overflow, contrast, overlap, off-canvas, alignment near-misses, font count, AI-default palette, emoji bullets, text density, vertical balance (content stopping high with the bottom empty), weak hierarchy (big title over only small text, no focal element), small main text (most words at 18px or less). apply already returns these for the slides you changed; call it with no slide before declaring a deck done.", { slide: slideRef }),
  tool("render", "PNG of a slide (default: the slide the user is viewing). Use it to check your work visually. With transition it shows a still of the transition into the slide, played by the presenter's own animation and paused there: render with transition 0.25, 0.5 and 0.75 to check a morph. With path it also writes the PNG there (e.g. to add it with an image op), under export's path and overwrite rules.", {
    slide: slideRef,
    step: { type: "integer", minimum: 0, description: "step = number of clicks (0 = state on entering the slide); omit to see every element." },
    transition: { type: "number", minimum: 0, maximum: 1, description: "Progress 0–1 of the transition into this slide from the one before it (0 = start, 1 = end); not with step" },
    path: { type: "string", description: "Absolute file path ending in .png to also write the image to" },
    overwrite: { type: "boolean", description: "With path: replace the file if it already exists (default false: refuse)" },
  }),
  tool("pointer", "Operate the editor with a virtual pointer in viewport CSS pixels, origin top-left, excluding the native title bar. Actions own a separate virtual target and caret; they never move the OS pointer or take physical focus. Native dialogs are unsupported. Prefer apply for document changes. Returns after the visible action and commit complete; user pause, presenting and physical edits take priority.", {}, [], {
    oneOf: [
      { type: "object", properties: { action: { type: "string", enum: ["move"] }, x: coordinate, y: coordinate }, required: ["action", "x", "y"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["click"] }, x: coordinate, y: coordinate, clicks: { type: "integer", enum: [1, 2] } }, required: ["action", "x", "y"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["drag"] }, from: point, to: point }, required: ["action", "from", "to"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["type"] }, text: { type: "string", maxLength: contract.maxRequestBytes - 64 } }, required: ["action", "text"], additionalProperties: false },
    ],
  }),
  tool("screenshot", "PNG of the visible webview viewport, including editor panels and virtual cursor, in viewport CSS pixels with origin top-left; native title bar excluded. Read-only, including while paused or presenting. Inspect actual coordinates before pointer actions; prefer apply for document changes. Native dialogs are unsupported. With path it also writes the PNG there (e.g. to put the app on a slide with an image op), under export's path and overwrite rules.", {
    path: { type: "string", description: "Absolute file path ending in .png to also write the image to" },
    overwrite: { type: "boolean", description: "With path: replace the file if it already exists (default false: refuse)" },
    chrome: { type: "boolean", description: "false leaves out selection frames, hover outlines, guides, the AI cursor and its follow frame (default true)" },
  }, [], { additionalProperties: false }),
  tool("export", "Write the deck as .pptx (editable, with animations, transitions and morph), .pdf (optionally one page per click step) or .png (one slide). Use when the user asks for a file; the path must be absolute and its extension must match the format. An existing file is never replaced unless you pass overwrite: true (ask the user first).", {
    format: { type: "string", enum: contract.exportFormats },
    path: { type: "string", description: "Absolute file path ending in .pptx, .pdf or .png" },
    steps: { type: "boolean", description: "pdf only: one page per click step instead of one per slide" },
    slide: { type: ["string", "integer"], description: "png only: slide id or 0-based index (default: the slide the user is viewing)" },
    overwrite: { type: "boolean", description: "Replace the file if it already exists (default false: refuse)" },
  }, ["format", "path"]),
];

export type ToolName = (typeof TOOLS)[number]["name"];
