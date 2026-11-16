import type { Deck, Element, Slide } from "../core/model";
import { applyOps, findElement, type SlideRef } from "../core/ops";
import { getAt, walk } from "../core/tree";
import { getState } from "../editor/store";

// What the agent was last shown of each element and slide (by id), so an apply cannot silently
// overwrite a user edit made after that read. Kept by reference: copy-on-write applyOps keeps
// untouched elements identical; a cloned slide's elements fall back to a structural compare.
const elements = new Map<string, Element>();
const slides = new Map<string, Slide>();
let generation = -1;

const STALE = "changed since you last read it (the user edited it); call outline or slide_get and retry";
// Slide-level props an op can overwrite.
const META = ["background", "notes", "transition", "animations"] as const;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const byId = (deck: Deck) => new Map(deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, n.el] as const)));
const slideAt = (deck: Deck, ref: unknown) => (typeof ref === "number" ? deck.slides[ref] : deck.slides.find((s) => s.id === ref));

// A newly opened or replaced document forgets what was read of the old one.
function sync() {
  const g = getState().documentGeneration;
  if (g === generation) return;
  elements.clear();
  slides.clear();
  generation = g;
}

/** The agent was shown these slides (outline, slide_get, the outline apply returns). */
export function remember(shown: Slide[]) {
  sync();
  for (const s of shown) {
    slides.set(s.id, s);
    for (const { el } of walk(s.elements)) elements.set(el.id, el);
  }
}

/** A batch stopped midway after `ops` were applied to `prev`: what they changed counts as read
 * where it still matches (an interrupting user edit stays unread). */
export function rememberApplied(prev: Deck, ops: unknown[]) {
  sync();
  const r = applyOps(prev, ops);
  if (!r.ok) return;
  const { deck } = getState();
  const now = byId(deck), was = byId(prev);
  for (const [id, el] of byId(r.deck)) if (!same(was.get(id), el) && now.has(id) && same(el, now.get(id))) elements.set(id, now.get(id)!);
  for (const s of r.deck.slides) {
    const cur = slideAt(deck, s.id), old = slideAt(prev, s.id);
    if (cur && META.some((k) => !same(old?.[k], s[k])) && META.every((k) => same(s[k], cur[k]))) slides.set(s.id, cur);
  }
}

// The read element or slide props `op` would change or remove, resolved in `draft` (the deck after the batch's earlier ops).
function staleOne(deck: Deck, now: Map<string, Element>, draft: Deck, op: Record<string, unknown>): string | null {
  const targets =
    op.op === "group" ? (Array.isArray(op.targets) ? op.targets : [])
    : ["update", "updateCell", "delete", "reorder", "ungroup"].includes(op.op as string) ? [op.target]
    : [];
  const ids = targets.flatMap((t) => {
    const hit = typeof t === "string" ? findElement(draft, t, op.slide as SlideRef | undefined) : "";
    return typeof hit === "string" ? [] : [getAt(draft.slides[hit.slideIndex], hit.path).id];
  });
  // Deleting a slide removes every element on it.
  if (op.op === "deleteSlide") ids.push(...walk(slideAt(draft, op.slide)?.elements ?? []).map((n) => n.el.id));
  for (const id of ids) {
    const was = elements.get(id), cur = now.get(id);
    if (was && cur && !same(was, cur)) return `stale: '${was.name}' ${STALE}`;
  }
  const keys: string[] =
    op.op === "updateSlide" ? Object.keys(op.props ?? {}) : op.op === "setTransition" ? ["transition"] : op.op === "setAnimations" ? ["animations"] : [];
  if (!keys.length) return null;
  const id = slideAt(draft, op.slide)?.id;
  const was = id && slides.get(id), cur = id && slideAt(deck, id);
  const changed = was && cur && keys.some((k) => META.includes(k as never) && !same(was[k as keyof Slide], cur[k as keyof Slide]));
  return changed ? `stale: slide ${deck.slides.indexOf(cur) + 1} [${id}] ${STALE}` : null;
}

/** The first op that would change or remove an element (or slide prop) the user edited after the agent
 * last read it; never-read ones pass. Checked up front for the whole batch, against the deck now. */
export function staleError(ops: unknown[]): { index: number; message: string } | null {
  sync();
  if (!elements.size && !slides.size) return null;
  const { deck } = getState();
  const now = byId(deck);
  let draft = deck;
  for (const [index, op] of ops.entries()) {
    const message = typeof op === "object" && op ? staleOne(deck, now, draft, op as Record<string, unknown>) : null;
    if (message) return { index, message };
    const r = applyOps(draft, [op]);
    if (r.ok) draft = r.deck; // a bad op is applyOps' to report; keep checking the rest
  }
  return null;
}
