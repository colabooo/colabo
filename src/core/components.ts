// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered below once read. Inserted copies are ordinary groups.
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { z } from "zod";
import { imageExt, type Asset } from "./assets";
import { MB, readAssets, unzipCapped } from "./file";
import { ElementSchema, HexColor, type Element, type ImageEl, type Paragraph, type Run, type ShapeEl, type TextEl, type Theme } from "./model";
import { CELL_RUN_SIZE, RUN_SIZE } from "./textLayout";
import { keepGrid } from "./table";
import { normalize, walk } from "./tree";

/** Elements in slide coordinates; x·y·w·h is their union: the default place and the design size.
 * `colors` is the saving deck's palette, for tokens the inserting deck lacks. `use` is agent-facing (built-ins). */
export type Component = { id: string; name: string; x: number; y: number; w: number; h: number; elements: Element[]; colors?: Record<string, string>; use?: string;
  /** Older slot names (built-ins): a value's lines go one per listed slot, the rest into the last. */
  aliases?: Record<string, string[]>;
  /** Built-ins: "slide", a whole-slide layout with its own title; "furniture", small text in the head and foot bands
   * of content slides; else a body under a slide title. */
  kind?: "slide" | "furniture" };

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The type roles' Latin line heights and their Korean ones (spec v2 §2): Hangul needs more room between lines.
const KO_LINE: Record<string, number> = { "0.95": 1.2, "1": 1.2, "1.05": 1.3, "1.1": 1.3, "1.2": 1.4, "1.35": 1.45, "1.4": 1.55 };

const box = (elements: Element[]) => {
  const { x, y, w, h } = normalize([{ id: "", name: "box", type: "group", x: 0, y: 0, w: 0, h: 0, children: elements }])[0];
  return { x, y, w, h };
};

// Built-in parts. Only bg, surface, text, muted and accent1 (every built-in theme and newDeck() set them), one accent at
// most, radius ≤ 8 (images 12). Type goes by role (spec v2 §2): display, title and number runs use the theme's heading
// font ("heading", at its weight), labels the theme's mono ("mono"), the rest the body. Body parts sit under a 56px
// title at y 64 and fill the space below it; `slide` ones are a whole slide with their own title. components.test.ts
// lints each alone on a slide under every theme.
const at = (name: string, x: number, y: number, w: number, h: number) => ({ id: "", name, x, y, w, h });
type Style = Omit<Run, "text"> & { lh?: number; align?: Paragraph["align"] };
const text = (name: string, x: number, y: number, w: number, h: number, value: string, style: Style = {}, extra: Partial<TextEl> = {}): TextEl => {
  const { lh, align, ...run } = style;
  return { ...at(name, x, y, w, h), type: "text", paragraphs: value.split("\n").map((t): Paragraph => ({ ...(align && { align }), ...(lh && { lineHeight: lh }), runs: [{ text: t, ...run }] })), ...extra };
};
const rect = (name: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "rect", fill, ...extra });
const line = (name: string, x: number, y: number, w: number, h: number, color = "muted", width = 1): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color, width } });
const dot = (name: string, x: number, y: number, d: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, d, d), type: "shape", geometry: "ellipse", fill, ...extra });
/** An empty image slot (insertComponent `images` fills it). */
const image = (name: string, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl =>
  ({ ...at(name, x, y, w, h), type: "image", fit: "cover", ...extra });
// A short right-pointing arrow centred on y: a line and a triangle turned 90° as its head.
const arrow = (name: string, x: number, y: number, w: number, color = "muted"): ShapeEl[] => [
  line(name, x, y, w - 10, 0, color, 2),
  // 14 px tall so its box edge is clearly apart from the line's y (lint near-align).
  { ...at(`${name}-head`, x + w - 14, y - 7, 14, 14), type: "shape", geometry: "triangle", fill: color, rotation: 90 },
];

// Type roles (spec v2 §2). Line heights and tracking are the Latin ones; a fill with Hangul takes the Korean ones.
const display = (size: number, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 0.95, ...more });
const title = (size = 56, more: Style = {}): Style => ({ font: "heading", size, tracking: -10, lh: 1.05, ...more });
const number = (size = 96, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 1, ...more });
const lead = (size = 28, more: Style = {}): Style => ({ size, weight: 600, lh: 1.2, ...more });
const body = (size = 24, more: Style = {}): Style => ({ size, lh: 1.4, ...more });
const label = (size = 16, more: Style = {}): Style => ({ font: "mono", size, weight: 500, color: "muted", lh: 1.2, ...more });
const caption = (size = 18, more: Style = {}): Style => ({ size, color: "muted", lh: 1.35, ...more });

const def = (id: string, name: string, use: string, elements: Element[], opts: { aliases?: Record<string, string[]>; kind?: Component["kind"] } = {}): Component =>
  ({ id, name, use, ...box(elements), elements, ...(opts.aliases && { aliases: opts.aliases }), ...(opts.kind && { kind: opts.kind }) });
const cols = (n: number, gap: number) => Array.from({ length: n }, (_, i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap));
const n3 = [0, 1, 2], n4 = [0, 1, 2, 3];

// A number slot's placeholder set as a fill would set it (unit at half size).
const unitText = (el: TextEl): TextEl => ({ ...el, paragraphs: withText(el.paragraphs, el.paragraphs[0].runs[0].text, { unit: true }) });
const metricGrid = (n: 2 | 3 | 4): Element[] => {
  // 2 and 3 side by side, set low enough that a one-line label leaves as much room below as the title leaves above
  // and a three-line one still clears the source; 4 as 2 × 2 (it fills the slide already).
  const row = n === 2 ? 272 : 288;
  const cells = n === 4 ? [[80, 192], [656, 192], [80, 416], [656, 416]] : cols(n, 48).map((x) => [x, row]);
  const w = n === 3 ? 342 : 544, size = n === 4 ? 96 : n === 3 ? 112 : 144, examples = ["38%", "1.2억", "4.6×", "12곳"];
  return [
    ...cells.flatMap(([x, y], i) => [
      line(`rule-${i + 1}`, x, y, w, 0, "text", 2),
      unitText(text(`metric-${i + 1}`, x, y + 16, w, size * 1.25, examples[i], number(size, i === 0 ? { color: "accent1" } : {}))),
      text(`label-${i + 1}`, x, y + 36 + size * 1.25, w, n === 4 ? 64 : 120, "What this number measures", body(24, { color: "muted" })),
    ]),
    text("source", 80, 636, 1120, 28, "Source: name, date", caption(16)),
  ];
};

export const BUILTIN_COMPONENTS: Component[] = [
  // ---- whole-slide layouts: the deck's skeleton (open, turn, prove, close) ----
  def("cover", "Cover", "title set large and low, subtitle, hairline, meta lines", [
    text("label", 80, 30, 1120, 24, "Event or series name", label()),
    text("title", 80, 184, 1080, 320, "A title that says\nwhat this is about", display(112), { verticalAlign: "bottom" }),
    text("subtitle", 80, 532, 960, 44, "One line on who it is for and why now", lead(28, { weight: 500, color: "muted" })),
    line("rule", 80, 624, 1120, 0, "text", 1),
    text("meta-left", 80, 644, 560, 24, "Presenter, team", label(16, { color: "text" })),
    text("meta-right", 640, 644, 560, 24, "Month 2027", label(16, { color: "text", align: "right" })),
  ], { kind: "slide" }),
  def("cover-image", "Cover with image", "cover with an image filling the right half", [
    image("image", 720, 0, 560, 720),
    text("label", 80, 30, 560, 24, "Event or series name", label()),
    text("title", 80, 176, 576, 336, "A title that says what this is about", display(80), { verticalAlign: "bottom" }),
    text("subtitle", 80, 536, 576, 64, "One line on who it is for", lead(24, { weight: 500, color: "muted" })),
    line("rule", 80, 624, 576, 0, "text", 1),
    text("meta-left", 80, 644, 576, 24, "Presenter · Month 2027", label(16, { color: "text" })),
  ], { kind: "slide" }),
  def("statement", "Statement", "one claim at display size; label above, one supporting line", [
    text("label", 80, 112, 1040, 24, "Context", label()),
    text("claim", 80, 152, 1080, 400, "One claim, said plainly, that the room should remember", display(88, { lh: 1 }), { verticalAlign: "middle" }),
    text("support", 80, 584, 880, 64, "One sentence of evidence or what follows from it", body(24, { color: "muted" })),
  ], { kind: "slide" }),
  def("split-image", "Image half", "image fills the right half; title and short text left", [
    image("image", 640, 0, 640, 720),
    text("label", 80, 136, 496, 24, "Context", label()),
    text("title", 80, 176, 496, 176, "A short title for what the picture shows", title(48)),
    text("body", 80, 384, 496, 208, "Two or three sentences that say what to notice in the picture and why it matters", body(24)),
  ], { kind: "slide" }),
  def("section", "Section", "section opener on the slide background; big number in the accent", [
    text("number", 80, 96, 400, 136, "01", number(128, { color: "accent1" })),
    text("title", 80, 304, 1080, 200, "Section title", display(96), { verticalAlign: "bottom" }),
    line("rule", 80, 536, 1120, 0, "text", 1),
    // What the section covers, on the grid's three columns under the rule (the first at the title's left edge).
    ...cols(3, 48).map((x, i) => text(`next-${i + 1}`, x, 560, 341, 72, ["What comes first", "What comes next", "Where it ends"][i], body(22, { color: "muted" }))),
  ], { kind: "slide" }),
  def("section-panel", "Section divider", "louder section opener on a full-bleed text-colour panel (or accent1)", [
    rect("panel", 0, 0, 1280, 720, "text"),
    text("number", 80, 96, 400, 136, "01", number(128, { color: "bg" })),
    text("title", 80, 304, 1080, 240, "Section title", display(96, { color: "bg" }), { verticalAlign: "bottom" }),
    text("subtitle", 80, 576, 1080, 64, "What this section covers", body(24, { color: "bg" })),
  ], { kind: "slide" }),
  def("closing", "Closing", "last slide: the sentence to remember, then who / what / when rows", [
    text("message", 80, 112, 1080, 232, "The one sentence the audience should leave with", title(56), { verticalAlign: "bottom" }),
    line("rule", 80, 392, 1120, 0, "text", 2),
    ...n3.flatMap((i) => [
      text(`who-${i + 1}`, 80, 412 + i * 64, 208, 44, ["Team", "Owner", "Everyone"][i], label(16, { color: "text", weight: 700 }), { verticalAlign: "middle" }),
      text(`step-${i + 1}`, 320, 412 + i * 64, 640, 44, ["What they do next", "The decision we need", "When we meet again"][i], body(28, { lh: 1.2 }), { verticalAlign: "middle" }),
      text(`when-${i + 1}`, 1000, 412 + i * 64, 200, 44, "Date", body(24, { color: "muted", align: "right", lh: 1.2 }), { verticalAlign: "middle" }),
      line(`rule-${i + 1}`, 80, 464 + i * 64, 1120, 0, "muted", 1),
    ]),
    text("contact", 80, 644, 1120, 32, "name@company.com", caption(18)),
  ], { kind: "slide" }),
  def("report-page", "Report page", "Korean report/IR page: section label, topic title, head message, body, source, page number", [
    text("section-label", 80, 30, 760, 24, "1. Section", label(14, { color: "text", weight: 700 })),
    text("page-number", 1120, 666, 80, 24, "", label(14, { align: "right", field: "slideNumber" })),
    text("title", 80, 60, 1120, 60, "Topic of this page", title(40)),
    text("headline", 80, 132, 1120, 72, "The conclusion of this page in one sentence, with the number that proves it", lead(26, { weight: 700, color: "accent1", lh: 1.3 })),
    line("rule", 80, 220, 1120, 0, "text", 2),
    text("body", 80, 244, 1120, 368, "First finding, in a line\nSecond finding, with its figure\nThird finding", body(24, { lh: 1.6 })),
    text("source", 80, 666, 960, 24, "Source: name, date", caption(14)),
  ], { kind: "slide" }),
  def("screenshot", "Screenshot", "a real product screen large on a surface band, cropped at the foot", [
    text("title", 80, 56, 760, 120, "What this screen lets you do", title(44, { lh: 1.1 })),
    text("caption", 880, 64, 320, 96, "One line on what to look at", caption(18)),
    rect("band", 0, 192, 1280, 528, "surface"),
    image("image", 160, 224, 960, 496, { radius: 12, stroke: { color: "muted", width: 1 } }),
  ], { kind: "slide" }),
  // ---- body layouts, under a slide title ----
  def("metric-grid", "Numbers", "three key numbers over hairlines, each with what it measures; source", metricGrid(3)),
  def("metric-grid-2", "Two numbers", "two key numbers", metricGrid(2)),
  def("metric-grid-4", "Four numbers", "four key numbers, 2 × 2", metricGrid(4)),
  def("chart-focus", "Chart with takeaway", "bar chart with one highlighted category beside its takeaway; replace the placeholder data", [
    { ...at("chart", 80, 176, 760, 440), type: "chart", kind: "bar", categories: ["A", "B", "C", "D"], labels: true, highlight: ["D"],
      series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }] },
    text("takeaway", 880, 192, 320, 216, "What the chart shows, as a sentence", lead(32, { weight: 700, lh: 1.2 })),
    text("note", 880, 424, 320, 168, "One line on why it matters", body(22)),
    text("source", 880, 604, 320, 28, "Source: name, date", caption(16)),
  ]),
  def("bento", "Bento", "feature or results summary: a hero tile and four tiles, one in the accent", [
    rect("hero", 80, 168, 552, 308, "surface", { radius: 8 }),
    text("hero-title", 112, 200, 488, 152, "The main thing, in a few words", title(40)),
    text("hero-body", 112, 368, 488, 84, "One or two sentences about it", body(22)),
    // 2 × 1, two 1 × 1 and a 4 × 1 band: every tile 146 high, so short lines fill them evenly.
    ...([[648, 168, 552, 146, "accent1"], [648, 330, 268, 146, "surface"], [932, 330, 268, 146, "surface"], [80, 492, 1120, 148, "surface"]] as const).flatMap(([x, y, w, h, fill], i) => [
      rect(`tile-${i + 1}`, x, y, w, h, fill, { radius: 8 }),
      text(`tile-${i + 1}-title`, x + 24, y + 22, w - 48, 36, ["Second point", "Third", "Fourth", "Fifth point"][i], lead(24, fill === "accent1" ? { color: "bg" } : {})),
      text(`tile-${i + 1}-body`, x + 24, y + 66, w - 48, h - 88, "A short line", body(20, fill === "accent1" ? { color: "bg" } : {})),
    ]),
  ]),
  def("label-list", "Label and list", "heading left, three or four parallel points right", [
    text("heading", 80, 176, 480, 280, "What the points have in common", title(48)),
    ...n4.flatMap((i) => [
      line(`rule-${i + 1}`, 640, 176 + i * 120, 560, 0, i === 0 ? "text" : "muted", i === 0 ? 2 : 1),
      text(`item-${i + 1}`, 640, 190 + i * 120, 560, 40, ["First point", "Second point", "Third point", "Fourth point"][i], lead(28)),
      text(`item-${i + 1}-body`, 640, 236 + i * 120, 560, 56, "One sentence that explains it", body(20, { color: "muted" })),
    ]),
  ]),
  // Step and year numbers at display size above the track (under 64px, which lint reads as a key number wanting a
  // source), the row set a little below the middle of the space under the title: one line of description leaves about
  // as much room below as the title leaves above, four lines still end above the source line.
  def("process", "Steps", "four steps in order, the current one in the accent", [
    ...cols(4, 32).flatMap((x, i) => [
      text(`num-${i + 1}`, x, 264, 256, 72, `0${i + 1}`, number(56, { tracking: -10, ...(i === 0 ? {} : { color: "muted" }) })),
      line(`track-${i + 1}`, x, 352, 256, 0, i === 0 ? "accent1" : "text", i === 0 ? 4 : 2),
      text(`step-${i + 1}`, x, 368, 256, 96, ["Define the problem", "Try two fixes", "Measure both", "Roll out the winner"][i], title(32, { lh: 1.2 }), { verticalAlign: "bottom" }),
      text(`step-${i + 1}-body`, x, 476, 256, 144, "What this step involves", body(22, { color: "muted" })),
    ]),
  ]),
  def("timeline-years", "Timeline", "five years or dates on an axis, the current span marked", [
    line("axis", 80, 428, 1120, 0, "text", 1),
    rect("now", 80, 420, 208, 8, "accent1"),
    ...[0, 1, 2, 3, 4].flatMap((i) => [
      text(`year-${i + 1}`, 80 + i * 228, 332, 208, 80, String(2025 + i), number(60, { tracking: -10, ...(i === 0 ? {} : { color: "muted" }) })),
      text(`event-${i + 1}`, 80 + i * 228, 460, 208, 160, "What happens that year", body(22, i === 0 ? {} : { color: "muted" })),
    ]),
  ], { aliases: Object.fromEntries(n4.map((i) => [`date-${i + 1}`, [`year-${i + 1}`]])) }),
  def("team", "Team", "three or four people: photo, name, role", [
    ...cols(4, 32).flatMap((x, i) => [
      image(`photo-${i + 1}`, x, 200, 256, 256, { radius: 8 }),
      text(`name-${i + 1}`, x, 476, 256, 36, "Name Surname", lead(24)),
      text(`role-${i + 1}`, x, 516, 256, 64, "Role, one line", body(20, { color: "muted" })),
    ]),
  ]),
  def("quote-portrait", "Quote with portrait", "quotation beside the speaker's photo", [
    image("photo", 0, 0, 448, 720),
    text("quote-text", 528, 112, 672, 416, "The exact words, as the person said them, short enough to read aloud", title(44, { lh: 1.2 }), { verticalAlign: "bottom" }),
    line("mark", 528, 564, 48, 0, "accent1", 4),
    text("attribution", 528, 584, 672, 72, "Name\nRole, organisation", body(20, { color: "muted" })),
  ], { kind: "slide" }),
  def("image-full", "Full image", "image across the slide above a caption band", [
    image("image", 0, 0, 1280, 640),
    text("caption", 80, 660, 840, 40, "What and where this is", caption(18, { color: "text" }), { verticalAlign: "middle" }),
    text("label", 920, 660, 280, 40, "Credit or date", label(14, { align: "right" }), { verticalAlign: "middle" }),
  ], { kind: "slide" }),
  def("image-grid", "Image grid", "three examples, a 4:3 image and caption each", [
    ...cols(3, 48).flatMap((x, i) => [
      image(`image-${i + 1}`, x, 176, 342, 256),
      text(`caption-${i + 1}`, x, 450, 342, 36, "Name of the example", lead(24)),
      text(`sub-${i + 1}`, x, 492, 342, 52, "What it shows, one line", caption(18)),
    ]),
  ]),
  def("matrix-2x2", "2 × 2 matrix", "positioning on two axes; ours a larger accent dot", [
    line("x-axis", 160, 404, 960, 0, "muted", 1),
    line("y-axis", 640, 168, 0, 472, "muted", 1),
    text("x-label", 880, 412, 240, 24, "Axis label →", label(16, { align: "right" })),
    text("y-label", 656, 168, 200, 24, "↑ Axis label", label(16)),
    ...([[160, 184, "left"], [880, 184, "right"], [160, 604, "left"], [880, 604, "right"]] as const).map(([x, y, align], i) =>
      text(`q${i + 1}`, x, y, 240, 32, ["Quadrant one", "Quadrant two", "Quadrant three", "Quadrant four"][i], body(20, { align, color: "muted" }))),
    dot("us", 840, 248, 28, "accent1"),
    text("us-label", 888, 240, 180, 44, "Us", lead(28, { weight: 700 }), { verticalAlign: "middle" }),
    ...([[320, 300], [440, 520], [760, 520]] as const).flatMap(([x, y], i) => [
      dot(`item-${i + 1}`, x, y, 16, "text"),
      text(`item-${i + 1}-label`, x + 32, y - 12, 176, 40, `Option ${["A", "B", "C"][i]}`, body(22), { verticalAlign: "middle" }),
    ]),
  ]),
  def("feature-matrix", "Feature comparison", "features against us and two alternatives (● / –)", [
    text("head-feature", 80, 184, 400, 24, "Feature", label(16)),
    ...["Us", "Option A", "Option B"].map((h, j) => text(`head-${j + 1}`, 520 + j * 240, 184, 200, 24, h, label(16, { align: "center", ...(j === 0 && { color: "accent1", weight: 700 }) }))),
    line("head-rule", 80, 224, 1120, 0, "text", 2),
    ...n4.flatMap((i) => [
      text(`feature-${i + 1}`, 80, 244 + i * 80, 400, 40, ["First capability", "Second capability", "Third capability", "Fourth capability"][i], body(24)),
      ...[0, 1, 2].map((j) => text(`mark-${i + 1}-${j + 1}`, 520 + j * 240, 244 + i * 80, 200, 40, j === 0 || (i + j) % 2 ? "●" : "–", j === 0 ? title(28, { align: "center", lh: 1.2 }) : body(24, { align: "center", color: "muted", lh: 1.2 }), { verticalAlign: "middle" })),
      line(`rule-${i + 1}`, 80, 304 + i * 80, 1120, 0, "muted", 1),
    ]),
  ]),
  // ---- kept from v1, set in the type roles ----
  def("big-number", "Big number", "one key figure at display size, what it measures, source", [
    unitText(text("number", 80, 176, 1120, 264, "00%", number(200, { color: "accent1" }))),
    line("rule", 80, 464, 1120, 0, "text", 2),
    text("caption", 80, 488, 1120, 96, "What the number measures, in one sentence", body(36, { lh: 1.2 })),
    text("source", 80, 600, 1120, 28, "Source: name, date", caption(18)),
  ]),
  def("quote", "Quote", "a short quotation large under an accent quotation mark", [
    text("mark", 56, 240, 112, 264, "“", display(200, { color: "accent1", tracking: 0, lh: 0.8 })),
    text("quote-text", 176, 296, 1024, 176, "The exact words, as the person said them, kept short enough to read aloud", title(48, { lh: 1.2 })),
    line("rule", 176, 520, 40, 0, "text", 2),
    text("attribution", 232, 504, 968, 32, "Name, role", body(24, { color: "muted", lh: 1.2 })),
  ]),
  def("comparison", "Two columns", "two options side by side, the second on a panel", [
    rect("right-panel", 640, 192, 560, 392, "surface", { radius: 4 }),
    ...["left", "right"].flatMap((side, i) => {
      const x = i ? 680 : 80, w = i ? 480 : 512;
      return [
        text(`${side}-title`, x, 220, w, 52, ["Option A", "Option B"][i], title(36, { lh: 1.2 })),
        line(`${side}-rule`, x, 296, w, 0, "text", 2),
        ...n3.flatMap((r) => [
          text(`${side}-${r + 1}`, x, 310 + r * 88, w, 60, ["First difference", "Second difference", "Third difference"][r], body(24, { lh: 1.2 }), { verticalAlign: "middle" }),
          ...(r < 2 ? [line(`${side}-rule-${r + 1}`, x, 384 + r * 88, w, 0)] : []),
        ]),
      ];
    }),
  ], { aliases: { "left-body": ["left-1", "left-2", "left-3"], "right-body": ["right-1", "right-2", "right-3"] } }),
  def("callout", "Callout", "one point not to miss, large on a text-colour panel", [
    rect("panel", 80, 216, 1120, 320, "text", { radius: 4 }),
    text("heading", 128, 248, 1024, 168, "The one thing to remember, said in a sentence", title(56, { color: "bg", lh: 1.2 }), { verticalAlign: "bottom" }),
    text("body", 128, 440, 1024, 64, "One sentence on why it matters", body(24, { color: "bg", lh: 1.2 })),
  ]),
  def("spec-list", "Key–value list", "four label–value rows", [
    line("top-rule", 80, 216, 1120, 0, "text", 2),
    ...n4.flatMap((i) => [
      text(`key-${i + 1}`, 80, 250 + i * 88, 336, 32, "Label", body(24, { color: "muted", lh: 1.2 })),
      text(`value-${i + 1}`, 448, 236 + i * 88, 752, 52, "Value", title(36, { lh: 1.2 })),
      line(`rule-${i + 1}`, 80, 304 + i * 88, 1120, 0),
    ]),
  ]),
  def("before-after", "Before and after", "two states; the after side larger, on a panel, in the accent", [
    line("before-rule", 80, 248, 416, 0),
    text("before-label", 80, 288, 416, 32, "Before", body(24, { color: "muted", lh: 1.2 })),
    text("before", 80, 336, 416, 144, "How it was, in a short sentence", body(36, { color: "muted", lh: 1.2 })),
    ...arrow("arrow", 520, 384, 56, "text"),
    rect("after-panel", 600, 248, 600, 272, "surface", { radius: 4 }),
    text("after-label", 640, 288, 520, 32, "After", body(24, { weight: 700, color: "accent1", lh: 1.2 })),
    text("after", 640, 336, 520, 144, "How it is now, in a short sentence", title(36, { lh: 1.2 })),
  ]),
  def("agenda", "Agenda", "contents list of five numbered sections", [
    ...[0, 1, 2, 3, 4].flatMap((i) => [
      text(`number-${i + 1}`, 80, 208 + i * 80, 64, 52, String(i + 1), number(36, { tracking: 0, lh: 1.2, color: i === 0 ? "accent1" : "muted" })),
      text(`item-${i + 1}`, 176, 208 + i * 80, 1024, 52, ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i], title(36, { lh: 1.2 })),
      line(`rule-${i + 1}`, 176, 272 + i * 80, 1024, 0),
    ]),
  ]),
  // ---- page furniture: the same small text in the same place on every content slide ----
  def("page-furniture", "Page furniture", "section name, deck name, slide number", [
    text("section-label", 80, 30, 520, 24, "Section name", label(14)),
    text("deck-name", 700, 30, 500, 24, "Deck name", label(14, { align: "right" })),
    text("page-number", 1120, 666, 80, 24, "", label(14, { align: "right", field: "slideNumber" })),
  ], { kind: "furniture" }),
  def("agenda-tracker", "Section tracker", "the deck's sections across the top, the current one in the text colour", [
    ...[0, 1, 2, 3, 4].map((i) => text(`item-${i + 1}`, 80 + i * 224, 30, 208, 24, ["Context", "Findings", "Proposal", "Cost", "Next steps"][i], label(14, i === 0 ? { color: "text", weight: 700 } : {}))),
  ], { kind: "furniture" }),
];

// v1 ids that were redrawn under a new one: an insert by the old id gets the new design.
const RENAMED: Record<string, string> = { "section-title": "section-panel", "chart-takeaway": "chart-focus", steps: "process", timeline: "timeline-years" };

// ---- the user's library, registered by src/editor/library.ts once read from disk ----
const mine = new Map<string, Component>();
export const userComponents = () => [...mine.values()].sort((a, b) => a.name.localeCompare(b.name));
export const putUserComponent = (c: Component) => void mine.set(c.id, c);
export const dropUserComponent = (id: string) => void mine.delete(id);
export const getComponent = (id: string) => BUILTIN_COMPONENTS.find((c) => c.id === (RENAMED[id] ?? id)) ?? mine.get(id);
export const componentIds = () => [...BUILTIN_COMPONENTS.map((c) => c.id), ...mine.keys()];
// Ids of library files that could not be read: a new component must not take (and overwrite) them.
const reserved = new Set<string>();
export const reserveComponentId = (id: string) => void reserved.add(id);
export const takenComponentIds = () => [...componentIds(), ...reserved];
/** Image assets the library holds, kept when a deck is replaced. */
export const componentAssets = () => [...mine.values()].flatMap((c) => walk(c.elements).flatMap(({ el }) => (el.type === "image" && el.assetId ? [el.assetId] : [])));

/** Names of the parts whose text an insert can fill: text elements and shapes with text. */
export const slotsOf = (c: Component) =>
  walk(c.elements).flatMap(({ el }) => (el.type === "text" || (el.type === "shape" && el.paragraphs?.length) ? [el.name] : []));

/** Names of the image children an insert can fill (`images`): empty slots and images alike. */
export const imageSlotsOf = (c: Component) => walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [el.name] : []));

/** `p` set for Hangul: the Korean line height of its role, no letter spacing wider than 0 or tighter than −10. */
export function koreanType(p: Paragraph): Paragraph {
  const lineHeight = p.lineHeight === undefined ? undefined : KO_LINE[String(p.lineHeight)] ?? p.lineHeight;
  const runs = p.runs.map((r) => (r.tracking === undefined ? r : { ...r, tracking: Math.min(0, Math.max(-10, r.tracking)) || undefined }));
  return { ...p, ...(lineHeight !== undefined && { lineHeight }), runs: runs.map(({ tracking, ...r }) => (tracking ? { ...r, tracking } : r)) };
}

/** "38%" → "38" and "%" at half size; "1.2억", "$4.2M", "2,400만 원" alike. Null when there is no unit after the digits. */
export function splitUnit(t: string): [string, string] | null {
  const m = /^(\D{0,2}?[\d.,]*\d)\s*([^\d.,\s].{0,5})$/u.exec(t.trim());
  return m ? [m[1], m[2]] : null;
}

/** `ps` with its text replaced by `value` (lines are paragraphs, or paragraphs given as such), in the first paragraph's
 * alignment and line height and the first run's style, runs keeping what they set themselves; a slide-number field
 * stays behind (the text is the caller's). Hangul takes the Korean line height and tracking (koreanType); with `unit`
 * (a number slot) a unit after the digits is set at half size. */
export function withText(ps: Paragraph[], value: string | Paragraph[], opts: { unit?: boolean } = {}): Paragraph[] {
  const { text: _t, field: _f, ...style } = ps[0]?.runs[0] ?? { text: "" };
  const { align, lineHeight } = ps[0] ?? {};
  const base = { ...(align && { align }), ...(lineHeight !== undefined && { lineHeight }) };
  const half = style.size === undefined ? undefined : Math.round(style.size * 5) / 10;
  const lines: Paragraph[] = typeof value === "string"
    ? value.split("\n").map((t) => {
      const u = opts.unit && half ? splitUnit(t) : null;
      return { ...base, runs: u ? [{ ...style, text: u[0] }, { ...style, text: u[1], size: half }] : [{ ...style, text: t }] };
    })
    : value.map((p) => ({ ...base, ...p, runs: p.runs.map((r) => ({ ...style, ...r })) }));
  // A number keeps its Latin line height: one line, and a row of numbers shares one baseline whatever the unit.
  const text = lines.flatMap((p) => p.runs.map((r) => r.text)).join("");
  return HANGUL.test(text) && !opts.unit ? lines.map(koreanType) : lines;
}

/** Every colour field of `el` (and its children) mapped through `f`. */
export function mapColors(el: Element, f: (c: string) => string): Element {
  const runs = (ps: Paragraph[]) => ps.map((p) => ({ ...p, runs: p.runs.map((r) => (r.color ? { ...r, color: f(r.color) } : r)) }));
  switch (el.type) {
    case "group": return { ...el, children: el.children.map((c) => mapColors(c, f)) };
    case "text": return { ...el, paragraphs: runs(el.paragraphs) };
    case "shape": return {
      ...el,
      ...(el.fill && { fill: f(el.fill) }),
      ...(el.stroke && { stroke: { ...el.stroke, color: f(el.stroke.color) } }),
      ...(el.shadow && { shadow: { ...el.shadow, color: f(el.shadow.color) } }),
      ...(el.paragraphs && { paragraphs: runs(el.paragraphs) }),
    };
    case "table": return {
      ...el,
      ...(el.stroke && { stroke: { ...el.stroke, color: f(el.stroke.color) } }),
      cells: el.cells.map((row) => row.map((c) => ({ ...c, ...(c.fill && { fill: f(c.fill) }), paragraphs: runs(c.paragraphs) }))),
    };
    case "chart": return { ...el, series: el.series.map((s) => (s.color ? { ...s, color: f(s.color) } : s)) };
    case "image": return el.stroke ? { ...el, stroke: { ...el.stroke, color: f(el.stroke.color) } } : el;
  }
}

/** `el` with every run's size times `k` (to 0.1 px); a run without one starts from the default size. */
export function scaleType(el: Element, k: number): Element {
  if (k === 1) return el;
  const runs = (ps: Paragraph[], base: number) =>
    ps.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: Math.round((r.size ?? base) * k * 10) / 10 })) }));
  switch (el.type) {
    case "group": return { ...el, children: el.children.map((c) => scaleType(c, k)) };
    case "text": return { ...el, paragraphs: runs(el.paragraphs, RUN_SIZE) };
    case "shape": return el.paragraphs ? { ...el, paragraphs: runs(el.paragraphs, RUN_SIZE) } : el;
    case "table": return { ...el, cells: el.cells.map((row) => row.map((c) => ({ ...c, paragraphs: runs(c.paragraphs, CELL_RUN_SIZE) }))) };
    default: return el;
  }
}

const NAME_MAX = 60;
/** The trimmed name, or null when it is empty, too long or holds control characters. */
export function componentName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name && [...name].length <= NAME_MAX && !/\p{Cc}/u.test(name) ? name : null;
}
export const NAME_RULE = `name must be 1–${NAME_MAX} characters without control characters`;

/** A new user component id from `name`: my-<ascii slug>, else my-component, then -2, -3… past `taken`.
 * The app data folder's file names come from these ids (Rust checks them again). */
export function componentId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  const base = `my-${slug || "component"}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** A user component from `els` (one group is unwrapped unless it has opacity). Copies are unlocked, colour tokens stay,
 * and run fonts equal to the theme's body font are dropped so the copy follows the inserting deck's font. */
export function snapshot(theme: Theme, els: Element[], name: string, id: string): Component {
  const strip = (el: Element): Element => {
    const { locked: _l, ...e } = el;
    const fonts = (ps: Paragraph[]) => ps.map((p) => ({ ...p, runs: p.runs.map(({ font, ...r }) => (font === undefined || font === theme.fonts.body ? r : { ...r, font })) }));
    if (e.type === "group") return { ...e, children: e.children.map(strip) };
    if (e.type === "table") return keepGrid({ ...e, cells: e.cells.map((row) => row.map((c) => ({ ...c, paragraphs: fonts(c.paragraphs) }))) });
    return e.paragraphs ? ({ ...e, paragraphs: fonts(e.paragraphs) } as Element) : (e as Element);
  };
  const only = els.length === 1 && els[0].type === "group" && els[0].opacity === undefined ? els[0].children : els;
  const elements = structuredClone(only).map(strip);
  return { id, name, ...box(elements), elements, colors: { ...theme.colors } };
}

// ---- one file per component: zip of component.json + assets/, like a .colabo ----
const ID = /^my-[a-z0-9-]{1,60}$/;
export const isUserComponentId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
export const MAX_COMPONENT = 64 * MB;
const ENTRY = /^(?:component\.json|assets\/img_[0-9a-f]{16}\.(?:png|jpeg|gif))$/;
const FileSchema = z.strictObject({
  version: z.literal(1),
  id: z.string().regex(ID),
  name: z.string().refine((n) => componentName(n) === n, NAME_RULE),
  x: z.number(), y: z.number(), w: z.number().nonnegative(), h: z.number().nonnegative(),
  elements: z.array(ElementSchema).min(1),
  colors: z.record(z.string(), HexColor).optional(),
});

export function encodeComponent(c: Component, lookup: (id: string) => Asset | undefined): Uint8Array {
  const { use: _u, ...data } = c;
  const files: Zippable = { "component.json": strToU8(JSON.stringify({ version: 1, ...data })) };
  for (const { el } of walk(c.elements)) {
    if (el.type !== "image" || el.assetId === undefined) continue; // an empty slot has no file
    const a = lookup(el.assetId);
    if (!a) throw new Error(`missing asset ${el.assetId}`);
    files[`assets/${el.assetId}.${imageExt(a.mime)}`] = [a.bytes, { level: 0 }];
  }
  const bytes = zipSync(files);
  if (bytes.length > MAX_COMPONENT) throw new Error(`component too large: ${Math.round(bytes.length / MB)} MB, over the ${MAX_COMPONENT / MB} MB limit`);
  return bytes;
}

/** Parse and check a component file; its images come back unregistered (the caller publishes them with putAssets). */
export function decodeComponent(bytes: Uint8Array): { component: Component; assets: { id: string; bytes: Uint8Array }[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipCapped(bytes, ENTRY, MAX_COMPONENT, MAX_COMPONENT);
  } catch (e) {
    throw new Error(`not a component file: ${(e as Error).message}`);
  }
  if (!files["component.json"]) throw new Error("not a component file: component.json missing");
  let raw: unknown;
  try { raw = JSON.parse(strFromU8(files["component.json"])); } catch { throw new Error("invalid component: component.json is not JSON"); }
  const r = FileSchema.safeParse(raw);
  if (!r.success) throw new Error(`invalid component: ${r.error.issues[0].path.join(".")}: ${r.error.issues[0].message}`);
  const { version: _v, ...component } = r.data;
  const ids = [...new Set(walk(component.elements).flatMap(({ el }) => (el.type === "image" && el.assetId ? [el.assetId] : [])))];
  return { component, assets: readAssets(files, ids, "invalid component") };
}

/** The agent's listing (outline with components: true). */
export function listComponents(unreadable: { id: string; error: string }[] = []): string {
  const row = (kind: string, c: Component) => {
    const slots = slotsOf(c), images = walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [`${el.name}${el.assetId ? "" : " (empty)"}`] : []));
    const r = Math.round;
    return `${kind} ${c.id} "${c.name}" at ${r(c.x)},${r(c.y)} ${r(c.w)}×${r(c.h)}; text slots: ${slots.join(", ") || "none"}${images.length ? `; image slots: ${images.join(", ")}` : ""}${c.use ? ` — ${c.use}` : ""}`;
  };
  const own = userComponents();
  return [
    `Components. Insert: {"op":"insertComponent","slide":0,"component":"<id>","x":80,"y":200,"w":600,"text":{"<slot>":"…"},"images":{"<image slot>":"/absolute/photo.jpg"}} (x, y default to the listed place; w scales it, keeping the aspect, type included; an image slot left out stays as it is, an empty one a placeholder). Save: {"op":"saveComponent","target":"<group>","name":"…"}.`,
    ...BUILTIN_COMPONENTS.map((c) => row("built-in", c)),
    ...(own.length ? own.map((c) => row("mine", c)) : ["mine: none yet"]),
    ...unreadable.map((u) => `unreadable: ${u.id}.component (${u.error}); left in place`),
  ].join("\n");
}
