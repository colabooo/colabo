// Layer tree rows: front first (reverse z order), expanded groups' children indented under them.
import type { Element } from "../core/model";

/** `parent` is the group id (null at slide level); `index` is the element's index among its siblings. */
export type Row = { el: Element; depth: number; parent: string | null; index: number };

export function layerRows(elements: Element[], expanded: Set<string>, parent: string | null = null, depth = 0): Row[] {
  return elements
    .map((el, index) => ({ el, depth, parent, index }))
    .reverse()
    .flatMap((r) => [r, ...(r.el.type === "group" && expanded.has(r.el.id) ? layerRows(r.el.children, expanded, r.el.id, depth + 1) : [])]);
}

/** The `reorder` index for dropping `from` on `to`: the dropped-on row's place. Null for another parent or no move.
 * ponytail: moving into or out of a group needs a group/ungroup combination or a move-to-parent op. */
export const dropIndex = (from: Row, to: Row): number | null =>
  from.parent === to.parent && from.index !== to.index ? to.index : null;

/** Ids of the visible rows from `anchor` to `id` among `id`'s siblings; just `id` when the anchor is elsewhere. */
export function rangeIds(rows: Row[], anchor: string | null, id: string): string[] {
  const a = rows.findIndex((r) => r.el.id === anchor), b = rows.findIndex((r) => r.el.id === id);
  if (a < 0 || rows[a].parent !== rows[b].parent) return [id];
  const parent = rows[b].parent;
  return rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter((r) => r.parent === parent).map((r) => r.el.id);
}
