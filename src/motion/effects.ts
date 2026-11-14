import { SLIDE_H, SLIDE_W, type Animation, type Effect, type From, type Transition } from "../core/model";

type Box = { x: number; y: number; w: number; h: number };

// clip-path that hides everything, opening from the `from` side (inset is top right bottom left).
const CLOSED: Record<From, string> = {
  left: "inset(0 100% 0 0)",
  right: "inset(0 0 0 100%)",
  top: "inset(0 0 100% 0)",
  bottom: "inset(100% 0 0 0)",
};
const OPEN = "inset(0 0 0 0)";

function offCanvas(from: From, b: Box): string {
  const [dx, dy] = {
    left: [-(b.x + b.w), 0],
    right: [SLIDE_W - b.x, 0],
    top: [0, -(b.y + b.h)],
    bottom: [0, SLIDE_H - b.y],
  }[from];
  return `translate(${dx}px, ${dy}px)`;
}

// One row per effect. Entrance/exit rows give the entrance frames (exit = reversed);
// emphasis rows are played as-is. Never includes the element's own rotation: playback
// animates an inner wrapper.
export const EFFECTS = {
  appear: { frames: () => [{ opacity: 0 }, { opacity: 1 }] },
  fade: { frames: () => [{ opacity: 0 }, { opacity: 1 }] },
  fly: {
    frames: (a, b) => [
      { offset: 0, transform: offCanvas(a.from ?? "bottom", b), opacity: 0 },
      { offset: 0.3, opacity: 1 },
      { offset: 1, transform: "translate(0px, 0px)", opacity: 1 },
    ],
  },
  wipe: { frames: (a) => [{ clipPath: CLOSED[a.from ?? "left"] }, { clipPath: OPEN }] },
  zoom: { frames: () => [{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }] },
  float: { frames: () => [{ transform: "translateY(40px)", opacity: 0 }, { transform: "translateY(0)", opacity: 1 }] },
  pulse: { frames: () => [{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }] },
  spin: { frames: () => [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }] },
  grow: { frames: () => [{ transform: "scale(1)" }, { transform: "scale(1.15)" }] },
} satisfies Record<Effect, { frames: (a: Animation, box: Box) => Keyframe[] }>;

const EASING = { entrance: "cubic-bezier(0.2, 0.8, 0.2, 1)", exit: "cubic-bezier(0.4, 0, 1, 1)", emphasis: "ease-in-out" };

/** Played length in ms; appear is 1 ms (not 0) so every engine still fires `finish`. */
export const playDuration = (a: Animation): number => (a.effect === "appear" ? 1 : a.duration);

export function keyframes(a: Animation, box: Box): { frames: Keyframe[]; easing: string; duration: number; fill: FillMode } {
  const frames: Keyframe[] = EFFECTS[a.effect].frames(a, box);
  const fill: FillMode = a.kind !== "emphasis" ? "both" : a.effect === "grow" ? "forwards" : "none";
  return {
    frames: a.kind === "exit" ? frames.reverse().map((f) => (f.offset == null ? f : { ...f, offset: 1 - f.offset })) : frames,
    easing: EASING[a.kind],
    duration: playDuration(a),
    fill,
  };
}

const AXIS: Record<From, [string, string]> = { left: ["X", "-"], right: ["X", ""], top: ["Y", "-"], bottom: ["Y", ""] };
const flipSign = (s: string) => (s === "-" ? "" : "-");

export function transitionFrames(t: Transition): { out: Keyframe[]; in: Keyframe[]; easing: string } {
  const easing = "cubic-bezier(0.4, 0, 0.2, 1)";
  switch (t.effect) {
    case "fade":
      return { out: [{ opacity: 1 }, { opacity: 0 }], in: [{ opacity: 0 }, { opacity: 1 }], easing };
    case "push": {
      // New slide enters from `from`; old one leaves to the opposite side.
      const [ax, s] = AXIS[t.from ?? "right"];
      return {
        out: [{ transform: `translate${ax}(0)` }, { transform: `translate${ax}(${flipSign(s)}100%)` }],
        in: [{ transform: `translate${ax}(${s}100%)` }, { transform: `translate${ax}(0)` }],
        easing,
      };
    }
    case "wipe":
      return { out: [{ opacity: 1 }, { opacity: 1 }], in: [{ clipPath: CLOSED[t.from ?? "left"] }, { clipPath: OPEN }], easing };
    default:
      throw new Error(`transition '${t.effect}' has no keyframes`);
  }
}
