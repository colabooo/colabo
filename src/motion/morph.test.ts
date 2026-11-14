import { describe, expect, it } from "vitest";
import type { Element, Slide } from "../core/model";
import { flip, morphPairs } from "./morph";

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
