// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered below once read. Inserted copies are ordinary groups.
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { z } from "zod";
import { imageExt, type Asset } from "./assets";
import { MB, readAssets, unzipCapped } from "./file";
import { ElementSchema, HexColor, type Element, type Paragraph, type Run, type ShapeEl, type TextEl, type Theme } from "./model";
import { normalize, walk } from "./tree";

/** Elements in slide coordinates; x·y·w·h is their union: the default place and the design size.
 * `colors` is the saving deck's palette, for tokens the inserting deck lacks. `use` is agent-facing (built-ins). */
export type Component = { id: string; name: string; x: number; y: number; w: number; h: number; elements: Element[]; colors?: Record<string, string>; use?: string };

const box = (elements: Element[]) => {
  const { x, y, w, h } = normalize([{ id: "", name: "box", type: "group", x: 0, y: 0, w: 0, h: 0, children: elements }])[0];
  return { x, y, w, h };
};

// Built-in parts. Only bg, surface, text, muted and accent1 (every built-in theme and newDeck() set them), one accent at
// most, radius 4, sizes from the colabo-design scale. components.test.ts lints each alone on a slide under every theme.
const at = (name: string, x: number, y: number, w: number, h: number) => ({ id: "", name, x, y, w, h });
const text = (name: string, x: number, y: number, w: number, h: number, value: string, run: Omit<Run, "text"> = {}): TextEl =>
  ({ ...at(name, x, y, w, h), type: "text", paragraphs: value.split("\n").map((t): Paragraph => ({ runs: [{ text: t, ...run }] })) });
const rect = (name: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "rect", fill, radius: 4, ...extra });
const line = (name: string, x: number, y: number, w: number, h: number, color = "muted", width = 1): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color, width } });
// A short right-pointing arrow centred on y: a line and a triangle turned 90° as its head.
const arrow = (name: string, x: number, y: number, w: number): ShapeEl[] => [
  line(name, x, y, w - 10, 0, "muted", 2),
  // 14 px tall so its box edge is clearly apart from the line's y (lint near-align).
  { ...at(`${name}-head`, x + w - 14, y - 7, 14, 14), type: "shape", geometry: "triangle", fill: "muted", rotation: 90 },
];

const def = (id: string, name: string, use: string, elements: Element[]): Component => ({ id, name, use, ...box(elements), elements });
const cols = (n: number, gap: number) => Array.from({ length: n }, (_, i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap));

export const BUILTIN_COMPONENTS: Component[] = [
  def("big-number", "Big number", "one key figure with what it measures and its source", [
    text("number", 80, 296, 548, 116, "00%", { size: 96, bold: true, color: "accent1" }),
    text("caption", 80, 428, 548, 64, "What the number measures, in one line", { size: 24 }),
    text("source", 80, 524, 548, 24, "Source: name it", { size: 18, color: "muted" }),
  ]),
  def("quote", "Quote", "a short quotation (up to about 25 words) set large, a short accent rule and who said it", [
    { ...text("quote-text", 80, 176, 1120, 272, "“The exact words, as the person said them.”", { size: 56 }), verticalAlign: "bottom" },
    line("rule", 80, 480, 48, 0, "accent1", 2),
    text("attribution", 80, 504, 1120, 32, "Name, role", { size: 24, color: "muted" }),
  ]),
  def("comparison", "Two columns", "two options side by side, each a heading over a rule and a few short points", ["left", "right"].flatMap((side, i) => [
    text(`${side}-title`, 80 + i * 572, 296, 548, 44, ["Option A", "Option B"][i], { size: 36, bold: true }),
    line(`${side}-rule`, 80 + i * 572, 356, 548, 0),
    text(`${side}-body`, 80 + i * 572, 380, 548, 156, "First point\nSecond point\nThird point", { size: 24 }),
  ])),
  def("steps", "Steps", "three labelled steps in a row joined by arrows", cols(3, 56).flatMap((x, i) => [
    text(`step-${i + 1}`, x, 408, 336, 44, ["First step", "Second step", "Third step"][i], { size: 36, bold: true }),
    text(`step-${i + 1}-body`, x, 468, 336, 96, "What happens here", { size: 24 }),
    ...(i < 2 ? arrow(`arrow-${i + 1}`, x + 348, 430, 32) : []),
  ])),
  def("timeline", "Timeline", "four dated milestones on a line", [
    line("line", 80, 400, 1120, 0, "muted", 2),
    ...cols(4, 24).flatMap((x, i) => [
      { ...at(`dot-${i + 1}`, x, 392, 16, 16), type: "shape", geometry: "ellipse", fill: "text" } as ShapeEl,
      text(`date-${i + 1}`, x, 432, 262, 32, "Date", { size: 24, bold: true }),
      text(`event-${i + 1}`, x, 472, 262, 64, "What happened", { size: 24 }),
    ]),
  ]),
  def("callout", "Callout", "a surface panel holding one point the audience must not miss", [
    rect("panel", 80, 456, 1120, 200, "surface"),
    text("heading", 112, 488, 1056, 44, "The one thing to remember", { size: 36, bold: true }),
    text("body", 112, 548, 1056, 72, "One or two sentences that explain it", { size: 24 }),
  ]),
  def("section-title", "Section divider", "a full-slide section opener: surface panel, rule, title and a line on what follows", [
    rect("panel", 0, 0, 1280, 720, "surface", { radius: 0 }),
    line("rule", 80, 432, 1120, 0),
    text("title", 80, 464, 1120, 136, "Section title", { size: 56, bold: true }),
    text("subtitle", 80, 616, 1120, 40, "What this section covers", { size: 24, color: "muted" }),
  ]),
  def("spec-list", "Key–value list", "four label and value rows split by hairlines, for specs or terms", [0, 1, 2, 3].flatMap((i) => [
    text(`key-${i + 1}`, 80, 324 + i * 72, 260, 32, "Label", { size: 24, color: "muted" }),
    text(`value-${i + 1}`, 364, 324 + i * 72, 452, 32, "Value", { size: 24 }),
    line(`rule-${i + 1}`, 80, 376 + i * 72, 736, 0),
  ])),
  def("before-after", "Before and after", "two states side by side; the after side carries the accent", [
    rect("before-panel", 80, 296, 548, 320, "surface"),
    text("before-label", 112, 328, 484, 32, "Before", { size: 24, color: "muted" }),
    text("before", 112, 376, 484, 176, "How it was", { size: 36 }),
    rect("after-panel", 652, 296, 548, 320, "bg", { stroke: { color: "muted", width: 1 } }),
    text("after-label", 684, 328, 484, 32, "After", { size: 24, bold: true, color: "accent1" }),
    text("after", 684, 376, 484, 176, "How it is now", { size: 36 }),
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
export const componentAssets = () => [...mine.values()].flatMap((c) => walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [el.assetId] : [])));

/** Names of the parts whose text an insert can fill: text elements and shapes with text. */
export const slotsOf = (c: Component) =>
  walk(c.elements).flatMap(({ el }) => (el.type === "text" || (el.type === "shape" && el.paragraphs?.length) ? [el.name] : []));

/** `ps` with its text replaced by `value`, one paragraph per line, in the first paragraph's alignment and first run's style. */
export function withText(ps: Paragraph[], value: string): Paragraph[] {
  const { text: _t, ...style } = ps[0]?.runs[0] ?? { text: "" };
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
    case "image": return el;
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
    if (el.type !== "image") continue;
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
  const ids = [...new Set(walk(component.elements).flatMap(({ el }) => (el.type === "image" ? [el.assetId] : [])))];
  return { component, assets: readAssets(files, ids, "invalid component") };
}

/** The agent's listing (outline with components: true). */
export function listComponents(unreadable: { id: string; error: string }[] = []): string {
  const row = (kind: string, c: Component) => {
    const slots = slotsOf(c), images = walk(c.elements).filter(({ el }) => el.type === "image").length;
    const r = Math.round;
    return `${kind} ${c.id} "${c.name}" at ${r(c.x)},${r(c.y)} ${r(c.w)}×${r(c.h)}; text slots: ${slots.join(", ") || "none"}${images ? `; ${images} image${images === 1 ? "" : "s"}` : ""}${c.use ? ` — ${c.use}` : ""}`;
  };
  const own = userComponents();
  return [
    `Components. Insert: {"op":"insertComponent","slide":0,"component":"<id>","x":80,"y":200,"w":600,"text":{"<slot>":"…"}} (x, y default to the listed place; w scales it, keeping the aspect and font sizes). Save: {"op":"saveComponent","target":"<group>","name":"…"}.`,
    ...BUILTIN_COMPONENTS.map((c) => row("built-in", c)),
    ...(own.length ? own.map((c) => row("mine", c)) : ["mine: none yet"]),
    ...unreadable.map((u) => `unreadable: ${u.id}.component (${u.error}); left in place`),
  ].join("\n");
}
