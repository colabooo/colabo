import { expect, it } from "vitest";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { prepareBatch, touches } from "./batch";

// Each single-op applyOps copies the slide it touches; a step that kept a deck, slide or element would keep a
// copy per op alive for the whole playback (600 updates on one slide retained ~155 MiB).
it("prepared steps keep plain marks, not the per-op slide copies", () => {
  const add = applyOps(newDeck(), Array.from({ length: 600 }, (_, i) => ({ op: "add", slide: 0, element: { type: "text", name: `t${i}` } })));
  if (!add.ok) throw new Error(add.message);
  const ops = add.created.map((target, i) => ({ op: "update", target, slide: 0, props: { x: i } }));
  const { steps, deck } = prepareBatch(add.deck, ops);
  expect(steps).toHaveLength(600);
  expect(deck.slides[0].elements[599].x).toBe(599);
  const held = (v: unknown): boolean =>
    !!v && typeof v === "object" && ("elements" in v || "slides" in v || "type" in v || Object.values(v).some(held));
  for (const { op: _op, ...step } of steps) expect(held(step)).toBe(false);
  expect(steps[599].target).toEqual({ chain: [{ id: add.created[599], name: "t599", locked: false }], below: [{ id: add.created[599], name: "t599", locked: false }] });
});

// r3 B15: insertComponent replace removes the group it names, so the checks (a locked group, the user's selection) see it
// as the op's target.
it("an insertComponent's replace is its target", () => {
  const r = applyOps(newDeck(), [{ op: "insertComponent", slide: 0, component: "callout", text: { heading: "요점" } }, { op: "update", target: "callout", props: { locked: true } }]);
  if (!r.ok) throw new Error(r.message);
  const t = touches(r.deck, { op: "insertComponent", slide: 0, component: "callout", replace: "callout", text: {} });
  expect(t.target?.chain.map((m) => [m.name, m.locked])).toEqual([["callout", true]]);
  expect(touches(r.deck, { op: "insertComponent", slide: 0, component: "callout", text: { heading: "x" } }).target).toBeNull();
});
