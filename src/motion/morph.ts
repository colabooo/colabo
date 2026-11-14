import type { Element, Slide } from "../core/model";

export function morphPairs(prev: Slide, next: Slide): { pairs: [Element, Element][]; leaving: Element[]; entering: Element[] } {
  const byName = new Map(prev.elements.map((e) => [e.name, e]));
  const pairs: [Element, Element][] = [];
  const entering: Element[] = [];
  for (const n of next.elements) {
    const p = byName.get(n.name);
    if (p) pairs.push([p, n]);
    else entering.push(n);
  }
  const matched = new Set(pairs.map(([p]) => p));
  return { pairs, leaving: prev.elements.filter((e) => !matched.has(e)), entering };
}

type FlipBox = { x: number; y: number; w: number; h: number; rotation?: number; opacity?: number };

/**
 * FLIP keyframes for the `to` element (laid out at its final box) so it starts looking like `from`.
 * Assumes `transform-origin: 0 0`; rotation is the delta on top of the element's own rotation.
 */
export function flip(from: FlipBox, to: FlipBox): Keyframe[] {
  const sx = to.w === 0 ? 1 : from.w / to.w;
  const sy = to.h === 0 ? 1 : from.h / to.h;
  const rot = (from.rotation ?? 0) - (to.rotation ?? 0);
  return [
    { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${sx}, ${sy}) rotate(${rot}deg)`, opacity: from.opacity ?? 1 },
    { transform: "translate(0px, 0px) scale(1, 1) rotate(0deg)", opacity: to.opacity ?? 1 },
  ];
}
