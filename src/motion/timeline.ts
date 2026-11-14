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
    // afterPrevious (PowerPoint): after everything so far in the step has ended.
    const base = !prev || anim.trigger === "onClick" ? 0 : anim.trigger === "withPrevious" ? prev.start : step.length;
    const start = base + anim.delay;
    step.items.push({ anim, start });
    step.length = Math.max(step.length, start + playDuration(anim));
  }
  return steps;
}

export const stepCount = (slide: Slide): number => buildSteps(slide.animations).length - 1;

/** Element ids hidden once steps[0..step] have finished (step = clicks done; -1 = before step 0, Infinity = final). */
export function hiddenAt(slide: Slide, step: number): Set<string> {
  const steps = buildSteps(slide.animations);
  const last = Math.min(step, steps.length - 1);
  // State changes in finish order: by step, then by end time (stable on ties).
  const changes = steps.flatMap((s, i) =>
    s.items.filter((it) => it.anim.kind !== "emphasis").map((it) => ({ i, end: it.start + playDuration(it.anim), anim: it.anim })),
  );
  changes.sort((p, q) => p.i - q.i || p.end - q.end);
  // Before its first listed entrance/exit an element is in the opposite state.
  const hidden = new Set<string>();
  const seen = new Set<string>();
  for (const a of slide.animations) {
    if (a.kind === "emphasis" || seen.has(a.target)) continue;
    seen.add(a.target);
    if (a.kind === "entrance") hidden.add(a.target);
  }
  for (const c of changes) {
    const id = c.anim.target;
    if (c.i > last) continue;
    if (c.anim.kind === "exit") hidden.add(id);
    else hidden.delete(id);
  }
  return hidden;
}

/** Whether item i is an entrance of a target that an earlier item in the same step exits. */
export const reentering = (step: Step, i: number): boolean => {
  const { anim } = step.items[i];
  return anim.kind === "entrance" && step.items.slice(0, i).some((it) => it.anim.target === anim.target && it.anim.kind === "exit");
};
