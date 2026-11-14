import type { Animation, Slide } from "../core/model";
import { playDuration } from "./effects";

export type Item = { anim: Animation; start: number }; // ms from the step's start
export type Step = { items: Item[]; length: number };

/** steps[0] plays on slide entry (everything before the first onClick); each onClick opens a new step. */
export function buildSteps(anims: Animation[]): Step[] {
  const steps: Step[] = [{ items: [], length: 0 }];
  for (const anim of anims) {
    if (anim.trigger === "onClick") steps.push({ items: [], length: 0 });
    const step = steps.at(-1)!;
    const prev = step.items.at(-1);
    const base =
      !prev || anim.trigger === "onClick" ? 0 : anim.trigger === "withPrevious" ? prev.start : prev.start + playDuration(prev.anim);
    const start = base + anim.delay;
    step.items.push({ anim, start });
    step.length = Math.max(step.length, start + playDuration(anim));
  }
  return steps;
}

export const stepCount = (slide: Slide): number => buildSteps(slide.animations).length - 1;

/** Element ids hidden once steps[0..step] have finished (step = clicks done; clamped, Infinity = final). */
export function hiddenAt(slide: Slide, step: number): Set<string> {
  const steps = buildSteps(slide.animations);
  const last = Math.min(Math.max(step, 0), steps.length - 1);
  // State changes in finish order: by step, then by end time (stable on ties).
  const changes = steps.flatMap((s, i) =>
    s.items.filter((it) => it.anim.kind !== "emphasis").map((it) => ({ i, end: it.start + playDuration(it.anim), anim: it.anim })),
  );
  changes.sort((p, q) => p.i - q.i || p.end - q.end);
  const hidden = new Set<string>();
  const seen = new Set<string>();
  for (const c of changes) {
    const id = c.anim.target;
    // Before its first entrance/exit the element is in the opposite state.
    if (!seen.has(id)) {
      seen.add(id);
      if (c.anim.kind === "entrance") hidden.add(id);
    }
    if (c.i > last) continue;
    if (c.anim.kind === "exit") hidden.add(id);
    else hidden.delete(id);
  }
  return hidden;
}
