import { describe, expect, it } from "vitest";
import { endKey, home, next, prev, type Nav } from "./nav";

const counts = [2, 0, 1]; // click steps per slide
const at = (slide: number, done: number, end = false): Nav => ({ slide, done, end });

describe("next", () => {
  it("finishes a running animation and goes nowhere", () => {
    expect(next(at(0, 0), counts, true)).toEqual({ nav: at(0, 0), effect: { kind: "finish" } });
  });
  it("plays the following click step, keeping done as the last finished step", () => {
    expect(next(at(0, 0), counts, false)).toEqual({ nav: at(0, 0), effect: { kind: "step", step: 1 } });
    expect(next(at(0, 1), counts, false)).toEqual({ nav: at(0, 1), effect: { kind: "step", step: 2 } });
  });
  it("a skipped transition leaves step 0 to the next press", () => {
    expect(next(at(1, -1), counts, false)).toEqual({ nav: at(1, -1), effect: { kind: "step", step: 0 } });
  });
  it("after the last step goes to the next slide through its transition", () => {
    expect(next(at(0, 2), counts, false)).toEqual({ nav: at(1, -1), effect: { kind: "transition", from: 0 } });
  });
  it("after the last slide shows the end screen, then exits", () => {
    const r = next(at(2, 1), counts, false);
    expect(r).toEqual({ nav: at(2, 1, true), effect: { kind: "render" } });
    expect(next(r.nav, counts, false)).toEqual({ nav: r.nav, effect: { kind: "exit" } });
  });
});

describe("prev", () => {
  it("goes back one step", () => {
    expect(prev(at(0, 2), counts, false)).toEqual({ nav: at(0, 1), effect: { kind: "jump" } });
  });
  it("while a step plays, lands on the last finished step", () => {
    expect(prev(at(0, 1), counts, true)).toEqual({ nav: at(0, 1), effect: { kind: "jump" } });
    expect(prev(at(0, 0), counts, true)).toEqual({ nav: at(0, 0), effect: { kind: "jump" } });
  });
  it("while a transition or step 0 plays (done -1), goes to the previous slide's final state", () => {
    expect(prev(at(1, -1), counts, true)).toEqual({ nav: at(0, 2), effect: { kind: "jump" } });
  });
  it("at a slide's start goes to the previous slide's final state", () => {
    expect(prev(at(2, 0), counts, false)).toEqual({ nav: at(1, 0), effect: { kind: "jump" } });
  });
  it("does nothing at the very start", () => {
    expect(prev(at(0, 0), counts, false)).toEqual({ nav: at(0, 0), effect: { kind: "none" } });
    expect(prev(at(0, -1), counts, true)).toEqual({ nav: at(0, -1), effect: { kind: "none" } });
  });
  it("from the end screen returns to the last slide's final state", () => {
    expect(prev(at(2, 1, true), counts, false)).toEqual({ nav: at(2, 1), effect: { kind: "jump" } });
  });
});

describe("home / end", () => {
  it("jump to the first / last slide's final state", () => {
    expect(home(counts)).toEqual({ nav: at(0, 2), effect: { kind: "jump" } });
    expect(endKey(counts)).toEqual({ nav: at(2, 1), effect: { kind: "jump" } });
  });
});
