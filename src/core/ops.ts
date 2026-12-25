import { z } from "zod";
import {
  AnimationSchema,
  Paint,
  DEFAULT_FROM,
  defaultMs,
  RECIPE_IDS,
  ThemeFontsSchema,
  HexColor,
  SlideSchema,
  CellSchema,
  Color,
  type Cell,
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
  type ChartEl,
  type From,
  type GroupEl,
  type Paragraph,
  type Slide,
} from "./model";
import { anchorAt } from "./table";
import { BUILTIN_IDS, drawnData, getComponent, slotsOf, barsEnd, inBand, NAME_RULE, SQUEEZE_MAX, componentId, componentName, takenComponentIds, scaleType, snapshot, withText, rescrim, scrimOf, type Component, unitRuns } from "./components";
import { num as kbNum } from "../kb";
import { THEME_IDS, presetTheme, type ThemeId } from "./themes";
import { chainOf, findPath, getAt, normalize, siblingsOf, updated, walk, type Path } from "./tree";
import { SlideRef, OpError, fail, slideName, slideIndex, findElement, unknownKey, schemaFor, validateElement, parseOrFail, checkPaint, checkElementColors, checkIndex, locate, taken, namesOn, build, own, type Draft, numberSlides } from "./draft";
import { bodyOf, round2, atOf, liveBox, lockIn, layoutOfGroup } from "./record";
import { holdAll } from "./holdSizes";
import { pageBodyTop, SIZE_ROLE, shareBody, insertComponent } from "./insert";

export { findElement };
export type { SlideRef };
export { holdPlan, holdSteps } from "./holdSizes";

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
/** Elements a step run never dims: the slide's title and page furniture. */
const KEEP_LIT = /^(title|section-label|deck-name|page-number|mark)(-\d+)?$/;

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

/** `saved`: components the batch's saveComponent ops made, for the caller to write to the library.
 * `ran` (player only): how many ops ran before the stop; absent when none did. */
export type ApplyResult = { ok: true; deck: Deck; created: string[]; saved?: Component[]; notes?: string[] } | { ok: false; index: number; message: string; ran?: number };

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

/** An update that only gives new words (props.text, a string) to a part of a plain-* group that is still the layout (every
 * part one of its slots or drawn cells, its required slots there): the replace that lays it out again with them. A drawn
 * cell (name-N, value-N, note-N, head-N, cell-R-C, sources-N) changes its row of the data slot. */
function plainReflow(slide: Slide, path: Path, props: Record<string, unknown>) {
  if (path.length !== 2 || Object.keys(props).join() !== "text" || typeof props.text !== "string") return undefined;
  const g = slide.elements[path[0]], el = g.type === "group" ? g.children[path[1]] : undefined, id = g.type === "group" ? layoutOfGroup(g) : undefined;
  const c = id?.startsWith("plain-") ? getComponent(id) : undefined;
  if (!c || !el || g.type !== "group") return undefined;
  const slots = new Set(slotsOf(c)), cell = (n: string) => !!c.keep?.test(n) || /^fill-\d+$/.test(n);
  if (!g.children.every((e) => slots.has(slotOf(e)) || cell(slotOf(e)) || e.type === "image")) return undefined;
  const names = new Set(g.children.map(slotOf));
  if ((c.required ?? []).some((r) => r !== c.data && !names.has(r))) return undefined;
  const slot = slotOf(el), value = props.text;
  // A node's or a label's new words: the diagram read back with them (a renamed node renames its edges' ends).
  if (c.id === "plain-diagram" && c.keep?.test(slot)) {
    if (el.type !== "text") return undefined;
    const drawn = drawnData({ ...g, children: g.children.map((e) => (e === el ? { ...el, paragraphs: [{ runs: [{ text: value.replace(/\s*\n\s*/g, " ") }] }] } : e)) }, "nodes");
    return drawn.nodes ? { component: c.id, group: g.id, text: drawn } : undefined;
  }
  if (!c.data || !c.keep?.test(slot)) return slots.has(slot) && el.type === "text" ? { component: c.id, group: g.id, text: { [slot]: value } } : undefined;
  const drawn = drawnData(g, c.data), data = drawn[c.data];
  if (data === undefined) return undefined;
  const rows = data.split("\n").map((r) => r.split("\t")), one = value.replace(/\s*\n\s*/g, " ");
  const at = (r: number, k: number) => { while (rows.length <= r) rows.push([]); while (rows[r].length <= k) rows[r].push(""); rows[r][k] = one; };
  let m: RegExpExecArray | null;
  if ((m = /^(name|value|note)-(\d+)$/.exec(slot))) at(Number(m[2]) - 1, ["name", "value", "note"].indexOf(m[1]));
  else if ((m = /^head-(\d+)$/.exec(slot))) at(0, Number(m[1]) - 1);
  else if ((m = /^cell-(\d+)-(\d+)$/.exec(slot))) at(Number(m[1]), Number(m[2]) - 1);
  else if ((m = /^sources-(\d+)$/.exec(slot))) at(Number(m[1]) - 1, 0);
  else return undefined;
  return { component: c.id, group: g.id, text: { ...drawn, [c.data]: rows.map((r) => r.join("\t")).join("\n") } };
}

function apply(d: Draft, op: Op, created: string[], saved: Component[]) {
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
    case "insertComponent":
      insertComponent(d, op, created, saved);
      break;
    case "saveComponent": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      const name = componentName(op.name) ?? fail(`saveComponent: ${NAME_RULE}`);
      const id = componentId(name, [...takenComponentIds(), ...saved.map((c) => c.id)]);
      saved.push(snapshot(deck.theme, [getAt(deck.slides[si], path)], name, id));
      break;
    }
    case "update": {
      const { slideIndex: si, path } = locate(deck, op.target, op.slide);
      // New words in a slot of a plain layout lay the layout out again, as a replace with that one slot does.
      const reflow = plainReflow(deck.slides[si], path, op.props);
      if (reflow) {
        const n = created.length;
        insertComponent(d, OpSchema.parse({ op: "insertComponent", slide: si, component: reflow.component, replace: reflow.group, text: reflow.text }) as any, created, saved);
        created.length = n; // the group keeps its id: nothing is created
        break;
      }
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
        }).filter(([, v]) => v !== undefined).map(([key, v]) => [key, round2(v as number)]));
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
      // A step of a run whose first slide is gone may start a run of its own.
      const step = slideIndex(deck, op.slide), from = deck.slides.findIndex((s) => s.id === deck.slides[step].stepOf);
      if (from >= 0) fail(`stepRun: ${slideName(deck, step)} is a step of the run from ${slideName(deck, from)}; run stepRun on that first slide`);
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
        if (k === 0) {
          slide = own(d, si);
          delete slide.stepOf; // its first slide is gone (else refused above): it starts its own run
        }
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
      // `receded` belongs to the preset that set it (plain, ledger): another preset derives its own from its paper and ink.
      const { receded, ...named } = deck.theme.colors;
      deck.theme = { colors: { ...(op.preset ? named : deck.theme.colors), ...base.colors, ...op.theme?.colors }, fonts: { ...base.fonts, ...op.theme?.fonts }, ...(Object.keys(gradients).length && { gradients }) };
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
      // An input shape no check above foresaw (a null where an object goes) fails as a bad op does, not out of the batch.
      if (e instanceof TypeError) return { ok: false, index, message: `${parsed.data.op}: malformed input (${e.message}); check the op against the tool's schema` };
      throw e;
    }
  }
  numberSlides(draft);
  return { ok: true, deck: draft.deck, created, ...(saved.length && { saved }), ...(draft.notes.length && { notes: draft.notes }) };
}
