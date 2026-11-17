import { describe, expect, it } from "vitest";
import type { Element, GroupEl } from "./model";
import { chainOf, findPath, getAt, leaves, normalize, parentOf, scale, translate, updated, walk } from "./tree";

const box = (id: string, x: number, y: number, w: number, h: number): Element => ({ id, name: id, type: "shape", geometry: "rect", x, y, w, h });
const group = (id: string, children: Element[]): GroupEl => ({ id, name: id, type: "group", x: 0, y: 0, w: 0, h: 0, children });
const slide = (elements: Element[]) => ({ elements });

describe("tree", () => {
  const tree = () => normalize([box("a", 0, 0, 10, 10), group("g", [box("b", 100, 100, 50, 50), group("h", [box("c", 200, 300, 10, 20)])])]);

  it("walks depth first with parents and paths", () => {
    expect(walk(tree()).map((n) => [n.el.id, n.parent?.id ?? null, n.path.join(".")])).toEqual([
      ["a", null, "0"],
      ["g", null, "1"],
      ["b", "g", "1.0"],
      ["h", "g", "1.1"],
      ["c", "h", "1.1.0"],
    ]);
  });

  it("finds by id or name, gets, parents, chains and leaves", () => {
    const s = slide(tree());
    expect(findPath(s, "c")).toEqual([1, 1, 0]);
    expect(findPath(s, "nope")).toBeNull();
    expect(getAt(s, [1, 1]).id).toBe("h");
    expect(parentOf(s, [1, 1, 0])?.id).toBe("h");
    expect(parentOf(s, [0])).toBeNull();
    expect(chainOf(s, "c").map((e) => e.id)).toEqual(["g", "h", "c"]);
    expect(leaves(s).map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("normalize sets group boxes to the union of children, nested first, and drops empty groups", () => {
    const [, g] = tree() as [Element, GroupEl];
    expect(g.children[1]).toMatchObject({ x: 200, y: 300, w: 10, h: 20 });
    expect(g).toMatchObject({ x: 100, y: 100, w: 110, h: 220 });
    expect(normalize([box("a", 0, 0, 1, 1), group("e", [])]).map((e) => e.id)).toEqual(["a"]);
    expect(normalize([group("o", [group("e", [])])])).toEqual([]);
  });

  it("translate moves every descendant", () => {
    const g = tree()[1] as GroupEl;
    const t = translate(g, 5, -5) as GroupEl;
    expect(t).toMatchObject({ x: 105, y: 95 });
    expect(walk([t]).map((n) => [n.el.x, n.el.y])).toEqual([[105, 95], [105, 95], [205, 295], [205, 295]]);
    expect(g.x).toBe(100); // pure
  });

  it("scale maps descendants proportionally and keeps text size", () => {
    const text: Element = { id: "t", name: "t", type: "text", x: 100, y: 100, w: 100, h: 50, paragraphs: [{ runs: [{ text: "x", size: 30 }] }] };
    const g = normalize([group("g", [text, box("b", 200, 150, 100, 50)])])[0];
    const s = scale(g, g, { x: 0, y: 0, w: 400, h: 200 }) as GroupEl;
    expect(s).toMatchObject({ x: 0, y: 0, w: 400, h: 200 });
    expect(s.children[0]).toMatchObject({ x: 0, y: 0, w: 200, h: 100, paragraphs: [{ runs: [{ size: 30 }] }] });
    expect(s.children[1]).toMatchObject({ x: 200, y: 100, w: 200, h: 100 });
  });

  it("applies update props: null deletes, a group box carries its children", () => {
    expect(updated({ ...box("a", 0, 0, 10, 10), rotation: 5 }, { rotation: null, x: 3 })).toEqual(box("a", 3, 0, 10, 10));
    const g = normalize([group("g", [box("b", 0, 0, 10, 10), box("c", 10, 10, 10, 10)])])[0];
    const s = updated(g, { w: 40 }) as GroupEl;
    expect(s.children.map((c) => [c.x, c.w])).toEqual([[0, 20], [20, 20]]);
  });
});
