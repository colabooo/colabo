import { describe, expect, it } from "vitest";
import type { Element } from "../core/model";
import { dropIndex, layerRows, rangeIds } from "./layertree";

const box = (id: string): Element => ({ id, name: id, type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 });
const group = (id: string, children: Element[]): Element => ({ id, name: id, type: "group", x: 0, y: 0, w: 10, h: 10, children });
// z order back to front: a, g(b, c), d
const elements = [box("a"), group("g", [box("b"), box("c")]), box("d")];
const ids = (rows: { el: Element }[]) => rows.map((r) => r.el.id);

describe("layers", () => {
  it("layerRows lists front first, with an expanded group's children (front first) indented under it", () => {
    expect(ids(layerRows(elements, new Set()))).toEqual(["d", "g", "a"]);
    const rows = layerRows(elements, new Set(["g"]));
    expect(ids(rows)).toEqual(["d", "g", "c", "b", "a"]);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 1, 0]);
    expect(rows.map((r) => r.parent)).toEqual([null, null, "g", "g", null]);
    expect(rows.map((r) => r.index)).toEqual([2, 1, 1, 0, 0]);
  });

  it("dropIndex takes the array index of the row dropped on, within the same parent only", () => {
    const rows = layerRows(elements, new Set(["g"]));
    const at = (id: string) => rows.find((r) => r.el.id === id)!;
    expect(dropIndex(at("d"), at("a"))).toBe(0); // to the back
    expect(dropIndex(at("a"), at("d"))).toBe(2); // to the front
    expect(dropIndex(at("c"), at("b"))).toBe(0);
    expect(dropIndex(at("c"), at("a"))).toBeNull(); // other parent
    expect(dropIndex(at("a"), at("a"))).toBeNull(); // no move
  });

  it("rangeIds spans the visible rows from the anchor to the row among the same parent, else just the row", () => {
    const rows = layerRows(elements, new Set(["g"]));
    expect(rangeIds(rows, "d", "a")).toEqual(["d", "g", "a"]);
    expect(rangeIds(rows, "a", "g")).toEqual(["g", "a"]);
    expect(rangeIds(rows, "c", "b")).toEqual(["c", "b"]);
    expect(rangeIds(rows, "d", "b")).toEqual(["b"]);
    expect(rangeIds(rows, null, "b")).toEqual(["b"]);
  });
});
