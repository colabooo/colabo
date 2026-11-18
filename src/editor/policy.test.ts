import { describe, expect, it } from "vitest";
import type { Element } from "../core/model";
import { normalize } from "../core/tree";
import { pickAt, scopeAt } from "./policy";

const box = (id: string, x: number): Element => ({ id, name: id, type: "shape", geometry: "rect", x, y: 0, w: 10, h: 10 });
// outer(a, inner(b, c)) and a top-level d
const slide = {
  elements: normalize([
    { id: "outer", name: "outer", type: "group", x: 0, y: 0, w: 0, h: 0, children: [box("a", 0), { id: "inner", name: "inner", type: "group", x: 0, y: 0, w: 0, h: 0, children: [box("b", 50), box("c", 90)] }] },
    box("d", 500),
  ]),
};

describe("scope", () => {
  it("pickAt picks the element directly under the scope, the leaf with deep, and leaves a scope pressed outside", () => {
    expect(pickAt(slide, null, "b", false)).toEqual({ id: "outer", scope: null });
    expect(pickAt(slide, "outer", "b", false)).toEqual({ id: "inner", scope: "outer" });
    expect(pickAt(slide, "inner", "b", false)).toEqual({ id: "b", scope: "inner" });
    expect(pickAt(slide, "inner", "d", false)).toEqual({ id: "d", scope: null });
    expect(pickAt(slide, null, "c", true)).toEqual({ id: "c", scope: "inner" });
  });

  it("scopeAt keeps the entered group for a press inside its box, steps out to the group that contains it, else slide level", () => {
    expect(scopeAt(slide, "inner", { x: 70, y: 5 })).toBe("inner"); // gap between b and c
    expect(scopeAt(slide, "inner", { x: 30, y: 5 })).toBe("outer"); // inside outer only
    expect(scopeAt(slide, "inner", { x: 300, y: 5 })).toBeNull();
    expect(scopeAt(slide, null, { x: 70, y: 5 })).toBeNull();
  });
});
