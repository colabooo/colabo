import { z } from "zod";
import {
  AnimationSchema,
  Paint,
  DEFAULT_FROM,
  defaultMs,
  RECIPE_IDS,
  ThemeFontsSchema,
  GroupElSchema,
  ImageElSchema,
  HexColor,
  ShapeElSchema,
  SlideSchema,
  TextElSchema,
  TableElSchema,
  CellSchema,
  Color,
  type Cell,
  ChartElSchema,
  ParagraphSchema,
  RunSchema,
  TransitionSchema,
  DeckSchema,
  newId,
  newSlide,
  slotOf,
  type Deck,
  type Element,
  type ImageEl,
  type TextEl,
  type TableEl,
  type ChartEl,
  type From,
  type GroupEl,
  type ComponentRecord,
  type Paragraph,
  type Slide,
} from "./model";
import { cleanTable, fillTable, newTable, tableSize, anchorAt } from "./table";
import { newChart } from "./chart";
import { getAsset } from "./assets";
import { headerUnit } from "./units";
import { uniqueName } from "./names";
import { BUILTIN_COMPONENTS, bulleted, FILLABLE, FILL_SHARE, barsEnd, inBand, NAME_RULE, reachOf, SQUEEZE_MAX, chartDefaults, chartLook, family, componentId, componentIds, componentName, clearOfImages, designOf, finishInsert, fitSlot, isFigure, takenComponentIds, getComponent, imageSlotsOf, mapColors, scaleType, setRole, slotsOf, snapshot, figureParts, withText, anchorCrop, cropNote, inkOf, BULLET_LH_MAX, ownTitle, takesTitle, TITLED, growTable, tightTable, roleStyle, roleSizes, mainRoleSize, rescrim, scrimOf, type WordColours, VARIANTS, arrangementOf, layoutIdOf, roleFamily, longClaim, familyOf, isLead, litRowNow, litRowOf, litTable, rowStyle, rowWords, unlitRow, sizeRemedy, rhythmTop, BODY_END, type Component } from "./components";
import { face, mode as kbMode, num as kbNum, readingFloor, readingOfRole, roleLadder, scaleOf } from "../kb";
import { THEME_IDS, presetTheme, type ThemeId } from "./themes";
import { chainOf, findPath, getAt, normalize, scale, siblingsOf, translate, updated, walk, type Path } from "./tree";

const SlideRef = z.union([z.string(), z.number().int()]);
/** A number slot's paragraphs given as runs (to recolour "87%", or carried from the group a replace re-runs, r3 B8/C1):
 * runs that set no size keep the slot's figure in its parts as plain text would (figureParts: a unit and a leading
 * qualifier at half size), each piece in the style of the run it came from. */
const unitRuns = (ps: Paragraph[], size: number | undefined): Paragraph[] => ps.map((p) => {
  const text = p.runs.map((r) => r.text).join(""), parts = size !== undefined && p.runs.every((r) => r.size === undefined) ? figureParts(text) : null;
  if (!parts) return p;
  const starts = p.runs.map((_, i) => p.runs.slice(0, i).reduce((n, r) => n + r.text.length, 0));
  return { ...p, runs: parts.flatMap((k) => p.runs.flatMap((r, i) => {
    const from = Math.max(k.from, starts[i]), to = Math.min(k.to, starts[i] + r.text.length);
    return to > from ? [{ ...r, text: text.slice(from, to), ...(k.half && { size: Math.round(size! * 5) / 10 }) }] : [];
  })) };
});
/** update text: lines, or paragraphs whose runs set only what they change. */
/** Words, paragraphs, or a number as its words ("size": 96, "focus": 2). */
const TextValue = z.union([z.string(), z.number().transform(String), z.array(ParagraphSchema)]);
/** update style: run fields laid over every run, and the paragraph's alignment, line height and list (null: none). */
const StylePatch = RunSchema.omit({ text: true, field: true }).extend({
  align: ParagraphSchema.shape.align, lineHeight: ParagraphSchema.shape.lineHeight, list: ParagraphSchema.shape.list.unwrap().nullable().optional(),
}).strict();
/** New words in an element's own style: line i (or given paragraph i) takes paragraph i's alignment, line height and
 * list, and its first run's style (the last paragraph's past the end); a given run keeps what it sets itself. A number
 * slot sets a unit after its digits at half size again. Korean line height is applied only when the text turns Korean. */
function keepStyle(ps: Paragraph[], value: string | Paragraph[], unit = false): Paragraph[] {
  const lines: Paragraph[] = typeof value === "string" ? value.split("\n").map((t) => ({ runs: [{ text: t }] })) : value;
  const was = ps.some((p) => p.runs.some((r) => /[가-힯]/.test(r.text)));
  return lines.flatMap((given, i) => {
    const model = ps[Math.min(i, ps.length - 1)] ?? { runs: [] };
    const { runs: _r, ...para } = model;
    // A unit run (a number slot's second, smaller run) is the template's own: the line is redone from its first run.
    const out = withText([{ ...para, runs: [model.runs.find((r) => !r.field) ?? model.runs[0] ?? { text: "" }] }], typeof value === "string" ? given.runs[0].text : unit ? unitRuns([given], model.runs[0]?.size) : [given], { unit });
    // Text that was Korean already has its Korean line height: keep it as it is. withText keeps alignment and line
    // height; the list comes back here.
    return out.map((p): Paragraph => {
      const listed = { ...p, ...(model.list && { list: model.list }) };
      if (!was) return listed;
      const { lineHeight: _x, ...q } = listed;
      return model.lineHeight === undefined ? q : { ...q, lineHeight: model.lineHeight };
    });
  });
}
const PARA_KEYS = ["align", "lineHeight", "list"] as const;
const RUN_STYLE = ["bold", "weight", "italic", "underline", "color", "size", "font", "tracking"] as const;
/** `update` paragraphs given by an agent, completed from the element's own (r2 B5: runs that set only the weight lost
 * the slot's size and line height). Paragraph i takes what it leaves unset (alignment, line height, list) from the
 * element's paragraph i, its first past the end; run j from that paragraph's run j, its first (non-field) run past the
 * end. A run that sets bold or weight takes neither (weight wins over bold). A key set to null is dropped, not taken.
 * Anything not an array of objects is returned as given (the schema reports it). */
function inheritParagraphs(own: Paragraph[], given: unknown): unknown {
  if (!own.length || !Array.isArray(given) || !given.every((p) => p && typeof p === "object" && Array.isArray(p.runs))) return given;
  const fill = (base: object, keys: readonly string[], g: Record<string, unknown>) => {
    const out: Record<string, unknown> = { ...g }, b = base as Record<string, unknown>;
    for (const k of keys) if (!(k in out) && b[k] !== undefined) out[k] = b[k];
    for (const k of Object.keys(out)) if (out[k] === null) delete out[k];
    return out;
  };
  return given.map((p: Record<string, unknown> & { runs: unknown[] }, i) => {
    const model = own[i] ?? own[0], runs0 = model.runs.filter((r) => !r.field), first = runs0[0] ?? (own[0].runs.find((r) => !r.field) as Run | undefined);
    return { ...fill(model, PARA_KEYS, p), runs: p.runs.map((r, j) => {
      if (!r || typeof r !== "object") return r;
      const g = r as Record<string, unknown>, base = (model.runs[j] && !model.runs[j].field ? model.runs[j] : first) ?? {};
      return fill(base, RUN_STYLE.filter((k) => !((k === "bold" || k === "weight") && ("bold" in g || "weight" in g))), g);
    }) };
  });
}
type Run = Paragraph["runs"][number];

/** Where a report page's body area starts: 36px under its head message (y 244 under a one-line head), never above 244. */
const NONE_TEXT = /^\s*none\s*$/i;
const pageBodyTop = (page: GroupEl) => {
  const head = walk([page]).map((n) => n.el).filter((e) => e.name === "headline" || e.name === "title");
  return Math.max(244, ...head.map((e) => Math.ceil(e.y + e.h) + 36));
};
/** Elements a step run never dims: the slide's title and page furniture. */
const KEEP_LIT = /^(title|section-label|deck-name|page-number|mark)(-\d+)?$/;
export type SlideRef = z.infer<typeof SlideRef>;

const A = AnimationSchema.shape;
const AnimationInput = z.strictObject({
  id: z.string().optional(), // kept when it names an animation already on the slide
  target: z.string(),
  kind: A.kind,
  effect: A.effect,
  from: A.from,
  trigger: A.trigger.optional(),
  delay: A.delay.optional(),
  duration: A.duration.optional(),
});
const T = TransitionSchema.shape;

export const OpSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add"),
    slide: SlideRef,
    element: z.looseObject({ type: z.enum(["text", "shape", "image", "table", "chart", "group"]) }),
    parent: z.string().optional(), // a group to add into; index is then within its children
    index: z.number().int().optional(),
  }),
  z.strictObject({
    op: z.literal("insertComponent"),
    slide: SlideRef,
    component: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
    w: z.number().positive().optional(), // scales the component, keeping its aspect; type scales with it
    h: z.number().positive().optional(), // a row layout's block fills this height from y (components FILLABLE)
    name: z.string().min(1).optional(),
    // slot (child name) → its new text (lines are paragraphs), or paragraphs whose runs override the slot's style
    text: z.record(z.string(), TextValue).optional(),
    images: z.record(z.string(), z.string()).optional(), // image slot (image child name) → an asset id (the bridge imports paths)
    index: z.number().int().optional(),
    // slot family ("step-#") → steps its text is taken down by (components Squeeze); the app's measuring pass sets it
    // (−1: the measure found the family's text narrower than the estimate, r4 C13)
    fit: z.record(z.string(), z.number().int().min(-1).max(SQUEEZE_MAX)).optional(),
    // "previous": the slide before is copied underneath, dimmed, so the component (a number) reads as its result
    over: z.enum(["previous"]).optional(),
    // Page furniture: the other slides that take the same one (a section's pages in one op, r6 C5).
    slides: z.array(SlideRef).min(1).optional(),
    // A placed component's group (id or name) re-run in its place (r3 B15): slots left out of text keep its words, a
    // body layout its place and width, the group its id, name and z-order; one op, one undo step.
    replace: z.string().optional(),
  }),
  // Saves an element to the user's component library; the deck does not change (the bridge writes the file).
  z.strictObject({ op: z.literal("saveComponent"), target: z.string(), slide: SlideRef.optional(), name: z.string() }),
  z.strictObject({ op: z.literal("group"), targets: z.array(z.string()).min(1), slide: SlideRef.optional(), name: z.string().min(1).optional() }),
  z.strictObject({ op: z.literal("ungroup"), target: z.string(), slide: SlideRef.optional() }),
  // exact: props.paragraphs replace the element's as they are (the editor's commits); else what they leave unset is kept.
  // bands "stay": a group moved or resized keeps its head- and foot-band furniture (a source, the slide number) where it
  // is (the agent's default, set by the bridge; the editor's drag moves the whole group).
  z.strictObject({ op: z.literal("update"), target: z.string(), slide: SlideRef.optional(), props: z.record(z.string(), z.unknown()), exact: z.literal(true).optional(), bands: z.enum(["stay", "move"]).optional() }),
  z.strictObject({ op: z.literal("updateCell"), target: z.string(), slide: SlideRef.optional(), row: z.number().int().nonnegative(), col: z.number().int().nonnegative(), props: CellSchema.pick({ paragraphs: true, fill: true, verticalAlign: true }).partial().extend({ fill: Color.nullable().optional(), verticalAlign: z.enum(["top", "middle", "bottom"]).nullable().optional() }), exact: z.literal(true).optional() }),
  z.strictObject({ op: z.literal("delete"), target: z.string(), slide: SlideRef.optional() }),
  z.strictObject({ op: z.literal("reorder"), target: z.string(), slide: SlideRef.optional(), index: z.number().int() }),
  z.strictObject({ op: z.literal("addSlide"), index: z.number().int().optional(), background: Paint.optional() }),
  z.strictObject({ op: z.literal("deleteSlide"), slide: SlideRef }),
  z.strictObject({ op: z.literal("duplicateSlide"), slide: SlideRef, index: z.number().int().optional() }),
  // A focus build as slides: the slide takes the first step, a copy after it each further step; in each, what is not
  // named (titles and furniture aside) is dimmed to `dim` (0 hides it: an add build).
  z.strictObject({
    op: z.literal("stepRun"), slide: SlideRef,
    steps: z.array(z.strictObject({ focus: z.array(z.string()).min(1) })).min(1).max(12),
    dim: z.number().min(0).max(1).optional(),
    transition: z.enum(["none", "morph"]).optional(),
  }),
  // Every display role at its smallest size in the deck, by re-running the layouts that set it larger (holdPlan).
  z.strictObject({ op: z.literal("holdSizes"), components: z.array(z.string()).min(1).optional() }),
  z.strictObject({
    op: z.literal("updateSlide"),
    slide: SlideRef,
    props: z.strictObject({ background: Paint.optional(), notes: z.string().optional() }),
  }),
  z.strictObject({ op: z.literal("moveSlide"), slide: SlideRef, index: z.number().int() }),
  z.strictObject({ op: z.literal("setAnimations"), slide: SlideRef, animations: z.array(AnimationInput) }),
  z.strictObject({
    op: z.literal("setTransition"),
    slide: SlideRef,
    transition: z.strictObject({ effect: T.effect, duration: T.duration.optional(), from: T.from }),
  }),
  z.strictObject({
    op: z.literal("setTheme"),
    preset: z.string().optional(), // a built-in theme id (themes.ts); `theme` then overrides it
    theme: z.strictObject({
      colors: z.record(z.string(), HexColor).optional(),
      fonts: ThemeFontsSchema.partial().optional(),
    }).optional(),
    recipe: z.string().nullable().optional(), // the deck's style recipe (recipes.ts), recorded for the agent; null clears it
    minutes: z.number().min(1).max(240).nullable().optional(), // the talk's length, for outline's slide count; null clears it

  }),
]);
export type Op = z.infer<typeof OpSchema>;

/** `saved`: components the batch's saveComponent ops made, for the caller to write to the library. */
/** `ran` (player only): how many ops ran before the stop; absent when none did. */
export type ApplyResult = { ok: true; deck: Deck; created: string[]; saved?: Component[]; notes?: string[] } | { ok: false; index: number; message: string; ran?: number };

class OpError extends Error {}
/** A slide-title clamp that left the block no room (r7 review: a table pushed under a tall title ran off the slide):
 * the insert runs again at the y given, and the message says why. */
class ClampMiss extends Error {}
/** A group's body: its parts out of the head and foot bands, as one box. */
const bodyOf = (g: GroupEl) => normalize([{ ...g, children: g.children.filter((e) => !inBand(e)) }])[0] ?? g;
const round2 = (v: number) => Math.round(v * 100) / 100;
/** Where a group's body is drawn, with each body part's type, x, y and w: the record's `at`. */
const atOf = (g: GroupEl): NonNullable<ComponentRecord["at"]> => {
  const b = bodyOf(g), parts = g.children.filter((e) => !inBand(e)).map((e): [string, number, number, number] => [e.type, round2(e.x), round2(e.y), round2(e.w)]);
  return { x: round2(b.x), y: round2(b.y), w: round2(b.w), h: round2(b.h), ...(parts.length && { parts }) };
};
/** How far the group has moved since `at` was written: the offset most of its recorded parts agree on, each matched to a
 * part of the same type and width now. Parts deleted, added or grown by the app's refit do not move it; a tie or no match
 * gives undefined. */
function partsMove(at: NonNullable<ComponentRecord["at"]>, g: GroupEl): { dx: number; dy: number } | undefined {
  const votes = new Map<string, number>(), kids = g.children.filter((e) => !inBand(e));
  for (const [t, px, py, pw] of at.parts ?? [])
    for (const c of kids) if (c.type === t && Math.abs(c.w - pw) <= 1) { const k = `${Math.round(c.x - px)},${Math.round(c.y - py)}`; votes.set(k, (votes.get(k) ?? 0) + 1); }
  const [best, next] = [...votes].sort((a, b) => b[1] - a[1]);
  if (!best || (next && next[1] === best[1])) return undefined;
  // One part alone is no agreement where several were recorded (r8 review: parts all replaced by hand, one of them of an
  // old one's type and width, read as a move by the distance between the two).
  if (best[1] < Math.min(2, Math.ceil(at.parts!.length / 2))) return undefined;
  const [dx, dy] = best[0].split(",").map(Number);
  return { dx, dy };
}
/** Whether two of the recorded parts are still there by type and width. */
const matched = (at: NonNullable<ComponentRecord["at"]>, g: GroupEl) => {
  const kids = g.children.filter((e) => !inBand(e)).map((c) => [c.type, c.w] as const);
  return (at.parts ?? []).filter(([t, , , w]) => { const k = kids.findIndex(([ct, cw]) => ct === t && Math.abs(cw - w) <= 1); if (k >= 0) kids.splice(k, 1); return k >= 0; }).length >= 2;
};
/** The recorded box true to where the group is drawn now (r7 review: a copy pasted 300px lower, its record unchanged,
 * replaced back onto the original): moved by as much as the group's body has moved since the record was written, by any
 * path (update, the editor's copy and paste, a group added by hand). The move is read from the body's top-left corner:
 * the app's own refit after an insert (a table's rows grown to their text in real layout) changes its height, not that
 * corner, and a body whose top dropped while its bottom stayed lost a top part, not moved. A record with no drawn place (an older deck), or a group whose width changed since without update (not a
 * move), keeps only its size: x and y are where the block is drawn now. A record with no box has only the move its
 * parts agree on. */
function liveBox(rec: ComponentRecord, g: GroupEl): { box?: NonNullable<ComponentRecord["box"]>; moved?: { dx: number; dy: number }; lost?: boolean } {
  const b = rec.box, at = rec.at, near = (p: number, q: number) => Math.abs(p - q) <= 1;
  const pm = at?.parts?.length ? partsMove(at, g) : undefined;
  if (pm) {
    const dx = Math.abs(pm.dx) <= 1 ? 0 : pm.dx, dy = Math.abs(pm.dy) <= 1 ? 0 : pm.dy;
    if (!dx && !dy) return { box: b };
    return { box: b && { ...b, ...(b.x !== undefined && { x: round2(b.x + dx) }), ...(b.y !== undefined && { y: round2(b.y + dy) }) }, moved: { dx, dy } };
  }
  if (!b) return {};
  const body = bodyOf(g);
  // Several parts recorded and not two of them left where they can be matched: the group was rebuilt by hand, and its
  // corner says nothing of a move (r8 review): its box is where it is drawn now.
  if ((at?.parts?.length ?? 0) > 2 && !matched(at!, g)) { const { x: _x, y: _y, ...size } = b; return { box: size, lost: b.x !== undefined || b.y !== undefined }; }
  // A top part removed by hand (its title deleted) lowers the body's top but leaves its bottom: not a move (r8 review).
  if (at && near(body.x, at.x) && (near(body.y, at.y) || (body.y > at.y && near(body.y + body.h, at.y + at.h)))) return { box: b };
  if (at && near(body.w, at.w)) {
    const dx = near(body.x, at.x) ? 0 : body.x - at.x, dy = near(body.y, at.y) ? 0 : body.y - at.y;
    return { box: { ...b, ...(b.x !== undefined && { x: round2(b.x + dx) }), ...(b.y !== undefined && { y: round2(b.y + dy) }) }, moved: { dx, dy } };
  }
  const { x, y, ...size } = b;
  return { box: size, lost: x !== undefined || y !== undefined };
}
const BUILTIN_IDS = new Set(BUILTIN_COMPONENTS.map((c) => c.id));
const fail = (message: string): never => {
  throw new OpError(message);
};

/** A slide as results name it: its number from 1, its id, the index an op takes ("slide 5 [s_ab12cd] index 4"). */
export const slideName = (deck: Deck, i: number) => `slide ${i + 1} [${deck.slides[i].id}] index ${i}`;
function resolveSlide(deck: Deck, ref: SlideRef): number | string {
  if (typeof ref === "number") return ref >= 0 && ref < deck.slides.length ? ref : `slide index ${ref} out of range`;
  const i = deck.slides.findIndex((s) => s.id === ref);
  return i >= 0 ? i : `no slide '${ref}'`;
}

const slideIndex = (deck: Deck, ref: SlideRef) => {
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

function unknownKey(label: string, key: string, known: string[]): string {
  if (known.includes("paragraphs") && RUN_KEYS.includes(key)) return `${label} has no prop '${key}'; ${RUNS_HINT}`;
  const close = known
    .map((k) => [k, editDistance(key, k)] as const)
    .filter(([, d]) => d <= 2 && d < key.length)
    .sort((a, b) => a[1] - b[1])[0];
  return `${label} has no prop '${key}'${close ? ` (did you mean '${close[0]}'?)` : ""}`;
}

// Keys of the object schema at `path` inside an op variant, for "did you mean" hints.
function keysAt(raw: unknown, path: PropertyKey[]): string[] {
  const op = (raw as { op?: unknown }).op;
  let s: z.ZodType | undefined = OpSchema.options.find((o) => o.shape.op.value === op);
  for (const seg of path) {
    if (s instanceof z.ZodOptional) s = s.unwrap() as z.ZodType;
    if (s instanceof z.ZodArray) {
      s = s.element as z.ZodType;
      continue;
    }
    s = s instanceof z.ZodObject ? (s.shape as Record<string, z.ZodType>)[String(seg)] : undefined;
  }
  if (s instanceof z.ZodOptional) s = s.unwrap() as z.ZodType;
  return s instanceof z.ZodObject ? Object.keys(s.shape) : [];
}

function opError(raw: unknown, error: z.ZodError): string {
  // A typo'd key also shows up as a missing one; the typo is the useful report.
  const issue = error.issues.find((i) => i.code === "unrecognized_keys") ?? error.issues[0];
  const where = issue.path.map((p, i) => (typeof p === "number" ? `[${p}]` : i ? `.${String(p)}` : String(p))).join("");
  if (issue.code === "unrecognized_keys")
    return unknownKey(where ? `op '${where}'` : "op", issue.keys[0], keysAt(raw, issue.path));
  return `invalid op: ${where || "op"}: ${issue.message}`;
}

const SCHEMAS = { text: TextElSchema, shape: ShapeElSchema, group: GroupElSchema, image: ImageElSchema, table: TableElSchema, chart: ChartElSchema } as const;
const schemaFor = (type: unknown, label: string) =>
  Object.hasOwn(SCHEMAS, String(type)) ? SCHEMAS[type as keyof typeof SCHEMAS] : fail(`${label}: type must be text, shape, image, table, chart or group`);

function validateElement(el: Record<string, unknown>, label: string): Element {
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

function parseOrFail<S extends z.ZodType>(schema: S, value: unknown, label: string): z.infer<S> {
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

/** Checks only the given element fields, so untouched legacy colours keep loading and editing. */
/** A paint: a colour (checkColor), a theme gradient the deck has, or a gradient whose stops are colours. */
function checkPaint(deck: Deck, p: Paint | undefined) {
  if (p === undefined) return;
  if (typeof p !== "string") return p.stops.forEach((s) => checkColor(deck, s.color));
  if (!p.startsWith("gradient.")) return checkColor(deck, p);
  const names = Object.keys(deck.theme.gradients ?? {});
  if (!names.includes(p.slice(9))) fail(`'${p}' is not one of this theme's gradients (${names.length ? names.map((n) => `gradient.${n}`).join(", ") : "it has none; use a gradient {kind, angle, stops} or a preset with gradients"})`);
}

function checkElementColors(deck: Deck, el: Partial<Element>, keys: string[]) {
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

function checkIndex(index: number, max: number) {
  if (index < 0 || index > max) fail(`index ${index} out of range 0..${max}`);
}

function locate(deck: Deck, target: string, slide?: SlideRef) {
  const r = findElement(deck, target, slide);
  return typeof r === "string" ? fail(r) : r;
}

const taken = (name: string) => fail(`element name '${name}' already exists on this slide`);
const namesOn = (slide: { elements: Element[] }) => new Set(walk(slide.elements).map((n) => n.el.name));

/** A new element from `given` (a group with its children) with fresh ids and defaults, its names added to `names`.
 * A given top-level name already taken fails; descendants get a unique name instead (copies of a group). */
/** `part`: inside a component's group, where a renamed descendant records the slot it is (model slotOf). */
function build(deck: Deck, given: unknown, names: Set<string>, top: boolean, part = false): Element {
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
    type === "table" ? newTable(3,3,720,240) : type === "chart" ? newChart() : type === "text" ? { paragraphs: [{ runs: [{ text: "" }] }] } : type === "image" ? { fit: "cover" } : type === "shape" ? { geometry: "rect", ...(g.stroke === undefined && { fill: "accent1" }) } : {}; // stroke, no fill: an outline
  if (type === "group" && !Array.isArray(g.children)) fail(`${label}: children must be an array of elements`);
  const children = type === "group" && { children: (g.children as unknown[]).map((c) => build(deck, c, names, false, part || !!g.component)) };
  if (type === "table") Object.assign(g, tableSize(defaults as import("./model").TableEl, g));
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
    const t = { ...defaults, ...g } as import("./model").TableEl;
    if (Array.isArray(t.cells) && Array.isArray(t.rows)) for (const [k, v] of Object.entries(cleanTable(t))) if (g[k] === undefined) g[k] = v;
  }
  const el = validateElement({ x: 64, y: 64, w: 400, h: 100, ...defaults, ...imageSize, ...g, ...children, id: newId("e"), name }, label);
  checkElementColors(deck, el, Object.keys(el));
  return el;
}

/** The deck being built by one applyOps call: its shell and slide list are already copies; a slide is
 * deep-copied the first time an op writes to it (`own`), so untouched slides stay shared with the input. */
type Draft = { deck: Deck; owned: Set<Slide>; notes: string[] };

function own(d: Draft, si: number): Slide {
  let s = d.deck.slides[si];
  if (!d.owned.has(s)) d.owned.add((s = d.deck.slides[si] = structuredClone(s)));
  return s;
}

/** Every slide-number field's text set to its slide's number (1-based); only slides whose numbers change are copied. */
function numberSlides(d: Draft) {
  const runs = (s: Slide) => walk(s.elements).flatMap(({ el }) =>
    (el.type === "table" ? el.cells.flat().flatMap((c) => c.paragraphs) : el.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.field)));
  d.deck.slides.forEach((s, i) => {
    const n = String(i + 1);
    if (runs(s).some((r) => r.text !== n)) for (const r of runs(own(d, i))) r.text = n;
  });
}

/** The size a role already has in the deck (its smallest, lint role-size's), for an insert or replace that names none
 * (r4 C5, A6: holding one role at one size took "size" on every later insert): the cap and the slide it comes from. */
function deckSizeOf(deck: Deck, slide: Slide, id: string, items?: number, long = false, leads = false): { size: number; slide: number } | undefined {
  let best: { size: number; slide: number } | undefined;
  deck.slides.forEach((s, i) => {
    if (s === slide || s.stepOf) return;
    for (const e of s.elements) {
      const eid = layoutIdOf(e);
      if (!eid || familyOf(e, eid) !== roleFamily(id, items, long, leads)) continue;
      const z = mainRoleSize(e);
      if (z && (!best || z < best.size)) best = { size: z, slide: i + 1 };
    }
  });
  return best;
}
/** Words of the recipe's budget (words.max) a slide has left once `el` is on it, its words outside the head and foot bands. */
function spare(slide: Slide, el: Element, recipe: string | undefined): number {
  const texts = walk([...slide.elements, el]).map((n) => n.el).filter((e) => e.type !== "table" && e.type !== "group" && e.y + e.h > 64 && e.y < 620);
  return kbNum("words.max", recipe) - texts.reduce((n, e) => n + (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.text).join("").split(/\s+/)).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^0?\d$/.test(w)).length, 0);
}
/** The insert result's line on its display sizes (r3 C2: the size a component chose was known only from deck lint):
 * the size each took and, where the same role stands at another size elsewhere in the deck, the size to pass. */
function roleSizeNote(deck: Deck, slide: Slide, g: Element): string | undefined {
  const mine = roleSizes(g);
  if (!mine.size) return undefined;
  const parts = [...mine].map(([key, size]) => {
    const other = new Map<number, number[]>();
    deck.slides.forEach((s, i) => { if (s === slide || s.stepOf) return; for (const e of s.elements) { const z = roleSizes(e).get(key); if (z !== undefined && z !== size) other.set(z, [...(other.get(z) ?? []), i + 1]); } });
    const slot = key.slice(key.indexOf(" ") + 1);
    if (!other.size) return `${slot} ${size}px`;
    const least = Math.min(size, ...other.keys());
    return `${slot} ${size}px, but ${[...other].map(([z, ss]) => `${z}px on slide${ss.length > 1 ? "s" : ""} ${ss.join(", ")}`).join(" and ")}: one role, one size — ${sizeRemedy(key, size, least < size ? least : Math.max(...other.keys()), true)} (lint role-size; {"op":"holdSizes"} holds every role at its smallest in one op)`;
  });
  return `insertComponent "${layoutIdOf(g)}": ${parts.join("; ")}`;
}
/** What a chart's hand edits may have changed (update): its axis, labels, text size and scale, direction, label room and
 * opacity, and its series' colours. */
const CHART_KEPT = ["axis", "labels", "fontSize", "format", "legend", "min", "max", "horizontal", "labelWidth", "opacity"] as const;
/** Those a chart keeps under new rows: the rest is the data's. */
const CHART_LOOK: readonly string[] = ["axis", "fontSize", "horizontal", "opacity"];
/** What an unset one draws as (a "full" axis is stored unset). */
const UNSET: Partial<Record<(typeof CHART_KEPT)[number], unknown>> = { axis: "full", labels: false, fontSize: 16, horizontal: false, opacity: 1 };
/** The record of a chart as drawn (look): those, its colours, and its kind and width, which are the layout's to set. */
const chartKept = (e: ChartEl): Record<string, unknown> => ({ ...Object.fromEntries(CHART_KEPT.map((k) => [k, e[k] ?? UNSET[k]])), colors: e.series.map((s) => s.color ?? null), kind: e.kind, w: round2(e.w) });
/** `next`, a replaced group's chart drawn anew, with what was set by hand on the chart it replaces (round r7 A6): what that
 * one has otherwise than the app drew it (`look`), or with no record (an older deck) on a page's own re-lay all that is
 * neither what the app draws now nor what it drew then (a recipe's "minimal" axis, W6 review m1). New rows take its look
 * only (CHART_LOOK), a new focus no colours. `reset`: what was set by hand and is not kept. */
function keepChart(next: ChartEl, was: ChartEl, look: string | undefined, relay: boolean, rows: boolean, focus: boolean, recipe: string | undefined): { el: ChartEl; kept: string[]; reset: string[] } {
  let drawn: Record<string, unknown> | undefined;
  try { drawn = look === undefined ? undefined : JSON.parse(look); } catch { drawn = undefined; }
  if (!drawn && !relay) return { el: next, kept: [], reset: [] };
  const now = chartKept(was), then = drawn ?? chartKept(next), since = ["horizontal", "labelWidth", "opacity", "kind", "w"], differs = (k: string) => (!drawn || "kind" in drawn || !since.includes(k)) && (k !== "w" || "w" in then) && JSON.stringify(now[k]) !== JSON.stringify(then[k]);
  const edited = CHART_KEPT.filter((k) => differs(k) && !(!drawn && k === "axis" && recipe && now.axis === kbMode("chart.axis", recipe)));
  const keys = edited.filter((k) => (!rows || CHART_LOOK.includes(k)) && !(k === "horizontal" && next.kind !== "bar"));
  const el = { ...next } as ChartEl;
  // An unset one is its drawn value: left unset it would take the recipe's again (build).
  for (const k of keys) { const v = was[k] ?? UNSET[k]; if (v === undefined) delete el[k]; else Object.assign(el, { [k]: v }); }
  const coloured = differs("colors"), colours = coloured && !rows && !focus && was.series.length === next.series.length;
  if (colours) el.series = next.series.map((s, i) => { const { color: _c, ...rest } = s, c = was.series[i].color; return c ? { ...rest, color: c } : rest; });
  const reset = [...edited.filter((k) => !keys.includes(k)), ...(coloured && !colours && !focus ? ["colours"] : []), ...(drawn && differs("kind") ? ["kind"] : []), ...(drawn && differs("w") && Math.abs(was.w - Number(drawn.w)) > 1 ? ["width"] : [])];
  return { el, kept: [...keys, ...(colours ? ["colours"] : [])], reset };
}
/** The user locked `e` or something in it: what no write of the app's own (a page's re-lay, a scrim set again, a step run's
 * dimming, holdSizes) may change (W6 review P1). */
const lockIn = (e: Element) => walk([e]).some((n) => n.el.locked);
/** A replaced group's parts keep their ids by slot and type, so what names them (a client's last read, the selection) still
 * does, and their locks. */
function keepIds(g: GroupEl, old: GroupEl): GroupEl {
  const was = new Map<string, Element[]>(), key = (e: Element) => `${e.type} ${slotOf(e)}`;
  for (const { el } of walk(old.children)) was.set(key(el), [...(was.get(key(el)) ?? []), el]);
  const take = (e: Element): Element => { const o = was.get(key(e))?.shift(), out = o ? { ...e, id: o.id, ...(o.locked && { locked: true }) } : e; return out.type === "group" ? { ...out, children: out.children.map(take) } : out; };
  return { ...g, children: g.children.map(take) };
}
/** What holdSizes re-runs (round r7 A9, C11: "insert the tightest slide first" cannot be known before its words are): each
 * placed layout whose numbers, claim or prices are larger than the same role's smallest in the deck, with that size, as the
 * insertComponent replace calls an agent would have made one by one; and a line on what was held and what could not be. */
export function holdPlan(deck: Deck, components?: string[]): { ops: unknown[]; note: string; left: string } {
  const at = new Map<string, { size: number; slide: number; g: GroupEl; id: string }[]>();
  deck.slides.forEach((s, i) => {
    if (s.stepOf) return;
    for (const g of s.elements) {
      const id = layoutIdOf(g);
      if (!id || g.type !== "group" || (components && !components.includes(id))) continue;
      for (const [key, size] of roleSizes(g)) if (!/ "title"$/.test(key)) at.set(key, [...(at.get(key) ?? []), { size, slide: i, g, id }]);
    }
  });
  const ops = new Map<string, unknown>(), held: string[] = [], left: string[] = [];
  for (const [key, all] of at) {
    const least = Math.min(...all.map((x) => x.size)), over = all.filter((x) => x.size > least);
    if (!over.length) continue;
    const c = getComponent(over[0].id), on = (xs: typeof all) => `slide${xs.length > 1 ? "s" : ""} ${xs.map((x) => x.slide + 1).join(", ")}`;
    if (!c || !slotsOf(c, scaleOf(deck.recipe)).includes("size")) { left.push(`${key} is ${least}px on ${on(all.filter((x) => x.size === least))} and larger on ${on(over)}: it has no size option (shorten the longest)`); continue; }
    const locked = over.filter((x) => lockIn(x.g)), steps = over.filter((x) => !locked.includes(x) && deck.slides.some((s) => s.stepOf === deck.slides[x.slide].id)), run = over.filter((x) => !steps.includes(x) && !locked.includes(x));
    if (locked.length) left.push(`${key} on ${on(locked)}: locked by the user`);
    if (steps.length) left.push(`${key} on ${on(steps)}: a step run's first slide (replace it with "size":"${least}" and run stepRun again)`);
    for (const x of run) ops.set(x.g.id, { op: "insertComponent", slide: deck.slides[x.slide].id, component: x.id, replace: x.g.id, text: { size: String(least) } });
    if (run.length) held.push(`${key} at ${least}px on ${on(run)} (its size on ${on(all.filter((x) => x.size === least))})`);
  }
  return { ops: [...ops.values()], left: left.join("; "), note: `holdSizes: ${held.length ? `held ${held.join("; ")}` : "every role with a size option is one size already"}${left.length ? `. Not held: ${left.join("; ")}` : ""}` };
}
/** holdPlan until nothing is left to hold (W6 review m6: held at 104px one was drawn at 96, the next size its arrangement has,
 * and a second call held the others at that): each layout re-run once, at the size the last pass gives it. `run` lays them
 * out on the deck as it is. */
export function holdAll(deck: Deck, components: string[] | undefined, run: (ops: unknown[]) => Deck): { ops: unknown[]; note: string } {
  const g = holdSteps(deck, components);
  let step = g.next();
  while (!step.done) step = g.next(run(step.value));
  return step.value;
}
/** Its passes: yields the re-runs to lay out, takes the deck they leave, returns them with the line on what was held. */
export function* holdSteps(deck: Deck, components?: string[]): Generator<unknown[], { ops: unknown[]; note: string }, Deck> {
  const first = holdPlan(deck, components), ops = new Map(first.ops.map((o) => [(o as { replace: string }).replace, o]));
  let now = deck, plan = first;
  for (let pass = 0; pass < 6 && plan.ops.length; pass++) {
    for (const o of plan.ops) ops.set((o as { replace: string }).replace, o);
    now = yield [...ops.values()];
    plan = holdPlan(now, components);
  }
  if (!ops.size) return first;
  // Said as drawn: each role re-run, its size now and where.
  const done = new Map<string, Map<number, number[]>>(), rest = new Map<string, number[]>();
  now.slides.forEach((s, i) => { if (!s.stepOf) for (const e of s.elements) for (const [key, size] of roleSizes(e)) {
    if (/ "title"$/.test(key)) continue;
    if (!ops.has(e.id)) { rest.set(`${key} ${size}`, [...(rest.get(`${key} ${size}`) ?? []), i + 1]); continue; }
    const at = done.get(key) ?? new Map<number, number[]>();
    done.set(key, at.set(size, [...(at.get(size) ?? []), i + 1]));
  } });
  const slides = (xs: number[]) => `slide${xs.length > 1 ? "s" : ""} ${xs.join(", ")}`;
  const held = [...done].map(([key, at]) => `${key} ${[...at].map(([z, xs]) => `at ${z}px on ${slides(xs)}${rest.has(`${key} ${z}`) ? ` (its size on ${slides(rest.get(`${key} ${z}`)!)})` : ""}`).join(" and ")}`);
  return { ops: [...ops.values()], note: `holdSizes: held ${held.join("; ")}${plan.ops.length ? `. Still larger on ${slides(plan.ops.map((o) => now.slides.findIndex((s) => s.id === (o as { slide: string }).slide) + 1))}` : ""}${plan.left ? `. Not held: ${plan.left}` : ""}` };
}
/** The row layouts that may go over their area instead of side by side (components stacks). */
const STACKS = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2"]);
/** The built-in a group was inserted as. */
const layoutOfGroup = (e: Element) => e.type !== "group" ? undefined : e.component && BUILTIN_IDS.has(e.component.id) ? e.component.id : componentIdOf(e.name);
/** The type role whose largest size bounds a layout's `size` (its main text). */
const SIZE_ROLE: Record<string, import("./components").Role> = { "hero-stat": "hero", "metric-grid": "hero", "metric-grid-2": "hero", "metric-grid-4": "hero", statement: "statement", "statement-center": "statement", "before-after": "display", pricing: "display" };
/** Recorded slots that cannot be (W5 re-review n2: a file edited by hand, its group's replace failed): one the layout has not,
 * or one two parts claim. Such a part is read by its name's number, off by as much as the group's other parts are (of two
 * that claim one slot and no name says which, the first has it); where nothing says by how much its slot is dropped and the
 * group is read by rank. Any other recorded slot is the app's and wins over the name, which is the user's (W6 review M3: a
 * part renamed in Layers lost its words). Returns how they were read. */
function cleanSlots(parts: Element[], slots: string[]): string | undefined {
  const known = new Set(slots), fams = new Set(slots.map(family)), count = new Map<string, number>();
  for (const e of parts) count.set(slotOf(e), (count.get(slotOf(e)) ?? 0) + 1);
  const bad = parts.filter((e) => e.slot !== undefined && (!known.has(e.slot) ? fams.has(family(e.slot)) || fams.has(family(e.name)) || known.has(e.name.replace(/-\d+$/, "")) : count.get(e.slot)! > 1));
  if (!bad.length) return undefined;
  const num = (t: string) => Number(/\d+/.exec(t)?.[0] ?? NaN), off = new Map<number, number>();
  for (const e of parts) if (e.slot !== undefined && !bad.includes(e) && /\d/.test(e.slot) && family(e.name) === family(e.slot)) { const d = num(e.name) - num(e.slot); off.set(d, (off.get(d) ?? 0) + 1); }
  const by = [...off].sort((a, b) => b[1] - a[1])[0]?.[0];
  const said: string[] = [], claims = bad.map((e) => [e, e.slot!] as const);
  for (const e of bad) delete e.slot;
  const used = new Set(parts.filter((e) => e.slot !== undefined).map(slotOf));
  if (by !== undefined) for (const e of bad) {
    const bare = e.name.replace(/-\d+$/, ""), s = fams.has(family(e.name)) && /\d/.test(e.name) ? e.name.replace(/\d+/, (n) => String(Number(n) - by)) : known.has(bare) ? bare : undefined;
    if (!s || !known.has(s) || used.has(s)) continue;
    e.slot = s;
    used.add(s);
    said.push(`"${e.name}" is "${s}"`);
  }
  for (const [e, s] of claims) if (e.slot === undefined && known.has(s) && !used.has(s)) { e.slot = s; used.add(s); }
  return said.length ? `a recorded slot of its parts was none the layout could have; they are read as ${said.slice(0, 4).join(", ")}` : undefined;
}
/** The slots of a component group's parts renamed by a build that did not record them (a second group or a pasted copy in an
 * older deck), where a slot the layout needs is missing by name: a name that is a slot and a number ("title-2") is that slot;
 * a numbered family (its figures, "metric-4" to "metric-6") is counted from one by its main part, and every other numbered
 * part takes the number of the main part it lies beside or under. Only where the rename shows (the missing name is taken on
 * the slide, or the group is numbered itself), and only where every part has one clear place: one deleted by hand leaves the
 * rest out of step (W5 review: "metric-1" deleted, the other figures slipped one label along), so nothing is read and the
 * replace says what it needs. Returns how the parts were read. */
function inferSlots(g: GroupEl, c: Component, slots: string[], taken: Set<string>): string | undefined {
  const parts = walk(g.children).map((n) => n.el).filter((e) => e.type !== "group"), wrong = cleanSlots(parts, slots), names = new Set(parts.map(slotOf));
  const missing = (c.required ?? []).filter((s) => !names.has(s));
  if (wrong) return wrong;
  // A build that records slots recorded them all: what is missing was deleted.
  if (!missing.length || parts.some((e) => e.slot !== undefined)) return undefined;
  if (!missing.some((s) => taken.has(s)) && !(g.name.startsWith(`${c.id}-`) && /^\d+$/.test(g.name.slice(c.id.length + 1)))) return undefined;
  const known = new Set(slots), families = new Map<string, Element[]>(), as = new Map<Element, string>();
  for (const e of parts) {
    const bare = e.name.replace(/-\d+$/, ""), fam = family(e.name);
    if (!known.has(e.name) && known.has(bare)) { if (names.has(bare)) return undefined; as.set(e, bare); }
    else if (/\d/.test(e.name) && slots.some((s) => family(s) === fam)) families.set(fam, [...(families.get(fam) ?? []), e]);
  }
  // A numbered slot with a number after it ("step-2-body-2") says its item itself: it must lie by that item too.
  const fixed = new Map<string, Element[]>();
  for (const [e, s] of as) if (/\d/.test(s)) fixed.set(family(s), [...(fixed.get(family(s)) ?? []), e]);
  const at = (e: Element) => Number(/\d+/.exec(e.name)![0]), lead = families.get((c.required ?? []).map(family).find((f) => families.has(f)) ?? "") ?? [...families.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  lead.sort((a, b) => at(a) - at(b));
  const mid = (e: Element) => [e.x + e.w / 2, e.y + e.h / 2], far = (a: Element, b: Element) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]);
  const beside = (a: Element, b: Element) => (a.x < b.x + b.w && b.x < a.x + a.w) || (a.y < b.y + b.h && b.y < a.y + a.h);
  for (const row of [...families.values(), ...fixed.values()]) {
    const given = fixed.get(family(as.get(row[0]) ?? "")) === row ? row.map((e) => Number(/\d+/.exec(as.get(e)!)![0]) - 1) : undefined;
    // A grid's marks ("mark-2-3") have two numbers.
    if (/\d\D+\d/.test(as.get(row[0]) ?? row[0].name)) return undefined;
    if (!given) row.sort((a, b) => at(a) - at(b));
    const of = row.map((e) => (row === lead ? lead.indexOf(e) : lead.reduce((best, l, i) => (far(l, e) < far(lead[best], e) ? i : best), 0)));
    const off = row.map((e, k) => [e.x - lead[of[k]].x, e.y - lead[of[k]].y]);
    if (given?.some((i, k) => i !== of[k])) return undefined;
    if (of.some((i, k) => (k > 0 && i <= of[k - 1]) || !beside(row[k], lead[i]) || Math.abs(off[k][0] - off[0][0]) > 4 || Math.abs(off[k][1] - off[0][1]) > 4)) return undefined;
    if (!given) row.forEach((e, k) => as.set(e, e.name.replace(/\d+/, String(of[k] + 1))));
  }
  // The item its record lights is the one drawn lit (two items gone with their words leave the numbers out of step).
  const lit = lead.find((e) => (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.color === "accent1"))), rec = g.component?.options;
  const focus = rec?.focus ?? rec?.current ?? rec?.recommended;
  if (lit && focus && /^[1-9]\d*$/.test(focus.trim()) && Number(focus) !== lead.indexOf(lit) + 1) return undefined;
  if ([...as.values()].some((s) => !known.has(s)) || new Set(as.values()).size !== as.size || missing.some((s) => ![...as.values()].includes(s))) return undefined;
  const read = [...as].filter(([e, s]) => e.name !== s);
  for (const [e, s] of read) e.slot = s;
  return `"${g.name}" was placed by an older build that renamed its parts; they are read as ${read.slice(0, 4).map(([e, s]) => `"${e.name}" is "${s}"`).join(", ")}${read.length > 4 ? `, and ${read.length - 4} more` : ""}`;
}
/** Roles a hand-added text may take (add {"type":"text","role":…}): the type roles of the deck's scale, and the parts a
 * page is built of. */
const TEXT_ROLES: Record<string, { role: import("./components").Role; more?: Record<string, unknown>; lh?: number }> = {
  title: { role: "title" }, lead: { role: "lead" }, body: { role: "body" }, caption: { role: "caption", more: { color: "muted" } }, label: { role: "label", more: { color: "muted" } },
  statement: { role: "statement" }, "chart-title": { role: "lead", more: { weight: 700 } }, note: { role: "body", more: { color: "muted" } },
  source: { role: "caption", more: { color: "muted" }, lh: 1.45 }, bullets: { role: "body", lh: 1.6 },
};
/** The built-in a top-level group was inserted as, from its name ("metric-grid-2": itself, "process-2": process). */
const componentIdOf = (name: string) => [name, name.replace(/-\d+$/, "")].find((n) => BUILTIN_IDS.has(n));
/** A report page's bullets (its body) and a figures block (a body layout, or a chart) on one page share the body area
 * (r3 B1, B14, B17: tester B's summary, a head message, three figures and three bullets, took four tries by hand): the
 * block on top, re-laid into the share the bullets leave, the bullets under it with their spacing opened to fill the
 * rest. Either insert order; nothing to set by hand. One block only (two charts lay themselves out). `want`: the height the
 * block asks for (an h given without a y, in this call or recorded; r6 B6, B9: a chart given more height ran over the
 * bullets, and the split had no knob): it takes it as far as the bullets leave room at their own line height. */
function shareBody(d: Draft, si: number, saved: Component[], fresh?: string, want?: number): boolean {
  const slide = d.deck.slides[si];
  const page = slide.elements.find((e): e is GroupEl => e.type === "group" && /^report-page(-\d+)?$/.test(e.name));
  const body = page?.children.find((e): e is TextEl => e.type === "text" && e.name === "body" && e.paragraphs.some((p) => p.runs.some((r) => r.text.trim())));
  if (!page || !body) return false;
  const top = pageBodyTop(page), area = 632 - top;
  // A page whose head was moved or stretched down to the foot has no body area to share.
  if (area < 100) return false;
  // A block in the body area, or the one just inserted wherever its own layout put it.
  const blocks = slide.elements.filter((e) => e !== page && (e.id === fresh || e.y >= top - 24) && e.y < 632 && (e.type === "chart" || (e.type === "group" && FILLABLE.has(componentIdOf(e.name) ?? "") && componentIdOf(e.name) !== "closing")));
  if (blocks.length !== 1) return false;
  // Something else put on the page is no reason to lay the two out again (round r7 A6, B18: a hero-stat put on the page made
  // every part of its chart-pair anew, its hand-set axis gone).
  if (fresh !== undefined && fresh !== page.id && fresh !== blocks[0].id) return false;
  const block = blocks[0], was = Math.max(...body.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? 20)));
  // Bullets scaled down to no size (a page given w 1) have no lines to lay out.
  if (!(was > 0)) return false;
  const linesAt = (z: number) => Math.max(1, Math.round(inkOf({ ...body, paragraphs: body.paragraphs.map((p) => ({ ...p, lineHeight: 1, runs: p.runs.map((r) => ({ ...r, size: z })) })) }, d.deck.theme).h / z));
  // Their own line height, not what an earlier share opened it to (round r7 B10: the most an h may take was figured at 1.6
  // and the bullets drawn at the 1.8 of before, over their box).
  const lh0 = Math.min(1.6, body.paragraphs[0]?.lineHeight ?? 1.6), needAt = (z: number) => Math.ceil(linesAt(z) * z * lh0) + 4;
  // The figures take what the bullets leave, between 40% and 62% of the area.
  const rec = block.type === "group" ? block.component?.box : undefined;
  want ??= rec?.y === undefined ? rec?.h : undefined;
  // What the user locked stays as it is: the bullets go under a locked block, a block over locked bullets (W6 review P1).
  const fixed = lockIn(block), still = !!page.locked || !!body.locked;
  // The most a block may take over bullets of size z: they start on the 8px grid, 24px under it.
  const mostAt = (z: number) => Math.floor((632 - needAt(z)) / 8) * 8 - 24 - top;
  // Bullets an earlier, taller block pressed under the body role's size take it back with the room (round r7 B11: the page's
  // bullets were fitted to the old h, and the smaller h of the next op in the batch left them at 16px).
  const even = new Set(body.paragraphs.flatMap((p) => p.runs.map((r) => r.size))).size === 1;
  const ups = even && fresh !== page.id ? roleLadder("body", scaleOf(d.deck.recipe), /[가-힯]/.test(body.paragraphs.flatMap((p) => p.runs.map((r) => r.text)).join(""))).filter((z) => z > was) : [];
  const aim = ups.find((z) => mostAt(z) >= (want !== undefined ? Math.max(0.3 * area, want) : 0.4 * area)) ?? was;
  const need = needAt(aim), most = mostAt(aim);
  const h = still ? Math.round(Math.min(want ?? Infinity, body.y - 24 - top)) : Math.round(want !== undefined ? Math.max(0.3 * area, Math.min(want, most)) : Math.min(0.62 * area, Math.max(0.4 * area, area - 24 - need)));
  const relay = (h: number) => {
    const before = d.notes.length;
    // Re-laid as it is lit: the numbered item drawn in the accent (a number, a step) stays the lit one.
    const id = componentIdOf(block.name)!, lit = walk([block]).map((n) => n.el).find((e) => /^(metric|step|num|year|value|price)-\d+$/.test(slotOf(e)) && (e.type === "text" || e.type === "shape") && (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.color === "accent1")));
    // A group that records its options carries its focus itself (given or the default); one from an older deck is read.
    const focus = !(block.type === "group" && block.component?.id === id) && getComponent(id) && slotsOf(getComponent(id)!, scaleOf(d.deck.recipe)).includes("focus") && !walk([block]).some((n) => n.el.type === "chart") ? { focus: lit ? /(\d+)$/.exec(slotOf(lit))![1] : "0" } : {};
    apply(d, { op: "insertComponent", slide: si, component: id, replace: block.id, y: top, h, text: focus } as Op, [], saved, true);
    // Its own notes on the box and the replace are the share's (below); anything else it says is kept.
    d.notes.push(...d.notes.splice(before).filter((n) => !/^insertComponent "[^"]+"(?: replaced |: (?:the block |the box |left off ))/.test(n)));
  };
  if (still && (fixed || h < 0.3 * area)) {
    // Just put on the page, it goes to the body area, not to its own layout's place, over the head message (W6 re-review n2).
    const over = !fixed && fresh === block.id && block.type === "group";
    if (over) relay(area);
    d.notes.push(`report page: ${fixed ? `"${block.name}" and the bullets of "${page.name}" are` : `the bullets of "${page.name}" are`} locked by the user and stay where they are${fixed ? "" : `, so "${block.name}" does not share the body area with them`}; where the two are drawn over each other lint text-overlap says so: put the block on another slide, or ask the user to unlock the bullets`);
    return over;
  }
  if (fixed) d.notes.push(`report page: "${block.name}" is locked by the user (or a part of it is) and stays as it is; the bullets go under it`);
  else if (block.type === "chart") Object.assign(block, { y: top, h });
  else relay(h);
  const s2 = d.deck.slides[si];
  // A block shorter than its share was centred in it: it goes to the top, the bullets follow it.
  const g0 = s2.elements.find((e) => e.id === block.id) ?? block, lift = g0.type === "group" && !fixed ? top - Math.min(...walk(g0.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e)).map((e) => e.y)) : 0;
  const g = lift < 0 && g0.type === "group" ? { ...g0, y: g0.y + lift, children: g0.children.map((e) => (inBand(e) ? e : { ...e, y: e.y + lift })) } : g0;
  if (g !== g0) s2.elements = s2.elements.map((e) => {
    if (e.id !== g.id) return e;
    const n = normalize([g])[0] as GroupEl;
    return n.component?.at ? { ...n, component: { ...n.component, at: atOf(n) } } : n;
  });
  const parts = g.type === "group" ? walk(g.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e)) : [g];
  const end = Math.max(...parts.map((e) => e.y + e.h)), y0 = Math.ceil((end + 24) / 8) * 8;
  if (still) {
    d.notes.push(`report page: the bullets of "${page.name}" are locked by the user and stay at y ${Math.round(body.y)}; "${block.name}" takes the room over them (y ${Math.round(top)}–${Math.round(end)})`);
    return true;
  }
  // By the block as drawn: one that stays over its h leaves the bullets less.
  const size = ups.find((z) => z <= aim && needAt(z) <= 632 - y0) ?? was, lines = linesAt(size), line = Math.ceil(size * lh0);
  // Not one line of them fits under the block (W6 re-review C1: a box of a negative height, in a file nothing opened): over
  // a block the user fixed lower down they take the room above it; else they stay where they are, and that is said.
  if (632 - y0 < line) {
    const above = fixed ? Math.floor(Math.min(...parts.map((e) => e.y)) - 24 - top) : 0, up = above >= needAt(was);
    const at = up ? { y: top, h: above } : body.h >= line && body.y >= top - 24 && body.y + body.h <= 632 ? { y: body.y, h: body.h } : { y: top, h: area };
    const pg = s2.elements.find((e) => e.id === page.id) as GroupEl;
    pg.children = pg.children.filter((e) => !(e.name === "rule" && g.type === "group" && !e.locked && !up)).map((e) => (e.id === body.id ? { ...e, ...at } : e));
    s2.elements = s2.elements.map((e) => (e.id === pg.id ? normalize([{ ...pg }])[0] : e));
    d.notes = d.notes.map((n) => n.replace(/(stays as it is); the bullets go under it$/, "$1"));
    d.notes.push(`report page: "${block.name}" ends at y ${Math.round(end)} and leaves the bullets no room under it: ${up ? `they go above it (y ${Math.round(at.y)}–${Math.round(at.y + at.h)})`
      : `they stay at y ${Math.round(at.y)}–${Math.round(at.y + at.h)} and the two are drawn over each other (lint text-overlap). The page cannot hold both: move the block or the bullets to another slide, or ${fixed ? "ask the user to unlock it" : "put less in the block (fewer rows or lines)"}`}`);
    return true;
  }
  const room0 = Math.max(size * 2, 632 - y0);
  const lh = Math.min(BULLET_LH_MAX, Math.max(lh0, Math.floor(((room0 - 4) / (lines * size)) * 100) / 100));
  // Bullets that stay short of the area at their widest spacing (r5 B5: they ended 76px over its end and lint asked for
  // the bullets already there) sit lower: half what is left goes between the figures and them, half under them.
  const spare = Math.max(0, room0 - Math.ceil(lines * size * lh) - 4), y = y0 + Math.floor(spare / 2 / 8) * 8, room = 632 - y;
  const pg = s2.elements.find((e) => e.id === page.id) as GroupEl;
  // The page's rule under its head goes when a body layout brings its own top rule (r1 B8: two rules read as one doubled).
  pg.children = pg.children.filter((e) => !(e.name === "rule" && g.type === "group" && !e.locked)).map((e) => (e.id === body.id ? { ...e, y, h: room, paragraphs: (e as TextEl).paragraphs.map((p) => ({ ...p, lineHeight: lh, ...(size !== was && { runs: p.runs.map((r) => ({ ...r, size })) }) })) } as TextEl : e));
  s2.elements = s2.elements.map((e) => (e.id === pg.id ? normalize([{ ...pg }])[0] : e));
  // An h it was given that it is not drawn at is said (W5 review: an h of 150 drew 242px and said nothing), and so is a block
  // that needs more than its share.
  const got = Math.round(end - Math.min(...parts.map((e) => e.y))), over = got > h + 1;
  const asked = fixed ? (needAt(size) > 632 - y0 ? `; they need ${needAt(size)}px and it leaves ${632 - y0}px: fewer bullets, or ask the user to unlock it` : "") : want === undefined ? (over && needAt(size) > 632 - y0 ? `; the block needs ${got}px, more than the ${h}px the bullets leave: fewer bullets, or a block with less in it` : "")
    : `${want > h + 1 ? `; h ${Math.round(want)} leaves the bullets no room at line height 1.6, so it may take ${h}px at most` : ""}${got > want + 1 ? over ? `; h ${Math.round(want)} is not reached: at its smallest the block is ${got}px` : `; h ${Math.round(want)} is under the least the block takes on a shared page (30% of the area): it is ${got}px`
      : over ? `; the block needs ${got}px` : got < 0.9 * Math.min(want, h) ? `; ${want > h + 1 ? `the ${h}px` : `h ${Math.round(want)}`} is not filled: with its type as large as the deck's scale and its widest item allow the block is ${got}px` : ""}`;
  d.notes.push(`report page: the bullets and "${block.name}" share the body area (y ${top}–632): ${block.name} y ${Math.round(Math.min(...parts.map((e) => e.y)))}–${Math.round(end)}, the bullets from y ${y} at line height ${lh}${asked || (walk([g]).some((n) => n.el.type === "chart") && want === undefined && block.type === "group" ? `; "h" on "${block.name}" (with replace, no y) gives it more or less of the area, the bullets the rest` : "")}`);
  return true;
}

/** `clamp`: "retry" runs an insert with the slide-title clamp and, when the clamp leaves the block no room, again without
 * it; "on" is that first run (it throws ClampMiss), "off" the second. */
function apply(d: Draft, op: Op, created: string[], saved: Component[], nested = false, clamp: "retry" | "on" | "off" = "retry") {
  const deck = d.deck;
  switch (op.op) {
    case "add": {
      const slide = own(d, slideIndex(deck, op.slide));
      let elements = slide.elements;
      if (op.parent !== undefined) {
        const p = findPath(slide, op.parent) ?? fail(`no element '${op.parent}' on ${slideName(deck, deck.slides.indexOf(slide))}`);
        const parent = getAt(slide, p);
        elements = parent.type === "group" ? parent.children : fail(`parent '${op.parent}' is not a group`);
      }
      const el = build(deck, op.element, namesOn(slide), true);
      const index = op.index ?? elements.length;
      checkIndex(index, elements.length);
      elements.splice(index, 0, el);
      created.push(el.id);
      // A chart added to a report page with bullets, placed by neither y nor h, shares the body area with them.
      if (el.type === "chart" && op.parent === undefined && op.element.y === undefined && op.element.h === undefined) {
        const page = slide.elements.find((e): e is GroupEl => e.type === "group" && /^report-page(-\d+)?$/.test(e.name));
        if (page) { Object.assign(el, { x: 80, y: pageBodyTop(page), w: 1120 }); shareBody(d, deck.slides.indexOf(slide), saved, el.id); }
      }
      break;
    }
    case "insertComponent": {
      if (op.slides) {
        const kind = getComponent(op.component)?.kind;
        if (kind !== "furniture" || op.replace !== undefined) fail(`insertComponent: slides is for page furniture (${BUILTIN_COMPONENTS.filter((c) => c.kind === "furniture").map((c) => c.id).join(", ")}), not ${kind === "furniture" ? "a replace" : `'${op.component}'`}`);
        // Resolved before the first insert; each slide once, and one that has the furniture already is left as it is.
        for (const si of [...new Set([op.slide, ...op.slides].map((s) => slideIndex(deck, s)))]) {
          if (deck.slides[si].elements.some((e) => layoutOfGroup(e) === op.component)) { d.notes.push(`insertComponent "${op.component}": slide ${si + 1} (index ${si}) has one already, left as it is (replace re-runs it)`); continue; }
          apply(d, { ...op, slide: si, slides: undefined }, created, saved, nested, clamp);
        }
        break;
      }
      if (clamp === "retry" && !nested) {
        const si = slideIndex(deck, op.slide), s0 = deck.slides[si], owned = d.owned.has(s0), snap = owned ? structuredClone(s0) : s0;
        const counts = [d.notes.length, created.length, saved.length] as const;
        try {
          apply(d, op, created, saved, false, "on");
        } catch (e) {
          if (!(e instanceof ClampMiss)) throw e;
          d.deck.slides[si] = snap;
          if (owned) d.owned.add(snap);
          d.notes.length = counts[0]; created.length = counts[1]; saved.length = counts[2];
          apply(d, op, created, saved, false, "off");
          d.notes.push(e.message);
        }
        break;
      }
      const c = getComponent(op.component) ?? fail(`insertComponent: unknown component '${op.component}'; use one of ${componentIds().join(", ")}`);
      const slide = own(d, slideIndex(deck, op.slide));
      // replace: the group comes off the slide first (its names are free again), its words carry into the slots not given.
      let old: { at: number; el: GroupEl; body: { x: number; y: number; w: number }; top: number } | undefined;
      if (op.replace !== undefined) {
        const hit = locate(deck, op.replace, op.slide);
        if (hit.slideIndex !== deck.slides.indexOf(slide) || hit.path.length !== 1) fail(`insertComponent: replace '${op.replace}' must be a group at the top level of ${slideName(deck, deck.slides.indexOf(slide))}`);
        const g = slide.elements[hit.path[0]];
        if (g.type !== "group") return fail(`insertComponent: replace '${op.replace}' is a ${g.type}, not a component's group`);
        const body = normalize([{ ...g, children: g.children.filter((e) => !inBand(e)) }])[0] ?? g;
        // The block's own top: under its title (a body layout's own title stays on the title line, y 60/64).
        const block = g.children.filter((e) => !inBand(e) && !(slotOf(e) === "title" && (TITLED.has(c.id) || takesTitle(c, scaleOf(deck.recipe)))));
        old = { at: hit.path[0], el: g as GroupEl, body: { x: body.x, y: body.y, w: body.w }, top: block.length ? Math.min(...block.map((e) => e.y)) : body.y };
        slide.elements.splice(hit.path[0], 1);
      }
      // The deck's recipe picks the type scale, and with it the component's show or read design where it has one.
      const ts = scaleOf(deck.recipe), design = designOf(c, ts);
      // The box a row layout fills (r2): the h given, or on a report page whose body was left out the body area (from
      // under the head message to y 632, the content's end over the source line).
      const page = c.kind === undefined ? slide.elements.find((e): e is GroupEl => e.type === "group" && /^report-page(-\d+)?$/.test(e.name) && !walk([e]).some((n) => n.el.name === "body" || n.el.name === "table")) : undefined;
      if (op.h !== undefined && !FILLABLE.has(c.id)) fail(`insertComponent: h lays out the rows of ${[...FILLABLE].join(", ")}; '${c.id}' takes w`);
      // The box its earlier calls gave (r5 B11, C10: a replace with no h laid a table given the body area out at its own
      // height again), recorded with its options, into the same component only: what this call leaves out of x, y, w, h.
      // The record's box where the group is now (moved with it since; r7 review).
      const live = old?.el.component?.id === c.id ? liveBox(old.el.component, old.el) : {}, was = live.box;
      const geo = { x: op.x ?? was?.x, y: op.y ?? was?.y, w: op.w ?? was?.w, h: op.h ?? (FILLABLE.has(c.id) ? was?.h : undefined) };
      // y and h are the block's box, under the layout's own title (r4 C6, A11: they moved the title off the title line and
      // ran the block past the slide): the title stays at y 60/64 and a box that starts above its end starts under it,
      // keeping its bottom. A replace that gives h without y keeps the block's top (r4 C7: it moved down 112px).
      const titledBlock = FILLABLE.has(c.id) && (TITLED.has(c.id) || takesTitle(c, ts));
      const newTitle = typeof op.text?.title === "string" && op.text.title.trim() && !NONE_TEXT.test(op.text.title) ? op.text.title : undefined;
      const ownHead = !titledBlock ? undefined : newTitle !== undefined ? ownTitle({ title: newTitle }, ts, deck.theme, op.fit)[0]
        : old && !(op.text && "title" in op.text) ? old.el.children.find((e): e is TextEl => e.type === "text" && slotOf(e) === "title") : undefined;
      const headEnd = ownHead ? Math.ceil(ownHead.y + ownHead.h - 4 + 32) : undefined;
      // A block with no title of its own placed over the slide's title (a text named "title") starts under that one: a
      // title that starts at or above the block's top and shares columns with it (r7 review: a title beside a table, or low on
      // the slide, pushed the table down to 392 or off the slide). The block spans x to x + w, the design's 1120 if none.
      const blockX = geo.x ?? 80, blockR = blockX + (geo.w ?? 1120);
      const slideHeadOver = (top: number) => ownHead || !FILLABLE.has(c.id) || clamp === "off" ? undefined
        : slide.elements.find((e): e is TextEl => e.type === "text" && e.name === "title" && e.y <= top && e.x < blockR - 1 && e.x + e.w > blockX + 1);
      const endOf = (t: TextEl) => Math.ceil(t.y + t.h - 4 + 32);
      // The slide-title clamp this call made: the y given, the title's end it moved to, and the end the block must keep to
      // there (its box's, or the body area's for a y alone). A block that runs past it is laid out at the y given (ClampMiss).
      let slideClamp: { y: number; to: number; limit: number; h?: number } | undefined;
      const noRoom = (y: number, end: number, h?: number) => `insertComponent "${c.id}": y ${Math.round(y)} is above the end of the slide's title (y ${end - 32}), and the block does not fit under it ${h !== undefined ? `in its box (to y ${Math.round(y + h)})` : `above the body area's end (y ${BODY_END})`}: it stays at y ${Math.round(y)}, over the title; shorten or move the title, or give the block another place`;
      // y without h under a title is the block's top (r6 review: y 120 ran a table over its own title, y 170 a spec list
      // over a two-line one): one above the title's end starts under it, as a box does.
      if (geo.y !== undefined && geo.h === undefined && !page && !nested) {
        const head = headEnd === undefined ? slideHeadOver(geo.y) : undefined, clampEnd = headEnd ?? (head && endOf(head));
        if (clampEnd !== undefined && geo.y < clampEnd) {
          if (head && clampEnd >= BODY_END) d.notes.push(noRoom(geo.y, clampEnd));
          else {
            d.notes.push(`insertComponent "${c.id}": y ${Math.round(geo.y)} is above the end of ${headEnd !== undefined ? "its" : "the slide's"} title (y ${clampEnd - 32}); y is the top of the block under the title, so it starts at y ${clampEnd}`);
            if (head) slideClamp = { y: geo.y, to: clampEnd, limit: BODY_END };
            geo.y = clampEnd;
          }
        }
      }
      const box = FILLABLE.has(c.id) && (geo.h !== undefined || page) ? (() => {
        // The box's top: the y given or recorded (the record holds the box as drawn, r6 review: a table given y 100 under
        // its title drew from 169, and a replace laid the recorded h from there into the foot band), else for a new h the
        // block's own top (r4 C7: a replace giving h without y moved it down 112px).
        const top = geo.y ?? (old && geo.h !== undefined ? old.top : undefined) ?? (page ? pageBodyTop(page) : undefined) ?? headEnd;
        const h = geo.h ?? 632 - (top ?? 0);
        const head = top !== undefined && headEnd === undefined ? slideHeadOver(top) : undefined, clampEnd = headEnd ?? (head && endOf(head));
        if (top === undefined || clampEnd === undefined || top >= clampEnd) return { top, h };
        // Under the slide's title, a box with no room left under it keeps its place (said).
        if (head && clampEnd >= Math.min(top + h, BODY_END)) { d.notes.push(noRoom(top, clampEnd, h)); return { top, h }; }
        d.notes.push(`insertComponent "${c.id}": y ${Math.round(top)} is above the end of ${headEnd !== undefined ? "its" : "the slide's"} title (y ${clampEnd - 32}); y and h are the box of the block under the title, so it starts at y ${clampEnd} and keeps the box's bottom (y ${Math.round(top + h)})`);
        if (head) slideClamp = { y: top, to: clampEnd, limit: top + h, h };
        return { top: clampEnd, h: Math.max(0, top + h - clampEnd) };
      })()
        // A titled block given no box lies in the body area under its title (r5 C1, C8, A6, B14): from the rhythm under the
        // title to the area's end, growing into it, hung from its top (no note when it stops short: nothing was asked).
        : titledBlock && headEnd !== undefined && !nested ? (() => { const top = geo.y ?? rhythmTop(headEnd); return BODY_END - top > 0 ? { top, h: BODY_END - top, implicit: true } : undefined; })()
        : undefined;
      // Notes on the box as given or recorded, said unless a report page shares its body area again and lays the block out
      // anew (r7 review: "the block is 185px of the 388px box" after the share laid it at 244–429).
      const boxNotes: string[] = [];
      // A box past the body area's end runs into the foot band (the source line, the page number): said, as asked.
      if (box && !("implicit" in box) && !nested && box.top !== undefined && box.top + box.h > BODY_END + 1)
        boxNotes.push(`insertComponent "${c.id}": the box ends at y ${Math.round(box.top + box.h)}, past the body area's end (y ${BODY_END}): the block may run into the foot band (source, page number); y ${Math.round(box.top)}, h ${Math.max(0, BODY_END - Math.round(box.top))} keeps it over it`);
      // ponytail: the room is the box over the design's 1120px width when w scales it too; a narrower design would need its own width.
      const room = box ? box.h / (geo.w ? geo.w / 1120 : 1) : undefined;
      const slots = slotsOf(c, ts);
      const readAs = old?.el.component?.id === c.id ? inferSlots(old.el, c, [...slots, ...imageSlotsOf(c, ts)], namesOn(slide)) : undefined;
      const NONE = /^\s*none\s*$/i;
      const swapped: Record<string, string> = {}, look: Record<string, string> = {}, drawnCharts = new Map<string, Record<string, unknown>>();
      // The call's text read once, an older slot name (an alias) as the slots it stands for, before anything reads it (r6
      // review: "source":"none" was recorded as "source" while the hero's footnote stayed drawn, and "source" words after
      // "footnote":"none" were eaten by the recorded none). "none" leaves every slot it stands for off; words spread their
      // lines over them, the last taking the rest (a slot that is its own first alias, before-after's "before", fills its
      // note from a second line only). A key that is no slot and no alias fails here, "none" or not.
      const text: Record<string, string | Paragraph[]> = {};
      // A slot given by its own name wins over an alias that would fill it too, in any key order, and the result says so
      // (r7 review: "footnote" words with "source":"none" went by the keys' order, silently): the alias fills only the
      // slots the call does not name ("source" none beside "footnote" words is not used; a second line in before-after's
      // "before" beside "before-note" is not drawn).
      const named = new Set(Object.keys(op.text ?? {}).filter((k) => !c.aliases?.[k] || c.aliases[k][0] === k));
      const aliasNotes: string[] = [];
      for (const [slot, value] of Object.entries(op.text ?? {})) {
        const to = c.aliases?.[slot];
        if (!to) { if (!slots.includes(slot)) fail(`insertComponent: component '${c.id}' has no text slot '${slot}'; slots: ${slots.join(", ")}`); text[slot] = value; continue; }
        const self = to[0] === slot, mine = (s: string) => (self && s === slot) || !named.has(s);
        const overruled = to.filter((s) => !mine(s) && (typeof value !== "string" ? s === to[0] : NONE.test(value) || !self || to.indexOf(s) < value.split("\n").length));
        if (overruled.length) aliasNotes.push(`insertComponent "${c.id}": ${overruled.map((s) => `"${s}"`).join(", ")} ${overruled.length > 1 ? "are" : "is"} given by ${overruled.length > 1 ? "their own names" : "its own name"}, which ${overruled.length > 1 ? "win" : "wins"} over ${self ? `the further lines of "${slot}"` : `"${slot}" (an older name for ${to.map((x) => `"${x}"`).join(", ")})`}: ${self ? `"${slot}"'s line${overruled.length > 1 ? "s" : ""} for ${overruled.map((s) => `"${s}"`).join(", ")} ${overruled.length > 1 ? "are" : "is"} not drawn` : `${NONE.test(typeof value === "string" ? value : "") ? `"${slot}":"none" ${overruled.length < to.length ? `leaves off only ${to.filter(mine).map((x) => `"${x}"`).join(", ")}` : "is not used"}` : `the words given as "${slot}" ${overruled.length < to.length ? `fill only ${to.filter(mine).map((x) => `"${x}"`).join(", ")}` : "are not used"}`}`}`);
        if (typeof value !== "string") { if (mine(to[0])) text[to[0]] = value; continue; }
        if (NONE.test(value)) { for (const s of to) if (mine(s)) text[s] = value; continue; }
        const lines = value.split("\n");
        to.forEach((s, i) => { if (mine(s) && (!self || i === 0 || i < lines.length)) text[s] = (i < to.length - 1 ? lines.slice(i, i + 1) : lines.slice(i)).join("\n"); });
      }
      // An item's number written another way ("02", "2.0") is that number: some layouts read it, others silently did not (a table
      // or a chart names its rows by their words, "02" too).
      if (!slots.some((s) => /^(table|chart(-\d)?)$/.test(s))) for (const k of ["focus", "current", "recommend", "recommended"]) {
        const v = text[k], n = typeof v === "string" && /^\d+(\.0*)?$/.test(v.trim()) ? String(Number(v)) : undefined;
        if (n !== undefined && n !== (v as string).trim()) { text[k] = n; aliasNotes.push(`insertComponent "${c.id}": "${k}":"${v}" is read as ${n}`); }
      }
      const variantOf = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? (v as Paragraph[]).map((p) => p.runs.map((r) => r.text).join("")).join(" ") : "").trim().toLowerCase();
      const variants = VARIANTS[c.id], hasVariant = (v: string) => !v || v === "none" || !!variants?.includes(v);
      if (variants && text.variant !== undefined && !hasVariant(variantOf(text.variant))) fail(`insertComponent: component '${c.id}' has no variant '${variantOf(text.variant)}'; variants: ${variants?.join(", ") ?? "none"}`);
      const hasSize = (v: unknown) => { const t = variantOf(v); return t === "none" || (t !== "" && Number.isFinite(Number(t)) && Number(t) >= 12); };
      if (BUILTIN_IDS.has(c.id) && text.size !== undefined && !hasSize(text.size)) fail(`insertComponent: component '${c.id}': "size" is a number of px, 12 or more ("96"; "none": the layout's own), not '${variantOf(text.size)}'`);
      // "none" leaves a drawn slot off (r3 A9: removing a placed slot took a delete per child and a re-fit); a value slot
      // (focus, accent…) reads "none" itself, and a field slot (page-number) keeps its own handling below.
      const VALUE =/^(focus(-\d)?|current|accent|recommend|recommended|size|gradient|variant|now-at|anchor|chart(-\d)?|bar-\d+|spec-\d+-at|table-(emphasis|columns|align))$/;
      // The value slots that are options a group records (a chart's data and a photo's anchor live in what is drawn).
      const OPTION = /^(focus(-\d)?|current|accent|recommend|recommended|size|gradient|variant|now-at|bar-\d+|spec-\d+-at|table-(emphasis|columns|align))$/;
      // Options the call leaves out (r4 A9, C7): a replace into the same component keeps the ones its earlier calls gave,
      // as recorded on the group (never a size it only drew: a long number set small, r5 review); into another component
      // none (a grid's numbers size or a process's lit step mean something else there). A chart's lit category is its
      // data's (carried below, as drawn). A slot an earlier call left off ("none") is recorded too and stays off (r5 B8:
      // exhibit's label, a slot the layout always draws, came back as its sample "그림 1").
      const kept: Record<string, string> = old?.el.component?.id === c.id ? Object.fromEntries(Object.entries(old.el.component.options).filter(([k]) => slots.includes(k) && !(k in text))) : {};
      // The row lit stays the row lit, where its name was edited or a row put over it by hand.
      const litTab = kept.focus !== undefined && !("table" in text) && old ? walk(old.el.children).map((n) => n.el).find((e): e is TableEl => e.type === "table" && slotOf(e) === "table") : undefined;
      const litAt = litTab && litRowNow(litTab, kept.focus, old!.el.component!.look);
      if (litAt !== undefined && litAt !== litRowOf(litTab!, kept.focus)) {
        const name = litTab!.cells[litAt][0].paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim();
        kept.focus = litRowOf(litTab!, name) === litAt ? name : String(litAt + 1 - (litTab!.header ? 1 : 0));
      }
      // A unit line the app drew from the series' header (chart-focus; its record says which) and the user took off stays off.
      const autoUnit = old?.el.component?.id === c.id && slots.includes("unit") && !("unit" in text) && !("unit" in kept) ? old.el.component.look?.unit : undefined;
      if (autoUnit !== undefined && !walk(old!.el.children).some((n) => slotOf(n.el) === "unit" && (n.el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim())))) kept.unit = "none";
      const offSlot = (slot: string, v: unknown) => typeof v === "string" && NONE.test(v) && !VALUE.test(slot);
      const left = new Set(Object.entries({ ...kept, ...text }).filter(([slot, v]) => offSlot(slot, v) && slot !== "page-number").map(([slot]) => slot));
      // An option that re-lights or re-paints the layout (focus, current, a gradient, a now marker…) sets the colours
      // itself: carried words drop theirs (r5 A10: "gradient":"none" kept the name's gradient through its carried runs).
      const relit = Object.keys(text).some((k) => /^(focus|current|recommend|recommended|accent|gradient|now|now-at)$/.test(k));
      // Words of the replaced group in slots this call leaves out, in their colours and weights (sizes are set again). The
      // colours its photo's scrim swapped are the theme's again (W6 review: the photo removed, they were the background's on
      // the background): the record's accents, and the template's for the rest. With the photo gone, the text colour a photo
      // sets on muted words is the template's too.
      const oldScrim = old && scrimOf(old.el)?.stops[0].color, photoNow = op.images && "image" in op.images ? !NONE.test(op.images.image) : !!oldScrim;
      const turned: Record<string, string> = (() => { try { return Object.fromEntries(Object.entries(JSON.parse(old?.el.component?.look?.words ?? "{}") as Record<string, string>).filter(([a, v]) => /^accent/.test(a) && v !== "bg").map(([a, v]) => [v, a])); } catch { return {}; } })();
      // As the words were before the photo set them (the record's `was`), where the paragraph is as long as it was: a run in
      // the colour it was set to has its own back; one in another was set by hand, and stays (the background's colour only
      // while its photo does, W6 re-review n9). An older record has none: by the colours alone.
      const words = (() => { try { return JSON.parse(old?.el.component?.look?.words ?? "{}") as Record<string, string>; } catch { return {}; } })();
      const before = (() => { try { return JSON.parse(words.was ?? "{}") as WordColours; } catch { return {}; } })(), samePhoto = photoNow && !(op.images && "image" in op.images);
      const unswap = (r: Paragraph["runs"][number], slot: string, p: Paragraph, pi: number, at: number): Paragraph["runs"][number] => {
        if (!oldScrim || typeof r.color !== "string") return r;
        const { color, ...x } = r;
        const row = before[slot]?.[pi], total = p.runs.reduce((n, q) => n + q.text.length, 0);
        if (row && row.reduce((n, [len]) => n + len, 0) === total) {
          let end = 0;
          const own = row.find(([len]) => (end += len) > at)?.[1] ?? null;
          const shown = own === "muted" ? "text" : own ?? "text";
          if (color === (oldScrim === "text" ? words[shown] ?? shown : shown)) return own === null || (!photoNow && own === "text") ? x : { ...x, color: own };
          if (oldScrim === "text" && color === "bg" && samePhoto) return r;
        }
        if (oldScrim === "text" && turned[color]) return { ...x, color: turned[color] };
        return (oldScrim === "text" && color === "bg") || (!photoNow && color === "text") ? x : r;
      };
      const carried: Record<string, string | Paragraph[]> = {};
      // A chart's lit category, when the call names none: as drawn (the truth, however it was set); recorded when an earlier
      // call gave it, so it is still there when the data changes (r6 B7: a re-lay of the page carried it as drawn and dropped
      // it from the record, and the next data replace lit the last bar). New rows take it by its name, else by its place
      // when they are as many, and the result says which; else the layout's default, said.
      const lit: Record<string, string> = {}, litNotes: string[] = [];
      if (old) for (const { el } of walk(old.el.children)) {
        const slot = slotOf(el), fslot = slot.replace(/^chart/, "focus");
        if (el.type !== "chart" || !slots.includes(slot) || !slots.includes(fslot) || fslot in text) continue;
        const names = el.series.map((x) => x.name), h = el.highlight?.[0];
        const drawn = h !== undefined && (el.categories.includes(h) || names.includes(h)) ? h : "none", rec = kept[fslot];
        const hit = (f: string | undefined) => f === undefined ? undefined : NONE.test(f) || f.trim() === "0" ? "none" : /^\d+$/.test(f.trim()) ? el.categories[Number(f) - 1] : f.trim();
        const asRecorded = hit(rec) === drawn, fallback = slot === "chart-2" ? "none" : names.length > 1 ? names.at(-1)! : el.categories.at(-1);
        delete kept[fslot];
        const rows = text[slot];
        if (rows === undefined) { carried[fslot] = drawn; if (rec !== undefined || drawn !== fallback) lit[fslot] = asRecorded ? rec! : drawn; continue; }
        if (rec === undefined && drawn === fallback) continue;
        // New rows: the header's series names and the rows' first cells.
        const cells = (typeof rows === "string" ? rows : rows.map((p) => p.runs.map((r) => r.text).join("")).join("\n")).split("\n").map((r) => r.split("\t").map((x) => x.trim())).filter((r) => r.some(Boolean));
        const cats = cells.slice(1).map((r) => r[0] ?? ""), series = (cells[0] ?? []).slice(1), place = el.categories.indexOf(drawn);
        const now = asRecorded && /^\d+$/.test(rec!.trim()) && Number(rec) <= cats.length ? rec!
          : drawn === "none" || cats.includes(drawn) || (series.length > 1 && series.includes(drawn)) ? drawn
          : place >= 0 && cats.length === el.categories.length ? String(place + 1) : undefined;
        if (now === undefined) { litNotes.push(`insertComponent "${c.id}": ${fslot} "${drawn}" is not in the new rows, so the layout's default is lit; give "${fslot}" to light another`); continue; }
        carried[fslot] = lit[fslot] = now;
        if (/^\d+$/.test(now) && now !== drawn) litNotes.push(`insertComponent "${c.id}": ${fslot} stays on row ${now} ("${cats[Number(now) - 1]}"), as "${drawn}" was before`);
      }
      if (old) for (const { el } of walk(old.el.children)) {
        const slot = slotOf(el);
        if (!slots.includes(slot) || slot in text) continue;
        // A table or a chart carries its data as the tab-separated rows the slot takes (r4: a replace of a table or a
        // chart layout failed for its data); a chart its lit category as the focus, when the call names none.
        if (el.type === "table") carried[slot] = el.cells.map((row) => row.map((c) => c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ")).join("\t")).join("\n");
        else if (el.type === "chart") {
          const v = (n: number) => `${el.format?.decimals !== undefined ? n.toFixed(el.format.decimals) : n}${el.format?.suffix ?? ""}`;
          carried[slot] = [["", ...el.series.map((x) => x.name)], ...el.categories.map((c, i) => [c, ...el.series.map((x) => v(x.values[i] ?? 0))])].map((r) => r.join("\t")).join("\n");
        } else if ((el.type === "text" || el.type === "shape") && !el.paragraphs?.some((p) => p.runs.some((r) => r.field))) {
          const ps = (el.paragraphs ?? []).map((p, pi) => ({ ...(p.align && { align: p.align }), runs: p.runs.map((r, ri) => unswap(r, slot, p, pi, p.runs.slice(0, ri).reduce((n, q) => n + q.text.length, 0))).map(({ size: _s, font: _f, tracking: _t, ...r }) => (relit ? (({ color: _c, ...x }) => x)(r) : r)) })) as Paragraph[];
          if (ps.some((p) => p.runs.some((r) => r.text.trim()))) carried[slot] = ps;
        }
      }
      // The app's own unit line goes with its header: new rows with another unit draw theirs, rows with none draw none.
      const flat = (v: string | Paragraph[] | undefined) => typeof v === "string" ? v : v?.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
      if (autoUnit !== undefined && flat(carried.unit) === autoUnit && headerUnit(flat(text.chart ?? carried.chart)) !== autoUnit) delete carried.unit;
      // A before-after side whose head changes between a figure and a sentence leaves its old note off (r7 review: two
      // sentences drew the old figures' notes under them): under a figure the note says what it counts, under a sentence it
      // is a line on it, so a note written for the other form is not carried. A note given in the call is drawn.
      const formNotes: string[] = [];
      if (old && c.id === "before-after") for (const side of ["before", "after"]) {
        const note = `${side}-note`, now = text[side], headEl = walk(old.el.children).map((n) => n.el).find((e) => slotOf(e) === side);
        const head = (v: string | Paragraph[]) => (typeof v === "string" ? v : v.map((p) => p.runs.map((r) => r.text).join("")).join("\n")).split("\n")[0].trim();
        const prev = headEl?.paragraphs ? head(headEl.paragraphs) : "";
        if (now === undefined || note in text || !(note in carried) || !prev || isFigure(prev) === isFigure(head(now))) continue;
        const words = head(carried[note]);
        delete carried[note];
        formNotes.push(`insertComponent "before-after": "${note}" ("${words}") was written under ${isFigure(prev) ? `the figure "${prev}"` : `the sentence "${prev}"`} and is left off now "${side}" is ${isFigure(head(now)) ? "a figure" : "a sentence"}; give "${note}" (or a second line in "${side}") to set one`);
      }
      // The replaced group's photos (r3 A13: a replace without images dropped the photo and its scrim): each image slot the
      // call leaves out keeps its picture and crop; "none" removes it.
      const imagesIn: Record<string, string> = { ...(op.images ?? {}) }, crops: Record<string, ImageEl["crop"]> = {};
      if (old) for (const { el } of walk(old.el.children)) if (el.type === "image" && el.assetId && imageSlotsOf(c, ts).includes(slotOf(el)) && imagesIn[slotOf(el)] === undefined && getAsset(el.assetId)) {
        imagesIn[slotOf(el)] = el.assetId;
        if (el.crop) crops[slotOf(el)] = el.crop;
      }
      for (const [slot, v] of Object.entries(imagesIn)) if (NONE.test(v)) delete imagesIn[slot];
      // "anchor" keeps one side of the main photo when the cover fit crops it (r3 A5).
      const anchor = typeof text.anchor === "string" ? text.anchor : undefined;
      const anchored = (el: ImageEl, assetId: string) => { const a = getAsset(assetId); return anchor && a ? anchorCrop(el, a, anchor) : undefined; };
      for (const k of Object.keys(kept)) if (k in carried) delete kept[k];
      const asked = Object.fromEntries(Object.entries(text).filter(([k, v]) => typeof v === "string" && (OPTION.test(k) || offSlot(k, v)))) as Record<string, string>;
      const same = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? (v as Paragraph[]).map((p) => p.runs.map((r) => r.text).join("")).join(" ") : "").replace(/\s+/g, " ").trim();
      // With no size given or kept, the main display slot is held at the size the role already has in the deck (r4 C5);
      // a block placed at a width of its own (w) is its own size.
      const hasWords = Object.entries({ ...carried, ...text }).some(([k, v]) => !VALUE.test(k) && (typeof v !== "string" || (v.trim() && !NONE.test(v))));
      // A re-run that carries none of the group's words would draw the layout's samples over them (W5 review: the parts of a
      // renamed copy, some deleted, read as no slot).
      const sameWords = old?.el.component?.id === c.id, lost = sameWords && walk(old!.el.children).some(({ el }) => !left.has(slotOf(el)) && (el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim() && !r.field)));
      if (lost && !hasWords) fail(`insertComponent: component '${c.id}' needs ${c.required?.length ? `${c.required.map((s) => `'${s}'`).join(", ")} filled` : "words"}: none of the parts left in "${old!.el.name}" is one of its slots (${walk(old!.el.children).map((n) => n.el).filter((e) => e.paragraphs).map((e) => `"${slotOf(e)}"`).slice(0, 8).join(", ")}); give its words in text`);
      const held = slots.includes("size") && !("size" in asked) && !("size" in kept) && geo.w === undefined && hasWords ? deckSizeOf(deck, slide, c.id, Object.entries({ ...carried, ...text }).filter(([k, v]) => /^metric-[0-9]+$/.test(k) && !left.has(k) && (typeof v !== "string" || (v.trim() && !NONE.test(v)))).length, longClaim(c.id, same(text.claim ?? carried.claim)), isLead(c.id, variantOf(text.variant ?? kept.variant))) : undefined;
      // A cover whose label says what its meta row says draws it once (r6 B4: the organisation in both corners).
      // The label's words stay in the record while they are left off, so they are drawn again once the two differ (W5 review: a
      // new meta row lost the organisation for good).
      const isCover = (id: string | undefined) => /^cover(-image)?$/.test(id ?? ""), hidden = isCover(c.id) && isCover(old?.el.component?.id) ? old!.el.component!.options.label : undefined;
      if (hidden && !NONE.test(hidden)) { delete kept.label; if (!("label" in text) && !("label" in carried)) carried.label = hidden; }
      const twice = isCover(c.id) && slots.includes("meta-left") && !left.has("label") && !left.has("meta-left") && !!same(text.label ?? carried.label) && same(text.label ?? carried.label) === same(text["meta-left"] ?? carried["meta-left"]);
      if (twice) { aliasNotes.push(`insertComponent "${c.id}": "label" and "meta-left" are the same words ("${same(text.label ?? carried.label)}"), drawn once, in the meta row: the label names the event, the series or the kind of document, meta-left who presents it; "meta-left":"none" with a label draws it at the top instead`); left.add("label"); }
      const textIn = Object.fromEntries(Object.entries({ ...kept, ...(held && { size: String(held.size) }), ...carried, ...text }).filter(([slot]) => !left.has(slot)));
      const fills = Object.entries(textIn) as [string, string | Paragraph[]][];
      // A built-in that adapts draws itself for what is filled in: items left out go, short text sets larger.
      const given = Object.fromEntries(fills.map(([slot, v]) => [slot, typeof v === "string" ? v : v.map((p) => p.runs.map((r) => r.text).join("")).join("\n")]));
      if (left.has("unit")) given.unit = ""; // no line, and no room kept for one
      let children = structuredClone(design.build ? design.build(given, deck.theme, op.fit, ts, deck.recipe, room) : design.elements);
      // A body layout given a title draws the recipe's content title over itself (r3 C3), its block laid out under it.
      const titled = takesTitle(c, ts) && !!given.title?.trim();
      if (titled) children = [...ownTitle(given, ts, deck.theme, op.fit), ...children];
      const fillIn = (slot: string, f: (el: Element) => Element | null) => {
        const fill = (el: Element): Element => (el.name === slot && f(el)) || (el.type === "group" ? { ...el, children: el.children.map(fill) } : el);
        children = children.map(fill);
      };
      // A live field slot (page-number) is always the field, whatever text it is given (r3: "#" drew a literal "#");
      // "none" leaves it off.
      const fieldSlots = new Set(walk(children).flatMap(({ el }) => (el.type === "text" && el.paragraphs.some((p) => p.runs.some((r) => r.field)) ? [el.name] : [])));
      // Every slot left off ("none", this call's or recorded) is not drawn, whatever the layout draws by itself (a field, a
      // numeral, a figure label: finishInsert keeps those unfilled), so the result's "left off" is true.
      const off = new Set([...left, ...fills.filter(([slot, v]) => fieldSlots.has(slot) && typeof v === "string" && /^\s*none\s*$/i.test(v)).map(([slot]) => slot)]);
      for (const [slot, value] of fills) {
        if (!slots.includes(slot)) fail(`insertComponent: component '${c.id}' has no text slot '${slot}'; slots: ${slots.join(", ")}`);
        if (fieldSlots.has(slot)) continue;
        // A number slot (metric-N, number) sets a unit after its digits at half size: "38%", "1.2억".
        const unit = (/^(metric-\d+|price-\d+|number|figure)$/.test(slot) || (c.id === "bar-compare" && /^value-\d+$/.test(slot)) || (c.id === "before-after" && /^(before|after)$/.test(slot) && isFigure(given[slot] ?? ""))) && design.roles?.[slot] !== "label"; // a small kicker keeps its unit whole
        fillIn(slot, (el) => (el.type === "text" || el.type === "shape" ? { ...el, paragraphs: withText(el.paragraphs ?? [], unit && typeof value !== "string" ? unitRuns(value, el.paragraphs?.[0]?.runs[0]?.size) : value, { unit }).map((p) => (c.leading?.test(slot) && el.paragraphs?.[0]?.lineHeight !== undefined ? { ...p, lineHeight: el.paragraphs[0].lineHeight } : p)) }
          // A table slot takes tab-separated rows, staying above the foot band (y 624).
          // A built-in's ruled table with few rows opens them up to reach 70% of the height (y 504); in a box its height,
          // on a report page the body area's end (y 632, r2).
          : el.type === "table" && typeof value === "string" ? (room ? growTable(tightTable(fillTable(el, value, room, el.rules ? room : 0), room, ts), room, ts, deck.theme)
            : c.id === "report-page" ? tightTable(fillTable(el, value, 632 - el.y, el.rules ? 632 - el.y : 0), 632 - el.y, ts) : tightTable(fillTable(el, value, 624 - el.y, el.rules ? reachOf(deck.recipe) - el.y : 0), 624 - el.y, ts)) : null));
        // A slot with a type role takes the role's type for its text (given run sizes stay as given).
        const role = design.roles?.[slot], sized = typeof value !== "string" && value.some((p) => p.runs.some((r) => r.size !== undefined));
        if (role && given[slot]?.trim() && !sized) fillIn(slot, (el) => setRole(el, role, ts, !design.build));
        // Long text steps down the slot's size ladder until it fits its box; a squeezed slot at least its squeeze further.
        const squeeze = Math.max(0, op.fit?.[family(slot)] ?? 0);
        // A role's ladder steps a fixed design's slot; a build already chose the size (the measuring pass squeezes it).
        // A design's own sizes under the role's smallest are where a long text steps on (a half-width cover's title).
        const roleSteps = role && !sized && !design.build ? roleLadder(role, ts, /[가-힯]/.test(given[slot] ?? "")) : undefined;
        const ladder = roleSteps ? [...roleSteps, ...(design.fit?.[slot] ?? []).filter((x) => x < roleSteps.at(-1)!)] : design.fit?.[slot];
        // A build's slot keeps its box to the lines its fitted type takes (fitSlot follow), unless it is set as bullets
        // after (their hanging indent narrows its lines).
        if ((ladder || squeeze) && given[slot]?.trim())
          fillIn(slot, (el) => fitSlot(el, ladder ?? [], deck.theme, squeeze, !!deck.recipe, readingFloor(deck.recipe, role ? readingOfRole(role) : "read"), !!design.build && !bulleted(c.id, slot)));
      }
      // A built-in with text is finished as a whole: unfilled slots go, a photo goes behind, rows even out, the block centres.
      if (BUILTIN_IDS.has(c.id)) {
        const photo = imagesIn.image && anchor ? anchored({ ...walk(children).map((n) => n.el).find((e): e is ImageEl => e.type === "image" && e.name === "image") ?? { id: "", name: "image", type: "image", x: 0, y: 0, w: 1280, h: 720, fit: "cover" } }, imagesIn.image) : undefined;
        const done = finishInsert(titled ? { ...c, heads: [...(c.heads ?? []), "title"] } : c, children, given, imagesIn, ts, deck.theme, deck.recipe, slide.elements, box, d.notes, { ...crops, ...(photo && { image: photo }) }, swapped);
        if (Object.keys(swapped).length) look.words = JSON.stringify(swapped);
        // A slot the layout needs whose part was deleted by hand: the words left are other items', so nothing is moved along.
        const gone = old?.el.component?.id === c.id ? (c.required ?? []).filter((r) => !given[r]?.trim() && !left.has(r)) : [];
        children = typeof done === "string" ? fail(`${done}${gone.length ? ` ("${old!.el.name}" has no ${gone.map((r) => `"${r}"`).join(", ")} left, deleted by hand or renamed past reading; give its words in text to set it again beside the ones there)` : ""}`) : done;
        // A carried table keeps its cells' fills and run styles (a row set apart with updateCell, bold words).
        const was = old && "table" in carried ? walk(old.el.children).map((n) => n.el).find((e): e is TableEl => e.type === "table" && slotOf(e) === "table") : undefined;
        // The row an earlier focus lit is set as it was before (the record's), what was set on it by hand since kept; the one
        // lit now is lit last.
        const unlit = was && old?.el.component?.id === c.id ? litRowNow(was, old.el.component.options.focus, old.el.component.look) : undefined;
        const plain = unlit === undefined ? undefined : unlitRow(was!.cells[unlit], (() => { try { return JSON.parse(old!.el.component!.look?.lit ?? "null"); } catch { return null; } })());
        if (was) fillIn("table", (el) => el.type === "table" && el.rows.length === was.rows.length && el.columns.length === was.columns.length ? { ...el, cells: el.cells.map((row, r) => row.map((cell, k) => {
          const from = r === unlit ? plain![k] : was.cells[r][k], size = cell.paragraphs[0]?.runs[0]?.size;
          return { ...cell, ...(from.fill && { fill: from.fill }), paragraphs: from.paragraphs.map((p) => ({ ...p, runs: p.runs.map(({ size: _s, ...run }) => ({ ...run, ...(size !== undefined && { size }) })) })) };
        })) } : null);
        if (slots.includes("table") && given.focus) fillIn("table", (el) => {
          const at = el.type === "table" ? litRowOf(el, given.focus) : undefined;
          if (el.type !== "table" || at === undefined) return null;
          look.lit = JSON.stringify(rowStyle(el.cells[at]));
          look.row = JSON.stringify([at, rowWords(el.cells[at])]);
          return litTable(el, given.focus);
        });
        // A chart keeps what was set on it by hand (and the record what the app drew, to tell the two apart next time).
        const rowsGiven = Object.keys(text).some((k) => /^chart(-\d)?$/.test(k)), focusGiven = Object.keys(text).some((k) => /^focus(-\d)?$/.test(k)), rec = old?.el.component;
        for (const { el: chart } of walk(children)) {
          if (chart.type !== "chart") continue;
          drawnCharts.set(chart.name, chartKept(chart));
          const wasChart = rec?.id === c.id ? walk(old!.el.children).map((n) => n.el).find((e): e is ChartEl => e.type === "chart" && slotOf(e) === chart.name) : undefined;
          if (!wasChart) continue;
          const k = keepChart(chart, wasChart, rec!.look?.[chart.name], nested, rowsGiven, focusGiven, deck.recipe);
          fillIn(chart.name, (el) => (el === chart ? k.el : null));
          if (k.reset.length) litNotes.push(`insertComponent "${c.id}": the ${k.reset.join(", ")} set on "${chart.name}" by hand ${k.reset.length > 1 ? "are" : "is"} laid out again, not kept ("update" sets ${k.reset.length > 1 ? "them" : "it"} anew)`);
          if (k.kept.length && !nested) litNotes.push(`insertComponent "${c.id}": "${chart.name}" keeps the ${k.kept.join(", ")} set on it by hand ("update" changes ${k.kept.length > 1 ? "them" : "it"})`);
        }
        // A layout that places its block itself (not centred under its heads) moves it down clear of its own title.
        if (titled && !c.centre && !box) {
          const head = children.find((e): e is TextEl => e.type === "text" && e.name === "title")!, end = Math.ceil(inkOf(head, deck.theme).y + inkOf(head, deck.theme).h) + 32;
          const parts = children.filter((e) => e !== head && !inBand(e)), top = Math.min(...parts.map((e) => e.y));
          // Down by as much as the room above the foot band allows.
          const bottom = Math.max(...parts.map((e) => e.y + e.h)), dy = Math.min(Math.ceil((end - top) / 8) * 8, Math.max(0, Math.floor((648 - bottom) / 8) * 8));
          if (parts.length && top < end && dy > 0) children = children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e));
        }
        if (c.kind === "furniture") children = clearOfImages(children, slide.elements);
      }
      const unitLine = children.find((e) => e.name === "unit")?.paragraphs?.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
      if (c.id === "chart-focus" && unitLine && unitLine === headerUnit(given.chart)) {
        look.unit = unitLine;
        if (!nested && !("unit" in text) && unitLine !== autoUnit) litNotes.push(`insertComponent "${c.id}": the unit line ("${unitLine}") is the series header's; "unit" sets other words, "unit":"none" leaves it off`);
      }
      const dropOff = (els: Element[]): Element[] => els.flatMap((e): Element[] => (off.has(e.name) ? [] : e.type === "group" ? [{ ...e, children: dropOff(e.children) }] : [e]));
      if (off.size) children = dropOff(children);
      const imageSlots = imageSlotsOf(c, ts);
      for (const slot of Object.keys(op.images ?? {})) if (!imageSlots.includes(slot)) fail(`insertComponent: component '${c.id}' has no image slot '${slot}'; image slots: ${imageSlots.join(", ") || "none"}`);
      for (const [slot, assetId] of Object.entries(imagesIn)) {
        if (!getAsset(assetId)) fail(`no image asset '${assetId}'`);
        fillIn(slot, (el) => {
          if (el.type !== "image") return null;
          // A crop kept or anchored; the photo behind the words already has its own (finishInsert).
          const crop = el.crop && slot === "image" && c.imageSlots?.includes("image") ? el.crop : crops[slot] ?? (slot === "image" ? anchored(el, assetId) : undefined) ?? el.crop;
          const out: ImageEl = { ...el, assetId, ...(crop && { crop }) };
          const note = !anchor && !out.crop && cropNote(out, getAsset(assetId)!, `insertComponent "${c.id}" image "${slot}"`);
          if (note && (slot === "image" || c.id === "image-full")) d.notes.push(note);
          return out;
        });
      }
      // Tokens this deck lacks take the colour they had where the component was saved.
      const lacking = (t: string) => !Object.hasOwn(deck.theme.colors, t) && c.colors && Object.hasOwn(c.colors, t) ? c.colors[t] : t;
      children = children.map((el) => mapColors(el, lacking));
      const names = namesOn(slide);
      // A built-in's group is named by its id, one of yours by the name you gave it.
      const name = op.name ?? uniqueName({ elements: [...names].map((name) => ({ name })) }, c.id.startsWith("my-") ? c.name : c.id);
      const fresh = normalize([build(deck, { type: "group", name, children }, names, true, true)])[0] as GroupEl;
      const built = old && old.el.component?.id === c.id ? keepIds(fresh, old.el) : fresh;
      // x, y and w place the body; furniture in the head and foot bands (a source, the slide number) stays in its band (r3).
      const bands = new Map(built.children.filter(inBand).map((e) => [e.id, e]));
      const bodyBox = bands.size && bands.size < built.children.length ? normalize([{ ...built, children: built.children.filter((e) => !bands.has(e.id)) }])[0] : built;
      // A layout that fills the slide (a full-bleed photo or panel) stays where it is: x, y and w do not apply to it.
      const bleed = built.children.some((e) => e.w >= 1200 && e.h >= 600);
      if (bleed && (op.x ?? bodyBox.x) !== bodyBox.x || bleed && (op.y ?? bodyBox.y) !== bodyBox.y || bleed && op.w !== undefined && op.w !== bodyBox.w)
        d.notes.push(`insertComponent "${c.id}": it fills the slide (a full-bleed ${built.children.find((e) => e.w >= 1200 && e.h >= 600)!.type === "image" ? "photo" : "panel"}), so x, y and w do not apply; it stays at its place`);
      // Replacing, a component with a fixed place keeps the old body's (where it was put or moved); one that places itself
      // from its content (centred, a whole-slide layout) lays itself out again, unless x, y are given.
      // A y given in this call is the one the clamps above left (under a title).
      const keep = old && !c.kind && !c.centre ? { x: op.x ?? old.body.x, y: op.y !== undefined ? geo.y! : old.body.y, w: geo.w } : undefined;
      // A layout that places itself, moved with its group since (a copy put beside the original): what its record's box does
      // not say is moved as the group was (r8 review: a centred grid copied sideways went back to x 80).
      const shift = live.moved && !nested && !keep ? live.moved : { dx: 0, dy: 0 };
      const at: { x?: number; y?: number; w?: number } = bleed ? {} : keep ?? { ...geo,
        ...(geo.x === undefined && shift.dx && { x: bodyBox.x + shift.dx }), ...(geo.y === undefined && !box && shift.dy && { y: bodyBox.y + shift.dy }) };
      const w = at.w ?? bodyBox.w, k = bodyBox.w ? w / bodyBox.w : 1;
      // A component at another width is the same design at another size, type included (resizing a group keeps it).
      // A block laid out in a box is in place already (its top at y).
      const to = { x: at.x ?? bodyBox.x, y: box ? bodyBox.y : at.y ?? bodyBox.y, w: bodyBox.w * k, h: bodyBox.h * k };
      let placed = scaleType(scale(built, bodyBox, to), k) as GroupEl;
      // A titled block in a box at another width (w with y and h) keeps its box (r6 review: scaled about the group's top,
      // title included, a table given y 244 rose to 154): it moves back down to the box's top, its title staying on top.
      if (box?.top !== undefined && titledBlock && Math.abs(k - 1) > 0.01) {
        const dy = (box.top - bodyBox.y) * (1 - k);
        placed = normalize([{ ...placed, children: placed.children.map((e) => (slotOf(e) === "title" || bands.has(e.id) ? e : translate(e, 0, dy))) }])[0] as GroupEl;
      }
      const el = bands.size < built.children.length ? normalize([{ ...placed, children: placed.children.map((e) => bands.get(e.id) ?? e) }])[0] : placed;
      // A block moved under the slide's title that runs past its box there, or past the body area's end, or off the slide,
      // is laid out at the y given instead (r7 review): the clamp never pushes a block off or squashes it past fitting.
      if (slideClamp && clamp === "on" && el.type === "group") {
        const parts = walk(el.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e) && !(e.w >= 1200 && e.h >= 600));
        const bottom = parts.length ? Math.max(...parts.map((e) => e.y + e.h)) : 0;
        if (bottom > slideClamp.limit + 1 || bottom > 720) throw new ClampMiss(noRoom(slideClamp.y, slideClamp.to, slideClamp.h));
      }
      // A box the block cannot fill (its type already as large as the deck's scale and the widest item allow) is said, with
      // what fills it: the block stays centred in it (r3 C7: y 200, h 420 read as ignored).
      if (box && !("implicit" in box) && el.type === "group") {
        const parts = walk(el.children).map((n) => n.el).filter((e) => e.type !== "group" && !inBand(e) && !(e.w >= 1200 && e.h >= 600) && !(titledBlock && slotOf(e) === "title"));
        const top = Math.min(...parts.map((e) => e.y)), bottom = Math.max(...parts.map((e) => e.y + e.h)), y0 = box.top ?? top, h = box.h;
        const lowered = top > y0 + 8, items = new Set(parts.map((e) => /^(?:metric|step|year|left|key)-(\d+)$/.exec(slotOf(e))?.[1]).filter(Boolean)).size;
        if (parts.length && bottom - top < FILL_SHARE * h)
          boxNotes.push(`insertComponent "${c.id}": the block is ${Math.round(bottom - top)}px of the ${Math.round(h)}px box (y ${Math.round(y0)}–${Math.round(y0 + h)}), ${lowered ? `set low in it to end at y ${Math.round(bottom)} (the page's balance line, lint vertical-balance)` : "hung from its top"}: its type is already as large as the deck's scale and its widest item allow. A smaller h sets it tighter; ${spare(slide, el, deck.recipe) >= 2 * items ? `${spare(slide, el, deck.recipe)} of the recipe's words for a slide are left: a second line for each item (a label's context, a step's description) fills it` : `the slide's words are at the recipe's budget, so fill the room with fewer or shorter items (they set larger) or another layout, not more words`}`);
        // An h given in this call that the block stops short of by a tenth or more is said too (r6 B8: a comparison given the
        // body area stopped 72px short of it and said nothing).
        else if (parts.length && op.h !== undefined && bottom - y0 < 0.9 * h)
          boxNotes.push(`insertComponent "${c.id}": the block ends at y ${Math.round(bottom)}, ${Math.round(y0 + h - bottom)}px short of the h given (y ${Math.round(y0 + h)}): its rows are as open and its type as large as its longest line lets them be; shorten that line for larger type, or give a smaller h`);
        if (parts.length && bottom > y0 + h + 1)
          boxNotes.push(`insertComponent "${c.id}": the block needs ${Math.round(bottom - top)}px and runs past the ${Math.round(h)}px box to y ${Math.round(bottom)}; give it a larger h or shorten its text`);
      }
      const index = op.index ?? old?.at ?? slide.elements.length;
      checkIndex(index, slide.elements.length);
      // A kept option the new content cannot take (r5 review: "options kept: table-emphasis 4" over a two-column table) is
      // not drawn: it leaves the note and the record, and the note says so.
      const drawn = walk((el as GroupEl).children).map((n) => n.el), tab = drawn.find((e): e is TableEl => e.type === "table" && slotOf(e) === "table");
      const list = (v: string) => v.split(/[,\s]+/).filter(Boolean).length;
      // The item an index option lights is its layout's main slot of that number (a grid's metric-3, a process's step-3):
      // with that slot left off, the option names nothing (r5 review: "metric-3":"none" kept "focus 3").
      const lights = c.required?.find((r) => /-1$/.test(r))?.replace(/-1$/, "");
      // A chart's focus is what its highlight came out as (a category, a series, a row's number: chartData).
      const chartOf = (k: string) => /^focus(-\d)?$/.test(k) ? drawn.find((e): e is ChartEl => e.type === "chart" && slotOf(e) === k.replace("focus", "chart")) : undefined;
      const applies = (k: string, v: string) => chartOf(k) ? !v.trim() || /^(0|none)$/i.test(v.trim()) || !!chartOf(k)!.highlight?.length : k === "variant" ? !variants || hasVariant(variantOf(v)) : k === "size" ? !BUILTIN_IDS.has(c.id) || hasSize(v) : /^table-/.test(k) ? !!tab && (k === "table-emphasis" ? tab.emphasisColumn?.index === Number(v) - 1 : list(v) === tab.columns.length) : k === "focus" && tab ? !v.trim() || /^(0|none)$/i.test(v.trim()) || litRowOf(tab, v) !== undefined
        : /^(focus|current|recommend|recommended)$/.test(k) && /^[1-9]\d*$/.test(v.trim()) && c.id !== "comparison" ? drawn.some((e) => slotOf(e) === `${lights}-${v.trim()}` || (!lights && new RegExp(`^[a-z]+(-[a-z]+)?-${v.trim()}$`).test(slotOf(e)))) : true;
      // One this call gives that names nothing is said (W6 review m4: "focus":"9" on a table of three rows lit none, silently).
      // What is lit instead is the layout's (the last item, its default, none), so it is not told.
      for (const [k, v] of Object.entries(asked)) {
        if (!/^(focus(-\d)?|current|recommend|recommended)$/.test(k) || !v.trim() || /^(0|none)$/i.test(v.trim())) continue;
        const chart = chartOf(k), say = (t: string) => litNotes.push(`insertComponent "${c.id}": "${k}":"${v}" ${t}`);
        if (chart || tab) { if (!applies(k, v)) say(`names nothing here, so nothing is lit by it (a row's number, 1–${chart ? chart.categories.length : tab!.rows.length - (tab!.header ? 1 : 0)}, or ${chart ? `a category's${chart.series.length > 1 ? " or a series'" : ""} name: ${[...chart.categories, ...(chart.series.length > 1 ? chart.series.map((x) => x.name) : [])].slice(0, 8).join(", ")}` : "its first cell's words"})`); continue; }
        const nums = c.id === "comparison" ? [1, 2] : [...new Set(drawn.flatMap((e) => { const m = /^([a-z]+(?:-[a-z]+)*)-(\d+)$/.exec(slotOf(e)); return m && (!lights || m[1] === lights) ? [Number(m[2])] : []; }))].sort((a, b) => a - b);
        if (nums.length && !nums.includes(Number(v.trim()))) say(`names no item here (it takes an item's number: ${nums.length > 2 && nums.at(-1)! - nums[0] === nums.length - 1 ? `${nums[0]}–${nums.at(-1)}` : nums.join(", ")}); what is lit, if anything, is the layout's choice`);
      }
      const dropped = Object.entries(kept).filter(([k, v]) => !applies(k, v));
      for (const [k] of dropped) delete kept[k];
      // The group records what it is and the options its calls gave (kept ones and this call's; a report page's re-lay
      // adds none of its own), saved with the deck for the next replace; a block at another width notes its scale.
      // The box the calls gave goes with it (a report page's re-lay sets its own, not recorded).
      // The box as drawn (r6 review: a y given above the title's end recorded the raw y): a box moved under its title is
      // recorded where it was laid out.
      const drawnBox = box && !("implicit" in box) ? { ...geo, ...(geo.y !== undefined && box.top !== undefined && { y: box.top }), ...(geo.h !== undefined && { h: box.h }) } : geo;
      // A place it was moved to (shift) is its box's from here on.
      const moved = { ...(shift.dx && geo.x === undefined && { x: at.x }), ...(shift.dy && geo.y === undefined && !box && { y: at.y }) };
      const boxRec = Object.fromEntries(Object.entries(nested ? was ?? {} : { ...drawnBox, ...moved }).filter(([, v]) => v !== undefined).map(([key, v]) => [key, Math.round(v! * 100) / 100])) as NonNullable<GroupEl["component"]>["box"];
      // With it, where the body is drawn, so a later move of the group (by any path) moves the box with it.
      for (const { el: e } of walk((el as GroupEl).children)) if (e.type === "chart" && drawnCharts.has(slotOf(e))) look[slotOf(e)] = JSON.stringify({ ...drawnCharts.get(slotOf(e)), w: round2(e.w) });
      (el as GroupEl).component = { id: c.id, options: { ...kept, ...lit, ...(twice && { label: ((v) => (typeof v === "string" ? v : v.map((p) => p.runs.map((r) => r.text).join("")).join("\n")))(text.label ?? carried.label) }), ...(nested ? {} : Object.fromEntries(Object.entries(asked).filter(([k, v]) => applies(k, v)))) }, ...(Math.abs(k - 1) > 0.01 && { scale: Math.round(k * 1000) / 1000 }), ...(boxRec && Object.keys(boxRec).length && { box: boxRec }), at: atOf(el as GroupEl), ...(c.imageSlots?.includes("image") && scrimOf(el) && { scrim: scrimOf(el) }), ...(Object.keys(look).length && { look }) };
      // A replaced group keeps its id (animations and references stay) and its name.
      if (old) { el.id = old.el.id; if (op.name === undefined) el.name = old.el.name; if (old.el.locked) el.locked = true; }
      slide.elements.splice(index, 0, el);
      created.push(el.id);
      // A row layout set over its area rather than side by side is said, with how to keep the row (a replace of an older
      // deck's row re-flows it).
      const firsts = [1, 2].map((i) => drawn.find((e) => slotOf(e) === `${lights}-${i}`));
      if (!nested && STACKS.has(c.id) && !("variant" in text) && !("variant" in kept) && firsts[0] && firsts[1] && Math.abs(firsts[0].y - firsts[1].y) > 8 && Math.abs(firsts[0].x - firsts[1].x) < (c.id === "timeline-years" ? Infinity : 8))
        d.notes.push(`insertComponent "${c.id}": its items ${c.id === "timeline-years" ? "go over and under the axis" : "go down the body area, one a row"}: side by side they would leave a quarter of it empty, or not fit ("variant":"columns" keeps them side by side)`);
      const keptPhotos = Object.keys(imagesIn).filter((k) => !(op.images && k in op.images));
      // A block placed by hand (y given in this call) stays where it was put; one whose box is its record's shares a report
      // page's body area again (r6 review: a grid re-laid into its recorded 244–632 box ran over the bullets), and one given
      // an h alone shares it at that height.
      const shared = !nested && op.y === undefined && shareBody(d, deck.slides.indexOf(slide), saved, el.id, op.h);
      if (!shared) d.notes.push(...boxNotes);
      // The sizes as drawn, after a report page shared its body area with the block (r4 B13: the note said the 64px asked
      // for while the re-laid grid drew 80px).
      if (!nested) {
        const s2 = deck.slides[deck.slides.indexOf(slide)] ?? slide, fin = s2.elements.find((e) => e.id === el.id) ?? el;
        // Every hold that set the size is said (r5 review: a grid of "14" and "38" held at 80px said nothing).
        const n = roleSizeNote(deck, s2, fin), main = mainRoleSize(fin), holds = held && main !== undefined && main >= held.size - 1;
        const hold = holds ? `held at ${held.size}px, its size on slide ${held.slide}: one role, one size; "size" sets another` : undefined;
        if (n || hold) d.notes.push(n ? `${n}${hold ? ` (${hold})` : ""}` : `insertComponent "${c.id}": ${hold}`);
        // So is a variant (W5 review: "rows" recorded and columns drawn).
        const variant = variantOf(asked.variant ?? kept.variant), drawnAs = variants?.includes("rows") ? arrangementOf(fin) : undefined;
        if (/^(rows|columns)$/.test(variant) && drawnAs !== variant) {
          const items = walk([fin]).filter((x) => /^(metric|step|year)-\d+$/.test(slotOf(x.el))).length;
          d.notes.push(`insertComponent "${c.id}": "variant":"${variant}" is not drawn: ${drawnAs === undefined ? "it has one item" : variant === "columns" ? `${items} figures with labels this long go two by two; shorter labels (one or two short lines) keep them in one row`
            : walk([fin]).some((x) => slotOf(x.el) === "now") ? "a now marker sits between two columns; leave \"now\" out for rows"
            : shared ? `its share of the page's body area, beside the bullets, has no room for ${items} rows at the deck's smallest type; a larger h gives it more of the area`
            : box ? `its ${Math.round(box.h)}px box has no room for ${items} rows at the deck's smallest type; give it a larger h, or shorter or fewer items`
            : `it has no area to go down; give it a "title" (the body area under it) or y and h`}`);
        }
        // Prices that do not out-size the title over them compete with it (W5 review: lint weak-hierarchy on a fresh insert,
        // which said nothing).
        if (c.id === "pricing" && main !== undefined && Math.abs(k - 1) <= 0.01) {
          const over = [...walk([fin]), ...s2.elements.map((el) => ({ el }))].map((x) => x.el).filter((e) => e.type === "text" && slotOf(e) === "title"), head = Math.max(0, ...over.flatMap((e) => (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0))));
          const longest = walk([fin]).map((x) => x.el).filter((e) => /^price-\d+$/.test(slotOf(e))).map((e) => (e.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join(" ").trim()).sort((a, b) => b.length - a.length)[0];
          const size = asked.size ?? kept.size, capped = size !== undefined && Number(size) <= main + 1, holds = !capped && size === undefined && !!held && held.size <= main + 1;
          if (head && main <= head) d.notes.push(`insertComponent "pricing": the prices ${capped ? `are at ${main}px, as "size" caps them` : holds ? `are at ${main}px, held at their size on slide ${held.slide}` : `stop at ${main}px, as large as "${longest}" fits its column`}, ${main < head ? "under" : "no larger than"} the title's ${Math.round(head)}px, so the two compete (lint weak-hierarchy): ${capped ? `give a larger "size"` : holds ? `shorten the longest price there, so both can be set larger` : `write the longest price shorter (thousands or ten-thousands as its unit), say a word the prices share ("${/^\D{1,4}?(?=[ \d])/.exec(longest ?? "")?.[0].trim() || "from"}", the period) once in the title or the source line, or show two tiers`}`);
        }
        // A size asked for that is not the size drawn is said, with why (r6 A11: "size":"280" drew 240 and said only 240).
        const want = Number(asked.size), role = SIZE_ROLE[c.id], caption = c.id === "image-full" ? walk([fin]).map((x) => x.el).find((e) => slotOf(e) === "caption") : undefined;
        const sized = caption ? Math.round(Math.max(...caption.paragraphs!.flatMap((p) => p.runs.map((r) => r.size ?? 0)))) : main;
        if (want > 0 && sized !== undefined && want > sized + 1 && Math.abs(k - 1) <= 0.01) {
          const main = sized, words = walk((fin as GroupEl).children).map((x) => x.el).filter((e) => (e.paragraphs ?? []).some((p) => p.runs.some((r) => Math.round(r.size ?? 0) === main))).map((e) => e.paragraphs!.map((p) => p.runs.map((r) => r.text).join("")).join(" "));
          const top = role && face(role, ts, words.some((w) => /[가-힯]/.test(w))).size[1];
          const longest = words.sort((a, b) => b.length - a.length)[0];
          d.notes.push(`insertComponent "${c.id}": "size":"${asked.size}" is the most it may take and is not reached: drawn at ${main}px, ${top && main >= top - 1 ? `the ${role} role's largest in this deck's scale` : `as large as ${longest ? `"${longest}" fits` : "its words fit"} in the layout's width and room`}; ${top && main >= top - 1 ? `${top}px is the size to hold the deck's at` : `shorten it, or hold the others at ${main}px with "size":"${main}"`}`);
        }
      }
      // The box kept as drawn: x and y where they were placed (r7 review: "x 80 kept" for a copy at x 680).
      const usedAt = { x: at.x ?? geo.x, y: at.y ?? geo.y };
      const keptBox = (["x", "y", "w", "h"] as const).filter((k) => op[k] === undefined && geo[k] !== undefined && (k !== "y" || !box) && !(shared && (k === "y" || k === "h"))).map((k) => k === "h" && box ? `h ${Math.round(box.h)} (y ${Math.round(box.top ?? 0)}–${Math.round((box.top ?? 0) + box.h)})` : `${k} ${Math.round((k === "x" || k === "y" ? usedAt[k] : geo[k])!)}`);
      const boxWhere = live.moved ? " (moved with the group since: where it is now)" : live.lost ? " (x and y where the block is drawn now: the group is no longer the shape it was drawn)" : "";
      const keptOpts = Object.entries(kept).filter(([k, v]) => !(k in carried) && !offSlot(k, v));
      if (old) d.notes.push(`insertComponent "${c.id}" replaced "${old.el.name}" in place${Object.keys(carried).length ? `, keeping ${Object.keys(carried).filter((k) => !left.has(k)).map((k) => `"${k}"`).join(", ")}` : ""}${keptOpts.length ? `; options kept from its earlier calls: ${keptOpts.map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}${dropped.length ? `; dropped: ${dropped.map(([k, v]) => `${k} ${v} (${/^table-/.test(k) ? `the new table has ${tab ? tab.columns.length : "no"} columns` : k === "variant" ? "it has no such variant" : k === "size" ? "it is no size" : k === "focus" && tab ? "the new rows have none of that name or number" : `there is no item ${v.trim()} now`})`).join(", ")}` : ""}${old.el.component && old.el.component.id !== c.id && Object.keys(old.el.component.options).some((k) => k !== "label" || !hidden) ? `; its options (${Object.entries(old.el.component.options).filter(([k]) => k !== "label" || !hidden).map(([k, v]) => `${k} ${v}`).join(", ")}) were "${old.el.component.id}"'s and do not carry into "${c.id}"` : ""}${box && op.y === undefined && op.h !== undefined ? `; its top stays at y ${Math.round(box.top ?? 0)}` : ""}${keptBox.length ? `; its box kept from its earlier calls: ${keptBox.join(", ")}${boxWhere}` : shift.dx || shift.dy ? `; placed where its group was moved to (by ${Math.round(shift.dx)}, ${Math.round(shift.dy)})` : ""}${keptPhotos.length ? `; its photo${keptPhotos.length > 1 ? "s" : ""} ${keptPhotos.map((k) => `"${k}"`).join(", ")} kept with ${keptPhotos.length > 1 ? "their" : "its"} crop (images {"${keptPhotos[0]}":"none"} removes it)` : ""}${left.size ? `; left off ${[...left].map((k) => `"${k}"`).join(", ")}` : ""}`);
      else if (left.size) d.notes.push(`insertComponent "${c.id}": left off ${[...left].map((k) => `"${k}"`).join(", ")}`);
      if (readAs) d.notes.push(`insertComponent "${c.id}": ${readAs}`);
      d.notes.push(...aliasNotes, ...formNotes, ...litNotes);
      if (op.over === "previous") {
        const si = deck.slides.indexOf(slide);
        if (si === 0) fail("insertComponent: over previous needs a slide before this one");
        if (!deck.slides[si - 1].elements.length) fail("insertComponent: over previous: the slide before this one has nothing on it");
        // The previous slide's elements, dimmed into one locked-free group at the back, fresh ids, names kept unique.
        const taken = namesOn(slide), copies = structuredClone(deck.slides[si - 1].elements);
        for (const { el: c } of walk(copies)) { c.id = newId("e"); if (taken.has(c.name)) c.name = uniqueName({ elements: [...taken].map((name) => ({ name })) }, c.name); taken.add(c.name); delete c.locked; }
        const behind = normalize([{ id: newId("e"), name: uniqueName({ elements: [...taken].map((name) => ({ name })) }, "previous"), type: "group", x: 0, y: 0, w: 0, h: 0, children: copies, opacity: kbNum("emphasis.dimOpacity", "min") }])[0];
        slide.elements.unshift(behind);
      }
      break;
    }
    case "saveComponent": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const name = componentName(op.name) ?? fail(`saveComponent: ${NAME_RULE}`);
      const id = componentId(name, [...takenComponentIds(), ...saved.map((c) => c.id)]);
      saved.push(snapshot(deck.theme, [getAt(deck.slides[si], path)], name, id));
      break;
    }
    case "update": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const slide = own(d, si);
      const elements = siblingsOf(slide, path);
      const ei = path.at(-1)!;
      const el = elements[ei];
      // Pseudo-props: text (new words in the element's own style), style (a run style laid over every run), scaleText
      // (a new width scales the type with the box, as insertComponent w does).
      const { text: newText, style: runPatch, scaleText, ...rest } = op.props as Record<string, unknown> & { text?: unknown; style?: unknown; scaleText?: unknown };
      let props: Record<string, unknown> = op.props;
      if (!op.exact && "paragraphs" in props && (el.type === "text" || el.type === "shape")) props = { ...props, paragraphs: inheritParagraphs(el.paragraphs ?? [], props.paragraphs) };
      if (newText !== undefined || runPatch !== undefined || scaleText !== undefined) {
        props = { ...rest, ...("paragraphs" in props && { paragraphs: props.paragraphs }) };
        if (newText !== undefined || runPatch !== undefined) {
          if (el.type !== "text" && el.type !== "shape") fail(`element '${op.target}': text and style apply to text and shapes (tables: updateCell)`);
          let ps = (el.paragraphs ?? []) as Paragraph[];
          if (newText !== undefined) ps = keepStyle(ps, parseOrFail(TextValue, newText, `element '${op.target}': text`), /^(metric-\d+|number)$/.test(slotOf(el)));
          if (runPatch !== undefined) {
            const { align, lineHeight, list, ...run } = parseOrFail(StylePatch, runPatch, `element '${op.target}': style`);
            ps = ps.map((p) => ({ ...p, ...(align && { align }), ...(lineHeight !== undefined && { lineHeight }), ...(list !== undefined && (list === null ? {} : { list })), runs: p.runs.map((r) => ({ ...r, ...run })) }))
              .map((p) => (list === null ? (({ list: _l, ...q }) => q)(p) : p)) as Paragraph[];
          }
          props.paragraphs = ps;
        }
        if (scaleText !== undefined) {
          if (scaleText !== true) fail(`element '${op.target}': scaleText must be true`);
          if (typeof props.w !== "number" || !(el.w > 0)) fail(`element '${op.target}': scaleText needs a new w`);
          // A new width without a height keeps the aspect, as insertComponent w does.
          if (props.h === undefined) props.h = el.h * ((props.w as number) / el.w);
        }
      }
      const k = scaleText === true ? (props.w as number) / el.w : 1;
      for (const k of ["id", "type"]) if (k in props) fail(`element '${op.target}': '${k}' cannot be changed`);
      // The insert record is the app's (r5 review: update could write one that set the deck's sizes): insertComponent with
      // replace re-runs the group with new options.
      if ("component" in props) fail(`element '${op.target}': 'component' is the app's record of the insert that made this group (its options and box) and cannot be set; insertComponent with "replace" re-runs it with new options`);
      if ("slot" in props) fail(`element '${op.target}': 'slot' is the app's record of the component slot this part is and cannot be set`);
      if ("children" in props)
        fail(`element '${op.target}': 'children' cannot be changed by update; use add with parent, delete, group or ungroup`);
      const name = props.name;
      if (name !== undefined && walk(slide.elements).some((n) => n.el !== el && n.el.name === name)) taken(String(name));
      const known = Object.keys(schemaFor(el.type, `element '${op.target}'`).shape);
      // Deleting a key that can't exist would otherwise pass silently.
      for (const [k, v] of Object.entries(props)) if (v === null && !known.includes(k)) fail(unknownKey(`element '${op.target}'`, k, known));
      let next = scaleType(updated(el, props, (e) => validateElement(e, `element '${op.target}'`)), k);
      if (next.type === "group" && el.type === "group" && op.bands === "stay" && ["x", "y", "w", "h"].some((p) => p in props)) {
        const kept = new Map(el.children.filter(inBand).map((e) => [e.id, e]));
        if (kept.size && kept.size < el.children.length) {
          next = { ...next, children: next.children.map((e) => kept.get(e.id) ?? e) };
          d.notes.push(`update "${el.name}": ${[...kept.values()].map((e) => `"${e.name}"`).join(", ")} stayed in ${kept.size > 1 ? "their bands" : "its band"} (page furniture); "bands":"move" on the op moves ${kept.size > 1 ? "them" : "it"} with the group`);
        }
      }
      // A recorded group keeps its record true to what it now is (r5 review: one narrowed with w and scaleText had no
      // scale, so it set the deck's role sizes): a new width with scaleText scales its type, so its sizes are its box's;
      // its recorded box moves and resizes with it.
      if (next.type === "group" && el.type === "group" && el.component && ["x", "y", "w", "h"].some((p) => p in props)) {
        // The box first where the group is now (a copy moved by paste before this update, r7 review), then moved with it.
        const rec = el.component, sx = el.w ? next.w / el.w : 1, sy = el.h ? next.h / el.h : 1, live = liveBox(rec, el), b = live.box;
        const bodyW = (g: GroupEl) => bodyOf(g).w;
        const s1 = (rec.scale ?? 1) * k;
        // A width that scales its type, or a recorded width resized without (r6 review: the editor's resize kept w 560 in
        // the record, and the next replace snapped the group back), is the width a replace draws it at again: its body's,
        // the bands aside. Back at the design's own width (scale 1) the record holds none, so the deck hold applies again.
        const w1 = k !== 1 || b?.w !== undefined ? bodyW(next as GroupEl) : undefined;
        const natural = k !== 1 ? Math.abs(s1 - 1) <= 0.01 : b?.w !== undefined && w1 !== undefined && Math.abs(w1 - b.w / (rec.scale ?? 1)) < 1;
        const box = Object.fromEntries(Object.entries({
          x: b?.x === undefined ? undefined : next.x + (b.x - el.x) * sx, y: b?.y === undefined ? undefined : next.y + (b.y - el.y) * sy,
          w: natural ? undefined : w1, h: b?.h === undefined ? undefined : b.h * sy,
        }).filter(([, v]) => v !== undefined).map(([key, v]) => [key, Math.round((v as number) * 100) / 100]));
        // A plain move along an axis the box does not hold stays read from the drawn place (a layout that places itself goes
        // where its group went at the next replace): that axis of the place recorded is not moved with it.
        const plain = k === 1 && Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6, at0 = atOf(next as GroupEl);
        const ox = plain && b?.x === undefined ? next.x - el.x + (live.moved?.dx ?? 0) : 0, oy = plain && b?.y === undefined ? next.y - el.y + (live.moved?.dy ?? 0) : 0;
        const at = { ...at0, x: round2(at0.x - ox), y: round2(at0.y - oy), ...(at0.parts && { parts: at0.parts.map(([t, x, y, w]): [string, number, number, number] => [t, round2(x - ox), round2(y - oy), w]) }) };
        next = { ...next, component: { id: rec.id, options: rec.options, ...(rec.scrim && { scrim: rec.scrim }), ...(Math.abs(s1 - 1) > 0.01 && { scale: Math.round(s1 * 1000) / 1000 }), ...(Object.keys(box).length && { box }), at, ...(rec.look && { look: sx === 1 ? rec.look : Object.fromEntries(Object.entries(rec.look).map(([slot, v]) => [slot, v.replace(/,"w":[\d.]+(?=})/, "")])) }) } };
      }
      // A scale the app ended at its longest bar (chart-focus) ends at the longest of the new ones (W6 review m5).
      const owner = slide.elements[path[0]];
      if (next.type === "chart" && el.type === "chart" && owner.type === "group" && owner.component?.look?.[slotOf(el)] && "series" in props && !("max" in props) && el.max !== undefined && el.min === undefined && el.max === Math.max(...el.series.flatMap((s) => s.values)) && owner.component.look[slotOf(el)].includes(`"max":${el.max},`)) {
        const { max: _m, ...free } = next, max = barsEnd(next, deck.recipe);
        next = max === undefined ? free as ChartEl : { ...next, max };
        owner.component = { ...owner.component, look: { ...owner.component.look, [slotOf(el)]: owner.component.look[slotOf(el)].replace(`"max":${el.max},`, max === undefined ? "" : `"max":${max},`) } };
      }
      elements[ei] = next;
      checkElementColors(deck, elements[ei], Object.keys(props));
      // Another crop, fit or picture under a photo layout's words: its scrim is set again for it (rescrim).
      if (next.type === "image" && path.length === 2 && slotOf(next) === "image" && ["crop", "fit", "assetId"].some((p) => p in props)) {
        const g = slide.elements[path[0]] as GroupEl, { children, colours } = rescrim(g, deck.theme, el as ImageEl) ?? {};
        const kept = children?.find((e, i) => (g.locked || g.children[i].locked) && JSON.stringify(e) !== JSON.stringify(g.children[i]));
        if (kept) d.notes.push(`update "${el.name}": the scrim over it and the words' colours are left as they were, "${g.locked ? g.name : kept.name}" is locked by the user: render and check that the words still read`);
        else if (children) {
          const flipped = JSON.stringify(children.filter((e) => e.type === "text")) !== JSON.stringify(g.children.filter((e) => e.type === "text"));
          g.children = children;
          if (g.component) g.component = { ...g.component, scrim: scrimOf(g), ...(colours && { look: { ...g.component.look, words: JSON.stringify(colours) } }) };
          d.notes.push(`update "${el.name}": the scrim over it is set again for the photo as it is now${flipped ? " (and the words' colours with it)" : ""}; to lay the words out again too, re-run the layout ({"op":"insertComponent","component":"${g.component?.id ?? g.name}","replace":"${g.name}"} with no text)`);
        }
      }
      break;
    }
    case "updateCell": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const slide = own(d, si);
      const el = getAt(slide, path);
      if (el.type !== "table") return fail(`element '${op.target}' is not a table`);
      const a = anchorAt(el, op.row, op.col);
      if (!a || a.row !== op.row || a.col !== op.col) fail("updateCell needs a visible cell within the table");
      const cells = el.cells.slice();
      cells[op.row] = cells[op.row].slice();
      // A prop set to null removes it (r4 C9: fill null was refused while update takes null to remove a prop).
      const cell: Record<string, unknown> = { ...cells[op.row][op.col], ...op.props };
      // Runs that leave out the cell's size, colour… keep them, as update's do (round r7 C7: a bold word set in a row was
      // drawn smaller than its neighbours); the editor's own commits are exact.
      if (!op.exact && op.props.paragraphs) cell.paragraphs = inheritParagraphs(cells[op.row][op.col].paragraphs, op.props.paragraphs);
      for (const [k, v] of Object.entries(op.props)) if (v === null) delete cell[k];
      cells[op.row][op.col] = cell as Cell;
      const next = validateElement({ ...el, cells }, `table '${op.target}'`);
      checkElementColors(deck, next, ["cells"]);
      siblingsOf(slide, path)[path.at(-1)!] = next;
      break;
    }
    case "delete": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const slide = own(d, si);
      siblingsOf(slide, path).splice(path.at(-1)!, 1);
      // A group left empty goes too, with its animations.
      slide.elements = normalize(slide.elements);
      const top = new Set(slide.elements.map((e) => e.id));
      slide.animations = slide.animations.filter((a) => top.has(a.target));
      break;
    }
    case "reorder": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const elements = siblingsOf(own(d, si), path);
      checkIndex(op.index, elements.length - 1);
      elements.splice(op.index, 0, ...elements.splice(path.at(-1)!, 1));
      break;
    }
    case "group": {
      const hits = op.targets.map((t) => locate(deck, t, op.slide));
      const si = hits[0].slideIndex;
      if (hits.some((h) => h.slideIndex !== si)) fail("group: targets must be on the same slide");
      const parentKey = (p: Path) => p.slice(0, -1).join(".");
      if (hits.some((h) => parentKey(h.path) !== parentKey(hits[0].path)))
        fail("group: targets must have the same parent (all top-level, or all in the same group)");
      const slide = own(d, si);
      const elements = siblingsOf(slide, hits[0].path);
      const idx = [...new Set(hits.map((h) => h.path.at(-1)!))].sort((a, b) => a - b);
      if (idx.length !== hits.length) fail("group: a target is listed twice");
      const names = namesOn(slide);
      let name = op.name;
      if (name === undefined) {
        let n = 1;
        while (names.has(`group-${n}`)) n++;
        name = `group-${n}`;
      } else if (names.has(name)) taken(name);
      const children = idx.map((i) => elements[i]);
      for (const i of [...idx].reverse()) elements.splice(i, 1);
      // Box filled in by normalize after the op.
      const g: GroupEl = { id: newId("e"), name, type: "group", x: 0, y: 0, w: 0, h: 0, children };
      elements.splice(idx.at(-1)! - (idx.length - 1), 0, g);
      // Animations only run on top-level elements (as in PowerPoint), so the members' go.
      const gone = new Set(children.map((c) => c.id));
      slide.animations = slide.animations.filter((a) => !gone.has(a.target));
      created.push(g.id);
      break;
    }
    case "ungroup": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const slide = own(d, si);
      const elements = siblingsOf(slide, path);
      const g = elements[path.at(-1)!];
      if (g.type !== "group") fail(`element '${op.target}' is not a group`);
      // shortcut: per-child opacity approximates overlapping group compositing; keep the group for exact overlaps.
      const children = (g as GroupEl).children.map((child) => g.opacity === undefined ? child : { ...child, opacity: g.opacity * (child.opacity ?? 1) });
      elements.splice(path.at(-1)!, 1, ...children);
      slide.animations = slide.animations.filter((a) => a.target !== g.id);
      break;
    }
    case "addSlide": {
      const s = newSlide();
      checkPaint(deck, op.background);
      if (op.background !== undefined) s.background = op.background;
      const index = op.index ?? deck.slides.length;
      checkIndex(index, deck.slides.length);
      deck.slides.splice(index, 0, s);
      d.owned.add(s);
      created.push(s.id);
      break;
    }
    case "duplicateSlide": {
      const si = slideIndex(deck, op.slide);
      const copy = structuredClone(deck.slides[si]);
      const ids = new Map(walk(copy.elements).map(({ el }) => [el.id, (el.id = newId("e"))]));
      for (const a of copy.animations) {
        a.id = newId("a");
        a.target = ids.get(a.target)!;
      }
      copy.id = newId("s");
      delete copy.stepOf; // a copy starts its own run
      const index = op.index ?? si + 1;
      checkIndex(index, deck.slides.length);
      deck.slides.splice(index, 0, copy);
      d.owned.add(copy);
      created.push(copy.id);
      break;
    }
    case "holdSizes": {
      const bad = op.components?.find((c) => !BUILTIN_IDS.has(c));
      if (bad !== undefined) fail(`holdSizes: components names layouts (${Object.keys(SIZE_ROLE).join(", ")}), not '${bad}'`);
      const plan = holdAll(deck, op.components, (ops) => { const r = applyOps(deck, ops); return r.ok ? r.deck : fail(`holdSizes: ${r.message}`); });
      d.notes.push(plan.note);
      for (const one of plan.ops) apply(d, one as Op, created, saved);
      break;
    }
    case "stepRun": {
      if (deck.slides[slideIndex(deck, op.slide)].stepOf) fail(`stepRun: ${slideName(deck, slideIndex(deck, op.slide))} is a step of the run from ${((i) => (i < 0 ? `[${deck.slides[slideIndex(deck, op.slide)].stepOf}]` : slideName(deck, i)))(deck.slides.findIndex((s) => s.id === deck.slides[slideIndex(deck, op.slide)].stepOf))}; run stepRun on that first slide`);
      // Run again on its first slide, a step run replaces the copies it made before: they are rebuilt from the first
      // slide as it is now (r3 B16: copies kept the title the first slide had when the run was made).
      const copies = deck.slides.filter((s) => s.stepOf === deck.slides[slideIndex(deck, op.slide)].id);
      const locked = copies.flatMap((s) => walk(s.elements).map((n) => n.el)).find((e) => e.locked);
      if (locked) fail(`stepRun: the run's copy holds a locked element '${locked.name}'; it cannot be rebuilt`);
      if (copies.length) {
        deck.slides = deck.slides.filter((s) => !copies.includes(s));
        d.notes.push(`stepRun: replaced the ${copies.length} cop${copies.length === 1 ? "y" : "ies"} of the earlier run with new ones from the first slide as it is now${copies.some((s) => s.notes) ? " (their speaker notes went with them)" : ""}`);
      }
      const si = slideIndex(deck, op.slide), first = deck.slides[si];
      const dim = op.dim ?? kbNum("emphasis.dimOpacity", "default"), all = new Set(walk(first.elements).map((n) => n.el.name));
      for (const step of op.steps) for (const name of step.focus) if (!all.has(name)) fail(`stepRun: no element '${name}' on ${slideName(deck, si)}; names: ${[...all].join(", ")}`);
      const focus = (els: Element[], lit: Set<string>): Element[] => els.map((el) => {
        if (el.locked) return el;
        if (lit.has(el.name) || KEEP_LIT.test(el.name)) { const { opacity: _o, ...e } = el; return e as Element; }
        if (el.type === "group" && walk(el.children).some((n) => lit.has(n.el.name))) { const { opacity: _o, ...g } = el; return { ...g, children: focus(el.children, lit) } as Element; }
        // A group with a locked part in it is dimmed around that part.
        return el.type === "group" && lockIn(el) ? { ...el, children: focus(el.children, new Set()) } : { ...el, opacity: dim };
      });
      const held = walk(first.elements).map((n) => n.el).filter((e) => e.locked);
      if (held.length) d.notes.push(`stepRun: ${held.map((e) => `"${e.name}"`).join(", ")} ${held.length > 1 ? "are" : "is"} locked by the user and ${held.length > 1 ? "keep their" : "keeps its"} opacity on every step`);
      op.steps.forEach((step, k) => {
        let slide: Slide;
        if (k === 0) slide = own(d, si);
        else {
          slide = structuredClone(first);
          for (const { el } of walk(slide.elements)) el.id = newId("e");
          Object.assign(slide, { id: newId("s"), stepOf: first.id, animations: [], transition: op.transition === "morph" ? { effect: "morph", duration: 600 } : { effect: "none", duration: 0 } });
          deck.slides.splice(si + k, 0, slide);
          d.owned.add(slide);
          created.push(slide.id);
        }
        slide.elements = focus(slide.elements, new Set(step.focus));
      });
      break;
    }
    case "deleteSlide": {
      const si = slideIndex(deck, op.slide);
      if (deck.slides.length === 1) fail("cannot delete the last slide");
      deck.slides.splice(si, 1);
      break;
    }
    case "updateSlide": {
      const si = slideIndex(deck, op.slide);
      checkPaint(deck, op.props.background);
      // Parsed from a private copy, so the result shares nothing with the input deck.
      const copy = own(d, si);
      d.owned.delete(copy);
      d.owned.add((deck.slides[si] = parseOrFail(SlideSchema, { ...copy, ...op.props }, slideName(deck, si))));
      break;
    }
    case "moveSlide": {
      const si = slideIndex(deck, op.slide);
      checkIndex(op.index, deck.slides.length - 1);
      deck.slides.splice(op.index, 0, ...deck.slides.splice(si, 1));
      break;
    }
    case "setAnimations": {
      const si = slideIndex(deck, op.slide);
      const slide = own(d, si);
      const existing = new Set(slide.animations.map((a) => a.id));
      slide.animations = op.animations.map((a, i) => {
        const label = `animations[${i}]`;
        const el = slide.elements.find((e) => e.id === a.target) ?? slide.elements.find((e) => e.name === a.target);
        if (!el) {
          const chain = chainOf(slide, a.target);
          if (chain.length > 1) return fail(`${label}: '${a.target}' is inside group '${chain[0].name}'; animate the group`);
          const hit = findElement(deck, a.target);
          const elsewhere = typeof hit === "string" ? "" : ` (it is on ${slideName(deck, hit.slideIndex)})`;
          return fail(`${label}: no element '${a.target}' on ${slideName(deck, si)}${elsewhere}`);
        }
        const from = a.from ?? (DEFAULT_FROM.animation as Partial<Record<string, From>>)[a.effect];
        return parseOrFail(
          AnimationSchema,
          {
            id: a.id !== undefined && existing.delete(a.id) ? a.id : newId("a"),
            target: el.id,
            kind: a.kind,
            effect: a.effect,
            ...(from && { from }),
            trigger: a.trigger ?? "onClick",
            delay: a.delay ?? 0,
            duration: a.duration ?? defaultMs(a.kind, a.effect),
          },
          label,
        );
      });
      break;
    }
    case "setTransition": {
      const t = op.transition;
      const from = t.from ?? (DEFAULT_FROM.transition as Partial<Record<string, From>>)[t.effect];
      const duration = t.duration ?? { none: 0, morph: 700 }[t.effect as string] ?? 400;
      own(d, slideIndex(deck, op.slide)).transition = parseOrFail(
        TransitionSchema,
        { effect: t.effect, duration, ...(from && { from }) },
        "transition",
      );
      break;
    }
    case "setTheme": {
      if (op.preset === undefined && !op.theme && op.recipe === undefined && op.minutes === undefined) fail("setTheme needs a preset, a theme, a recipe or minutes");
      if (op.minutes === null) delete deck.minutes;
      else if (op.minutes !== undefined) deck.minutes = op.minutes;
      if (op.recipe && !(RECIPE_IDS as readonly string[]).includes(op.recipe))
        fail(`setTheme: unknown recipe '${op.recipe}'; use one of ${RECIPE_IDS.join(", ")} (null clears it)`);
      if (op.recipe === null) delete deck.recipe;
      else if (op.recipe !== undefined) deck.recipe = op.recipe as Deck["recipe"];
      if (op.preset === undefined && !op.theme) break;
      if (op.preset !== undefined && !(THEME_IDS as string[]).includes(op.preset))
        fail(`setTheme: unknown preset '${op.preset}'; use one of ${THEME_IDS.join(", ")}`);
      const base = op.preset ? presetTheme(op.preset as ThemeId) : deck.theme;
      // Gradients merge as colours do: a slide still naming one the new preset lacks keeps drawing it.
      const gradients = { ...deck.theme.gradients, ...base.gradients };
      deck.theme = { colors: { ...deck.theme.colors, ...base.colors, ...op.theme?.colors }, fonts: { ...base.fonts, ...op.theme?.fonts }, ...(Object.keys(gradients).length && { gradients }) };
      break;
    }
  }
}

const ShellSchema = DeckSchema.omit({ slides: true });
/** What of `now` a saved file could not hold (its schema refuses it: a box of a negative height, a number that came out as
 * none), where `was` was sound: the slides an op changed, and the deck's own settings. One that came in unsound is not held
 * against the op, so it can still be mended. */
function unsound(was: Deck, now: Deck): string | undefined {
  const before = new Set(was.slides);
  for (const [i, s] of now.slides.entries()) {
    if (before.has(s)) continue;
    const r = SlideSchema.safeParse(s);
    if (r.success) continue;
    const old = was.slides.find((x) => x.id === s.id);
    if (old && !SlideSchema.safeParse(old).success) continue;
    const { path, message } = r.error.issues[0];
    let at: unknown = s, name: string | undefined;
    for (const k of path) { at = (at as Record<PropertyKey, unknown> | undefined)?.[k]; const n = (at as { name?: unknown } | undefined)?.name; if (typeof n === "string") name = n; }
    const what = typeof at === "object" ? "" : `${String(path.filter((k) => typeof k === "string").at(-1))} ${at}: `;
    return `this would leave ${name === undefined ? "" : `'${name}' on `}${slideName(now, i)} with a value a saved deck cannot hold (${what}${message}), so it was not done; try another place or size, or less content`;
  }
  if (was.theme === now.theme && was.recipe === now.recipe && was.minutes === now.minutes) return undefined;
  const shell = ({ slides: _, ...d }: Deck) => ShellSchema.safeParse(d), r = shell(now);
  if (r.success || !shell(was).success) return undefined;
  return `this would leave the deck with a ${r.error.issues[0].path.join(".")} a saved deck cannot hold (${r.error.issues[0].message}), so it was not done`;
}

/** Every change of the document is an applyOps (an agent's apply, the editor's commit, the draft of a text being edited), so
 * a deck it accepts is one the file format takes: save, the crash draft, undo and redo hold only such decks. */
export function applyOps(deck: Deck, ops: unknown[]): ApplyResult {
  const r = runOps(deck, ops), bad = r.ok ? unsound(deck, r.deck) : undefined;
  if (bad === undefined) return r;
  // Rare: the first op that leaves it so.
  for (let i = 0; i < ops.length - 1; i++) {
    const one = runOps(deck, ops.slice(0, i + 1)), b = one.ok ? unsound(deck, one.deck) : undefined;
    if (b !== undefined) return { ok: false, index: i, message: b };
  }
  return { ok: false, index: ops.length - 1, message: bad };
}
function runOps(deck: Deck, ops: unknown[]): ApplyResult {
  if (!Array.isArray(ops)) return { ok: false, index: -1, message: "ops must be an array" };
  // Copy-on-write: unchanged slides keep their identity (history snapshots share them, thumbnails skip them).
  const draft: Draft = { deck: { ...deck, slides: [...deck.slides] }, owned: new Set(), notes: [] };
  const created: string[] = [];
  const saved: Component[] = [];
  for (const [index, raw] of ops.entries()) {
    const parsed = OpSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, index, message: opError(raw, parsed.error) };
    try {
      apply(draft, parsed.data, created, saved);
      for (const s of draft.owned) s.elements = normalize(s.elements);
    } catch (e) {
      if (e instanceof OpError) return { ok: false, index, message: e.message };
      throw e;
    }
  }
  numberSlides(draft);
  return { ok: true, deck: draft.deck, created, ...(saved.length && { saved }), ...(draft.notes.length && { notes: draft.notes }) };
}
