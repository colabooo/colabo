// One role held at one size across the deck: which groups are inserted again, and at what size.
import type { Deck, GroupEl } from "./model";
import { getComponent, slotsOf, roleSizes, layoutIdOf } from "./components";
import { scaleOf } from "../kb";
import { lockIn } from "./record";

/** What holdSizes re-runs (round r7 A9, C11: "insert the tightest slide first" cannot be known before its words are): each
 * placed layout whose numbers, claim or prices are larger than the same role's smallest in the deck, with that size, as the
 * insertComponent replace calls an agent would have made one by one; and a line on what was held and what could not be. */
export function holdPlan(deck: Deck, components?: string[]): { ops: unknown[]; note: string; left: string } {
  const at = new Map<string, { size: number; slide: number; g: GroupEl; id: string }[]>();
  deck.slides.forEach((s, i) => {
    if (s.stepOf) return;
    for (const g of s.elements) {
      const id = layoutIdOf(g);
      if (!id || g.type !== "group" || (components && !components.includes(id))) continue;
      for (const [key, size] of roleSizes(g)) if (!/ "title"$/.test(key)) at.set(key, [...(at.get(key) ?? []), { size, slide: i, g, id }]);
    }
  });
  const ops = new Map<string, unknown>(), held: string[] = [], left: string[] = [];
  for (const [key, all] of at) {
    const least = Math.min(...all.map((x) => x.size)), over = all.filter((x) => x.size > least);
    if (!over.length) continue;
    const c = getComponent(over[0].id), on = (xs: typeof all) => `slide${xs.length > 1 ? "s" : ""} ${xs.map((x) => x.slide + 1).join(", ")}`;
    if (!c || !slotsOf(c, scaleOf(deck.recipe)).includes("size")) { left.push(`${key} is ${least}px on ${on(all.filter((x) => x.size === least))} and larger on ${on(over)}: it has no size option (shorten the longest)`); continue; }
    const locked = over.filter((x) => lockIn(x.g)), steps = over.filter((x) => !locked.includes(x) && deck.slides.some((s) => s.stepOf === deck.slides[x.slide].id)), run = over.filter((x) => !steps.includes(x) && !locked.includes(x));
    if (locked.length) left.push(`${key} on ${on(locked)}: locked by the user`);
    if (steps.length) left.push(`${key} on ${on(steps)}: a step run's first slide (replace it with "size":"${least}" and run stepRun again)`);
    for (const x of run) ops.set(x.g.id, { op: "insertComponent", slide: deck.slides[x.slide].id, component: x.id, replace: x.g.id, text: { size: String(least) } });
    if (run.length) held.push(`${key} at ${least}px on ${on(run)} (its size on ${on(all.filter((x) => x.size === least))})`);
  }
  return { ops: [...ops.values()], left: left.join("; "), note: `holdSizes: ${held.length ? `held ${held.join("; ")}` : "every role with a size option is one size already"}${left.length ? `. Not held: ${left.join("; ")}` : ""}` };
}
/** holdPlan until nothing is left to hold (W6 review m6: held at 104px one was drawn at 96, the next size its arrangement has,
 * and a second call held the others at that): each layout re-run once, at the size the last pass gives it. `run` lays them
 * out on the deck as it is. */
export function holdAll(deck: Deck, components: string[] | undefined, run: (ops: unknown[]) => Deck): { ops: unknown[]; note: string } {
  const g = holdSteps(deck, components);
  let step = g.next();
  while (!step.done) step = g.next(run(step.value));
  return step.value;
}
/** Its passes: yields the re-runs to lay out, takes the deck they leave, returns them with the line on what was held. */
export function* holdSteps(deck: Deck, components?: string[]): Generator<unknown[], { ops: unknown[]; note: string }, Deck> {
  const first = holdPlan(deck, components), ops = new Map(first.ops.map((o) => [(o as { replace: string }).replace, o]));
  let now = deck, plan = first;
  for (let pass = 0; pass < 6 && plan.ops.length; pass++) {
    for (const o of plan.ops) ops.set((o as { replace: string }).replace, o);
    now = yield [...ops.values()];
    plan = holdPlan(now, components);
  }
  if (!ops.size) return first;
  // Said as drawn: each role re-run, its size now and where.
  const done = new Map<string, Map<number, number[]>>(), rest = new Map<string, number[]>();
  now.slides.forEach((s, i) => { if (!s.stepOf) for (const e of s.elements) for (const [key, size] of roleSizes(e)) {
    if (/ "title"$/.test(key)) continue;
    if (!ops.has(e.id)) { rest.set(`${key} ${size}`, [...(rest.get(`${key} ${size}`) ?? []), i + 1]); continue; }
    const at = done.get(key) ?? new Map<number, number[]>();
    done.set(key, at.set(size, [...(at.get(size) ?? []), i + 1]));
  } });
  const slides = (xs: number[]) => `slide${xs.length > 1 ? "s" : ""} ${xs.join(", ")}`;
  const held = [...done].map(([key, at]) => `${key} ${[...at].map(([z, xs]) => `at ${z}px on ${slides(xs)}${rest.has(`${key} ${z}`) ? ` (its size on ${slides(rest.get(`${key} ${z}`)!)})` : ""}`).join(" and ")}`);
  return { ops: [...ops.values()], note: `holdSizes: held ${held.join("; ")}${plan.ops.length ? `. Still larger on ${slides(plan.ops.map((o) => now.slides.findIndex((s) => s.id === (o as { slide: string }).slide) + 1))}` : ""}${plan.left ? `. Not held: ${plan.left}` : ""}` };
}
