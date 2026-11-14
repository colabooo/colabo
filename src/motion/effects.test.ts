import { describe, expect, it } from "vitest";
import { EFFECTS_BY_KIND, SLIDE_H, SLIDE_W, type Animation, type From } from "../core/model";
import { keyframes, transitionFrames } from "./effects";

const box = { x: 100, y: 50, w: 200, h: 100 };
const anim = (p: Partial<Animation>): Animation => ({
  id: "a", target: "e", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p,
});
const ALLOWED = new Set(["offset", "opacity", "transform", "clipPath", "easing"]);
const translate = (t: unknown) => (String(t).match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/) ?? []).slice(1).map(Number);
const rot = ([x, y]: number[], deg: number) => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

describe("keyframes", () => {
  it("only animates transform, opacity and clip-path", () => {
    for (const kind of ["entrance", "exit", "emphasis"] as const)
      for (const effect of EFFECTS_BY_KIND[kind])
        for (const from of [undefined, "left", "right", "top", "bottom"] as const) {
          const { frames } = keyframes(anim({ kind, effect, from }), box);
          expect(frames.length).toBeGreaterThanOrEqual(2);
          // The one exception: pulse's opacity dip is a filter (see effects.ts header).
          const allowed = effect === "pulse" ? new Set([...ALLOWED, "filter"]) : ALLOWED;
          for (const f of frames) for (const k of Object.keys(f)) expect(allowed, `${kind}/${effect}: ${k}`).toContain(k);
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

  it("fly for a rotated element: vector is in the rotated frame, AABB starts off-canvas", () => {
    for (const rotation of [90, 30])
      for (const from of ["left", "right", "top", "bottom"] as const) {
        const b = { ...box, rotation };
        const v = translate(keyframes(anim({ effect: "fly", from }), b).frames[0].transform);
        const [dx, dy] = rot(v, rotation); // inner translate seen in slide space
        const r = (rotation * Math.PI) / 180;
        const hw = (Math.abs(b.w * Math.cos(r)) + Math.abs(b.h * Math.sin(r))) / 2;
        const hh = (Math.abs(b.w * Math.sin(r)) + Math.abs(b.h * Math.cos(r))) / 2;
        const cx = b.x + b.w / 2 + dx, cy = b.y + b.h / 2 + dy;
        const eps = 0.01;
        const off = { left: cx + hw <= eps, right: cx - hw >= SLIDE_W - eps, top: cy + hh <= eps, bottom: cy - hh >= SLIDE_H - eps }[from];
        expect(off, `${rotation}/${from}`).toBe(true);
      }
    // 90deg from left: slide-space (-250, 0) becomes (0, 250) in the element frame.
    expect(translate(keyframes(anim({ effect: "fly", from: "left" }), { ...box, rotation: 90 }).frames[0].transform)).toEqual([0, 250]);
  });

  it("emphasis composes additively", () => {
    expect(keyframes(anim({ kind: "emphasis", effect: "grow" }), box).composite).toBe("add");
    expect(keyframes(anim({}), box).composite).toBe("replace");
  });

  it("missing from uses the model defaults", () => {
    expect(keyframes(anim({ effect: "wipe" }), box).frames[0].clipPath).toBe("inset(100% 0 0 0)");
    expect(translate(keyframes(anim({ effect: "fly" }), box).frames[0].transform)).toEqual([0, SLIDE_H - box.y]);
  });

  it("wipe from left opens the clip from the left", () => {
    const { frames } = keyframes(anim({ effect: "wipe", from: "left" }), box);
    expect(frames[0].clipPath).toBe("inset(0 100% 0 0)");
    expect(frames.at(-1)!.clipPath).toBe("inset(0 0 0 0)");
  });

  it("linear easing (the captured presets carry no accel/decel), duration and fill per kind", () => {
    expect(keyframes(anim({}), box)).toMatchObject({ easing: "linear", duration: 500, fill: "both" });
    expect(keyframes(anim({ kind: "exit" }), box)).toMatchObject({ easing: "linear", fill: "both" });
    expect(keyframes(anim({ kind: "emphasis", effect: "pulse" }), box)).toMatchObject({ easing: "linear", fill: "none" });
    expect(keyframes(anim({ kind: "emphasis", effect: "grow" }), box).fill).toBe("forwards");
    expect(keyframes(anim({ effect: "appear", duration: 800 }), box).duration).toBe(1);
  });

  it("fly only moves, like PowerPoint's Fly In (no fade)", () => {
    for (const f of keyframes(anim({ effect: "fly", from: "left" }), box).frames) expect(f.opacity).toBeUndefined();
  });

  it("zoom scales from 0 while fading in, like PowerPoint's Zoom", () => {
    expect(keyframes(anim({ effect: "zoom" }), box).frames).toEqual([
      { transform: "scale(0)", opacity: 0 },
      { transform: "scale(1)", opacity: 1 },
    ]);
  });

  it("float rises 10% of the slide height while fading in, like Float In, in the element's frame", () => {
    expect(keyframes(anim({ effect: "float" }), box).frames).toEqual([
      { transform: "translate(0px, 72px)", opacity: 0 },
      { transform: "translate(0px, 0px)", opacity: 1 },
    ]);
    // Rotated 90deg: slide-space (0, 72) is (72, 0) in the element frame.
    expect(translate(keyframes(anim({ effect: "float" }), { ...box, rotation: 90 }).frames[0].transform)).toEqual([72, 0]);
  });

  it("pulse is PowerPoint's Pulse: scale to 1.05 and back (autoRev), opacity dip from the tmFilter", () => {
    // tmFilter "0, 0; .2, .5; .8, .5; 1, 0" on a fade-out: opacity 1 → 0.5 by 20%, held to 80%, back to 1.
    // The dip is a filter (additive opacity is clamped in WebKit; an added filter composes).
    expect(keyframes(anim({ kind: "emphasis", effect: "pulse" }), box).frames).toEqual([
      { offset: 0, transform: "scale(1)", filter: "opacity(1)" },
      { offset: 0.2, transform: "scale(1.02)", filter: "opacity(0.5)" },
      { offset: 0.5, transform: "scale(1.05)" },
      { offset: 0.8, transform: "scale(1.02)", filter: "opacity(0.5)" },
      { offset: 1, transform: "scale(1)", filter: "opacity(1)" },
    ]);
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
      out: [{ opacity: 1 }, { opacity: 1 }], in: [{ opacity: 0 }, { opacity: 1 }],
    });
    expect(transitionFrames({ effect: "wipe", duration: 400, from: "left" }).in[0].clipPath).toBe("inset(0 100% 0 0)");
  });

  it("none and morph throw", () => {
    expect(() => transitionFrames({ effect: "none", duration: 0 })).toThrow();
    expect(() => transitionFrames({ effect: "morph", duration: 400 })).toThrow();
  });
});
