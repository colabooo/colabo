import type { Slide, Transition } from "../core/model";
import { keyframes, transitionFrames } from "./effects";
import { flip, morphPairs, textMorph } from "./morph";
import { buildSteps, hiddenAt, reentering } from "./timeline";

type Opts = { signal?: AbortSignal };

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const REDUCED_MS = 150;
const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const FADE_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

const node = (root: HTMLElement, attr: "data-el-id" | "data-anim-for", id: string) =>
  root.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`);

// Waits for every animation; an abort jumps them all to their end state.
async function settle(anims: globalThis.Animation[], signal?: AbortSignal) {
  const finish = () => anims.forEach((a) => a.playState !== "idle" && a.finish());
  if (signal?.aborted) finish();
  else signal?.addEventListener("abort", finish, { once: true });
  await Promise.all(anims.map((a) => a.finished.catch(() => {})));
  signal?.removeEventListener("abort", finish);
}

/**
 * Plays click step `index` of `slide` on a rendered SlideView. Every entrance target is made visible
 * up front (its fill holds the first frame); afterwards every touched element's visibility is set to
 * hiddenAt(slide, index), whether the step ran out or was finished early. Reduced motion: every
 * entrance/exit becomes a 150 ms fade, all starting together; emphasis is skipped.
 * With `at` the step is left paused `at` ms in, and visibility is not settled. `full`: reduced motion does not apply.
 */
export async function playStep(root: HTMLElement, slide: Slide, index: number, opts: Opts & { at?: number; full?: boolean } = {}): Promise<void> {
  const reduce = !opts.full && prefersReducedMotion();
  const step = buildSteps(slide.animations)[index];
  const anims: globalThis.Animation[] = [];
  const targets = new Set(step.items.map((it) => it.anim.target));
  for (const { anim: a } of step.items) {
    const outer = node(root, "data-el-id", a.target);
    if (outer && a.kind === "entrance") outer.style.visibility = "visible";
  }
  for (const [i, { anim: a, start }] of step.items.entries()) {
    const el = slide.elements.find((e) => e.id === a.target);
    const inner = node(root, "data-anim-for", a.target);
    if (!el || !inner || (reduce && a.kind === "emphasis")) continue;
    const k = reduce
      ? { frames: a.kind === "exit" ? FADE_OUT : FADE_IN, duration: REDUCED_MS, easing: "linear", fill: "both" as FillMode, composite: "replace" as CompositeOperation }
      : keyframes(a, el);
    // A re-entrance must not show its first frame while the earlier exit is still playing.
    const fill = reentering(step, i) ? "forwards" : k.fill;
    anims.push(inner.animate(k.frames, { duration: k.duration, delay: reduce ? 0 : start, easing: k.easing, fill, composite: k.composite }));
  }
  // `at` (ms from the step's start) leaves every animation paused there, for a still of that frame (video export).
  if (opts.at !== undefined) {
    for (const a of anims) { a.pause(); a.currentTime = opts.at; }
    return;
  }
  await settle(anims, opts.signal);
  const hidden = hiddenAt(slide, index);
  for (const id of targets) {
    const outer = node(root, "data-el-id", id);
    if (outer) outer.style.visibility = hidden.has(id) ? "hidden" : "visible";
  }
}

const MORPH_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

/**
 * Animates from one slide to the next. `from`/`to` are two stacked layers of the same size, each
 * holding a SlideView (`to` above `from` in DOM order); the caller removes `from` afterwards.
 * `at` (0–1) instead leaves every animation paused at that share of the duration, for a still of the frame.
 */
export async function playTransition(stage: { from: HTMLElement; to: HTMLElement }, t: Transition, prev: Slide, next: Slide, opts: Opts & { at?: number; full?: boolean } = {}): Promise<void> {
  if (t.effect === "none") return;
  const reduce = !opts.full && prefersReducedMotion();
  const timing: KeyframeAnimationOptions = { duration: reduce ? REDUCED_MS : t.duration, fill: "forwards" };
  let anims: globalThis.Animation[];
  if (t.effect === "morph" && !reduce) anims = morph(stage, prev, next, { ...timing, easing: MORPH_EASING });
  else {
    const f = transitionFrames(reduce ? { effect: "fade", duration: REDUCED_MS } : t);
    anims = [stage.from.animate(f.out, { ...timing, easing: f.easing }), stage.to.animate(f.in, { ...timing, easing: f.easing })];
  }
  if (opts.at !== undefined) {
    for (const a of anims) {
      a.pause();
      a.currentTime = opts.at * (timing.duration as number);
    }
    return;
  }
  await settle(anims, opts.signal);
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
    const inner = node(to, "data-anim-for", n.id);
    const outer = node(to, "data-el-id", n.id);
    // Text keeps its glyph proportions; a rewrapped or changed text cross-fades with its old copy on top.
    const t = p.type === "text" && n.type === "text" ? textMorph(p, n) : null;
    if (t?.crossfade) {
      const was = node(from, "data-anim-for", p.id);
      if (inner) anims.push(inner.animate(t.to, timing));
      if (old && was && shown) {
        old.style.visibility = "visible";
        anims.push(was.animate(t.from, timing));
      }
      continue;
    }
    const f = flip(p, n);
    if (inner) anims.push(inner.animate(t ? t.to : f.transform, timing));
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
