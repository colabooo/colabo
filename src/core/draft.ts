// The draft an op works on: its slides and elements found and checked, and the error an op stops with.
import { z } from "zod";
import { Paint, GroupElSchema, ImageElSchema, HexColor, ShapeElSchema, TextElSchema, TableElSchema, ChartElSchema, newId, type Deck, type Element, type Paragraph, type Slide, type TableEl } from "./model";
import { cleanTable, newTable, tableSize } from "./table";
import { newChart } from "./chart";
import { getAsset } from "./assets";
import { uniqueName } from "./names";
import { chartDefaults, chartLook, roleStyle, type Role } from "./components";
import { scaleOf } from "../kb";
import { walk, type Path } from "./tree";

export const SlideRef = z.union([z.string(), z.number().int()]);
export type SlideRef = z.infer<typeof SlideRef>;

export class OpError extends Error {}
export const fail = (message: string): never => {
  throw new OpError(message);
};

/** A slide as results name it: its number from 1, its id, the index an op takes ("slide 5 [s_ab12cd] index 4"). */
export const slideName = (deck: Deck, i: number) => `slide ${i + 1} [${deck.slides[i].id}] index ${i}`;
function resolveSlide(deck: Deck, ref: SlideRef): number | string {
  if (typeof ref === "number") return ref >= 0 && ref < deck.slides.length ? ref : `slide index ${ref} out of range`;
  const i = deck.slides.findIndex((s) => s.id === ref);
  return i >= 0 ? i : `no slide '${ref}'`;
}

export const slideIndex = (deck: Deck, ref: SlideRef) => {
  const i = resolveSlide(deck, ref);
  return typeof i === "string" ? fail(i) : i;
};

/** Where an element is, by id (any slide) or name (pass `slide` when the name is on several); nested elements too. */
export function findElement(deck: Deck, target: string, slide?: SlideRef): { slideIndex: number; path: Path } | string {
  for (const [si, s] of deck.slides.entries()) {
    const n = walk(s.elements).find((n) => n.el.id === target);
    if (n) return { slideIndex: si, path: n.path };
  }
  let slides = deck.slides.map((_, i) => i);
  if (slide !== undefined) {
    const si = resolveSlide(deck, slide);
    if (typeof si === "string") return si;
    slides = [si];
  }
  const hits = slides.flatMap((si) => {
    const n = walk(deck.slides[si].elements).find((n) => n.el.name === target);
    return n ? [{ slideIndex: si, path: n.path }] : [];
  });
  if (hits.length > 1) return `element name '${target}' is ambiguous (on ${hits.length} slides); pass 'slide'`;
  return hits[0] ?? `no element '${target}'`;
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// Run-level style set on the element itself; the fix is a different shape, not a spelling.
const RUN_KEYS = ["size", "color", "bold", "weight", "tracking", "lineHeight", "font", "align", "text", "fontSize"];
const RUNS_HINT = 'text and its style live in paragraphs[].runs[] — e.g. {"paragraphs":[{"runs":[{"text":"…","size":48,"color":"accent1"}]}]}; to change only the words or only the style of an element, update props {"text":"…"} or {"style":{"color":"accent1"}}';

export function unknownKey(label: string, key: string, known: string[]): string {
  if (known.includes("paragraphs") && RUN_KEYS.includes(key)) return `${label} has no prop '${key}'; ${RUNS_HINT}`;
  const close = known
    .map((k) => [k, editDistance(key, k)] as const)
    .filter(([, d]) => d <= 2 && d < key.length)
    .sort((a, b) => a[1] - b[1])[0];
  return `${label} has no prop '${key}'${close ? ` (did you mean '${close[0]}'?)` : ""}`;
}

const SCHEMAS = { text: TextElSchema, shape: ShapeElSchema, group: GroupElSchema, image: ImageElSchema, table: TableElSchema, chart: ChartElSchema } as const;
export const schemaFor = (type: unknown, label: string) =>
  Object.hasOwn(SCHEMAS, String(type)) ? SCHEMAS[type as keyof typeof SCHEMAS] : fail(`${label}: type must be text, shape, image, table, chart or group`);

export function validateElement(el: Record<string, unknown>, label: string): Element {
  const schema = schemaFor(el.type, label);
  const known = Object.keys(schema.shape);
  for (const key of Object.keys(el)) if (!known.includes(key)) fail(unknownKey(label, key, known));
  const r = schema.safeParse(el);
  if (!r.success) {
    const issue = r.error.issues[0];
    fail(`${label}: ${issue.path.join(".") || "value"}: ${issue.message}`);
  }
  const parsed = r.data as Element;
  for (const { el } of walk([parsed])) if (el.type === "image" && el.assetId !== undefined && !getAsset(el.assetId)) fail(`no image asset '${el.assetId}'`);
  return parsed;
}

export function parseOrFail<S extends z.ZodType>(schema: S, value: unknown, label: string): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const where = r.error.issues[0].path.join(".");
    fail(`${label}: ${where ? `${where}: ` : ""}${r.error.issues[0].message}`);
  }
  return r.data as z.infer<S>;
}

/** A colour must be #hex or a token the deck theme defines (the schema alone admits any token). */
function checkColor(deck: Deck, c: string | undefined) {
  if (c === undefined || HexColor.safeParse(c).success || Object.hasOwn(deck.theme.colors, c)) return;
  fail(`colour '${c}' is not a theme token (${Object.keys(deck.theme.colors).join(", ")}) or #hex`);
}

/** A paint: a colour (checkColor), a theme gradient the deck has, or a gradient whose stops are colours. */
export function checkPaint(deck: Deck, p: Paint | undefined) {
  if (p === undefined) return;
  if (typeof p !== "string") return p.stops.forEach((s) => checkColor(deck, s.color));
  if (!p.startsWith("gradient.")) return checkColor(deck, p);
  const names = Object.keys(deck.theme.gradients ?? {});
  if (!names.includes(p.slice(9))) fail(`'${p}' is not one of this theme's gradients (${names.length ? names.map((n) => `gradient.${n}`).join(", ") : "it has none; use a gradient {kind, angle, stops} or a preset with gradients"})`);
}

/** Checks only the given element fields, so untouched legacy colours keep loading and editing. */
export function checkElementColors(deck: Deck, el: Partial<Element>, keys: string[]) {
  if (keys.includes("fill") && el.type === "shape") checkPaint(deck, el.fill);
  if (keys.includes("shadow") && el.type === "image") checkColor(deck, el.shadow?.color);
  if (keys.includes("stroke") && (el.type === "shape" || el.type === "table" || el.type === "image")) checkColor(deck, el.stroke?.color);
  if (keys.includes("shadow") && el.type === "shape") checkColor(deck, el.shadow?.color);
  if (keys.includes("emphasisColumn") && el.type === "table") { checkColor(deck, el.emphasisColumn?.rule?.color); checkColor(deck, el.emphasisColumn?.fill); }
  if (keys.includes("cells") && el.type === "table") for (const row of el.cells ?? []) for (const cell of row) {
    checkColor(deck, cell.fill); for (const p of cell.paragraphs) for (const r of p.runs) checkPaint(deck, r.color);
  }
  // "receded": the grey a chart's highlight gives the other bars, on every theme (core/chart seriesColor).
  if (keys.includes("series") && el.type === "chart") for (const s of el.series ?? []) if (s.color !== "receded") checkColor(deck, s.color);
  if (keys.includes("paragraphs")) for (const p of el.paragraphs ?? []) for (const r of p.runs) checkPaint(deck, r.color);
}

export function checkIndex(index: number, max: number) {
  if (index < 0 || index > max) fail(`index ${index} out of range 0..${max}`);
}

export function locate(deck: Deck, target: string, slide?: SlideRef) {
  const r = findElement(deck, target, slide);
  return typeof r === "string" ? fail(r) : r;
}

export const taken = (name: string) => fail(`element name '${name}' already exists on this slide`);
export const namesOn = (slide: { elements: Element[] }) => new Set(walk(slide.elements).map((n) => n.el.name));

/** Roles a hand-added text may take (add {"type":"text","role":…}): the type roles of the deck's scale, and the parts a
 * page is built of. */
const TEXT_ROLES: Record<string, { role: Role; more?: Record<string, unknown>; lh?: number }> = {
  title: { role: "title" }, lead: { role: "lead" }, body: { role: "body" }, caption: { role: "caption", more: { color: "muted" } }, label: { role: "label", more: { color: "muted" } },
  statement: { role: "statement" }, "chart-title": { role: "lead", more: { weight: 700 } }, note: { role: "body", more: { color: "muted" } },
  source: { role: "caption", more: { color: "muted" }, lh: 1.45 }, bullets: { role: "body", lh: 1.6 },
};
/** A new element from `given` (a group with its children) with fresh ids and defaults, its names added to `names`.
 * A given top-level name already taken fails; descendants get a unique name instead (copies of a group).
 * `part`: inside a component's group, where a renamed descendant records the slot it is (model slotOf). */
export function build(deck: Deck, given: unknown, names: Set<string>, top: boolean, part = false): Element {
  if (typeof given !== "object" || given === null || Array.isArray(given)) return fail("group children must be element objects");
  const { id: _ignored, ...g } = given as Record<string, unknown>;
  const type = g.type;
  const label = `new ${String(type)} element`;
  schemaFor(type, label);
  // Dropped from a file, refused from an op (model slot).
  if (g.slot !== undefined && (typeof g.slot !== "string" || !g.slot.trim())) fail(`${label}: slot: the component slot a part is, a name`);
  let name = g.name;
  if (name === undefined) {
    let n = 1;
    while (names.has(`${type}-${n}`)) n++;
    name = `${type}-${n}`;
  } else if (typeof name === "string" && names.has(name)) {
    const was = name;
    name = top ? taken(name) : uniqueName({ elements: [...names].map((name) => ({ name })) }, name, String(type));
    if (part && !top && g.slot === undefined) g.slot = was;
  }
  if (typeof name === "string") names.add(name);
  // An image without an asset is an empty slot (a placeholder panel until it is filled).
  const asset = type === "image" && g.assetId !== undefined ? getAsset(String(g.assetId)) ?? fail(`no image asset '${g.assetId}'`) : undefined;
  const ratio = asset ? asset.width / asset.height : 1;
  const imageSize = asset && { fit: "cover", w: Math.min(640, asset.width), h: Math.min(640, asset.width) / ratio };
  if (imageSize && g.w !== undefined && g.h === undefined) imageSize.h = Number(g.w) / ratio;
  if (imageSize && g.h !== undefined && g.w === undefined) imageSize.w = Number(g.h) * ratio;
  if (imageSize && g.w === undefined && g.h === undefined && imageSize.h > 640) { imageSize.h = 640; imageSize.w = 640 * ratio; }
  const defaults =
    type === "table" ? newTable(3,3,720,240) : type === "chart" ? newChart() : type === "text" ? { paragraphs: [{ runs: [{ text: "" }] }] } : type === "image" ? { fit: "cover" } : type === "shape" ? { geometry: "rect", ...(g.stroke === undefined && g.geometry !== "line" && { fill: "accent1" }) } : {}; // a line draws no fill; stroke, no fill: an outline
  if (type === "group" && !Array.isArray(g.children)) fail(`${label}: children must be an array of elements`);
  const children = type === "group" && { children: (g.children as unknown[]).map((c) => build(deck, c, names, false, part || !!g.component)) };
  if (type === "table") Object.assign(g, tableSize(defaults as TableEl, g));
  // A new chart in a deck with a recipe takes the recipe's axis and value labels (rules.json chart.axis, chart.valueLabels).
  if (type === "chart" && deck.recipe) {
    // Chart text at the scale's data size (shown decks read it from the back of the room; read decks at a table's body size).
    const d: { axis?: string; labels?: unknown; fontSize?: number } = chartDefaults({ categories: g.categories, series: g.series, kind: g.kind } as { axis?: string; categories?: unknown; series?: unknown; kind?: unknown }, deck.recipe, scaleOf(deck.recipe));
    if (g.labels !== undefined) d.axis = chartLook({ categories: g.categories, series: g.series, kind: g.kind }, deck.recipe, g.labels).axis;
    for (const k of ["axis", "labels", "fontSize"] as const) if (g[k] === undefined && d[k] !== undefined) g[k] = d[k];
    if (g.axis === "full") delete g.axis;
  }
  // A text given a `role` (r3 B13: hand-added body text took no recipe style) is set in that role of the deck's scale:
  // the role's top size, line height (the Korean one for Hangul), weight and colour, on every run and paragraph that
  // does not set its own; the role is not stored.
  if (g.role !== undefined) {
    const g0role = g.role, role = typeof g.role === "string" ? TEXT_ROLES[g.role] : undefined;
    if (type !== "text" || !role) fail(`${label}: role is one of ${Object.keys(TEXT_ROLES).join(", ")} (a text's)`);
    delete g.role;
    const ps = (Array.isArray(g.paragraphs) ? g.paragraphs : (defaults as { paragraphs: unknown[] }).paragraphs) as Paragraph[];
    const hangul = ps.some((p) => p.runs?.some((r) => /[가-힯]/.test(r.text ?? "")));
    const st = roleStyle(role!.role, scaleOf(deck.recipe), hangul, role!.more), { lh, align: _a, ...run } = st as typeof st & { lh?: number; align?: string };
    g.paragraphs = ps.map((p) => ({ ...p, ...(p.lineHeight === undefined && lh !== undefined && { lineHeight: role!.lh ?? lh }), ...(g0role === "bullets" && p.list === undefined && { list: "bullet" }), runs: (p.runs ?? []).map((r) => ({ ...run, ...r })) }));
  }
  // A new table takes the ruled look unless it says how its lines go (a copy of a grid table carries its stroke).
  if (type === "table" && g.rules === undefined && g.stroke === undefined) {
    const t = { ...defaults, ...g } as TableEl;
    if (Array.isArray(t.cells) && Array.isArray(t.rows)) for (const [k, v] of Object.entries(cleanTable(t))) if (g[k] === undefined) g[k] = v;
  }
  const el = validateElement({ x: 64, y: 64, w: 400, h: 100, ...defaults, ...imageSize, ...g, ...children, id: newId("e"), name }, label);
  checkElementColors(deck, el, Object.keys(el));
  return el;
}

/** The deck being built by one applyOps call: its shell and slide list are already copies; a slide is
 * deep-copied the first time an op writes to it (`own`), so untouched slides stay shared with the input. */
export type Draft = { deck: Deck; owned: Set<Slide>; notes: string[] };

export function own(d: Draft, si: number): Slide {
  let s = d.deck.slides[si];
  if (!d.owned.has(s)) d.owned.add((s = d.deck.slides[si] = structuredClone(s)));
  return s;
}

/** Every slide-number field's text set to its slide's number (1-based); only slides whose numbers change are copied. */
export function numberSlides(d: Draft) {
  const runs = (s: Slide) => walk(s.elements).flatMap(({ el }) =>
    (el.type === "table" ? el.cells.flat().flatMap((c) => c.paragraphs) : el.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.field)));
  d.deck.slides.forEach((s, i) => {
    const n = String(i + 1);
    if (runs(s).some((r) => r.text !== n)) for (const r of runs(own(d, i))) r.text = n;
  });
}
