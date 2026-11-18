import { textVAlign, type Element, type Slide, type TextEl } from "../core/model";
import { RUN_SIZE, paragraphSize } from "../core/textLayout";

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

// Largest font size in the text: the glyph scale between two texts.
const glyphSize = (el: TextEl) => Math.max(0, ...el.paragraphs.map((p) => paragraphSize(p, RUN_SIZE)));
// Offset of the text's alignment anchor (top-left, bottom-centre, …) from the centre of a w×h box.
function anchor(el: TextEl, w: number, h: number): [number, number] {
  const align = el.paragraphs[0]?.align ?? "left", v = textVAlign(el);
  return [align === "left" ? -w / 2 : align === "right" ? w / 2 : 0, v === "top" ? -h / 2 : v === "bottom" ? h / 2 : 0];
}
// The same words and styles, every run size scaled by k, in a box whose width scaled by k: the same wrapping.
function sameLayout(a: TextEl, b: TextEl, k: number) {
  const norm = (el: TextEl, f: number) => JSON.stringify(el.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: r6((r.size ?? RUN_SIZE) * f) })) })));
  return Math.abs(b.w - a.w * k) <= 0.005 * b.w && norm(a, k) === norm(b, 1);
}

/**
 * Morph keyframes for a pair of texts, PowerPoint style: the box moves, resizes and turns, while the glyphs only
 * scale uniformly (by the font size ratio), each copy holding its alignment anchor on the same anchor of the
 * moving box. `to` is laid out at its own box (as for flip), `from` at its. Text that wraps differently or says
 * something else cross-fades: `from` fades out over the first half of the (eased) move and `to` fades in over the
 * second, so two half-transparent copies never overlap; otherwise only `to` plays and `from` stays hidden.
 */
export function textMorph(from: TextEl, to: TextEl): { from: Keyframe[]; to: Keyframe[]; crossfade: boolean } {
  const g = (el: TextEl) => glyphSize(el) || 1;
  // Transform of `own`'s inner node that shows it at box `at` (sized like `at`'s text), in `own`'s rotated frame.
  const at = (own: TextEl, box: TextEl) => {
    const t = ((own.rotation ?? 0) * Math.PI) / 180;
    const dx = box.x + box.w / 2 - (own.x + own.w / 2), dy = box.y + box.h / 2 - (own.y + own.h / 2);
    const [ax, ay] = anchor(own, box.w, box.h), [bx, by] = anchor(own, own.w, own.h), u = g(box) / g(own);
    return `translate(${r6(dx * Math.cos(t) + dy * Math.sin(t))}px, ${r6(-dx * Math.sin(t) + dy * Math.cos(t))}px) rotate(${r6((box.rotation ?? 0) - (own.rotation ?? 0))}deg) translate(${r6(ax)}px, ${r6(ay)}px) scale(${r6(u)}, ${r6(u)}) translate(${r6(-bx)}px, ${r6(-by)}px)`;
  };
  const crossfade = !sameLayout(from, to, g(to) / g(from));
  const frames = (own: TextEl, fade?: [number, number]): Keyframe[] => {
    const [a, b] = [from, to].map((box, i) => ({ transform: at(own, box), ...(fade && { opacity: fade[i] }) }));
    return fade ? [a, { offset: 0.5, opacity: 0 }, b] : [a, b];
  };
  return { from: frames(from, [1, 0]), to: frames(to, crossfade ? [0, 1] : undefined), crossfade };
}
