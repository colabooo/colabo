// Policy: app motion = the PowerPoint preset we export; values come from the cited captures (see the
// EFFECTS table). Each row holds both the keyframes the app plays and the PPTX nodes it exports, built from
// the same constants. None of the captured presets carries accel/decel on its cTns, so every effect is linear
// in PowerPoint and therefore linear here, and the export writes no accel/decel.
// Frames animate transform, opacity and clip-path only, with one exception: pulse's opacity dip is a
// `filter: opacity()`, because emphasis composites additively and WebKit (WKWebView, the macOS app) clamps
// additive negative opacity, while an added filter composes.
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

// A slide-space offset expressed in the element's own (rotated about its centre) frame, since the
// frames run on an inner node: R(-rotation) · (dx, dy).
function slideTranslate(dx: number, dy: number, b: Box): string {
  const t = ((b.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  return `translate(${r6(dx * cos + dy * sin)}px, ${r6(-dx * sin + dy * cos)}px)`;
}

// Distance that puts the rotated element's bounding box just off the slide.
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
  return slideTranslate(dx, dy, b);
}

// Shared by keyframes and export. Float In/Out: 10% of the slide height ("#ppt_y+.1"). Pulse: scale 105%
// over half the duration and back (autoRev), plus a fade-out filter whose tmFilter maps time to progress.
// Grow/Shrink: our 115% (PowerPoint's default is 150%); Spin: one full turn.
const FLOAT = 0.1;
const PULSE = 1.05;
const PULSE_DIP: [t: number, progress: number][] = [[0, 0], [0.2, 0.5], [0.8, 0.5], [1, 0]];
const GROW = 1.15;
const pct = (scale: number) => Math.round(scale * 100000);

/** Behaviour-node builders handed to a row's `pptx.nodes` (src/export/pptx/timing.ts implements them for the
 * animation's kind, target and duration). `away` is the entrance's start value written with `#` (the shape's own
 * value); an exit runs it backwards without the `#`, as PowerPoint's "out" presets do. */
export type PptxNodes = {
  filter(name: string, opts?: { transition?: "in" | "out"; tmFilter?: string }): string;
  anim(attr: "ppt_x" | "ppt_y" | "ppt_w" | "ppt_h", away: string | number, additive?: boolean): string;
  scale(by: number, opts?: { autoRev?: boolean }): string;
  rot(by: number): string;
};
type Pptx = { id: number; subtype?: (from: From, kind: Animation["kind"]) => number; nodes: (b: PptxNodes, from: From) => string[] };

// PowerPoint presetSubtype for an edge: a bitmask naming the edge the shape enters from / leaves by
// (1 top, 2 right, 4 bottom, 8 left), the same for entrance and exit (LibreOffice convert_subtype table).
const EDGE: Record<From, number> = { top: 1, right: 2, bottom: 4, left: 8 };
// Off-slide start of a fly: the shape's centre half its size beyond the edge (PowerPoint "Fly In").
const FLY: Record<From, [x: string, y: string]> = {
  top: ["#ppt_x", "0-#ppt_h/2"],
  bottom: ["#ppt_x", "1+#ppt_h/2"],
  left: ["0-#ppt_w/2", "#ppt_y"],
  right: ["1+#ppt_w/2", "#ppt_y"],
};
// wipe(dir) names the edge the wipe starts at for up/down and left/right alike: PowerPoint saves "From
// Bottom" (subtype 4) as wipe(down), and LibreOffice maps wipe(down) to barWipe topToBottom reversed
// (= from bottom) and wipe(left) to leftToRight forward (= from left).
const WIPE: Record<From, string> = { top: "up", bottom: "down", left: "left", right: "right" };

// One row per effect. Entrance/exit rows give the entrance frames (exit = reversed);
// emphasis rows are played as-is. Never includes the element's own rotation: playback
// animates an inner wrapper.
//
// `pptx`: the PowerPoint preset (presetID, presetSubtype, behaviour nodes) each effect exports as. Exit is
// PowerPoint's "out" variant of the same preset id. Sources:
// - PowerPoint-saved timing XML, one preset per file (Mac PowerPoint 16 captures, default options):
//   https://github.com/office-kit/pptx/tree/main/test/fixtures/native/animations
//   (entrance/01-appear, 05-fly-in, 13-wipe, 15-fade, 17-zoom, 19-float-in; exit/38-disappear, 40-fly-out,
//   48-wipe, 50-fade, 52-zoom, 55-float-out; emphasis/74-grow-shrink, 76-spin, 87-pulse)
// - LibreOffice's PowerPoint preset table (presetClass + presetID → its own preset names), subtype table and
//   wipe filter table: https://github.com/LibreOffice/core/blob/master/oox/source/ppt/commontimenodecontext.cxx,
//   https://github.com/LibreOffice/core/blob/master/oox/source/ppt/pptfilterhelpers.cxx
// zoom → "Zoom" (53, fade + scale from 0; subtype 16 in / 32 out), float → "Float In"/"Float Out" (42),
// pulse → "Pulse" (26), spin → "Spin" (8), grow → "Grow/Shrink" (6). Values match the captures except grow, which is our 1.15 (PowerPoint: 1.5).
export const EFFECTS = {
  appear: { frames: () => [{ opacity: 0 }, { opacity: 1 }], pptx: { id: 1, nodes: () => [] } },
  fade: { frames: () => [{ opacity: 0 }, { opacity: 1 }], pptx: { id: 10, nodes: (b) => [b.filter("fade")] } },
  fly: {
    frames: (a, b) => [
      { transform: offCanvas(a.from ?? DEFAULT_FROM.animation.fly, b) },
      { transform: "translate(0px, 0px)" },
    ],
    pptx: { id: 2, subtype: (f) => EDGE[f], nodes: (b, f) => [b.anim("ppt_x", FLY[f][0], true), b.anim("ppt_y", FLY[f][1], true)] },
  },
  wipe: {
    frames: (a) => [{ clipPath: CLOSED[a.from ?? DEFAULT_FROM.animation.wipe] }, { clipPath: OPEN }],
    pptx: { id: 22, subtype: (f) => EDGE[f], nodes: (b, f) => [b.filter(`wipe(${WIPE[f]})`)] },
  },
  zoom: {
    frames: () => [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }],
    pptx: { id: 53, subtype: (_, k) => (k === "exit" ? 32 : 16), nodes: (b) => [b.anim("ppt_w", 0), b.anim("ppt_h", 0), b.filter("fade")] },
  },
  float: {
    frames: (_, b) => [{ transform: slideTranslate(0, FLOAT * SLIDE_H, b), opacity: 0 }, { transform: slideTranslate(0, 0, b), opacity: 1 }],
    pptx: { id: 42, nodes: (b) => [b.filter("fade"), b.anim("ppt_x", "#ppt_x"), b.anim("ppt_y", `#ppt_y+${String(FLOAT).replace(/^0/, "")}`)] },
  },
  pulse: {
    frames: () =>
      [...PULSE_DIP.map(([t]) => t), 0.5]
        .sort((x, y) => x - y)
        .map((t) => {
          const dip = PULSE_DIP.find(([d]) => d === t);
          return { offset: t, transform: `scale(${r6(1 + (PULSE - 1) * (1 - Math.abs(1 - 2 * t)))})`, ...(dip && { filter: `opacity(${1 - dip[1]})` }) };
        }),
    pptx: {
      id: 26,
      nodes: (b) => [
        b.filter("fade", { transition: "out", tmFilter: PULSE_DIP.map((p) => p.map((v) => String(v).replace(/^0\./, ".")).join(", ")).join("; ") }),
        b.scale(pct(PULSE), { autoRev: true }),
      ],
    },
  },
  spin: { frames: () => [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], pptx: { id: 8, nodes: (b) => [b.rot(21600000)] } },
  grow: { frames: () => [{ transform: "scale(1)" }, { transform: `scale(${GROW})` }], pptx: { id: 6, nodes: (b) => [b.scale(pct(GROW))] } },
} satisfies Record<Effect, { frames: (a: Animation, box: Box) => Keyframe[]; pptx: Pptx }>;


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
    easing: "linear", // the captured presets have no accel/decel (see header)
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
