// Element tree helpers. Group children use slide coordinates, so only group boxes need keeping in sync.
import { tableSize } from "./table";
import type { Element, GroupEl } from "./model";

export type Path = number[];
type Box = { x: number; y: number; w: number; h: number };
type HasElements = { elements: Element[] };

/** Every element, depth first in z order (a group before its children), with its parent and path. */
export function walk(elements: Element[], parent: GroupEl | null = null, at: Path = []): { el: Element; parent: GroupEl | null; path: Path }[] {
  return elements.flatMap((el, i) => {
    const path = [...at, i];
    return [{ el, parent, path }, ...(el.type === "group" ? walk(el.children, el, path) : [])];
  });
}

/** Path of the element with this id, else this name; null when neither is on the slide. */
export function findPath(slide: HasElements, idOrName: string): Path | null {
  const all = walk(slide.elements);
  return (all.find((n) => n.el.id === idOrName) ?? all.find((n) => n.el.name === idOrName))?.path ?? null;
}

export function getAt(slide: HasElements, path: Path): Element {
  let el = slide.elements[path[0]];
  for (const i of path.slice(1)) el = (el as GroupEl).children[i];
  return el;
}

export const parentOf = (slide: HasElements, path: Path): GroupEl | null =>
  path.length > 1 ? (getAt(slide, path.slice(0, -1)) as GroupEl) : null;

/** The list holding the element at `path` (its parent's children, or the slide's elements). */
export const siblingsOf = (slide: HasElements, path: Path): Element[] => parentOf(slide, path)?.children ?? slide.elements;

/** The element and its ancestors, outermost first; [] when it is not on the slide. */
export function chainOf(slide: HasElements, idOrName: string): Element[] {
  const path = findPath(slide, idOrName);
  return path ? path.map((_, i) => getAt(slide, path.slice(0, i + 1))) : [];
}

export const leaves = (slide: HasElements): Element[] => walk(slide.elements).map((n) => n.el).filter((e) => e.type !== "group");

/** Group boxes recomputed from their children (nested groups first); empty groups dropped. Pure. */
export function normalize(elements: Element[]): Element[] {
  return elements.flatMap((el): Element[] => {
    if (el.type !== "group") return [el];
    const children = normalize(el.children);
    if (!children.length) return [];
    const x = Math.min(...children.map((c) => c.x)), y = Math.min(...children.map((c) => c.y));
    const w = Math.max(...children.map((c) => c.x + c.w)) - x, h = Math.max(...children.map((c) => c.y + c.h)) - y;
    return [{ ...el, children, x, y, w, h }];
  });
}

export const translate = (el: Element, dx: number, dy: number): Element => scale(el, el, { x: el.x + dx, y: el.y + dy, w: el.w, h: el.h });

/** `el` and its descendants mapped by the linear map taking box `from` onto `to`; text sizes stay. Pure.
 * ponytail: a rotated child keeps its angle while its box scales, so a non-uniform scale skews it slightly. */
export function scale(el: Element, from: Box, to: Box): Element {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  const map = (e: Element): Element => ({
    ...e,
    x: to.x + (e.x - from.x) * sx,
    y: to.y + (e.y - from.y) * sy,
    w: e.w * sx,
    h: e.h * sy,
    ...(e.type === "table" && tableSize(e, {w:e.w*sx,h:e.h*sy})),
    ...(e.type === "group" && { children: e.children.map(map) }),
  }) as Element;
  return map(el);
}

/** `el` with `props` applied the way the `update` op applies them: null deletes a key, a table's tracks follow a new
 * size (or its size new tracks), and a group's new box carries its descendants (moved, or scaled; text sizes stay).
 * `check` validates each step; the op passes its schema check, previews show the merge unchecked. */
export function updated(el: Element, props: Record<string, unknown>, check: (e: Record<string, unknown>) => Element = (e) => e as Element): Element {
  const merged: Record<string, unknown> = { ...el };
  for (const [k, v] of Object.entries(props)) {
    if (v === null) delete merged[k];
    else merged[k] = v;
  }
  if (el.type === "table") Object.assign(merged, tableSize(el, props));
  const next = check(merged);
  return next.type === "group" ? check({ ...next, children: (scale(el, el, next) as GroupEl).children }) : next;
}
