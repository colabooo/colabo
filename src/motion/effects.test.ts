import { describe, expect, it } from "vitest";
import { EFFECTS_BY_KIND, SLIDE_H, SLIDE_W, type Animation, type From } from "../core/model";
import { keyframes, transitionFrames } from "./effects";

const box = { x: 100, y: 50, w: 200, h: 100 };
const anim = (p: Partial<Animation>): Animation => ({
  id: "a", target: "e", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p,
});
const ALLOWED = new Set(["offset", "opacity", "transform", "clipPath", "easing"]);
const translate = (t: unknown) => (String(t).match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/) ?? []).slice(1).map(Number);

describe("keyframes", () => {
  it("only animates transform, opacity and clip-path", () => {
    for (const kind of ["entrance", "exit", "emphasis"] as const)
      for (const effect of EFFECTS_BY_KIND[kind])
        for (const from of [undefined, "left", "right", "top", "bottom"] as const) {
          const { frames } = keyframes(anim({ kind, effect, from }), box);
          expect(frames.length).toBeGreaterThanOrEqual(2);
          for (const f of frames) for (const k of Object.keys(f)) expect(ALLOWED, `${kind}/${effect}: ${k}`).toContain(k);
        }
  });

  it("exit is the entrance reversed with mirrored offsets", () => {
    for (const effect of EFFECTS_BY_KIND.entrance) {
      const enter = keyframes(anim({ effect, from: "top" }), box).frames;
      const exit = keyframes(anim({ effect, kind: "exit", from: "top" }), box).frames;
      expect(exit).toEqual([...enter].reverse().map((f) => (f.offset == null ? f : { ...f, offset: 1 - f.offset })));
    }
  });

  it("fly starts fully off-canvas on the from side", () => {
    const off: Record<From, (dx: number, dy: number) => boolean> = {
      left: (dx) => box.x + box.w + dx <= 0,
      right: (dx) => box.x + dx >= SLIDE_W,
      top: (_, dy) => box.y + box.h + dy <= 0,
      bottom: (_, dy) => box.y + dy >= SLIDE_H,
    };
    for (const from of ["left", "right", "top", "bottom"] as const) {
      const { frames } = keyframes(anim({ effect: "fly", from }), box);
      const [dx, dy] = translate(frames[0].transform);
      expect(off[from](dx, dy), from).toBe(true);
      expect(translate(frames.at(-1)!.transform)).toEqual([0, 0]);
    }
  });

  it("wipe from left opens the clip from the left", () => {
    const { frames } = keyframes(anim({ effect: "wipe", from: "left" }), box);
    expect(frames[0].clipPath).toBe("inset(0 100% 0 0)");
    expect(frames.at(-1)!.clipPath).toBe("inset(0 0 0 0)");
  });

  it("easing, duration and fill per kind", () => {
    expect(keyframes(anim({}), box)).toMatchObject({ easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", duration: 500, fill: "both" });
    expect(keyframes(anim({ kind: "exit" }), box)).toMatchObject({ easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "both" });
    expect(keyframes(anim({ kind: "emphasis", effect: "pulse" }), box)).toMatchObject({ easing: "ease-in-out", fill: "none" });
    expect(keyframes(anim({ kind: "emphasis", effect: "grow" }), box).fill).toBe("forwards");
    expect(keyframes(anim({ effect: "appear", duration: 800 }), box).duration).toBe(1);
  });
});

describe("transitionFrames", () => {
  it("push is mirrored per side", () => {
    expect(transitionFrames({ effect: "push", duration: 400, from: "right" })).toMatchObject({
      out: [{ transform: "translateX(0)" }, { transform: "translateX(-100%)" }],
      in: [{ transform: "translateX(100%)" }, { transform: "translateX(0)" }],
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    });
    expect(transitionFrames({ effect: "push", duration: 400, from: "left" })).toMatchObject({
      out: [{ transform: "translateX(0)" }, { transform: "translateX(100%)" }],
      in: [{ transform: "translateX(-100%)" }, { transform: "translateX(0)" }],
    });
    expect(transitionFrames({ effect: "push", duration: 400, from: "bottom" }).in[0].transform).toBe("translateY(100%)");
    expect(transitionFrames({ effect: "push", duration: 400, from: "top" }).out[1].transform).toBe("translateY(100%)");
  });

  it("fade and wipe", () => {
    expect(transitionFrames({ effect: "fade", duration: 400 })).toMatchObject({
      out: [{ opacity: 1 }, { opacity: 0 }], in: [{ opacity: 0 }, { opacity: 1 }],
    });
    expect(transitionFrames({ effect: "wipe", duration: 400, from: "left" }).in[0].clipPath).toBe("inset(0 100% 0 0)");
  });

  it("none and morph throw", () => {
    expect(() => transitionFrames({ effect: "none", duration: 0 })).toThrow();
    expect(() => transitionFrames({ effect: "morph", duration: 400 })).toThrow();
  });
});
