import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fit, gridBounds, gridIndexAt, toSlide } from "./viewport";
import { measure, snapMove, snapResize, trueGuides } from "./snap";
// @ts-expect-error untyped script helper
import { gridSlidePoints } from "../../scripts/lib/screen.mjs";

const SLIDE = { x: 0, y: 0, w: 1280, h: 720 };
const T = 6;

describe("snapMove", () => {
  it("snaps an edge to another element's edge", () => {
    const other = { x: 500, y: 300, w: 100, h: 100 };
    const r = snapMove({ x: 604, y: 50, w: 50, h: 50 }, [other], SLIDE, T);
    expect(r.dx).toBe(-4); // left 604 -> other's right 600
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", at: 600, from: 50, to: 400 }]);
  });

  it("snaps the centre to the slide centre", () => {
    const r = snapMove({ x: 585, y: 100, w: 100, h: 40 }, [], SLIDE, T);
    expect(r.dx).toBe(5); // centre 635 -> 640
  });

  it("snaps both axes at once", () => {
    const r = snapMove({ x: 3, y: 717 - 40, w: 100, h: 40 }, [], SLIDE, T);
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(3);
    expect(r.guides.map((g) => g.axis).sort()).toEqual(["x", "y"]);
  });

  it("respects the threshold boundary", () => {
    const other = { x: 500, y: 500, w: 100, h: 100 };
    expect(snapMove({ x: 506, y: 50, w: 30, h: 30 }, [other], SLIDE, T).dx).toBe(-6);
    expect(snapMove({ x: 506.5, y: 50, w: 30, h: 30 }, [other], SLIDE, T).dx).toBe(0);
  });

  it("uses the nearest candidate per axis", () => {
    const others = [{ x: 203, y: 400, w: 10, h: 10 }, { x: 198, y: 500, w: 10, h: 10 }];
    expect(snapMove({ x: 200, y: 50, w: 30, h: 30 }, others, SLIDE, T).dx).toBe(-2);
  });

  it("centres between a left and a right neighbour with equal gaps", () => {
    const a = { x: 100, y: 300, w: 100, h: 100 }; // right 200
    const b = { x: 500, y: 300, w: 100, h: 100 }; // left 500
    // moving w 100: equal gaps are 100 each, x = 300; start at 303
    const r = snapMove({ x: 303, y: 310, w: 100, h: 60 }, [a, b], { x: 0, y: 0, w: 5000, h: 5000 }, T);
    expect(r.dx).toBe(-3);
    const gaps = r.guides.filter((g) => g.gap !== undefined);
    expect(gaps).toEqual([
      { axis: "x", at: 340, from: 200, to: 300, gap: 100 },
      { axis: "x", at: 340, from: 400, to: 500, gap: 100 },
    ]);
  });

  it("repeats a neighbour pair's gap on the right and on the left", () => {
    const a = { x: 100, y: 300, w: 100, h: 100 };
    const b = { x: 250, y: 300, w: 100, h: 100 }; // gap 50, b right 350
    const big = { x: 0, y: 0, w: 5000, h: 5000 };
    const right = snapMove({ x: 402, y: 320, w: 80, h: 40 }, [a, b], big, T);
    expect(right.dx).toBe(-2); // 350 + 50
    expect(right.guides.filter((g) => g.gap === 50).map((g) => [g.from, g.to])).toEqual([[200, 250], [350, 400]]);
    const left = snapMove({ x: -28, y: 320, w: 80, h: 40 }, [a, b], big, T);
    expect(left.dx).toBe(-2); // right edge 100 - 50 = 50 -> x = -30
    expect(left.guides.filter((g) => g.gap === 50).map((g) => [g.from, g.to])).toEqual([[50, 100], [200, 250]]);
  });

  it("repeats a gap only outward from the row's end pairs", () => {
    const a = { x: 100, y: 300, w: 100, h: 100 };
    const b = { x: 250, y: 300, w: 100, h: 100 }; // gap 50
    const c = { x: 430, y: 300, w: 100, h: 100 }; // gap 80
    // x 400 repeats a-b's 50 after b but lands on c: not a candidate
    const r = snapMove({ x: 402, y: 320, w: 40, h: 40 }, [a, b, c], { x: -999, y: -999, w: 9999, h: 9999 }, T);
    expect(r.dx).toBe(0);
    expect(r.guides.filter((g) => g.gap !== undefined)).toEqual([]);
  });

  it("spaces a column vertically", () => {
    const a = { x: 300, y: 0, w: 100, h: 100 };
    const b = { x: 300, y: 300, w: 100, h: 100 };
    const r = snapMove({ x: 310, y: 152, w: 50, h: 100 }, [a, b], { x: -999, y: -999, w: 9999, h: 9999 }, T);
    expect(r.dy).toBe(-2); // gaps 50 / 50
    expect(r.guides.filter((g) => g.gap === 50)).toHaveLength(2);
  });

  it("ignores boxes outside the row for equal spacing", () => {
    const a = { x: 100, y: 0, w: 100, h: 50 };
    const b = { x: 500, y: 0, w: 100, h: 50 };
    const r = snapMove({ x: 303, y: 400, w: 100, h: 60 }, [a, b], { x: -999, y: -999, w: 9999, h: 9999 }, T);
    expect(r.dx).toBe(0);
  });
});

describe("snapResize", () => {
  const other = { x: 500, y: 500, w: 100, h: 100 };
  it("snaps only the moving edge", () => {
    // east handle: right edge 497 -> 500; the left edge 104 would snap to 100 if it moved
    const r = snapResize({ x: 104, y: 50, w: 393, h: 50 }, "e", [other, { x: 0, y: 0, w: 100, h: 10 }], SLIDE, T);
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: "x", at: 500, from: 50, to: 600 }]);
  });

  it("west handle moves the left edge; corners snap both", () => {
    expect(snapResize({ x: 104, y: 50, w: 393, h: 50 }, "w", [other, { x: 0, y: 0, w: 100, h: 10 }], SLIDE, T).dx).toBe(-4);
    const r = snapResize({ x: 50, y: 50, w: 447, h: 452 }, "se", [other], SLIDE, T);
    expect([r.dx, r.dy]).toEqual([3, -2]);
  });

  it("an edge handle never snaps the other axis", () => {
    expect(snapResize({ x: 50, y: 50, w: 447, h: 452 }, "e", [other], SLIDE, T).dy).toBe(0);
  });
});

describe("measure", () => {
  it("measures the gap to a box on the right and below", () => {
    const a = { x: 100, y: 100, w: 100, h: 100 };
    expect(measure(a, { x: 260, y: 120, w: 50, h: 50 })).toEqual([
      { axis: "x", at: 145, from: 200, to: 260, gap: 60 }, // middle of the y overlap 120..170
      { axis: "y", at: 150, from: 100, to: 120, gap: 20 },
      { axis: "y", at: 150, from: 170, to: 200, gap: 30 },
    ]);
    expect(measure(a, { x: 100, y: 230, w: 100, h: 50 })).toEqual([{ axis: "y", at: 150, from: 200, to: 230, gap: 30 }]);
  });

  it("measures inner margins in four directions when contained", () => {
    const a = { x: 100, y: 200, w: 100, h: 100 };
    expect(measure(a, SLIDE)).toEqual([
      { axis: "x", at: 250, from: 0, to: 100, gap: 100 },
      { axis: "x", at: 250, from: 200, to: 1280, gap: 1080 },
      { axis: "y", at: 150, from: 0, to: 200, gap: 200 },
      { axis: "y", at: 150, from: 300, to: 720, gap: 420 },
    ]);
  });

  it("measures to the left and above", () => {
    const a = { x: 300, y: 300, w: 100, h: 100 };
    const r = measure(a, { x: 100, y: 100, w: 50, h: 50 });
    expect(r).toEqual([
      { axis: "x", at: 350, from: 150, to: 300, gap: 150 },
      { axis: "y", at: 350, from: 150, to: 300, gap: 150 },
    ]);
  });
});

describe("trueGuides", () => {
  it("keeps alignment guides on an edge or centre of the final box and all gap markers", () => {
    const box = { x: 100, y: 50, w: 200, h: 100 };
    const g = [
      { axis: "x" as const, at: 300, from: 0, to: 1 },
      { axis: "x" as const, at: 305, from: 0, to: 1 }, // drifted off by keep-ratio
      { axis: "y" as const, at: 100, from: 0, to: 1 },
      { axis: "x" as const, at: 999, from: 0, to: 1, gap: 5 },
    ];
    expect(trueGuides(g, box)).toEqual([g[0], g[2], g[3]]);
  });
});


it.each([1000, 1280, 1440, 4096].flatMap(width => [650, 2160].map(height => [width, height])))
  ("keeps the smoke drag destination stable at %d×%d viewport CSS pixels", (width, height) => {
    // Read the actual smoke endpoint so changing its literal cannot bypass this regression.
    const smoke = readFileSync(new URL("../../scripts/mcp-smoke.mjs", import.meta.url), "utf8");
    const drag = /const dragged = .*from: point\((\d+), (\d+)\), to: point\((\d+), (\d+)\)/.exec(smoke)!;
    expect(drag).not.toBeNull();
    const [fromX, fromY, toX, toY] = drag.slice(1).map(Number);
    const destination = { x: 560 + toX - fromX, y: 420 + toY - fromY, w: 280, h: 100 };
    const others = [
      { x: 80, y: 64, w: 1120, h: 120 },
      { x: 80, y: 240, w: 400, h: 240 },
      { x: 560, y: 240, w: 300, h: 40 },
      { x: 940, y: 300, w: 160, h: 160 },
    ];
    const { zoom } = fit(SLIDE, width - 200 - 240, height - 44);
    const result = snapMove(destination, others, SLIDE, 6 / zoom);
    expect({ x: destination.x + result.dx, y: destination.y + result.dy }).toEqual({ x: destination.x, y: destination.y });
  });


const nativeViewports = [1000, 1280, 1440, 4096].flatMap(width => [650, 900, 2160].map(height => [width, height]));
it.each(nativeViewports)("keeps native smoke resize unsnapped at %d×%d", (width, height) => {
  const smoke = readFileSync(new URL("../../scripts/mcp-smoke.mjs", import.meta.url), "utf8");
  const drag = /const resized = .*from: point\((\d+), (\d+)\), to: point\((\d+), (\d+)\)/.exec(smoke);
  expect(drag, "native resize endpoint must be present in smoke").not.toBeNull();
  const [fromX, fromY, toX, toY] = drag!.slice(1).map(Number);
  const destination = { x: 600, y: 480, w: 280 + toX - fromX, h: 100 + toY - fromY };
  expect(destination).toEqual({ x: 600, y: 480, w: 300, h: 120 });
  const others = [{ x: 80, y: 64, w: 1120, h: 120 }, { x: 80, y: 240, w: 400, h: 240 }, { x: 560, y: 240, w: 300, h: 40 }, { x: 940, y: 300, w: 160, h: 160 }];
  const { zoom } = fit(SLIDE, width - 440, height - 44);
  expect(snapResize(destination, "se", others, SLIDE, 6 / zoom)).toMatchObject({ dx: 0, dy: 0 });
});
it.each(nativeViewports.flatMap(([width, height]) => ["LF", "CRLF"].map(ending => [width, height, ending] as const)))
  ("targets distinct native smoke grid slots at %d×%d with %s source", (width, height, ending) => {
  const smoke = readFileSync(new URL("../../scripts/mcp-smoke.mjs", import.meta.url), "utf8").replace(/\r?\n/g, ending === "LF" ? "\n" : "\r\n");
  expect(/const gridReorder = .*from: firstSlide, to: secondSlide/.test(smoke), "native grid reorder endpoint must be present in smoke").toBe(true);
  expect(smoke).toContain("const [firstSlide, secondSlide] = gridSlidePoints(slideBox);");
  // The smoke finds the slide box in a screenshot; here it comes from the app's fit.
  const canvasWidth = width - 440, canvasHeight = height - 44;
  const single = fit(SLIDE, canvasWidth, canvasHeight);
  const slideBox = { x: 200 + single.x, y: 44 + single.y, w: 1280 * single.zoom, h: 720 * single.zoom };
  const view = fit(gridBounds(2), canvasWidth, canvasHeight);
  const points: { x: number; y: number }[] = gridSlidePoints(slideBox);
  points.forEach((actual, slot) => {
    const screen = { x: actual.x - 200, y: actual.y - 44 };
    expect(screen.x).toBeGreaterThan(0); expect(screen.x).toBeLessThan(canvasWidth);
    expect(screen.y).toBeGreaterThan(0); expect(screen.y).toBeLessThan(canvasHeight);
    const plane = toSlide(view, screen.x, screen.y);
    expect(gridIndexAt(plane.x, plane.y, 2)).toBe(slot);
  });
});
