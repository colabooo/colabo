// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import type { Element, Slide, Transition } from "../core/model";
import { playTransition } from "./play";

// Each element.animate() call returns a stand-in that records how it was seeked.
type Fake = { keyframes: Keyframe[]; options: KeyframeAnimationOptions; paused: boolean; currentTime: number | null };
function stage(prev: Slide, next: Slide) {
  const made: Fake[] = [];
  const layer = (s: Slide) => {
    const root = document.createElement("div");
    root.innerHTML = `<div><div class="bg"></div>${s.elements.map((e) => `<div data-el-id="${e.id}"><div data-anim-for="${e.id}"></div></div>`).join("")}</div>`;
    return root;
  };
  const from = layer(prev), to = layer(next);
  document.body.append(from, to);
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (keyframes, options) {
    const f: Fake = { keyframes: keyframes as Keyframe[], options: options as KeyframeAnimationOptions, paused: false, currentTime: null };
    made.push(f);
    return {
      pause: () => (f.paused = true),
      set currentTime(v: number) { f.currentTime = v; },
      finished: new Promise(() => {}), // a paused animation never finishes
      playState: "paused",
      finish: () => {},
    } as unknown as globalThis.Animation;
  });
  return { from, to, made };
}
const box = (id: string, name: string, x: number): Element => ({ id, name, type: "shape", geometry: "rect", x, y: 0, w: 10, h: 10 });
const slide = (elements: Element[], transition: Transition): Slide => ({ id: "s", background: "bg", notes: "", elements, animations: [], transition });

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it.each([
  ["morph", { effect: "morph", duration: 700 }, 0.25, 175],
  ["fade", { effect: "fade", duration: 400 }, 0.5, 200],
  ["push", { effect: "push", duration: 400, from: "right" }, 0.75, 300],
  ["wipe", { effect: "wipe", duration: 400, from: "left" }, 1, 400],
] as const)("at: the %s animations the presenter plays, paused at that share of the duration", async (_, t, at, ms) => {
  const prev = slide([box("a", "x", 0)], { effect: "none", duration: 0 }), next = slide([box("b", "x", 100)], t as Transition);
  const { from, to, made } = stage(prev, next);
  await playTransition({ from, to }, next.transition, prev, next, { at }); // resolves without waiting for the end
  expect(made.length).toBeGreaterThan(0);
  for (const a of made) {
    expect(a.paused).toBe(true);
    expect(a.currentTime).toBe(ms);
    expect(a.options.duration).toBe(t.duration);
  }
});
