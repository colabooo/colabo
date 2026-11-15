import type { Element, Slide } from "../core/model";

/** Pairs top-level elements only (a group morphs as one), like animation targets. */
export function morphPairs(prev: Slide, next: Slide): { pairs: [Element, Element][]; leaving: Element[]; entering: Element[] } {
  const byName = new Map(prev.elements.map((e) => [e.name, e]));
  const pairs: [Element, Element][] = [];
  const entering: Element[] = [];
  for (const n of next.elements) {
    const p = byName.get(n.name);
    if (p) {
      pairs.push([p, n]);
      byName.delete(n.name);
    }
    else entering.push(n);
  }
  const matched = new Set(pairs.map(([p]) => p));
  return { pairs, leaving: prev.elements.filter((e) => !matched.has(e)), entering };
}

type FlipBox = { x: number; y: number; w: number; h: number; rotation?: number; opacity?: number };
const r6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0;

/**
 * FLIP frames for the `to` element (laid out at its final box, rotated about its centre, default
 * transform-origin) so it starts exactly over `from`: translate(R(-to.rot)·Δcentre) rotate(Δrot) scale(sx, sy).
 * Opacity is returned separately for the caller to animate on another node.
 */
export function flip(from: FlipBox, to: FlipBox): { transform: Keyframe[]; opacity: [number, number] } {
  const sx = to.w === 0 ? 1 : from.w / to.w;
  const sy = to.h === 0 ? 1 : from.h / to.h;
  const t = ((to.rotation ?? 0) * Math.PI) / 180;
  const dx = from.x + from.w / 2 - (to.x + to.w / 2);
  const dy = from.y + from.h / 2 - (to.y + to.h / 2);
  const tx = dx * Math.cos(t) + dy * Math.sin(t);
  const ty = -dx * Math.sin(t) + dy * Math.cos(t);
  const rot = (from.rotation ?? 0) - (to.rotation ?? 0);
  return {
    transform: [
      { transform: `translate(${r6(tx)}px, ${r6(ty)}px) rotate(${r6(rot)}deg) scale(${r6(sx)}, ${r6(sy)})` },
      { transform: "translate(0px, 0px) rotate(0deg) scale(1, 1)" },
    ],
    opacity: [from.opacity ?? 1, to.opacity ?? 1],
  };
}
