import { DEFAULT_FROM, SLIDE_H, SLIDE_W, type Animation, type Effect, type From, type Transition } from "../core/model";

type Box = { x: number; y: number; w: number; h: number; rotation?: number };
const r6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0; // no -0, no e-notation

// clip-path that hides everything, opening from the `from` side (inset is top right bottom left).
const CLOSED: Record<From, string> = {
  left: "inset(0 100% 0 0)",
  right: "inset(0 0 0 100%)",
  top: "inset(0 0 100% 0)",
  bottom: "inset(100% 0 0 0)",
};
const OPEN = "inset(0 0 0 0)";

// Distance that puts the rotated element's bounding box just off the slide, expressed in the
// element's own (rotated about its centre) frame, since the frames run on an inner node.
function offCanvas(from: From, b: Box): string {
  const t = ((b.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  const hw = (Math.abs(b.w * cos) + Math.abs(b.h * sin)) / 2;
  const hh = (Math.abs(b.w * sin) + Math.abs(b.h * cos)) / 2;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const [dx, dy] = {
    left: [-(cx + hw), 0],
    right: [SLIDE_W - (cx - hw), 0],
    top: [0, -(cy + hh)],
    bottom: [0, SLIDE_H - (cy - hh)],
  }[from];
  // R(-rotation) · (dx, dy)
  return `translate(${r6(dx * cos + dy * sin)}px, ${r6(-dx * sin + dy * cos)}px)`;
}

// One row per effect. Entrance/exit rows give the entrance frames (exit = reversed);
// emphasis rows are played as-is. Never includes the element's own rotation: playback
// animates an inner wrapper.
export const EFFECTS = {
  appear: { frames: () => [{ opacity: 0 }, { opacity: 1 }] },
  fade: { frames: () => [{ opacity: 0 }, { opacity: 1 }] },
  fly: {
    frames: (a, b) => [
      { offset: 0, transform: offCanvas(a.from ?? DEFAULT_FROM.animation.fly, b), opacity: 0 },
      { offset: 0.3, opacity: 1 },
      { offset: 1, transform: "translate(0px, 0px)", opacity: 1 },
    ],
  },
  wipe: { frames: (a) => [{ clipPath: CLOSED[a.from ?? DEFAULT_FROM.animation.wipe] }, { clipPath: OPEN }] },
  zoom: { frames: () => [{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }] },
  float: { frames: () => [{ transform: "translateY(40px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }] },
  pulse: { frames: () => [{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }] },
  spin: { frames: () => [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }] },
  grow: { frames: () => [{ transform: "scale(1)" }, { transform: "scale(1.15)" }] },
} satisfies Record<Effect, { frames: (a: Animation, box: Box) => Keyframe[] }>;

const EASING = { entrance: "cubic-bezier(0.2, 0.8, 0.2, 1)", exit: "cubic-bezier(0.4, 0, 1, 1)", emphasis: "ease-in-out" };

/** Played length in ms; appear is 1 ms (not 0) so every engine still fires `finish`. */
export const playDuration = (a: Animation): number => (a.effect === "appear" ? 1 : a.duration);

/** Emphasis is composited "add" so stacked grow/pulse/spin compose instead of replacing each other. */
export function keyframes(
  a: Animation,
  box: Box,
): { frames: Keyframe[]; easing: string; duration: number; fill: FillMode; composite: CompositeOperation } {
  const frames: Keyframe[] = EFFECTS[a.effect].frames(a, box);
  const fill: FillMode = a.kind !== "emphasis" ? "both" : a.effect === "grow" ? "forwards" : "none";
  return {
    frames: a.kind === "exit" ? frames.reverse().map((f) => (f.offset == null ? f : { ...f, offset: 1 - f.offset })) : frames,
    easing: EASING[a.kind],
    duration: playDuration(a),
    fill,
    composite: a.kind === "emphasis" ? "add" : "replace",
  };
}

const AXIS: Record<From, [string, string]> = { left: ["X", "-"], right: ["X", ""], top: ["Y", "-"], bottom: ["Y", ""] };
const flipSign = (s: string) => (s === "-" ? "" : "-");

export function transitionFrames(t: Transition): { out: Keyframe[]; in: Keyframe[]; easing: string } {
  const easing = "cubic-bezier(0.4, 0, 0.2, 1)";
  switch (t.effect) {
    case "fade":
      // Old slide stays opaque underneath; only the new one fades in.
      return { out: [{ opacity: 1 }, { opacity: 1 }], in: [{ opacity: 0 }, { opacity: 1 }], easing };
    case "push": {
      // New slide enters from `from`; old one leaves to the opposite side.
      const [ax, s] = AXIS[t.from ?? DEFAULT_FROM.transition.push];
      return {
        out: [{ transform: `translate${ax}(0)` }, { transform: `translate${ax}(${flipSign(s)}100%)` }],
        in: [{ transform: `translate${ax}(${s}100%)` }, { transform: `translate${ax}(0)` }],
        easing,
      };
    }
    case "wipe":
      return { out: [{ opacity: 1 }, { opacity: 1 }], in: [{ clipPath: CLOSED[t.from ?? DEFAULT_FROM.transition.wipe] }, { clipPath: OPEN }], easing };
    default:
      throw new Error(`transition '${t.effect}' has no keyframes`);
  }
}
