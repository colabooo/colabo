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
});

describe("flip", () => {
  it("maps the to-box onto the from-box", () => {
    const frames = flip({ x: 10, y: 20, w: 100, h: 50, rotation: 30, opacity: 0.5 }, { x: 110, y: 70, w: 200, h: 25 });
    expect(frames).toEqual([
      { transform: "translate(-100px, -50px) scale(0.5, 2) rotate(30deg)", opacity: 0.5 },
      { transform: "translate(0px, 0px) scale(1, 1) rotate(0deg)", opacity: 1 },
    ]);
  });
  it("guards zero-size targets", () => {
    const [first] = flip({ x: 0, y: 0, w: 100, h: 50 }, { x: 0, y: 0, w: 0, h: 0 });
    expect(first.transform).toBe("translate(0px, 0px) scale(1, 1) rotate(0deg)");
  });
});
