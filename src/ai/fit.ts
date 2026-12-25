import { slotOf, type Deck, type Element, type Slide, type Theme } from "../core/model";
import { LINE_HEIGHT, RUN_SIZE } from "../core/textLayout";
import { applyOps, holdSteps } from "../core/ops";
import { family, getComponent, isUserComponentId, SQUEEZE_MAX, type Squeeze } from "../core/components";
import { paragraphsToText } from "../core/text";
import { walk } from "../core/tree";
import { measureFit } from "../lint/measure";
import { offCanvas } from "../lint/rules";
import { noFit, opAt, prepareBatch, type Step } from "./batch";

/** Real layout of some elements of a slide: which overflow and how many lines each lays out in; null when unmeasurable. */
export type Measure = (slide: Slide, theme: Theme, ids: string[]) => Promise<{ overflow: Set<string>; lines: Map<string, number>; orphans?: Set<string> } | null>;

// Families set side by side in a row: their items should wrap alike.
const ROW = /^(step-#|step-#-body|event-#|caption-#|label-#|name-#|role-#)$/;
const MAX_TRIES = 16, EVEN_TRIES = 2;

const fittable = (op: any) => op?.op === "insertComponent" && typeof op.component === "string" && !isUserComponentId(op.component) && !!getComponent(op.component)
  && !!op.text && typeof op.text === "object" && Object.values(op.text).some((v) => (typeof v === "string" ? v.trim() : Array.isArray(v) && v.length));

type Trial = { op: any; over: string[]; overSlots: string[]; uneven: string[]; short: Map<string, number>; loose: string[] };
/** Lines `el`'s box was laid out for (its height over a line of its largest type). */
const boxLines = (el: Element) => {
  const ps = el.type === "text" || el.type === "shape" ? el.paragraphs ?? [] : [];
  const line = Math.max(...ps.map((p) => Math.max(...p.runs.map((r) => r.size ?? RUN_SIZE)) * (p.lineHeight ?? LINE_HEIGHT)));
  return ps.length && line > 0 ? Math.floor((el.h - 4 + 2) / line) : 0;
};

async function trial(deck: Deck, op: any, sq: Squeeze, measure: Measure): Promise<Trial | null> {
  const fit = Object.fromEntries(Object.entries(sq).filter(([, n]) => n !== 0));
  const o = { ...op, ...(Object.keys(fit).length ? { fit } : {}) };
  if (!Object.keys(fit).length) delete o.fit;
  const r = applyOps(deck, [o]);
  if (!r.ok) return null;
  const id = r.created[0], slide = r.deck.slides.find((s) => walk(s.elements).some((n) => n.el.id === id));
  const group = slide && walk(slide.elements).find((n) => n.el.id === id)?.el;
  if (!slide || !group) return null;
  const parts = walk([group]).map((n) => n.el).filter((el) => el.id !== id && el.type !== "group"
    && paragraphsToText(el.type === "table" ? el.cells.flat().flatMap((c) => c.paragraphs) : el.paragraphs ?? []).trim());
  const m = await measure(slide, r.deck.theme, parts.map((el) => el.id));
  if (!m) return null;
  // A table's rows grow to their text when the op is committed: no words of it are too long (round r7 B6).
  for (const el of parts) if (el.type === "table") m.overflow.delete(el.id);
  const overSlots = parts.filter((el) => m.overflow.has(el.id)).map((el) => el.name);
  // A slot that overflows on one line is the box's fault, not the text's: the height one line of its type needs.
  const short = new Map(parts.flatMap((el) => { const need = m.overflow.has(el.id) && m.lines.get(el.id) === 1 ? lineTaller(el) : undefined; return need ? [[el.name, need] as const] : []; }));
  const rows = new Map<string, Set<number>>();
  for (const el of parts) {
    const f = family(slotOf(el)), n = m.lines.get(el.id);
    if (ROW.test(f) && f !== slotOf(el) && n !== undefined) rows.set(f, (rows.get(f) ?? new Set()).add(n));
  }
  // A row that wraps unevenly, or display text ending in one Korean word alone, is worth a step if it mends it.
  const orphaned = parts.filter((el) => m.orphans?.has(el.id)).map((el) => family(slotOf(el)));
  // A box laid out for more lines than its text takes in real layout (r3 C13: the estimate's 6% margin and a too-wide
  // Hangul advance gave a one-line section title a two-line box): its family is worth a looser estimate.
  const loose = [...new Set(parts.filter((el) => { const n = m.lines.get(el.id), b = boxLines(el); return el.type === "text" && n !== undefined && b > n && b <= 4 && !m.overflow.has(el.id); }).map((el) => family(slotOf(el))))];
  return { op: o, over: [...new Set(parts.filter((el) => m.overflow.has(el.id)).map((el) => family(slotOf(el))))], overSlots, short, loose, uneven: [...new Set([...[...rows].filter(([, ns]) => ns.size > 1).map(([f]) => f), ...orphaned])] };
}

/** The height one line of `el`'s type needs when its box is shorter than that (by more than the measure's 1px slack):
 * a single line overflowing such a box is the box's fault, and no shorter text mends it. */
export function lineTaller(el: Element): number | undefined {
  if ((el.type !== "text" && el.type !== "shape") || el.paragraphs?.length !== 1) return undefined;
  const p = el.paragraphs[0], need = Math.ceil(Math.max(...p.runs.map((r) => r.size ?? RUN_SIZE)) * (p.lineHeight ?? LINE_HEIGHT));
  return need > el.h + 1 ? need : undefined;
}

/** `op` (an insertComponent of a built-in with text) with the `fit` that makes its text fit in real layout: each family
 * that overflows steps down once more (each row family that wraps unevenly, and display text whose last line is one
 * Korean word, too: at most twice, kept only if that mends it without overflow) and the insert is measured again, until it fits or nothing can step further. Deterministic
 * for the same text, theme and fonts. Notes name the slots that still overflow at the smallest size. */
export async function fitInsert(deck: Deck, op: any, measure: Measure = measureFit): Promise<{ op: any; notes: string[] }> {
  let sq: Squeeze = { ...(op.fit ?? {}) };
  let cur: Trial | null;
  try { cur = await trial(deck, op, sq, measure); } catch { cur = null; }
  if (!cur) return { op, notes: ["text not measured (fonts not ready); sizes are the estimate — render to check"] };
  let fallback: Trial | null = null, even = 0;
  for (let n = 0; n < MAX_TRIES; n++) {
    let bump = cur.over;
    if (!bump.length) {
      if (!cur.uneven.length || even >= EVEN_TRIES) break;
      fallback ??= cur;
      even++;
      bump = cur.uneven;
    }
    const can = bump.filter((f) => (sq[f] ?? 0) < SQUEEZE_MAX);
    if (!can.length) break;
    sq = { ...sq };
    for (const f of can) sq[f] = (sq[f] ?? 0) + 1;
    let next: Trial | null;
    try { next = await trial(deck, op, sq, measure); } catch { next = null; }
    if (!next) break;
    cur = next;
  }
  if (fallback && (cur.over.length || cur.uneven.length)) cur = fallback;
  // Fitting, but a box laid out for more lines than its text takes: the family once with an estimate 15% narrower (fit
  // −1), kept only if then nothing overflows or wraps unevenly and fewer boxes are loose.
  const loosen = cur.over.length ? [] : cur.loose.filter((f) => (sq[f] ?? 0) === 0);
  if (loosen.length) {
    const sq2 = { ...sq, ...Object.fromEntries(loosen.map((f) => [f, -1])) };
    let next: Trial | null;
    try { next = await trial(deck, op, sq2, measure); } catch { next = null; }
    if (next && !next.over.length && next.uneven.length <= cur.uneven.length && next.loose.length < cur.loose.length) { cur = next; sq = sq2; }
  }
  const done = cur;
  return { op: cur.op, notes: cur.overSlots.map((s) => done.short.has(s)
    ? `slot "${s}" overflows its box on one line: the box is shorter than one line of its type (${done.short.get(s)}px), so shortening the text will not help; give the layout fewer or shorter items so it has room`
    : `slot "${s}" still overflows its box at the smallest size; shorten its text`) };
}

/** The names an insert makes: its group's, and its slots' by family ("item-#"). */
function madeBy(op: any): Set<string> {
  const c = typeof op?.component === "string" ? getComponent(op.component) : undefined;
  const slots = [...(c ? walk(c.elements).map((n) => n.el.name) : []), ...(c?.slots ?? []), ...Object.keys(op?.text ?? {}), ...Object.keys(op?.images ?? {})];
  return new Set([op?.name ?? op?.component, ...slots.map(family)].filter((n): n is string => typeof n === "string"));
}

/** A prepared batch with each built-in insert's text fitted by measuring it (fitInsert), on a private op copy, each op
 * re-prepared against the deck the ops before it leave. Notes are "op[i] …" lines for the apply result.
 * An insert whose text does not fit is skipped (its step is marked `skip`, its line in `unfit`): one a layout refuses, one
 * with a slot that still overflows its box once fitted, or one that leaves a part off the slide. So is an op that
 * fails only for want of a name a skipped insert would have made (its index in `after`); `empty` has the slides of the
 * skipped inserts. Any other error throws, naming the unfit inserts too: the batch is refused whole. */
export async function prepareFitOps(deck: Deck, batch: Step[], measure: Measure = measureFit): Promise<{ steps: Step[]; notes: string[]; unfit: string[]; after: number[]; empty: number[] }> {
  const holds = (op: any): op is { components?: string[] } => op?.op === "holdSizes";
  if (!batch.some((s) => fittable(s.op) || holds(s.op) || s.error !== undefined)) return { steps: batch, notes: [], unfit: [], after: [], empty: [] };
  const steps: Step[] = [], notes: string[] = [], unfit: string[] = [], after: number[] = [], made = new Set<string>(), emptied: (string | undefined)[] = [];
  let draft = deck, bad: string | undefined;
  for (const [index, step] of batch.entries()) {
    let op = step.op;
    // holdSizes is the re-runs it stands for, each fitted as one the agent sends; its own line goes with the first.
    if (holds(op)) {
      const passes = holdSteps(draft, op.components), before = steps.length;
      let pass = passes.next(), r: Awaited<ReturnType<typeof prepareFitOps>> | undefined, after = draft;
      while (!pass.done) {
        r = await prepareFitOps(draft, prepareBatch(draft, pass.value).steps, measure);
        // A re-run whose text no longer fits is not the agent's op to resend: the hold is refused.
        if (r.unfit.length) throw new Error(`${opAt(index, op, deck)}: ${r.unfit.join("; ")}`);
        after = prepareBatch(draft, r.steps.map((s) => s.op)).deck;
        pass = passes.next(after);
      }
      if (r) {
        steps.push(...r.steps);
        if (steps[before]) steps[before] = { ...steps[before], notes: [pass.value.note, ...(steps[before].notes ?? [])] };
        notes.push(...r.notes);
        draft = after;
        continue;
      }
    }
    let fitted: string[] = [], refused: string[] = [];
    if (fittable(op)) {
      const r = await fitInsert(draft, op, measure);
      op = r.op;
      fitted = r.notes.map((t) => `op[${index}] insertComponent "${(op as any).component}": ${t}`);
      // A slot that still overflows (not "not measured"), or a part left off the slide: the insert is not drawn.
      refused = r.notes.filter((t) => t.startsWith("slot "));
      const a = applyOps(draft, [op]), group = a.ok ? walk(a.deck.slides.flatMap((x) => x.elements)).find((n) => n.el.id === a.created[0])?.el : undefined;
      for (const { el } of group ? walk([group]) : []) {
        // Any part lint off-canvas would flag (a bento's last panel at y 722), not only text.
        if (el.type !== "group" && offCanvas(el)) refused.push(`slot "${el.name}" lies outside the slide (0..1280 × 0..720); give the layout fewer or shorter items so it has room`);
      }
    }
    const p = prepareBatch(draft, [op]), error = p.steps[0].error;
    if (error === undefined && refused.length) {
      unfit.push(`${opAt(index, op, deck)}: insertComponent "${(op as any).component}": ${refused.join("; ")}`);
      emptied.push(p.steps[0].slide);
      for (const n of madeBy(op)) made.add(n);
      steps.push({ ...p.steps[0], skip: true });
      continue;
    }
    if (error !== undefined) {
      const missing = /no element '([^']+)'/.exec(error)?.[1];
      if (noFit(op, error)) {
        unfit.push(`${opAt(index, op, deck)}: ${error}`);
        emptied.push(p.steps[0].slide);
        for (const n of madeBy(op)) made.add(n);
        steps.push({ ...p.steps[0], skip: true });
      } else if (missing !== undefined && (made.has(missing) || made.has(family(missing)))) {
        after.push(index);
        steps.push({ ...p.steps[0], skip: true });
      } else {
        // After the first other error, the rest is only read for the inserts that do not fit.
        bad ??= `${opAt(index, op, deck)}: ${error}`;
        steps.push(p.steps[0]);
      }
      continue;
    }
    steps.push(p.steps[0]);
    notes.push(...fitted);
    draft = p.deck;
  }
  if (bad !== undefined) throw new Error(unfit.length ? `${bad}\nNor does the text of these inserts fit:\n${unfit.join("\n")}` : bad);
  // By index in the deck the batch leaves: a slide the batch adds gets another id when it is played.
  return { steps, notes, unfit, after, empty: emptied.map((id) => draft.slides.findIndex((x) => x.id === id)).filter((i) => i >= 0) };
}
