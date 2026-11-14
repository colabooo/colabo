import { describe, expect, it } from "vitest";
import type { Animation, Element, Slide } from "../core/model";
import { buildSteps, hiddenAt, reentering, stepCount } from "./timeline";

let n = 0;
const a = (target: string, p: Partial<Animation> = {}): Animation => ({
  id: `a${n++}`, target, kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 100, ...p,
});
const el = (id: string): Element => ({ id, name: id, type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 });
const slide = (ids: string[], animations: Animation[]): Slide => ({
  id: "s", background: "bg", notes: "", elements: ids.map(el), animations, transition: { effect: "none", duration: 0 },
});
const starts = (s: { items: { start: number }[] }) => s.items.map((i) => i.start);

describe("buildSteps", () => {
  it("empty gives one empty auto step", () => {
    expect(buildSteps([])).toEqual([{ items: [], length: 0 }]);
  });

  it("items before the first onClick are the auto step", () => {
    const steps = buildSteps([a("x", { trigger: "withPrevious", delay: 50 }), a("y", { trigger: "afterPrevious" })]);
    expect(steps).toHaveLength(1);
    expect(starts(steps[0])).toEqual([50, 150]);
    expect(steps[0].length).toBe(250);
  });

  it("onClick / withPrevious / afterPrevious timing with delays", () => {
    const steps = buildSteps([
      a("x", { delay: 20 }),
      a("y", { trigger: "withPrevious", delay: 30 }),
      a("z", { trigger: "afterPrevious", delay: 10, duration: 300 }),
      a("x", { delay: 5, duration: 50 }),
    ]);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toEqual({ items: [], length: 0 });
    expect(starts(steps[1])).toEqual([20, 50, 160]);
    expect(steps[1].length).toBe(460);
    expect(starts(steps[2])).toEqual([5]);
    expect(steps[2].length).toBe(55);
  });

  it("afterPrevious waits for everything so far in the step", () => {
    const steps = buildSteps([
      a("title", { effect: "fly", duration: 1000 }),
      a("sub", { trigger: "withPrevious", duration: 300 }),
      a("body", { trigger: "afterPrevious" }),
    ]);
    expect(starts(steps[1])).toEqual([0, 0, 1000]);
  });

  it("appear lasts 1 ms in the timeline", () => {
    const steps = buildSteps([a("x", { effect: "appear", duration: 500 }), a("y", { trigger: "afterPrevious" })]);
    expect(starts(steps[1])).toEqual([0, 1]);
    expect(steps[1].length).toBe(101);
  });

  it("length is the max end, not the last end", () => {
    const steps = buildSteps([a("x", { duration: 1000 }), a("y", { trigger: "withPrevious", duration: 100 })]);
    expect(steps[1].length).toBe(1000);
  });
});

describe("hiddenAt", () => {
  const s = slide(["x", "y", "still"], [
    a("x"),                                         // step 1: x in
    a("y", { trigger: "withPrevious" }),            // step 1: y in
    a("x", { kind: "emphasis", effect: "pulse" }),  // step 2
    a("x", { kind: "exit" }),                       // step 3: x out
    a("x"),                                         // step 4: x in again
  ]);

  it("hides elements before their entrance", () => {
    expect(hiddenAt(s, 0)).toEqual(new Set(["x", "y"]));
  });
  it("shows after the entrance step; emphasis changes nothing", () => {
    expect(hiddenAt(s, 1)).toEqual(new Set());
    expect(hiddenAt(s, 2)).toEqual(new Set());
  });
  it("exit hides, a later entrance re-shows", () => {
    expect(hiddenAt(s, 3)).toEqual(new Set(["x"]));
    expect(hiddenAt(s, 4)).toEqual(new Set());
  });
  it("step -1 is the state before step 0 plays", () => {
    expect(hiddenAt(slide(["x"], [a("x", { trigger: "afterPrevious" })]), -1)).toEqual(new Set(["x"]));
    expect(hiddenAt(slide(["x"], [a("x", { kind: "exit", trigger: "afterPrevious" })]), -1)).toEqual(new Set());
  });
  it("steps past the end are the final state", () => {
    expect(hiddenAt(s, 99)).toEqual(hiddenAt(s, 4));
    expect(hiddenAt(s, Infinity)).toEqual(new Set());
    expect(hiddenAt(slide(["x"], [a("x", { kind: "exit" })]), Infinity)).toEqual(new Set(["x"]));
  });
  it("auto-step entrances are done at step 0", () => {
    expect(hiddenAt(slide(["x"], [a("x", { trigger: "afterPrevious" })]), 0)).toEqual(new Set());
  });
  it("initial state comes from the first entrance/exit in list order", () => {
    // exit is listed first but the withPrevious entrance finishes first
    const t = slide(["x"], [a("x", { kind: "exit", duration: 1000 }), a("x", { trigger: "withPrevious", duration: 100 })]);
    expect(hiddenAt(t, 0)).toEqual(new Set());
    expect(hiddenAt(t, 1)).toEqual(new Set(["x"]));
  });
  it("exit then entrance across steps", () => {
    const t = slide(["x"], [a("x", { kind: "exit" }), a("x")]);
    expect(hiddenAt(t, 0)).toEqual(new Set());
    expect(hiddenAt(t, 1)).toEqual(new Set(["x"]));
    expect(hiddenAt(t, 2)).toEqual(new Set());
  });
  it("counts click steps", () => {
    expect(stepCount(s)).toBe(4);
    expect(stepCount(slide([], []))).toBe(0);
  });
});

describe("reentering", () => {
  it("flags only an entrance that follows an exit of the same target in the step", () => {
    const [, step] = buildSteps([
      a("x", { kind: "exit" }),
      a("x", { trigger: "afterPrevious" }),
      a("y", { trigger: "withPrevious" }),
      a("x", { kind: "emphasis", effect: "pulse", trigger: "withPrevious" }),
    ]);
    expect(step.items.map((_, i) => reentering(step, i))).toEqual([false, true, false, false]);
  });
});
