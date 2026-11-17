import type { Deck, Element, Slide } from "../core/model";
import { applyOps, findElement, type SlideRef } from "../core/ops";
import { chainOf, getAt } from "../core/tree";

/** A resolved element with its ancestors, outermost first (the element itself last). */
export type Hit = { el: Element; chain: Element[] };

/** What an op names, resolved in a deck: its target(s), the group an add goes into, and its slide.
 * Unresolvable names are left out; applyOps reports them. */
export type Touch = { op: unknown; targets: Hit[]; parent: Hit | null; slide?: Slide };

/** An op of a prepared batch: what it touches in the deck the ops before it leave, that deck after it,
 * and its applyOps error (an invalid op leaves `after` as the deck before it). */
export type Step = Touch & { after: Deck; error?: string };

export function touches(deck: Deck, op: unknown): Touch {
  const { target, targets, parent, slide } = (op ?? {}) as { target?: unknown; targets?: unknown; parent?: unknown; slide?: unknown };
  const at = (t: unknown): Hit | null => {
    const hit = typeof t === "string" ? findElement(deck, t, slide as SlideRef | undefined) : "";
    if (typeof hit === "string") return null;
    const s = deck.slides[hit.slideIndex];
    const el = getAt(s, hit.path);
    return { el, chain: chainOf(s, el.id) };
  };
  return {
    op,
    targets: (Array.isArray(targets) ? targets : [target]).map(at).filter((h): h is Hit => !!h),
    parent: at(parent),
    slide: typeof slide === "number" ? deck.slides[slide] : deck.slides.find((s) => s.id === slide),
  };
}

/** Walk a batch once, each op resolved against the deck the ops before it leave (an invalid op changes nothing,
 * so later ops are still resolved). The user-protection checks and the atomic validation all read this. */
export function prepareBatch(deck: Deck, ops: unknown[]): Step[] {
  return ops.map((op) => {
    // Names and slide indexes resolve against the deck the earlier ops leave, for the busy check as for lock and stale.
    const touch = touches(deck, op);
    const r = applyOps(deck, [op]);
    if (!r.ok) return { ...touch, after: deck, error: r.message };
    deck = r.deck;
    return { ...touch, after: deck };
  });
}
