import type { Slide, Transition } from "../core/model";
import { keyframes, transitionFrames } from "./effects";
import { flip, morphPairs } from "./morph";
import type { Step } from "./timeline";

type Opts = { signal?: AbortSignal };

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const REDUCED_MS = 150;
const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const FADE_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

const node = (root: HTMLElement, attr: "data-el-id" | "data-anim-for", id: string) =>
  root.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`);

// Waits for every animation; an abort jumps them all to their end state.
async function settle(anims: globalThis.Animation[], done: Promise<unknown>[], signal?: AbortSignal) {
  const finish = () => anims.forEach((a) => a.playState !== "idle" && a.finish());
  if (signal?.aborted) finish();
  else signal?.addEventListener("abort", finish, { once: true });
  await Promise.all(done);
  signal?.removeEventListener("abort", finish);
}

/**
 * Plays one click step on a rendered SlideView. Entrance targets are made visible as they start
 * (they render hidden), exit targets are hidden once their animation ends. Reduced motion: every
 * entrance/exit becomes a 150 ms fade, all starting together; emphasis is skipped.
 */
export async function playStep(root: HTMLElement, slide: Slide, step: Step, opts: Opts = {}): Promise<void> {
  const reduce = prefersReducedMotion();
  const anims: globalThis.Animation[] = [];
  const done: Promise<unknown>[] = [];
  for (const { anim: a, start } of step.items) {
    const el = slide.elements.find((e) => e.id === a.target);
    const outer = node(root, "data-el-id", a.target);
    const inner = node(root, "data-anim-for", a.target);
    if (!el || !outer || !inner || (reduce && a.kind === "emphasis")) continue;
    const k = reduce
      ? { frames: a.kind === "exit" ? FADE_OUT : FADE_IN, duration: REDUCED_MS, easing: "linear", fill: "both" as FillMode, composite: "replace" as CompositeOperation }
      : keyframes(a, el);
    if (a.kind === "entrance") outer.style.visibility = "visible";
    const anim = inner.animate(k.frames, { duration: k.duration, delay: reduce ? 0 : start, easing: k.easing, fill: k.fill, composite: k.composite });
    anims.push(anim);
    done.push(anim.finished.then(() => void (a.kind === "exit" && (outer.style.visibility = "hidden")), () => {}));
  }
  await settle(anims, done, opts.signal);
}

const MORPH_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

/**
 * Animates from one slide to the next. `from`/`to` are two stacked layers of the same size, each
 * holding a SlideView (`to` above `from` in DOM order); the caller removes `from` afterwards.
 */
export async function playTransition(stage: { from: HTMLElement; to: HTMLElement }, t: Transition, prev: Slide, next: Slide, opts: Opts = {}): Promise<void> {
  if (t.effect === "none") return;
  const reduce = prefersReducedMotion();
  const timing: KeyframeAnimationOptions = { duration: reduce ? REDUCED_MS : t.duration, fill: "forwards" };
  let anims: globalThis.Animation[];
  if (t.effect === "morph" && !reduce) anims = morph(stage, prev, next, { ...timing, easing: MORPH_EASING });
  else {
    const f = transitionFrames(reduce ? { effect: "fade", duration: REDUCED_MS } : t);
    anims = [stage.from.animate(f.out, { ...timing, easing: f.easing }), stage.to.animate(f.in, { ...timing, easing: f.easing })];
  }
  await settle(anims, anims.map((a) => a.finished.catch(() => {})), opts.signal);
}

// Paired elements FLIP from their old box in the `to` layer; the `from` layer goes on top showing
// only leaving elements, which fade out, while entering elements fade in.
// ponytail: the slide background switches instantly; crossfade it if decks start using differing backgrounds with morph.
function morph({ from, to }: { from: HTMLElement; to: HTMLElement }, prev: Slide, next: Slide, timing: KeyframeAnimationOptions) {
  const { pairs, leaving, entering } = morphPairs(prev, next);
  from.style.zIndex = "1";
  const bg = from.firstElementChild?.firstElementChild;
  if (bg instanceof HTMLElement) bg.style.background = "transparent";
  const anims: globalThis.Animation[] = [];
  for (const [p, n] of pairs) {
    const old = node(from, "data-el-id", p.id);
    const shown = !!old && getComputedStyle(old).visibility !== "hidden";
    if (old) old.style.visibility = "hidden";
    const f = flip(p, n);
    const inner = node(to, "data-anim-for", n.id);
    const outer = node(to, "data-el-id", n.id);
    if (inner) anims.push(inner.animate(f.transform, timing));
    if (outer) anims.push(outer.animate([{ opacity: shown ? f.opacity[0] : 0 }, { opacity: f.opacity[1] }], timing));
  }
  for (const e of leaving) {
    const n = node(from, "data-anim-for", e.id);
    if (n) anims.push(n.animate(FADE_OUT, timing));
  }
  for (const e of entering) {
    const n = node(to, "data-anim-for", e.id);
    if (n) anims.push(n.animate(FADE_IN, timing));
  }
  return anims;
}
