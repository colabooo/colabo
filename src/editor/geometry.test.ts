import { describe, expect, it } from "vitest";
import { aabb, angleAt, intersects, lineBox, resizeBox, rotateBy, scaleBoxes, unionBox, type Box } from "./geometry";

const box = { x: 100, y: 100, w: 200, h: 100 };
const none = { keepRatio: false, fromCenter: false };

// Screen position of a local point (fx, fy in -1..1 of the half sizes) of a box rotated about its centre.
function at(b: Box, rotation: number, fx: number, fy: number) {
  const r = (rotation * Math.PI) / 180, lx = (fx * b.w) / 2, ly = (fy * b.h) / 2;
  return { x: b.x + b.w / 2 + lx * Math.cos(r) - ly * Math.sin(r), y: b.y + b.h / 2 + lx * Math.sin(r) + ly * Math.cos(r) };
}
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("resizeBox", () => {
  it("keeps the opposite corner fixed at 0°", () => {
    expect(resizeBox(box, 0, "se", 10, 20, none)).toEqual({ x: 100, y: 100, w: 210, h: 120 });
    expect(resizeBox(box, 0, "nw", 10, 20, none)).toEqual({ x: 110, y: 120, w: 190, h: 80 });
    expect(resizeBox(box, 0, "ne", 10, 20, none)).toEqual({ x: 100, y: 120, w: 210, h: 80 });
    expect(resizeBox(box, 0, "sw", 10, 20, none)).toEqual({ x: 110, y: 100, w: 190, h: 120 });
  });

  it("edge handles change one side only", () => {
    expect(resizeBox(box, 0, "e", 10, 20, none)).toEqual({ x: 100, y: 100, w: 210, h: 100 });
    expect(resizeBox(box, 0, "n", 10, 20, none)).toEqual({ x: 100, y: 120, w: 200, h: 80 });
  });

  it("keeps the opposite corner or edge fixed on screen at 90° and 45°", () => {
    for (const rot of [90, 45, -30]) {
      const se = resizeBox(box, rot, "se", 13, -7, none);
      close(at(se, rot, -1, -1), at(box, rot, -1, -1));
      const nw = resizeBox(box, rot, "nw", 13, -7, none);
      close(at(nw, rot, 1, 1), at(box, rot, 1, 1));
      const w = resizeBox(box, rot, "w", 13, -7, none);
      close(at(w, rot, 1, 0), at(box, rot, 1, 0));
    }
  });

  it("maps the pointer delta into the element frame", () => {
    // At 90° the element's +x points down the screen, so dragging e down by 30 grows w by 30.
    const r = resizeBox(box, 90, "e", 0, 30, none);
    expect(r.w).toBeCloseTo(230);
    expect(r.h).toBeCloseTo(100);
  });

  it("fromCenter grows both sides and keeps the centre", () => {
    expect(resizeBox(box, 0, "se", 10, 20, { keepRatio: false, fromCenter: true })).toEqual({ x: 90, y: 80, w: 220, h: 140 });
    const r = resizeBox(box, 45, "e", 10, 10, { keepRatio: false, fromCenter: true });
    close(at(r, 45, 0, 0), at(box, 45, 0, 0));
  });

  it("keeps ratio", () => {
    const k = { keepRatio: true, fromCenter: false };
    expect(resizeBox(box, 0, "se", 100, 0, k)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
    expect(resizeBox(box, 0, "nw", 0, -50, k)).toEqual({ x: 0, y: 50, w: 300, h: 150 });
    // An edge handle scales the other side about its centre.
    expect(resizeBox(box, 0, "e", 100, 0, k)).toEqual({ x: 100, y: 75, w: 300, h: 150 });
  });

  it("never goes below 1", () => {
    expect(resizeBox(box, 0, "se", -500, -500, none)).toEqual({ x: 100, y: 100, w: 1, h: 1 });
    expect(resizeBox(box, 0, "nw", 500, 500, none)).toEqual({ x: 299, y: 199, w: 1, h: 1 });
  });

  it("moves a line's end point and snaps it to 45° with Shift", () => {
    const line = { x: 0, y: 100, w: 200, h: 0 }; // (0,100) → (200,100)
    const free = resizeBox(line, 0, "se", 0, 200, { keepRatio: false, fromCenter: false, line: true });
    expect(free.rotation).toBeCloseTo(45);
    expect(free.w).toBeCloseTo(Math.hypot(200, 200));
    const snapped = resizeBox(line, 0, "se", 0, 150, { keepRatio: true, fromCenter: false, line: true });
    expect(snapped.rotation).toBeCloseTo(45);
    // The start point stays put.
    close(at(snapped, snapped.rotation!, -1, 0), { x: 0, y: 100 });
  });
});

describe("lineBox", () => {
  it("is a zero-height box rotated about its centre", () => {
    const b = lineBox({ x: 0, y: 0 }, { x: 0, y: 100 });
    expect(b.rotation).toBeCloseTo(90);
    expect(b.w).toBeCloseTo(100);
    expect(b.h).toBe(0);
    close({ x: b.x + b.w / 2, y: b.y }, { x: 0, y: 50 });
  });
});

describe("rotateBy", () => {
  const sq = { x: 0, y: 0, w: 100, h: 100 }; // centre (50, 50)
  it("follows the pointer around the centre", () => {
    const start = angleAt(sq, { x: 150, y: 50 }) - 10; // pointer at 0°, element at 10°
    expect(rotateBy(sq, start, { x: 50, y: 150 }, false)).toBeCloseTo(100);
  });
  it("snaps to 15° with Shift and normalises to -180..180", () => {
    expect(rotateBy(sq, 0, at(sq, 37, 1, 0), true)).toBeCloseTo(30);
    expect(rotateBy(sq, 0, at(sq, 38, 1, 0), true)).toBeCloseTo(45);
    expect(rotateBy(sq, -100, at(sq, 170, 1, 0), false)).toBeCloseTo(-90);
  });
});

describe("unionBox / scaleBoxes", () => {
  const a = { x: 0, y: 0, w: 100, h: 100 }, b = { x: 200, y: 100, w: 100, h: 100 };
  it("unions", () => expect(unionBox([a, b])).toEqual({ x: 0, y: 0, w: 300, h: 200 }));
  it("scales each box relative to the union", () => {
    expect(scaleBoxes([a, b], unionBox([a, b]), { x: 0, y: 0, w: 600, h: 100 })).toEqual([
      { x: 0, y: 0, w: 200, h: 50 },
      { x: 400, y: 50, w: 200, h: 50 },
    ]);
  });
});

describe("intersects", () => {
  const b = { x: 100, y: 100, w: 100, h: 100 };
  it("axis-aligned", () => {
    expect(intersects({ x: 0, y: 0, w: 110, h: 110 }, b, 0)).toBe(true);
    expect(intersects({ x: 0, y: 0, w: 90, h: 90 }, b, 0)).toBe(false);
  });
  it("rotated: corners of the bounding box that the diamond does not cover miss", () => {
    // At 45° the square is a diamond; the top-left corner region of its bounding box is empty.
    expect(intersects({ x: 90, y: 90, w: 20, h: 20 }, b, 45)).toBe(false);
    expect(intersects({ x: 140, y: 70, w: 20, h: 20 }, b, 45)).toBe(true); // top tip at (150, ~79)
  });
});

describe("aabb", () => {
  it("is the box itself unrotated and swaps sides at 90°", () => {
    expect(aabb(box, 0)).toEqual(box);
    const r = aabb(box, 90);
    expect(r.x).toBeCloseTo(150); expect(r.y).toBeCloseTo(50); expect(r.w).toBeCloseTo(100); expect(r.h).toBeCloseTo(200);
    const d = aabb({ x: 0, y: 0, w: 100, h: 100 }, 45);
    expect(d.w).toBeCloseTo(100 * Math.SQRT2);
    expect(d.x).toBeCloseTo(50 - 50 * Math.SQRT2);
  });
});
