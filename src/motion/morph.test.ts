import { describe, expect, it } from "vitest";
import type { Element, Slide, TextEl } from "../core/model";
import { flip, morphPairs, textMorph } from "./morph";

const el = (id: string, name: string): Element => ({ id, name, type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 });
const slide = (elements: Element[]): Slide => ({
  id: "s", background: "bg", notes: "", elements, animations: [], transition: { effect: "morph", duration: 500 },
});

describe("morphPairs", () => {
  it("pairs by name in next's order, the rest leave or enter", () => {
    const prev = slide([el("p1", "title"), el("p2", "logo"), el("p3", "old")]);
    const next = slide([el("n1", "logo"), el("n2", "new"), el("n3", "title")]);
    const { pairs, leaving, entering } = morphPairs(prev, next);
    expect(pairs.map(([p, n]) => [p.id, n.id])).toEqual([["p2", "n1"], ["p1", "n3"]]);
    expect(leaving.map((e) => e.id)).toEqual(["p3"]);
    expect(entering.map((e) => e.id)).toEqual(["n2"]);
  });
  it("each prev element pairs at most once", () => {
    const { pairs, entering } = morphPairs(slide([el("p1", "t")]), slide([el("n1", "t"), el("n2", "t")]));
    expect(pairs.map(([p, n]) => [p.id, n.id])).toEqual([["p1", "n1"]]);
    expect(entering.map((e) => e.id)).toEqual(["n2"]);
  });
});

// 2D affine [a, b, c, d, e, f]: (x, y) -> (a x + c y + e, b x + d y + f)
type M = number[];
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
const R = (deg: number): M => { const r = (deg * Math.PI) / 180; return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; };
const T = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const S = (x: number, y: number): M => [x, 0, 0, y, 0, 0];
const apply = (m: M, [x, y]: number[]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function parse(t: string): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  for (const [, fn, args] of t.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = args.split(",").map((s) => parseFloat(s));
    m = mul(m, fn === "translate" ? T(v[0], v[1]) : fn === "rotate" ? R(v[0]) : S(v[0], v[1]));
  }
  return m;
}
type Box = { x: number; y: number; w: number; h: number; rotation?: number };
// Slide-space matrix of a box's local space (origin at its centre), optionally with an extra local transform.
const place = (b: Box, local: M = [1, 0, 0, 1, 0, 0]) => mul(mul(T(b.x + b.w / 2, b.y + b.h / 2), R(b.rotation ?? 0)), local);
const corners = (b: Box) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [(sx * b.w) / 2, (sy * b.h) / 2]);

function expectMapsOnto(from: Box, to: Box) {
  const { transform } = flip(from, to);
  const start = place(to, parse(transform[0].transform as string));
  const want = corners(from).map((p) => apply(place(from), p));
  corners(to).forEach((p, i) => {
    const got = apply(start, p);
    expect(got[0]).toBeCloseTo(want[i][0], 2);
    expect(got[1]).toBeCloseTo(want[i][1], 2);
  });
}

describe("flip", () => {
  it("unrotated move + resize", () => {
    expectMapsOnto({ x: 10, y: 20, w: 100, h: 50 }, { x: 110, y: 70, w: 200, h: 25 });
  });
  it("same rotation on both (delta 0)", () => {
    expectMapsOnto({ x: 10, y: 20, w: 100, h: 50, rotation: 40 }, { x: 300, y: 200, w: 200, h: 80, rotation: 40 });
  });
  it("rotation delta with non-uniform scale", () => {
    expectMapsOnto({ x: 10, y: 20, w: 100, h: 50, rotation: 75 }, { x: 300, y: 200, w: 200, h: 25, rotation: -20 });
  });
  it("ends at identity, opacity separate", () => {
    const f = flip({ x: 0, y: 0, w: 10, h: 10, opacity: 0.5 }, { x: 5, y: 5, w: 10, h: 10 });
    expect(f.transform[1]).toEqual({ transform: "translate(0px, 0px) rotate(0deg) scale(1, 1)" });
    expect(f.opacity).toEqual([0.5, 1]);
    for (const k of f.transform) expect(Object.keys(k)).toEqual(["transform"]);
  });
  it("guards zero-size targets", () => {
    const { transform } = flip({ x: -5, y: -5, w: 10, h: 10 }, { x: 0, y: 0, w: 0, h: 0 });
    expect(transform[0].transform).toBe("translate(0px, 0px) rotate(0deg) scale(1, 1)");
  });
});

describe("textMorph", () => {
  const text = (id: string, box: Box, size: number, words = "Quarterly results", align?: "left" | "center" | "right", verticalAlign?: "top" | "middle" | "bottom"): TextEl =>
    ({ id, name: "title", type: "text", ...box, verticalAlign, paragraphs: [{ align, runs: [{ text: words, size }] }] });
  // Where the anchor of `own`'s laid-out text lands, at the start (k 0) or end (k 1), in slide space.
  const edge = (frames: Keyframe[], k: number) => (k ? frames.at(-1)! : frames[0]);
  const landing = (own: Box, frames: Keyframe[], k: number, local: number[]) => apply(place(own, parse(edge(frames, k).transform as string)), local);
  const scaleOf = (f: Keyframe) => { const m = parse(f.transform as string); return [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])]; };

  it("scales glyphs uniformly by the font size ratio and keeps each copy's anchor on the moving box", () => {
    const a = { x: 80, y: 120, w: 1120, h: 240 }, b = { x: 80, y: 64, w: 1120, h: 80 };
    const m = textMorph(text("p", a, 96), text("n", b, 56, "Results"));
    expect(m.crossfade).toBe(true);
    for (const [frames, own] of [[m.from, a], [m.to, b]] as const)
      for (const k of [0, 1]) {
        const [sx, sy] = scaleOf(edge(frames, k));
        expect(sx).toBeCloseTo(sy, 6); // never stretched
      }
    expect(scaleOf(m.to[0])[0]).toBeCloseTo(96 / 56, 6);
    expect(scaleOf(m.from.at(-1)!)[0]).toBeCloseTo(56 / 96, 6);
    // Top-left text: its top-left corner rides the box's top-left corner from start to end.
    const tl = (box: Box) => [-box.w / 2, -box.h / 2];
    expect(landing(b, m.to, 0, tl(b))).toEqual([expect.closeTo(a.x, 6), expect.closeTo(a.y, 6)]);
    expect(landing(b, m.to, 1, tl(b))).toEqual([expect.closeTo(b.x, 6), expect.closeTo(b.y, 6)]);
    expect(landing(a, m.from, 0, tl(a))).toEqual([expect.closeTo(a.x, 6), expect.closeTo(a.y, 6)]);
    expect(landing(a, m.from, 1, tl(a))).toEqual([expect.closeTo(b.x, 6), expect.closeTo(b.y, 6)]);
    // Never two half-faded copies: the old text is gone halfway (in eased progress), the new one only starts then.
    expect(m.from.map((f) => [f.offset, f.opacity])).toEqual([[undefined, 1], [0.5, 0], [undefined, 0]]);
    expect(m.to.map((f) => [f.offset, f.opacity])).toEqual([[undefined, 0], [0.5, 0], [undefined, 1]]);
  });

  it("centred, bottom-aligned and rotated text holds its own anchor", () => {
    const a = { x: 100, y: 100, w: 400, h: 200, rotation: 30 }, b = { x: 300, y: 50, w: 600, h: 100, rotation: -10 };
    const m = textMorph(text("p", a, 40, "A", "center", "bottom"), text("n", b, 20, "B", "center", "bottom"));
    const bottomCentre = (box: Box) => [0, box.h / 2];
    const want = (box: Box) => apply(place(box), bottomCentre(box));
    for (const [got, box] of [[landing(b, m.to, 0, bottomCentre(b)), a], [landing(a, m.from, 1, bottomCentre(a)), b]] as const) {
      expect(got[0]).toBeCloseTo(want(box)[0], 6);
      expect(got[1]).toBeCloseTo(want(box)[1], 6);
    }
  });

  it("the same text scaled with its box (same wrapping) morphs as one copy, without a cross-fade", () => {
    const m = textMorph(text("p", { x: 0, y: 0, w: 600, h: 120 }, 48), text("n", { x: 40, y: 300, w: 300, h: 60 }, 24));
    expect(m.crossfade).toBe(false);
    expect(scaleOf(m.to[0])[0]).toBeCloseTo(2, 6);
    expect(m.to.every((f) => f.opacity === undefined)).toBe(true);
    // Rewrapped (narrower box at the same size) or different words: cross-fade.
    expect(textMorph(text("p", { x: 0, y: 0, w: 600, h: 120 }, 48), text("n", { x: 0, y: 0, w: 300, h: 240 }, 48)).crossfade).toBe(true);
    expect(textMorph(text("p", { x: 0, y: 0, w: 600, h: 120 }, 48), text("n", { x: 0, y: 0, w: 600, h: 120 }, 48, "Other")).crossfade).toBe(true);
  });
});
