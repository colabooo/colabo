import { describe, expect, it } from "vitest";
import { resizeBox } from "./geometry";

const box = { x: 100, y: 100, w: 200, h: 100 };

describe("resizeBox", () => {
  it("keeps the opposite corner fixed", () => {
    expect(resizeBox(box, "se", 10, 20, false)).toEqual({ x: 100, y: 100, w: 210, h: 120 });
    expect(resizeBox(box, "nw", 10, 20, false)).toEqual({ x: 110, y: 120, w: 190, h: 80 });
    expect(resizeBox(box, "ne", 10, 20, false)).toEqual({ x: 100, y: 120, w: 210, h: 80 });
    expect(resizeBox(box, "sw", 10, 20, false)).toEqual({ x: 110, y: 100, w: 190, h: 120 });
  });

  it("never goes below 1", () => {
    expect(resizeBox(box, "se", -500, -500, false)).toEqual({ x: 100, y: 100, w: 1, h: 1 });
    expect(resizeBox(box, "nw", 500, 500, false)).toEqual({ x: 299, y: 199, w: 1, h: 1 });
  });

  it("keeps ratio", () => {
    expect(resizeBox(box, "se", 100, 0, true)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
    expect(resizeBox(box, "nw", 0, -50, true)).toEqual({ x: 0, y: 50, w: 300, h: 150 });
  });
});
