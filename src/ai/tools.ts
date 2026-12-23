// The MCP tool catalog `colabo mcp` advertises in tools/list. mcp.rs serves src/shared/tools.json, rendered
// from this file by `npm run gen:tools`; tools.test.ts fails when that file is stale or the examples drift.
import contract from "../shared/contract.json";
import { THEMES } from "../core/themes";
import { BUILTIN_COMPONENTS, imageSlotsOf, slotsOf, type Component } from "../core/components";
import { PLAIN_COMPONENTS } from "../core/components/plain";
import { RECIPES } from "../core/recipes";
import { FONTS, weightsOf } from "../fonts/registry";

// Ids and slots only: what each layout is for is in the colabo-design skill (kb/layouts.md), places, scale designs and
// limits in outline components: true. Numbered families are folded ("item-1…11"). apply lists the plain layouts' slots;
// every other layout's are in the colabo-deck skill's kb/ops.md (LAYOUT_SLOTS, kept equal by tools.test.ts).
const fold = (slots: string[]) => {
  const out: string[] = [], seen = new Map<string, number[]>();
  for (const s of slots) { const k = s.replace(/\d+/, "#"); if (k === s) out.push(s); else { if (!seen.has(k)) { seen.set(k, []); out.push(k); } seen.get(k)!.push(Number(/\d+/.exec(s)![0])); } }
  return out.map((s) => (seen.has(s) ? s.replace("#", seen.get(s)!.length > 1 ? `${Math.min(...seen.get(s)!)}…${Math.max(...seen.get(s)!)}` : String(seen.get(s)![0])) : s));
};
const list = (cs: Component[]) =>
  cs.map((c) => {
    const images = imageSlotsOf(c), drawn = c.data ? slotsOf(c).filter((s) => c.keep?.test(s)) : [];
    // A data layout's numbered cells are drawn from its data slot: said apart from the slots to fill.
    if (drawn.length) return `${c.id} (fill ${fold(slotsOf(c).filter((s) => !drawn.includes(s))).join(", ")}; drawn from ${c.data}: ${fold(drawn).join(", ")}, change one with update)`;
    return `${c.id} (${fold(slotsOf(c)).join(", ")}${images.length ? `; images ${fold(images).join(", ")}` : ""})`;
  }).join("; ");
const PLAIN = new Set(PLAIN_COMPONENTS.map((c) => c.id));
const KINDS = [["Whole-slide layouts", "slide"], ["Body layouts", undefined], ["Page furniture", "furniture"]] as const;
export const LAYOUT_SLOTS = KINDS.map(([label, k]) => `- ${label}: ${list(BUILTIN_COMPONENTS.filter((c) => c.kind === k && !PLAIN.has(c.id)))}.`).join("\n");

const tool = <N extends string>(name: N, description: string, properties: object = {}, required: string[] = [], extra: object = {}) => ({
  name,
  description,
  inputSchema: { type: "object", properties, required, ...extra },
});

const slideRef = { type: ["string", "integer"], description: "Slide id or 0-based index (results say both: slide 5 … index 4)" };
const deckGuard = { type: "string", description: "The document you expect open: its path, or its id (d_…) from outline's File line. With another one open the call is refused (wrong_deck) and nothing is done. Pass it on every call" };
const coordinate = { type: "number", minimum: 0 };
const point = { type: "object", properties: { x: coordinate, y: coordinate }, required: ["x", "y"], additionalProperties: false };
const target = { type: "object", properties: { element: { type: "string", minLength: 1 }, anchor: { type: "string", enum: ["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"] } }, required: ["element"], additionalProperties: false };

export const APPLY_OPS = String.raw`Array of ops, applied in order. "target" is an element's id or name; pass "slide" (id or 0-based index) when the name is on several slides. A prop set to null removes it. Colours: theme tokens (bg, surface, text, muted, accent1–3, or one added with setTheme) or #hex. Every op with an example:
- add (optional "index" = z place, default on top; "parent":"<group>" adds inside a group): text {"op":"add","slide":0,"element":{"type":"text","name":"title","x":80,"y":64,"w":1120,"h":80,"paragraphs":[{"lineHeight":1.05,"runs":[{"text":"Q3 revenue doubled","size":56,"font":"heading","tracking":-10}]}]}}. Text is paragraphs[{align, lineHeight, list (bullet | dash | number), runs[{text, bold, weight, italic, underline, color, size, font, tracking, field}]}]; font "heading" or "mono" is the theme's; "role" (title, lead, body, bullets, statement, chart-title, note, caption, label, source) styles it as the components do. Shape {"op":"add","slide":0,"element":{"type":"shape","geometry":"rect","x":80,"y":240,"w":400,"h":240,"fill":"accent1","radius":0}} (rect | roundRect | ellipse | triangle | line; stroke {color, width}). Image {"op":"add","slide":0,"element":{"type":"image","name":"photo","path":"/absolute/photo.png","x":80,"y":240,"w":400,"h":240,"fit":"cover"}} (absolute path: PNG, JPEG, GIF or WebP). Chart {"op":"add","slide":0,"element":{"type":"chart","kind":"bar","categories":["Q1","Q2","Q3"],"series":[{"name":"Revenue","values":[12,18,26]}],"highlight":["Q3"],"x":80,"y":176,"w":760,"h":440}} (bar | line | pie; one value per category). Table {"op":"add","slide":0,"element":{"type":"table","name":"results","x":280,"y":240}}.
- updateCell: {"op":"updateCell","target":"results","row":0,"col":0,"props":{"paragraphs":[{"runs":[{"text":"Region"}]}],"fill":"accent1","verticalAlign":"middle"}}
- update: {"op":"update","target":"title","props":{"y":80}}; id and type cannot change. props.text replaces the words and keeps the style (in a plain layout the layout is laid out again around them), "\n" starts a paragraph: {"op":"update","target":"headline","props":{"text":"New head message\nsecond line"}}. props.paragraphs keeps what its runs leave unset ("exact":true replaces them as given); props.style lays run fields over every run; scaleText: true with a new w scales the type.
- delete: {"op":"delete","target":"e_ab12cd"}
- reorder: {"op":"reorder","target":"title","index":0} (z-order, 0 = back)
- group: {"op":"group","targets":["card-1","card-2"],"name":"cards"}; ungroup: {"op":"ungroup","target":"cards"}
- insertComponent: {"op":"insertComponent","slide":0,"component":"quote","x":80,"y":240,"w":960,"text":{"quote-text":"The words, as they were said","attribution":"Name, role"}} adds a ready-made group. text fills slots by name ("\n" starts a paragraph), images fills image slots with absolute paths. A required slot left out fails; a slot left out is not drawn. Fill every item in one call. "replace":"<group>" (a group is named after its layout) re-runs one on the slide in its place, keeping what the call leaves out (a plain layout's bars, table or sources too): never delete and re-insert. Plain layouts (the default deck; slots to fill): ${list(BUILTIN_COMPONENTS.filter((c) => PLAIN.has(c.id)))}. Other built-ins, ${KINDS.map(([label, k]) => `${label.toLowerCase()}: ${BUILTIN_COMPONENTS.filter((c) => c.kind === k && !PLAIN.has(c.id)).map((c) => c.id).join(", ")}`).join("; ")}; their slots: outline {"components":true,"all":true}.
- saveComponent: {"op":"saveComponent","target":"pricing-card","name":"Pricing card"}
- addSlide: {"op":"addSlide","index":1,"background":"bg"}
- deleteSlide: {"op":"deleteSlide","slide":2}
- duplicateSlide: {"op":"duplicateSlide","slide":0}
- holdSizes: {"op":"holdSizes"}
- stepRun: {"op":"stepRun","slide":3,"steps":[{"focus":["item-1"]},{"focus":["item-2"]}]}
- moveSlide: {"op":"moveSlide","slide":"s_x","index":0}
- updateSlide: {"op":"updateSlide","slide":0,"props":{"background":"surface","notes":"..."}}
- setAnimations: {"op":"setAnimations","slide":0,"animations":[{"target":"title","kind":"entrance","effect":"fade","trigger":"withPrevious"}]} (replaces the slide's list)
- setTransition: {"op":"setTransition","slide":1,"transition":{"effect":"morph","duration":700}}
- setTheme: {"op":"setTheme","preset":"noir","recipe":"keynote","theme":{"colors":{"accent1":"#b8e65a"}}}; without preset it merges into the current theme; setTheme colours must be #hex. Presets: ${THEMES.map((p) => `${p.id} (${p.mood})`).join("; ")}. Recipes: ${RECIPES.map((r) => `${r.id} (${r.use}; ${r.scale} type; themes ${r.themes.join("/")}; ≤ ${r.words} words a slide)`).join("; ")}.
Bundled fonts (weights): ${FONTS.map((f) => `${f.family} (${weightsOf(f).join("/")}${f.faces.some((x) => x.italic) ? ", italic" : ""}${f.hangul === 0 ? "; Latin only, Hangul in Pretendard" : f.hangul < 11172 ? `; ${f.hangul} Hangul syllables, titles only` : ""})`).join(", ")}.
An op on a locked element fails; never unlock. An insert whose text does not fit is skipped and named; any other error refuses the batch. One undo step.
Every op in full: the colabo-deck skill, kb/ops.md.`;

export const TOOLS = [
  tool("deck_new", "Start a new empty deck; the answer names its document id. Fails with unsaved_changes if the open deck has unsaved edits: save first or ask the user (an empty deck with only its theme set does not count, unless its undo or redo holds work, which a save does not keep, or it is a recovered draft)."),
  tool("deck_open", "Open a .colabo file.", { path: { type: "string", description: "Absolute path ending in .colabo" } }, ["path"]),
  tool("deck_save", "Save the deck to a .colabo file; path is required the first time. Once it has a path, a different path only writes a copy: the open document stays under its own path and later calls go to it. Replacing another existing file needs overwrite: true.", {
    path: { type: "string", description: "Absolute local path ending in .colabo" },
    overwrite: { type: "boolean", description: "Permanently replace an existing file other than the current deck: only with the user's explicit OK" },
    deck: deckGuard,
  }),
  tool("outline", "Compact text listing of every slide and element (ids, names, boxes, text, locked, image asset ids). The first line says which slide the user is viewing and what they have selected or are editing — use it for \"this slide\" or \"the selected box\". Answers at once, even while an earlier call is still running; then a \"Running:\" line names that call (apply with its op progress), and a \"Finished after app_timeout:\" line reports, once, how a call that timed out ended. The last line says where the deck is saved, whether it has unsaved changes, and the open document's id (File: /path/deck.colabo; unsaved changes; document d_ab12cd). Cheap; call it before editing. With components: true it lists the component library instead: built-in and the user's own components (id, name, place, size, text slots) for insertComponent.", {
    components: { type: "boolean", description: "true: list the component library instead of the deck (in a plain deck the other built-ins by id only)" },
    all: { type: "boolean", description: "With components: every built-in with its slots" },
  }),
  tool("slide_get", "Full JSON of one slide.", { slide: slideRef }, ["slide"]),
  tool("apply", "Apply a batch of edit ops to the deck, animated with your cursor. A new deck starts on theme plain and recipe plain: build it with the plain-* layouts (insertComponent) unless the user asks for another style, and put each slide's sources in its notes (updateSlide notes) and the deck's sources on a closing plain-sources slide.", {
    ops: { type: "array", items: { type: "object" }, description: APPLY_OPS },
    label: { type: "string", description: "Short present-tense description shown next to your cursor, e.g. 'Adding title'" },
    sheet: { type: "boolean", description: "true: also answer with the sheet image, as render gives it" },
    deck: deckGuard,
  }, ["ops", "label"]),
  tool("undo", "Take back the last apply as one step, as the user's undo does (they can redo it). Refused unless it is the document's last change and has this label: after an edit or undo by the user, or an apply from another session (a reconnect counts) or with no label. The answer says what is as it was. Repeat with the label before it to go further back.", {
    label: { type: "string", description: "The label of the apply to undo" },
    deck: deckGuard,
  }, ["label"]),
  tool("lint", "Design checks for one slide or the whole deck, read from the deck's data (it does not see the picture: render and look as well). One line per finding: - [rule] slide N [id] index i \"name\" [element id]: what is wrong and what to do. apply's answer already lists them for the slides it changed; call it with no slide for a deck opened from a file or a full check. \"No issues.\" means no rule fired, not that the slides look right", { slide: slideRef }),
  tool("render", "PNG of a slide (default: the one the user is viewing). sheet: true gives the whole deck on one image: the cheap way to look at it; render one slide only to look closer. transition (0 to 1) shows a still of the transition into the slide (0.25, 0.5 and 0.75 to check a morph). path also writes the PNG, under export's path and overwrite rules. render_incomplete: an image or the background did not paint in time (nothing is returned; the deck is fine): render again.", {
    slide: slideRef,
    sheet: { type: "boolean", description: "true: up to 24 slides on one image, from slide (default the first)" },
    step: { type: "integer", minimum: 0, description: "step = number of clicks (0 = state on entering the slide); omit to see every element." },
    transition: { type: "number", minimum: 0, maximum: 1, description: "Progress 0–1 of the transition into this slide from the one before it (0 = start, 1 = end); not with step" },
    path: { type: "string", description: "Absolute file path ending in .png to also write the image to" },
    overwrite: { type: "boolean", description: "With path: replace the file if it already exists (default false: refuse)" },
    deck: deckGuard,
  }),
  tool("pointer", "Operate the editor with a virtual pointer in viewport CSS pixels, origin top-left, native title bar excluded. move and click also take target {element: id from outline, anchor (default center)}: the app points at that element where it is now, opens its slide, clicks a part of a group itself, and fails with element_not_found, not_visible, locked or wrong_tool saying why and what to do. It has its own target and caret: it never moves the OS pointer or takes focus. Native dialogs are unsupported. Prefer apply for document changes. Returns once the action is done; the user's pause, presenting and edits come first.", {}, [], {
    oneOf: [
      { type: "object", properties: { action: { type: "string", enum: ["move"] }, x: coordinate, y: coordinate }, required: ["action", "x", "y"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["click"] }, x: coordinate, y: coordinate, clicks: { type: "integer", enum: [1, 2] } }, required: ["action", "x", "y"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["drag"] }, from: point, to: point }, required: ["action", "from", "to"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["type"] }, text: { type: "string", maxLength: contract.maxRequestBytes - 64 } }, required: ["action", "text"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["move"] }, target }, required: ["action", "target"], additionalProperties: false },
      { type: "object", properties: { action: { type: "string", enum: ["click"] }, target, clicks: { type: "integer", enum: [1, 2] } }, required: ["action", "target"], additionalProperties: false },
    ],
  }),
  tool("screenshot", "PNG of the visible webview viewport (editor panels and virtual cursor in, native title bar out), in pointer's coordinates. Read-only, also while paused or presenting. Look here before pointer actions. With path it also writes the PNG there, under export's path and overwrite rules.", {
    path: { type: "string", description: "Absolute file path ending in .png to also write the image to" },
    overwrite: { type: "boolean", description: "With path: replace the file if it already exists (default false: refuse)" },
    chrome: { type: "boolean", description: "false leaves out selection frames, hover outlines, guides, the AI cursor and its follow frame (default true)" },
  }, [], { additionalProperties: false }),
  tool("export", "Write the deck as .pptx (editable, with animations, transitions and morph), .pdf, .png (one slide) or .mp4 (1920×1080, 30 fps H.264, no sound: the deck played through as the presenter plays it). An mp4 with builds takes minutes: the call answers app_timeout while the export goes on, of the deck as it was; other calls run meanwhile (yours once this one has answered) and outline says how far it is and when it is done. Use when the user asks for a file; the path must be absolute and its extension must match the format. Pass overwrite: true only after asking the user. Offer fonts: true when a pptx result warns that fonts are not embedded.", {
    format: { type: "string", enum: contract.exportFormats },
    path: { type: "string", description: "Absolute file path ending in .pptx, .pdf, .png or .mp4" },
    steps: { type: "boolean", description: "pdf only: one page per click step instead of one per slide" },
    slide: { type: ["string", "integer"], description: "png only: slide id or 0-based index (default: the slide the user is viewing)" },
    hold: { type: "number", minimum: 0.5, maximum: 30, description: "mp4 only: seconds each click state stays on screen, its animations included (default 3)" },
    overwrite: { type: "boolean", description: "Replace the file if it already exists (default false: refuse)" },
    deck: deckGuard,
    fonts: { type: "boolean", description: "pptx only: also save the bundled font files the deck uses (static TTF/OTF per weight) and their licences to <name>-fonts/ beside the PPTX, for the recipient to install (files of the same name there are replaced)" },
  }, ["format", "path"]),
];

export type ToolName = (typeof TOOLS)[number]["name"];
