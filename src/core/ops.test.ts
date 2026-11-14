import { describe, it, expect } from "vitest";
import { newDeck, resolveColor, type Deck } from "./model";
import { applyOps, findElement } from "./ops";

function ok(deck: Deck, ops: unknown[]) {
  const r = applyOps(deck, ops);
  if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
  return r;
}

function twoSlides() {
  return ok(newDeck(), [{ op: "addSlide" }]).deck;
}

describe("add", () => {
  it("generates ids, reports created, auto-names type-N", () => {
    const r = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", id: "ignored" } },
      { op: "add", slide: 0, element: { type: "text" } },
      { op: "add", slide: 0, element: { type: "shape" } },
    ]);
    const els = r.deck.slides[0].elements;
    expect(r.created).toEqual(els.map((e) => e.id));
    expect(els[0].id).toMatch(/^e_[0-9a-z]{6}$/);
    expect(els.map((e) => e.name)).toEqual(["text-1", "text-2", "shape-1"]);
    expect(els[0]).toMatchObject({ x: 64, y: 64, w: 400, h: 100, paragraphs: [{ runs: [{ text: "" }] }] });
    expect(els[2]).toMatchObject({ geometry: "rect", fill: "accent1" });
  });

  it("rejects duplicate name in the same slide", () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "title" } },
      { op: "add", slide: 0, element: { type: "shape", name: "title" } },
    ]);
    expect(r).toMatchObject({ ok: false, index: 1 });
    if (!r.ok) expect(r.message).toMatch(/title/);
  });

  it("inserts at index", () => {
    const r = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "a" } },
      { op: "add", slide: 0, element: { type: "text", name: "b" }, index: 0 },
    ]);
    expect(r.deck.slides[0].elements.map((e) => e.name)).toEqual(["b", "a"]);
  });
});

describe("update", () => {
  it("targets by name and merges props", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "box" } }]).deck;
    const r = ok(d, [{ op: "update", target: "box", props: { x: 10, fill: "#ff0000" } }]);
    expect(r.deck.slides[0].elements[0]).toMatchObject({ x: 10, fill: "#ff0000", name: "box" });
  });

  it("errors on ambiguous name across slides without slide", () => {
    const d = ok(twoSlides(), [
      { op: "add", slide: 0, element: { type: "text", name: "title" } },
      { op: "add", slide: 1, element: { type: "text", name: "title" } },
    ]).deck;
    const r = applyOps(d, [{ op: "update", target: "title", props: { x: 1 } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/ambiguous/);
    const r2 = ok(d, [{ op: "update", target: "title", slide: 1, props: { x: 1 } }]);
    expect(r2.deck.slides[1].elements[0].x).toBe(1);
    expect(r2.deck.slides[0].elements[0].x).toBe(64);
  });

  it("suggests a close key on typo", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "title" } }]).deck;
    const r = applyOps(d, [{ op: "update", target: "title", props: { fil: "accent1" } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe("element 'title' has no prop 'fil' (did you mean 'fill'?)");
  });

  it("only suggests keys valid for the element type", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "title" } }]).deck;
    const r = applyOps(d, [{ op: "update", target: "title", props: { colour: "red" } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toMatch(/did you mean 'color'/);
  });

  it("refuses id/type changes and duplicate rename", () => {
    const d = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "a" } },
      { op: "add", slide: 0, element: { type: "text", name: "b" } },
    ]).deck;
    expect(applyOps(d, [{ op: "update", target: "a", props: { type: "shape" } }]).ok).toBe(false);
    expect(applyOps(d, [{ op: "update", target: "a", props: { id: "x" } }]).ok).toBe(false);
    expect(applyOps(d, [{ op: "update", target: "a", props: { name: "b" } }]).ok).toBe(false);
  });
});

describe("atomicity", () => {
  it("returns failing index and leaves input untouched", () => {
    const d = newDeck();
    const before = structuredClone(d);
    const r = applyOps(d, [
      { op: "add", slide: 0, element: { type: "text" } },
      { op: "update", target: "nope", props: {} },
    ]);
    expect(r).toMatchObject({ ok: false, index: 1 });
    expect(d).toEqual(before);
  });

  it("rejects malformed ops", () => {
    expect(applyOps(newDeck(), [{ op: "explode" }])).toMatchObject({ ok: false, index: 0 });
  });
});

describe("slides and order", () => {
  it("deleteSlide removes, but not the last one", () => {
    const d = twoSlides();
    const id = d.slides[1].id;
    const r = ok(d, [{ op: "deleteSlide", slide: 0 }]);
    expect(r.deck.slides.map((s) => s.id)).toEqual([id]);
    expect(applyOps(r.deck, [{ op: "deleteSlide", slide: 0 }]).ok).toBe(false);
  });

  it("moveSlide moves by id", () => {
    const d = ok(twoSlides(), [{ op: "addSlide" }]).deck;
    const ids = d.slides.map((s) => s.id);
    const r = ok(d, [{ op: "moveSlide", slide: ids[2], index: 0 }]);
    expect(r.deck.slides.map((s) => s.id)).toEqual([ids[2], ids[0], ids[1]]);
  });

  it("addSlide reports created and honors index/background", () => {
    const r = ok(newDeck(), [{ op: "addSlide", index: 0, background: "accent1" }]);
    expect(r.created).toEqual([r.deck.slides[0].id]);
    expect(r.deck.slides[0].background).toBe("accent1");
  });

  it("reorder and delete elements", () => {
    const d = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "a" } },
      { op: "add", slide: 0, element: { type: "text", name: "b" } },
      { op: "add", slide: 0, element: { type: "text", name: "c" } },
    ]).deck;
    const r = ok(d, [
      { op: "reorder", target: "c", index: 0 },
      { op: "delete", target: "a" },
    ]);
    expect(r.deck.slides[0].elements.map((e) => e.name)).toEqual(["c", "b"]);
  });

  it("errors on unknown slide ref", () => {
    expect(applyOps(newDeck(), [{ op: "add", slide: 5, element: { type: "text" } }]).ok).toBe(false);
    expect(applyOps(newDeck(), [{ op: "deleteSlide", slide: "s_nope" }]).ok).toBe(false);
  });
});

describe("theme and helpers", () => {
  it("setTheme merges, resolveColor maps tokens", () => {
    const r = ok(newDeck(), [{ op: "setTheme", theme: { colors: { accent1: "#000000" } } }]);
    expect(r.deck.theme.colors.bg).toBe("#ffffff");
    expect(resolveColor(r.deck.theme, "accent1")).toBe("#000000");
    expect(resolveColor(r.deck.theme, "#123456")).toBe("#123456");
  });

  it("findElement returns message when missing", () => {
    expect(typeof findElement(newDeck(), "ghost")).toBe("string");
  });
});
