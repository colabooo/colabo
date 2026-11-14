import { describe, expect, it } from "vitest";
import { MAX_ZOOM, MIN_ZOOM, bounds, ensureVisible, fit, gridBounds, gridIndexAt, gridRect, toScreen, toSlide, zoomAt } from "./viewport";

const v = { zoom: 0.5, x: 30, y: -20 };

describe("viewport", () => {
  it("toSlide and toScreen are inverses", () => {
    expect(toScreen(v, 100, 200)).toEqual({ x: 80, y: 80 });
    expect(toSlide(v, 80, 80)).toEqual({ x: 100, y: 200 });
    const p = toSlide(v, 123, 456);
    const q = toScreen(v, p.x, p.y);
    expect(q.x).toBeCloseTo(123);
    expect(q.y).toBeCloseTo(456);
  });

  it("zoomAt keeps the slide point under the pointer fixed", () => {
    const before = toSlide(v, 300, 200);
    const z = zoomAt(v, 2.5, 300, 200);
    expect(z.zoom).toBe(1.25);
    const after = toSlide(z, 300, 200);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps zoom to 0.02..64", () => {
    expect(zoomAt(v, 1e6, 0, 0).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(v, 1e-6, 0, 0).zoom).toBe(MIN_ZOOM);
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.02, 64]);
    // The anchor still holds at the clamp.
    const z = zoomAt(v, 1e6, 50, 60);
    expect(toSlide(z, 50, 60).x).toBeCloseTo(toSlide(v, 50, 60).x);
  });

  it("fit centres the rect with padding", () => {
    const f = fit({ x: 0, y: 0, w: 1280, h: 720 }, 1360, 1000);
    expect(f.zoom).toBe(1); // (1360 - 80) / 1280
    expect(toScreen(f, 0, 0)).toEqual({ x: 40, y: 140 });
    expect(toScreen(f, 1280, 720)).toEqual({ x: 1320, y: 860 });
    const g = fit({ x: 100, y: 50, w: 200, h: 100 }, 500, 500, 0);
    expect(g.zoom).toBe(2.5);
    const c = toScreen(g, 200, 100);
    expect(c).toEqual({ x: 250, y: 250 });
  });

  it("ensureVisible returns the same view when visible, else moves minimally", () => {
    const w = { zoom: 1, x: 0, y: 0 };
    expect(ensureVisible(w, { x: 100, y: 100, w: 50, h: 50 }, 800, 600, 20)).toBe(w);
    // Off the right edge: shift left just enough to leave the margin.
    expect(ensureVisible(w, { x: 900, y: 100, w: 50, h: 50 }, 800, 600, 20)).toEqual({ zoom: 1, x: -170, y: 0 });
    // Above the top edge.
    expect(ensureVisible(w, { x: 100, y: -100, w: 0, h: 0 }, 800, 600, 20)).toEqual({ zoom: 1, x: 0, y: 120 });
    // Larger than the view and already covering it: visible.
    expect(ensureVisible(w, { x: -100, y: -100, w: 2000, h: 2000 }, 800, 600, 20)).toBe(w);
    // Larger than the view but off to the right: bring its leading edge in.
    expect(ensureVisible(w, { x: 1000, y: 50, w: 2000, h: 100 }, 800, 600, 20)).toEqual({ zoom: 1, x: -980, y: 0 });
  });

  it("grid lays slides out in 4 columns with 80px gaps", () => {
    expect(gridRect(0)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
    expect(gridRect(3)).toEqual({ x: 3 * 1360, y: 0, w: 1280, h: 720 });
    expect(gridRect(5)).toEqual({ x: 1360, y: 800, w: 1280, h: 720 });
    expect(gridBounds(2)).toEqual({ x: 0, y: 0, w: 2640, h: 720 });
    expect(gridBounds(5)).toEqual({ x: 0, y: 0, w: 5360, h: 1520 });
    expect(gridIndexAt(1360 + 10, 800 + 10, 9)).toBe(5);
    expect(gridIndexAt(1320, -500, 9)).toBe(1); // past half the gap counts as the next column
    expect(gridIndexAt(99999, 99999, 9)).toBe(8);
    expect(bounds([{ x: 10, y: 20, w: 5, h: 5 }, { x: 0, y: 30, w: 100, h: 1 }])).toEqual({ x: 0, y: 20, w: 100, h: 11 });
  });
});
