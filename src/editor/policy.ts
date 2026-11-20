// What the user's editor commands may work on: the entered group (store `scope`), locks, and multi-element
// updates. Core operations stay unrestricted; the AI is not bound by these.
import { chainOf, findPath, getAt, walk } from "../core/tree";
import type { Element, GroupEl, Slide } from "../core/model";
import type { Pt } from "./geometry";
import { commit, getState, select, setScope } from "./store";

type HasElements = { elements: Element[] };

/** A press on leaf `leaf`: the element directly under the entered group, leaving it when the press is
 * outside it; with `deep` (Cmd/Ctrl) the leaf itself, entering its parent. */
export function pickAt(slide: HasElements, scope: string | null, leaf: string, deep: boolean): { id: string; scope: string | null } {
  const chain = chainOf(slide, leaf).map((el) => el.id);
  if (deep) return { id: leaf, scope: chain.at(-2) ?? null };
  const at = scope ? chain.indexOf(scope) : -1;
  return at < 0 ? { id: chain[0], scope: null } : { id: chain[at + 1], scope: chain[at] };
}

/** A press on empty space at `p`: the entered group, or the nearest group around it, whose box holds `p`;
 * null (slide level) when none does. */
export function scopeAt(slide: HasElements, scope: string | null, p: Pt): string | null {
  const path = scope ? findPath(slide, scope) : null;
  for (let n = path?.length ?? 0; n > 0; n--) {
    const g = getAt(slide, path!.slice(0, n));
    if (p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h) return g.id;
  }
  return null;
}

/** The elements the user works among: the entered group's children, or the slide's top level. */
export const scopeList = (slide: Slide, scope: string | null) =>
  (scope && (walk(slide.elements).find((n) => n.el.id === scope)?.el as GroupEl | undefined)?.children) || slide.elements;

/** Locked elements, and everything inside a locked group, can be selected but not moved or transformed. */
export const lockedIn = (slide: HasElements, id: string) => chainOf(slide, id).some((e) => e.locked);

/** Ops toggling the lock of `els`: any unlocked → lock them all, else unlock all (the key is removed). */
export function lockOps(els: Element[]) {
  const lock = els.some((e) => !e.locked);
  return els.filter((e) => !e.locked === lock).map((e) => ({ op: "update", target: e.id, props: { locked: lock || null } }));
}

export type Props = Record<string, unknown>;

/** The given elements as they are in the store now (the AI may have changed them since render). */
export function live(els: readonly Element[]): Element[] {
  const all = new Map(getState().deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, n.el] as const)));
  return els.flatMap((e) => all.get(e.id) ?? []);
}

const transforms = (p: Props) => ["x", "y", "w", "h", "rotation", "columns", "rows"].some((k) => k in p);
/** The user may set `p` on `el`: anything but a transformation of a locked element. */
export const mayUpdate = (el: Element, p: Props) => {
  if (!transforms(p)) return true;
  const slide = getState().deck.slides.find((s) => walk(s.elements).some((n) => n.el.id === el.id));
  return !slide || !lockedIn(slide, el.id);
};

/** Thrown by a `props` function for an entry it cannot apply. */
export class BadEntry extends Error {}

/** One commit updating every element with `props(el)`; false if any element refuses or the commit fails.
 * Elements `mayUpdate` refuses are left out. */
export function updateEach(els: readonly Element[], props: (el: Element) => Props | null, opts?: { history?: boolean }) {
  try {
    const ops = live(els).flatMap((el) => {
      const p = props(el);
      if (!p) throw new BadEntry();
      // The Inspector writes whole paragraphs (a key it removed stays removed).
      return mayUpdate(el, p) ? [{ op: "update", target: el.id, props: p, ...("paragraphs" in p && { exact: true as const }) }] : [];
    });
    if (!ops.length) return false;
    const r = commit(ops, opts);
    if (!r.ok) console.error(r.message);
    return r.ok;
  } catch (e) {
    if (e instanceof BadEntry) return false;
    throw e;
  }
}

/** A group's text slots, the leaves a person fills in (texts and shapes holding text), in reading order: rows top to
 * bottom (tops within 24 px share a row, so a hero title and a tile's title beside it read left first), each row left
 * to right. Locked ones are left out. */
export function textSlots(slide: Slide, g: GroupEl): Element[] {
  const slots = walk(g.children).map((n) => n.el)
    .filter((el) => (el.type === "text" || (el.type === "shape" && el.geometry !== "line" && !!el.paragraphs?.some((p) => p.runs.some((r) => r.text)))) && !lockedIn(slide, el.id))
    .sort((a, b) => a.y - b.y);
  const rows: Element[][] = [];
  for (const el of slots) {
    const row = rows.at(-1);
    if (row && el.y - row[0].y <= 24) row.push(el);
    else rows.push([el]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}

/** Selects text slot `el` inside its group (entering the group it sits in), as a press on it with the group entered would. */
export function selectSlot(slide: Slide, el: Element) {
  setScope(chainOf(slide, el.id).at(-2)?.id ?? null);
  select([el.id]);
}

/** The slot after (or before) element `id` among the text slots of the outermost group around it, wrapping; the first
 * (last) slot when `id` is that group itself (a component just inserted, or picked as a whole); null when `id` is not a
 * group with slots or inside one. Tab and Shift+Tab move through a component's slots this way. */
export function nextSlot(slide: Slide, id: string, back: boolean): Element | null {
  const top = chainOf(slide, id)[0];
  if (top?.type !== "group") return null;
  const slots = textSlots(slide, top);
  if (!slots.length) return null;
  const i = slots.findIndex((s) => s.id === id);
  return slots[i < 0 ? (back ? slots.length - 1 : 0) : (i + (back ? -1 : 1) + slots.length) % slots.length];
}
