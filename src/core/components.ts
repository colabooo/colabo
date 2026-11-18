// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered below once read. Inserted copies are ordinary groups.
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { z } from "zod";
import { imageExt, type Asset } from "./assets";
import { MB, readAssets, unzipCapped } from "./file";
import { ElementSchema, HexColor, type Element, type Paragraph, type Run, type ShapeEl, type TextEl, type Theme } from "./model";
import { CELL_RUN_SIZE, RUN_SIZE } from "./textLayout";
import { normalize, walk } from "./tree";

/** Elements in slide coordinates; x·y·w·h is their union: the default place and the design size.
 * `colors` is the saving deck's palette, for tokens the inserting deck lacks. `use` is agent-facing (built-ins). */
export type Component = { id: string; name: string; x: number; y: number; w: number; h: number; elements: Element[]; colors?: Record<string, string>; use?: string;
  /** Older slot names (built-ins): a value's lines go one per listed slot, the rest into the last. */
  aliases?: Record<string, string[]> };

const box = (elements: Element[]) => {
  const { x, y, w, h } = normalize([{ id: "", name: "box", type: "group", x: 0, y: 0, w: 0, h: 0, children: elements }])[0];
  return { x, y, w, h };
};

// Built-in parts. Only bg, surface, text, muted and accent1 (every built-in theme and newDeck() set them), one accent at
// most, radius ≤ 8. Each is drawn to sit under a 56px title (y 64) and fill the body below it; components.test.ts lints
// each alone on a slide under every theme.
const at = (name: string, x: number, y: number, w: number, h: number) => ({ id: "", name, x, y, w, h });
const text = (name: string, x: number, y: number, w: number, h: number, value: string, run: Omit<Run, "text"> = {}, extra: Partial<TextEl> = {}): TextEl =>
  ({ ...at(name, x, y, w, h), type: "text", paragraphs: value.split("\n").map((t): Paragraph => ({ runs: [{ text: t, ...run }] })), ...extra });
const rect = (name: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "rect", fill, radius: 4, ...extra });
const line = (name: string, x: number, y: number, w: number, h: number, color = "muted", width = 1): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color, width } });
const dot = (name: string, x: number, y: number, d: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, d, d), type: "shape", geometry: "ellipse", fill, ...extra });
// A short right-pointing arrow centred on y: a line and a triangle turned 90° as its head.
const arrow = (name: string, x: number, y: number, w: number, color = "muted"): ShapeEl[] => [
  line(name, x, y, w - 10, 0, color, 2),
  // 14 px tall so its box edge is clearly apart from the line's y (lint near-align).
  { ...at(`${name}-head`, x + w - 14, y - 7, 14, 14), type: "shape", geometry: "triangle", fill: color, rotation: 90 },
];

const def = (id: string, name: string, use: string, elements: Element[], aliases?: Record<string, string[]>): Component =>
  ({ id, name, use, ...box(elements), elements, ...(aliases && { aliases }) });
const cols = (n: number, gap: number) => Array.from({ length: n }, (_, i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap));
const n3 = [0, 1, 2], n4 = [0, 1, 2, 3];

export const BUILTIN_COMPONENTS: Component[] = [
  def("big-number", "Big number", "one key figure at display size over a rule, a sentence on what it measures and its source", [
    text("number", 80, 192, 1120, 240, "00%", { size: 200, bold: true, color: "accent1" }),
    line("rule", 80, 464, 1120, 0, "text", 2),
    text("caption", 80, 488, 1120, 88, "What the number measures, in one sentence", { size: 36 }),
    text("source", 80, 600, 1120, 24, "Source: name, date", { size: 18, color: "muted" }),
  ]),
  def("quote", "Quote", "a short quotation (up to about 25 words) set large under an accent quotation mark, with who said it", [
    text("mark", 72, 256, 96, 240, "“", { size: 200, color: "accent1" }),
    text("quote-text", 176, 296, 1024, 176, "The exact words, as the person said them, kept short enough to read aloud", { size: 48 }),
    line("rule", 176, 520, 40, 0, "text", 2),
    text("attribution", 232, 504, 968, 32, "Name, role", { size: 24, color: "muted" }),
  ]),
  def("comparison", "Two columns", "two options side by side, the second on a panel; a heading and three points in aligned rows each", [
    rect("right-panel", 640, 192, 560, 392, "surface"),
    ...["left", "right"].flatMap((side, i) => {
      const x = i ? 680 : 80, w = i ? 480 : 512;
      return [
        text(`${side}-title`, x, 224, w, 44, ["Option A", "Option B"][i], { size: 36, bold: true }),
        line(`${side}-rule`, x, 296, w, 0, "text", 2),
        ...n3.flatMap((r) => [
          text(`${side}-${r + 1}`, x, 310 + r * 88, w, 60, ["First difference", "Second difference", "Third difference"][r], { size: 24 }, { verticalAlign: "middle" }),
          ...(r < 2 ? [line(`${side}-rule-${r + 1}`, x, 384 + r * 88, w, 0)] : []),
        ]),
      ];
    }),
  ], { "left-body": ["left-1", "left-2", "left-3"], "right-body": ["right-1", "right-2", "right-3"] }),
  def("steps", "Steps", "three numbered steps on a line, the first marked as current; a title and a sentence each", [
    line("track", 108, 308, 784, 0, "muted", 2),
    ...cols(3, 56).flatMap((x, i) => [
      { ...dot(`marker-${i + 1}`, x, 280, 56, i === 0 ? "accent1" : "bg", i === 0 ? {} : { stroke: { color: "text", width: 2 } }),
        paragraphs: [{ align: "center" as const, runs: [{ text: String(i + 1), size: 24, bold: true, color: i === 0 ? "bg" : "text" }] }] },
      text(`step-${i + 1}`, x, 368, 336, 44, ["Define the problem", "Try two fixes", "Roll out the winner"][i], { size: 36, bold: true }),
      text(`step-${i + 1}-body`, x, 432, 336, 120, "What this step involves", { size: 24 }),
    ]),
  ]),
  def("timeline", "Timeline", "four dated milestones on an axis; the last is emphasised", [
    line("line", 80, 440, 1120, 0, "text", 2),
    ...cols(4, 32).flatMap((x, i) => [
      i === 3 ? dot(`dot-${i + 1}`, x, 424, 32, "accent1") : dot(`dot-${i + 1}`, x, 432, 16, "text"),
      // Bottom-aligned so a two-line date grows away from the axis.
      text(`date-${i + 1}`, x, 320, 256, 88, "Month 2027", { size: 36 }, { verticalAlign: "bottom" }),
      text(`event-${i + 1}`, x, 480, 256, 96, "What happens at this point", { size: 24, ...(i === 3 && { bold: true }) }),
    ]),
  ]),
  def("callout", "Callout", "one point the audience must not miss, set large on a panel in the text colour", [
    rect("panel", 80, 216, 1120, 320, "text"),
    text("heading", 128, 248, 1024, 168, "The one thing to remember, said in a sentence", { size: 56, bold: true, color: "bg" }, { verticalAlign: "bottom" }),
    text("body", 128, 440, 1024, 64, "One sentence on why it matters", { size: 24, color: "bg" }),
  ]),
  def("section-title", "Section divider", "a full-slide section opener: full-bleed panel in the text colour, a large title and a line on what follows", [
    rect("panel", 0, 0, 1280, 720, "text", { radius: 0 }),
    text("title", 80, 312, 1120, 240, "Section title", { size: 96, bold: true, color: "bg" }, { verticalAlign: "bottom" }),
    line("rule", 80, 584, 120, 0, "bg", 2),
    text("subtitle", 80, 608, 1120, 32, "What this section covers", { size: 24, color: "bg" }),
  ]),
  def("spec-list", "Key–value list", "four label and value rows in aligned columns, for specs or terms", [
    line("top-rule", 80, 216, 1120, 0, "text", 2),
    ...n4.flatMap((i) => [
      text(`key-${i + 1}`, 80, 250 + i * 88, 336, 32, "Label", { size: 24, color: "muted" }),
      text(`value-${i + 1}`, 448, 240 + i * 88, 752, 44, "Value", { size: 36 }),
      line(`rule-${i + 1}`, 80, 304 + i * 88, 1120, 0),
    ]),
  ]),
  def("before-after", "Before and after", "two states side by side; the after side is larger, on a panel, and carries the accent", [
    line("before-rule", 80, 248, 416, 0),
    text("before-label", 80, 288, 416, 32, "Before", { size: 24, color: "muted" }),
    text("before", 80, 336, 416, 144, "How it was, in a short sentence", { size: 36, color: "muted" }),
    ...arrow("arrow", 520, 384, 56, "text"),
    rect("after-panel", 600, 248, 600, 272, "surface"),
    text("after-label", 640, 288, 520, 32, "After", { size: 24, bold: true, color: "accent1" }),
    text("after", 640, 336, 520, 144, "How it is now, in a short sentence", { size: 36, bold: true }),
  ]),
  def("agenda", "Agenda", "a contents list of five numbered sections; the first in the accent (move it to the current one)", [
    ...[0, 1, 2, 3, 4].flatMap((i) => [
      text(`number-${i + 1}`, 80, 212 + i * 80, 64, 44, String(i + 1), { size: 36, bold: true, color: i === 0 ? "accent1" : "muted" }),
      text(`item-${i + 1}`, 176, 212 + i * 80, 1024, 44, ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i], { size: 36 }),
      line(`rule-${i + 1}`, 176, 272 + i * 80, 1024, 0),
    ]),
  ]),
  def("chart-takeaway", "Chart with takeaway", "a bar chart with placeholder data beside the sentence it proves; replace the data before use", [
    text("takeaway", 80, 216, 352, 176, "What the chart shows, as a sentence", { size: 36, bold: true }),
    text("note", 80, 416, 352, 96, "One line on why it matters", { size: 24 }),
    text("source", 80, 568, 352, 24, "Source: name, date", { size: 18, color: "muted" }),
    { ...at("chart", 480, 200, 720, 400), type: "chart", kind: "bar", categories: ["A", "B", "C", "D"],
      series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }] },
  ]),
];

// ---- the user's library, registered by src/editor/library.ts once read from disk ----
const mine = new Map<string, Component>();
export const userComponents = () => [...mine.values()].sort((a, b) => a.name.localeCompare(b.name));
export const putUserComponent = (c: Component) => void mine.set(c.id, c);
export const dropUserComponent = (id: string) => void mine.delete(id);
export const getComponent = (id: string) => BUILTIN_COMPONENTS.find((c) => c.id === id) ?? mine.get(id);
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

/** `ps` with its text replaced by `value`, one paragraph per line, in the first paragraph's alignment and first run's style
 * (a slide-number field stays behind: the text is the caller's). */
export function withText(ps: Paragraph[], value: string): Paragraph[] {
  const { text: _t, field: _f, ...style } = ps[0]?.runs[0] ?? { text: "" };
  const align = ps[0]?.align;
  return value.split("\n").map((t) => ({ ...(align && { align }), runs: [{ ...style, text: t }] }));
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
    if (e.type === "table") return { ...e, cells: e.cells.map((row) => row.map((c) => ({ ...c, paragraphs: fonts(c.paragraphs) }))) };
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
