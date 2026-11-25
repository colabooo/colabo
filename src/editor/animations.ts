import { defaultMs, EFFECTS_BY_KIND, type Animation, type Effect, type From, type Slide, type Transition } from "../core/model";

/** A row as the setAnimations op takes it; passing the stored id back keeps it. */
export type AnimInput = Omit<Animation, "id"> & { id?: string };
type TransitionInput = { effect: Transition["effect"]; duration?: number; from?: From };

export const toInputs = (slide: Slide): AnimInput[] => slide.animations.map((a) => ({ ...a }));

export const hasFrom = (effect: Effect) => effect === "fly" || effect === "wipe";
export const transitionHasFrom = (effect: Transition["effect"]) => effect === "push" || effect === "wipe";

/** Copy of `list` with item `from` moved to index `to` (clamped). */
export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= list.length) return next;
  const [x] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, x);
  return next;
}

/** Patches row i; an effect invalid for the kind becomes the kind's first effect, `from` goes unless fly/wipe, switching to appear zeroes duration, and one left at its default takes the new one's. */
export function withRow(list: AnimInput[], i: number, patch: Partial<AnimInput>): AnimInput[] {
  const a = { ...list[i], ...patch };
  const allowed: readonly Effect[] = EFFECTS_BY_KIND[a.kind];
  if (!allowed.includes(a.effect)) a.effect = allowed[0];
  if (!hasFrom(a.effect)) delete a.from;
  const was = list[i];
  if (a.effect === "appear" && was.effect !== "appear") a.duration = 0;
  else if ((a.kind !== was.kind || a.effect !== was.effect) && a.duration === defaultMs(was.kind, was.effect)) a.duration = defaultMs(a.kind, a.effect);
  return list.map((x, j) => (j === i ? a : x));
}

/** A new effect takes the op's default duration and side; otherwise current fields are kept. */
export function withTransition(t: Transition, patch: Partial<Transition>): TransitionInput {
  if (patch.effect && patch.effect !== t.effect) return { effect: patch.effect };
  const from = patch.from ?? t.from;
  return { effect: t.effect, duration: patch.duration ?? t.duration, ...(from && transitionHasFrom(t.effect) && { from }) };
}

/** Click number for each row that opens a click step (matches buildSteps), else null. */
export function clickLabels(slide: Slide): (number | null)[] {
  let n = 0;
  return slide.animations.map((a) => (a.trigger === "onClick" ? ++n : null));
}

/** Whole milliseconds in [0, max], or null for non-numbers. */
export function clampMs(v: string, max = Infinity): number | null {
  if (v.trim() === "" || !Number.isFinite(+v)) return null;
  return Math.min(max, Math.max(0, Math.round(+v)));
}
