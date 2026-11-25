import { describe, expect, it } from "vitest";
import type { Animation, Slide } from "../core/model";
import { applyOps } from "../core/ops";
import { newDeck } from "../core/model";
import { stepCount } from "../motion/timeline";
import { clampMs, clickLabels, move, toInputs, withRow, withTransition, type AnimInput } from "./animations";

const anim = (p: Partial<Animation>): Animation => ({
  id: "a", target: "e1", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p,
});
const slide = (animations: Animation[]): Slide => ({
  id: "s", background: "bg", notes: "", elements: [], animations, transition: { effect: "none", duration: 0 },
});
const row = (p: Partial<AnimInput>): AnimInput => ({ target: "e1", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500, ...p });

describe("toInputs", () => {
  it("keeps ids and everything else", () => {
    expect(toInputs(slide([anim({ id: "x", effect: "fly", from: "left" })]))).toEqual([row({ id: "x", effect: "fly", from: "left" })]);
  });

  it("round-trips through setAnimations unchanged apart from ids", () => {
    let r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "shape" } }]);
    if (!r.ok) throw new Error(r.message);
    const id = r.deck.slides[0].elements[0].id;
    r = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: [{ target: id, kind: "exit", effect: "wipe", trigger: "afterPrevious", delay: 7 }] }]);
    if (!r.ok) throw new Error(r.message);
    const before = r.deck.slides[0];
    const again = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: toInputs(before) }]);
    if (!again.ok) throw new Error(again.message);
    expect(toInputs(again.deck.slides[0])).toEqual(toInputs(before));
  });

  it("an edit keeps ids, a list without ids (the AI) gets new ones", () => {
    let r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "shape" } }]);
    if (!r.ok) throw new Error(r.message);
    const el = r.deck.slides[0].elements[0].id;
    r = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: [{ target: el, kind: "entrance", effect: "fade" }] }]);
    if (!r.ok) throw new Error(r.message);
    const id = r.deck.slides[0].animations[0].id;
    const edited = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: withRow(toInputs(r.deck.slides[0]), 0, { delay: 5 }) }]);
    if (!edited.ok) throw new Error(edited.message);
    expect(edited.deck.slides[0].animations[0].id).toBe(id);
    const ai = applyOps(r.deck, [{ op: "setAnimations", slide: 0, animations: [{ target: el, kind: "entrance", effect: "fade" }] }]);
    if (!ai.ok) throw new Error(ai.message);
    expect(ai.deck.slides[0].animations[0].id).not.toBe(id);
  });
});

describe("move", () => {
  it("moves an item forward and back without mutating", () => {
    const xs = ["a", "b", "c", "d"];
    expect(move(xs, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(move(xs, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(xs).toEqual(["a", "b", "c", "d"]);
  });

  it("clamps the destination and ignores no-op moves", () => {
    expect(move(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(move(["a", "b"], 1, 5)).toEqual(["a", "b"]);
    expect(move(["a", "b"], 0, 9)).toEqual(["b", "a"]);
  });

  it("returns an unchanged copy for an out-of-range source", () => {
    expect(move(["a", "b"], 5, 0)).toEqual(["a", "b"]);
    expect(move(["a", "b"], -1, 0)).toEqual(["a", "b"]);
  });
});

describe("withRow", () => {
  it("patches only row i", () => {
    const list = [row({}), row({ target: "e2" })];
    const next = withRow(list, 1, { delay: 300 });
    expect(next[1].delay).toBe(300);
    expect(next[0]).toBe(list[0]);
    expect(list[1].delay).toBe(0);
  });

  it("changing kind resets an effect that is not valid for it", () => {
    expect(withRow([row({ effect: "fly" })], 0, { kind: "emphasis" })[0].effect).toBe("pulse");
    expect(withRow([row({ kind: "emphasis", effect: "spin" })], 0, { kind: "exit" })[0].effect).toBe("appear");
  });

  it("changing kind keeps an effect that is still valid", () => {
    expect(withRow([row({ effect: "zoom" })], 0, { kind: "exit" })[0].effect).toBe("zoom");
  });

  it("drops `from` unless the effect is fly or wipe", () => {
    expect(withRow([row({ effect: "fly", from: "top" })], 0, { effect: "fade" })[0]).not.toHaveProperty("from");
    expect(withRow([row({ effect: "fly", from: "top" })], 0, { kind: "emphasis" })[0]).not.toHaveProperty("from");
    expect(withRow([row({ effect: "fly", from: "top" })], 0, { effect: "wipe" })[0].from).toBe("top");
  });
});

describe("withRow appear", () => {
  it("switching to appear sets duration 0", () => {
    expect(withRow([row({ duration: 700 })], 0, { effect: "appear" })[0].duration).toBe(0);
  });

  it("a kind reset that lands on appear also sets duration 0", () => {
    expect(withRow([row({ kind: "emphasis", effect: "pulse", duration: 700 })], 0, { kind: "entrance" })[0]).toMatchObject({ effect: "appear", duration: 0 });
  });

  it("one left at its default takes the new kind's or effect's; one set by hand stays", () => {
    expect(withRow([row({})], 0, { kind: "exit" })[0].duration).toBe(250);
    expect(withRow([row({ kind: "exit", duration: 250 })], 0, { kind: "entrance" })[0].duration).toBe(500);
    expect(withRow([row({ effect: "appear", duration: 0 })], 0, { effect: "fade" })[0].duration).toBe(500);
    expect(withRow([row({ duration: 300 })], 0, { kind: "exit" })[0].duration).toBe(300);
  });

  it("other edits keep the duration", () => {
    expect(withRow([row({ effect: "appear", duration: 0 })], 0, { delay: 5 })[0].duration).toBe(0);
    expect(withRow([row({ duration: 700 })], 0, { effect: "zoom" })[0].duration).toBe(700);
  });
});

describe("withTransition", () => {
  it("an effect change leaves duration and from to the op defaults", () => {
    expect(withTransition({ effect: "push", duration: 900, from: "left" }, { effect: "fade" })).toEqual({ effect: "fade" });
  });

  it("keeps the current fields when editing duration or from", () => {
    expect(withTransition({ effect: "push", duration: 400, from: "left" }, { duration: 800 })).toEqual({ effect: "push", duration: 800, from: "left" });
    expect(withTransition({ effect: "wipe", duration: 400 }, { from: "top" })).toEqual({ effect: "wipe", duration: 400, from: "top" });
    expect(withTransition({ effect: "fade", duration: 400 }, { duration: 100 })).toEqual({ effect: "fade", duration: 100 });
  });
});

describe("clickLabels", () => {
  it("numbers each onClick row and matches stepCount", () => {
    const s = slide([
      anim({ trigger: "withPrevious" }),
      anim({}),
      anim({ trigger: "afterPrevious" }),
      anim({}),
      anim({ trigger: "withPrevious" }),
    ]);
    expect(clickLabels(s)).toEqual([null, 1, null, 2, null]);
    expect(Math.max(0, ...clickLabels(s).map((n) => n ?? 0))).toBe(stepCount(s));
  });
});

describe("clampMs", () => {
  it("rounds and clamps, rejecting non-numbers", () => {
    expect(clampMs("250.6")).toBe(251);
    expect(clampMs("-5")).toBe(0);
    expect(clampMs("20000", 10000)).toBe(10000);
    expect(clampMs("99999")).toBe(99999);
    expect(clampMs("")).toBeNull();
    expect(clampMs("abc")).toBeNull();
  });
});
