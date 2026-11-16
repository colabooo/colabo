import { describe, expect, it } from "vitest";
import { newDeck, type Deck } from "./model";
import { applyOps } from "./ops";

// applyOps is copy-on-write: only the slides (and theme) an op touches are copied, the rest keep their
// identity, so history snapshots share them and memoized thumbnails skip them. A frozen input proves
// nothing is written through to the previous deck, including when a later batch edits a shared slide.

function ok(deck: Deck, ops: unknown[]) {
  const r = applyOps(deck, ops);
  if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
  return r.deck;
}

function freeze<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) freeze(x);
  }
  return v;
}

const rect = (name: string, x: number, y = 0) => ({ type: "shape", name, x, y, w: 100, h: 100 });

// s0: text, group g0 (a, b), table; s1: text with an animation; s2: shape.
function fixture(): Deck {
  const d = ok(newDeck(), [
    { op: "addSlide" },
    { op: "addSlide" },
    { op: "add", slide: 0, element: { type: "text", name: "t0", paragraphs: [{ runs: [{ text: "zero" }] }] } },
    { op: "add", slide: 0, element: rect("a", 0) },
    { op: "add", slide: 0, element: rect("b", 200) },
    { op: "group", slide: 0, targets: ["a", "b"], name: "g0" },
    { op: "add", slide: 0, element: { type: "table", name: "tb0" } },
    { op: "add", slide: 1, element: { type: "text", name: "t1", paragraphs: [{ runs: [{ text: "one" }] }] } },
    { op: "setAnimations", slide: 1, animations: [{ target: "t1", kind: "entrance", effect: "fade" }] },
    { op: "add", slide: 2, element: rect("sh2", 300) },
  ]);
  return freeze(d);
}

const ids = (d: Deck) => d.slides.map((s) => s.id);

/** Every slide of `after` other than those at `touched` is the very object it was in `before`. */
function expectShared(before: Deck, after: Deck, touched: number[]) {
  after.slides.forEach((s, i) => {
    const old = before.slides.find((o) => o.id === s.id);
    if (touched.includes(i)) expect(s, `slide ${i} copied`).not.toBe(old);
    else expect(s, `slide ${i} shared`).toBe(old);
  });
}

describe("applyOps copy-on-write", () => {
  const cases: [string, unknown[], number[]][] = [
    ["add", [{ op: "add", slide: 1, element: { type: "shape" } }], [1]],
    ["add into a group", [{ op: "add", slide: 0, parent: "g0", element: rect("c", 400) }], [0]],
    ["update", [{ op: "update", target: "t1", props: { x: 10 } }], [1]],
    ["update a group's box", [{ op: "update", target: "g0", props: { x: 50 } }], [0]],
    ["update a group child", [{ op: "update", target: "a", props: { y: 300 } }], [0]],
    ["updateCell", [{ op: "updateCell", target: "tb0", row: 0, col: 0, props: { fill: "accent1" } }], [0]],
    ["delete", [{ op: "delete", target: "t1" }], [1]],
    ["delete a group child", [{ op: "delete", target: "a" }], [0]],
    ["reorder", [{ op: "reorder", target: "t0", index: 2 }], [0]],
    ["group", [{ op: "group", targets: ["t0", "tb0"] }], [0]],
    ["ungroup", [{ op: "ungroup", target: "g0" }], [0]],
    ["updateSlide", [{ op: "updateSlide", slide: 1, props: { notes: "hi" } }], [1]],
    ["setAnimations", [{ op: "setAnimations", slide: 1, animations: [] }], [1]],
    ["setTransition", [{ op: "setTransition", slide: 2, transition: { effect: "fade" } }], [2]],
    ["two slides in one batch", [{ op: "update", target: "t0", props: { x: 1 } }, { op: "update", target: "sh2", props: { x: 2 } }], [0, 2]],
    ["addSlide", [{ op: "addSlide", index: 1 }], [1]],
    ["duplicateSlide", [{ op: "duplicateSlide", slide: 0 }], [1]],
    ["deleteSlide", [{ op: "deleteSlide", slide: 1 }], []],
    ["moveSlide", [{ op: "moveSlide", slide: 0, index: 2 }], []],
    ["setTheme", [{ op: "setTheme", theme: { colors: { accent1: "#ff0000" } } }], []],
  ];

  it.each(cases)("%s copies only the slides it touches", (_, ops, touched) => {
    const before = fixture();
    const snapshot = structuredClone(before);
    const after = ok(before, ops);
    expect(before).toEqual(snapshot);
    expect(after).not.toBe(before);
    expect(after.slides).not.toBe(before.slides);
    expectShared(before, after, touched);
  });

  it("setTheme copies the theme and leaves the old one alone", () => {
    const before = fixture();
    const after = ok(before, [{ op: "setTheme", theme: { colors: { accent2: "#00ff00" }, fonts: { heading: "Inter" } } }]);
    expect(after.theme).not.toBe(before.theme);
    expect(after.theme.colors).toMatchObject({ accent1: "#2563eb", accent2: "#00ff00" });
    expect(after.theme.fonts).toEqual({ heading: "Inter", body: "Pretendard" });
    expect(before.theme.colors.accent2).toBeUndefined();
    expect(before.theme.fonts.heading).toBe("Pretendard");
  });

  it("non-theme ops keep the theme object", () => {
    const before = fixture();
    expect(ok(before, [{ op: "update", target: "t1", props: { x: 10 } }]).theme).toBe(before.theme);
  });

  it("moveSlide and deleteSlide reorder the shared slides", () => {
    const before = fixture();
    const [s0, s1, s2] = before.slides;
    expect(ok(before, [{ op: "moveSlide", slide: 0, index: 2 }]).slides).toEqual([s1, s2, s0]);
    expect(ids(ok(before, [{ op: "deleteSlide", slide: 1 }]))).toEqual([s0.id, s2.id]);
  });

  it("a later batch editing a slide shared with an earlier deck does not reach the earlier deck", () => {
    const d0 = fixture();
    const snapshot = structuredClone(d0);
    const d1 = ok(d0, [{ op: "update", target: "t0", props: { x: 5 } }]);
    // Slide 1 is shared by d0 and d1 (and frozen); every op kind below must copy it before writing.
    const d2 = ok(d1, [
      { op: "add", slide: 1, element: rect("n", 500) },
      { op: "update", target: "t1", props: { name: "renamed" } },
      { op: "reorder", target: "renamed", index: 0 },
      { op: "setAnimations", slide: 1, animations: [{ target: "renamed", kind: "entrance", effect: "fade" }] },
      { op: "setTransition", slide: 1, transition: { effect: "fade" } },
      { op: "group", targets: ["renamed", "n"], name: "g1" },
      { op: "updateSlide", slide: 1, props: { background: "surface" } },
      { op: "ungroup", target: "g1" },
      { op: "delete", target: "n" },
    ]);
    expect(d0).toEqual(snapshot);
    expect(d1.slides[1]).toBe(d0.slides[1]);
    expect(d2.slides[1].elements.map((e) => e.name)).toEqual(["renamed"]);
    expect(d2.slides[1].background).toBe("surface");
    expectShared(d1, d2, [1]);
  });

  it("a failed batch leaves the input untouched", () => {
    const before = fixture();
    const snapshot = structuredClone(before);
    const r = applyOps(before, [{ op: "update", target: "t1", props: { x: 1 } }, { op: "update", target: "nope", props: {} }]);
    expect(r.ok).toBe(false);
    expect(before).toEqual(snapshot);
  });

  it("an op touching a slide still re-normalizes its groups", () => {
    const before = fixture();
    const after = ok(before, [{ op: "update", target: "b", props: { x: 900 } }]);
    expect(after.slides[0].elements.find((e) => e.name === "g0")).toMatchObject({ x: 0, w: 1000 });
  });
});
