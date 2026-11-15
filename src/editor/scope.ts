// Which element a canvas press works on, given the group the user has entered (store `scope`).
import { chainOf, findPath, getAt } from "../core/tree";
import type { Element } from "../core/model";
import type { Pt } from "./geometry";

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
