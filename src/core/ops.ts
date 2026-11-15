import { z } from "zod";
import {
  AnimationSchema,
  Color,
  DEFAULT_FROM,
  Font,
  HexColor,
  ShapeElSchema,
  SlideSchema,
  TextElSchema,
  TransitionSchema,
  newId,
  newSlide,
  type Deck,
  type Element,
  type From,
} from "./model";

const SlideRef = z.union([z.string(), z.number().int()]);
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

const OpSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("add"),
    slide: SlideRef,
    element: z.looseObject({ type: z.enum(["text", "shape"]) }),
    index: z.number().int().optional(),
  }),
  z.strictObject({ op: z.literal("update"), target: z.string(), slide: SlideRef.optional(), props: z.record(z.string(), z.unknown()) }),
  z.strictObject({ op: z.literal("delete"), target: z.string(), slide: SlideRef.optional() }),
  z.strictObject({ op: z.literal("reorder"), target: z.string(), slide: SlideRef.optional(), index: z.number().int() }),
  z.strictObject({ op: z.literal("addSlide"), index: z.number().int().optional(), background: Color.optional() }),
  z.strictObject({ op: z.literal("deleteSlide"), slide: SlideRef }),
  z.strictObject({ op: z.literal("duplicateSlide"), slide: SlideRef, index: z.number().int().optional() }),
  z.strictObject({
    op: z.literal("updateSlide"),
    slide: SlideRef,
    props: z.strictObject({ background: z.string().optional(), notes: z.string().optional() }),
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
    theme: z.strictObject({
      colors: z.record(z.string(), HexColor).optional(),
      fonts: z.strictObject({ heading: Font, body: Font }).partial().optional(),
    }),
  }),
]);
export type Op = z.infer<typeof OpSchema>;

export type ApplyResult = { ok: true; deck: Deck; created: string[] } | { ok: false; index: number; message: string };

class OpError extends Error {}
const fail = (message: string): never => {
  throw new OpError(message);
};

function resolveSlide(deck: Deck, ref: SlideRef): number | string {
  if (typeof ref === "number") return ref >= 0 && ref < deck.slides.length ? ref : `slide index ${ref} out of range`;
  const i = deck.slides.findIndex((s) => s.id === ref);
  return i >= 0 ? i : `no slide '${ref}'`;
}

const slideIndex = (deck: Deck, ref: SlideRef) => {
  const i = resolveSlide(deck, ref);
  return typeof i === "string" ? fail(i) : i;
};

export function findElement(
  deck: Deck,
  target: string,
  slide?: SlideRef,
): { slideIndex: number; elementIndex: number } | string {
  for (const [si, s] of deck.slides.entries()) {
    const ei = s.elements.findIndex((e) => e.id === target);
    if (ei >= 0) return { slideIndex: si, elementIndex: ei };
  }
  let slides = deck.slides.map((_, i) => i);
  if (slide !== undefined) {
    const si = resolveSlide(deck, slide);
    if (typeof si === "string") return si;
    slides = [si];
  }
  const hits = slides.flatMap((si) => {
    const ei = deck.slides[si].elements.findIndex((e) => e.name === target);
    return ei >= 0 ? [{ slideIndex: si, elementIndex: ei }] : [];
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

function unknownKey(label: string, key: string, known: string[]): string {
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

function validateElement(el: Record<string, unknown>, label: string): Element {
  const schema = el.type === "text" ? TextElSchema : ShapeElSchema;
  const known = Object.keys(schema.shape);
  for (const key of Object.keys(el)) if (!known.includes(key)) fail(unknownKey(label, key, known));
  const r = schema.safeParse(el);
  if (!r.success) {
    const issue = r.error.issues[0];
    fail(`${label}: ${issue.path.join(".") || "value"}: ${issue.message}`);
  }
  return r.data as Element;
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
function checkElementColors(deck: Deck, el: Partial<Element>, keys: string[]) {
  if (keys.includes("fill") && el.type === "shape") checkColor(deck, el.fill);
  if (keys.includes("stroke") && el.type === "shape") checkColor(deck, el.stroke?.color);
  if (keys.includes("shadow") && el.type === "shape") checkColor(deck, el.shadow?.color);
  if (keys.includes("paragraphs")) for (const p of el.paragraphs ?? []) for (const r of p.runs) checkColor(deck, r.color);
}

function checkIndex(index: number, max: number) {
  if (index < 0 || index > max) fail(`index ${index} out of range 0..${max}`);
}

function locate(deck: Deck, target: string, slide?: SlideRef) {
  const r = findElement(deck, target, slide);
  return typeof r === "string" ? fail(r) : r;
}

function apply(deck: Deck, op: Op, created: string[]) {
  switch (op.op) {
    case "add": {
      const elements = deck.slides[slideIndex(deck, op.slide)].elements;
      const { id: _ignored, ...given } = op.element;
      const type = given.type;
      let name = given.name;
      if (name === undefined) {
        let n = 1;
        while (elements.some((e) => e.name === `${type}-${n}`)) n++;
        name = `${type}-${n}`;
      } else if (elements.some((e) => e.name === name)) fail(`element name '${name}' already exists on this slide`);
      const defaults =
        type === "text"
          ? { paragraphs: [{ runs: [{ text: "" }] }] }
          : { geometry: "rect", fill: "accent1" };
      const el = validateElement(
        { x: 64, y: 64, w: 400, h: 100, ...defaults, ...given, id: newId("e"), name },
        `new ${type} element`,
      );
      checkElementColors(deck, el, Object.keys(el));
      const index = op.index ?? elements.length;
      checkIndex(index, elements.length);
      elements.splice(index, 0, el);
      created.push(el.id);
      break;
    }
    case "update": {
      const { slideIndex: si, elementIndex: ei } = locate(deck, op.target, op.slide);
      const elements = deck.slides[si].elements;
      const el = elements[ei];
      for (const k of ["id", "type"]) if (k in op.props) fail(`element '${op.target}': '${k}' cannot be changed`);
      const name = op.props.name;
      if (name !== undefined && elements.some((e, i) => i !== ei && e.name === name))
        fail(`element name '${String(name)}' already exists on this slide`);
      const merged: Record<string, unknown> = { ...el };
      const known = Object.keys((el.type === "text" ? TextElSchema : ShapeElSchema).shape);
      for (const [k, v] of Object.entries(op.props)) {
        // Deleting a key that can't exist would otherwise pass silently.
        if (v === null && !known.includes(k)) fail(unknownKey(`element '${op.target}'`, k, known));
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      elements[ei] = validateElement(merged, `element '${op.target}'`);
      checkElementColors(deck, elements[ei], Object.keys(op.props));
      break;
    }
    case "delete": {
      const { slideIndex: si, elementIndex: ei } = locate(deck, op.target, op.slide);
      const slide = deck.slides[si];
      const [gone] = slide.elements.splice(ei, 1);
      slide.animations = slide.animations.filter((a) => a.target !== gone.id);
      break;
    }
    case "reorder": {
      const { slideIndex: si, elementIndex: ei } = locate(deck, op.target, op.slide);
      const elements = deck.slides[si].elements;
      checkIndex(op.index, elements.length - 1);
      elements.splice(op.index, 0, ...elements.splice(ei, 1));
      break;
    }
    case "addSlide": {
      const s = newSlide();
      checkColor(deck, op.background);
      if (op.background !== undefined) s.background = op.background;
      const index = op.index ?? deck.slides.length;
      checkIndex(index, deck.slides.length);
      deck.slides.splice(index, 0, s);
      created.push(s.id);
      break;
    }
    case "duplicateSlide": {
      const si = slideIndex(deck, op.slide);
      const copy = structuredClone(deck.slides[si]);
      const ids = new Map(copy.elements.map((e) => [e.id, (e.id = newId("e"))]));
      for (const a of copy.animations) {
        a.id = newId("a");
        a.target = ids.get(a.target)!;
      }
      copy.id = newId("s");
      const index = op.index ?? si + 1;
      checkIndex(index, deck.slides.length);
      deck.slides.splice(index, 0, copy);
      created.push(copy.id);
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
      checkColor(deck, op.props.background);
      deck.slides[si] = parseOrFail(SlideSchema, { ...deck.slides[si], ...op.props }, `slide ${si}`);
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
      const slide = deck.slides[si];
      const existing = new Set(slide.animations.map((a) => a.id));
      slide.animations = op.animations.map((a, i) => {
        const label = `animations[${i}]`;
        const el = slide.elements.find((e) => e.id === a.target) ?? slide.elements.find((e) => e.name === a.target);
        if (!el) {
          const hit = findElement(deck, a.target);
          const elsewhere = typeof hit === "string" ? "" : ` (it is on slide ${hit.slideIndex})`;
          return fail(`${label}: no element '${a.target}' on slide ${si} [${slide.id}]${elsewhere}`);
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
            duration: a.duration ?? (a.effect === "appear" ? 0 : 500),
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
      deck.slides[slideIndex(deck, op.slide)].transition = parseOrFail(
        TransitionSchema,
        { effect: t.effect, duration, ...(from && { from }) },
        "transition",
      );
      break;
    }
    case "setTheme": {
      Object.assign(deck.theme.colors, op.theme.colors);
      Object.assign(deck.theme.fonts, op.theme.fonts);
      break;
    }
  }
}

export function applyOps(deck: Deck, ops: unknown[]): ApplyResult {
  if (!Array.isArray(ops)) return { ok: false, index: -1, message: "ops must be an array" };
  const next = structuredClone(deck);
  const created: string[] = [];
  for (const [index, raw] of ops.entries()) {
    const parsed = OpSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, index, message: opError(raw, parsed.error) };
    try {
      apply(next, parsed.data, created);
    } catch (e) {
      if (e instanceof OpError) return { ok: false, index, message: e.message };
      throw e;
    }
  }
  return { ok: true, deck: next, created };
}
