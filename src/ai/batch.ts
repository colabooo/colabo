import type { Deck, Element } from "../core/model";
import { applyOps, findElement, type SlideRef } from "../core/ops";
import { chainOf, getAt, walk } from "../core/tree";

/** What the checks need of an element. Plain data: a prepared batch must not keep the per-op slide copies alive. */
export type Mark = { id: string; name: string; locked: boolean };

/** A resolved element: it with its ancestors (outermost first, the element last), and it with its descendants (it first). */
export type Hit = { chain: Mark[]; below: Mark[] };

/** What an op names, resolved in a deck: its targets (the `targets` array if it has one, else `target`), its
 * `target` alone, the group an add goes into, its slide's id, and for deleteSlide every element on that slide.
 * Unresolvable names are left out; applyOps reports them.
 * The fields are read whatever the op kind, so each check picks the ones it trusts on a malformed op. */
export type Touch = { op: unknown; targets: Hit[]; target: Hit | null; parent: Hit | null; slide?: string; removed: Mark[] };

/** An op of a prepared batch: what it touches in the deck the ops before it leave, and its applyOps error. */
export type Step = Touch & { error?: string; notes?: string[]; skip?: true };
// skip: an insert whose text does not fit, or an op that needs what one would have made (fit.ts prepareFitOps).

const mark = (el: Element): Mark => ({ id: el.id, name: el.name, locked: !!el.locked });

export function touches(deck: Deck, op: unknown): Touch {
  const { op: kind, target: named0, replace, targets, parent, slide } = (op ?? {}) as { op?: unknown; target?: unknown; replace?: unknown; targets?: unknown; parent?: unknown; slide?: unknown };
  // insertComponent replace names the group it removes: checked as its target (locks, the user's selection, staleness).
  const target = named0 ?? (kind === "insertComponent" ? replace : undefined);
  const at = (t: unknown): Hit | null => {
    const hit = typeof t === "string" ? findElement(deck, t, slide as SlideRef | undefined) : "";
    if (typeof hit === "string") return null;
    const s = deck.slides[hit.slideIndex];
    const el = getAt(s, hit.path);
    return { chain: chainOf(s, el.id).map(mark), below: walk([el]).map((n) => mark(n.el)) };
  };
  const named = at(target);
  const s = typeof slide === "number" ? deck.slides[slide] : deck.slides.find((x) => x.id === slide);
  return {
    op,
    targets: Array.isArray(targets) ? targets.map(at).filter((h): h is Hit => !!h) : named ? [named] : [],
    target: named,
    parent: at(parent),
    slide: s?.id,
    removed: kind === "deleteSlide" && s ? walk(s.elements).map((n) => mark(n.el)) : [],
  };
}

/** Walk a batch once, each op resolved against the deck the ops before it leave (an invalid op changes nothing,
 * so later ops are still resolved). The user-protection checks and the atomic validation all read the steps;
 * `deck` is the draft after the whole batch. */
export function prepareBatch(deck: Deck, ops: unknown[]): { steps: Step[]; deck: Deck } {
  const steps = ops.map((op): Step => {
    // Names and slide indexes resolve against the deck the earlier ops leave, for the busy check as for lock and stale.
    const touch = touches(deck, op);
    const r = applyOps(deck, [op]);
    if (!r.ok) return { ...touch, error: r.message };
    deck = r.deck;
    return r.notes ? { ...touch, notes: r.notes } : touch;
  });
  return { steps, deck };
}

/** An insert's error that says its text does not fit (the remedy is shorter words), not a malformed op: a batch names
 * every such insert in one answer (an agent sending a whole deck fixed them one resend at a time). */
export const noFit = (op: unknown, error: string) => (op as { op?: unknown } | null)?.op === "insertComponent" && /shorten|write it shorter|split the (slide|table)/.test(error);

/** How an error line names an op: its index in the batch and, when it has one, its slide, counted from 1 as results
 * count them ("op[17] slide 9"; a third blind build fixed the wrong one of two slides of a layout). */
export function opAt(index: number, op: unknown, deck?: Deck): string {
  const s = (op as { slide?: unknown } | null)?.slide;
  const n = typeof s === "number" && Number.isInteger(s) && s >= 0 ? s : typeof s === "string" && deck ? deck.slides.findIndex((x) => x.id === s) : -1;
  return `op[${index}]${n >= 0 ? ` slide ${n + 1}` : ""}`;
}
