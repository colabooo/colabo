import { describe, it, expect } from "vitest";
import { DeckSchema, newDeck, resolveColor, type Deck } from "./model";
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

describe("fix round 1", () => {
  const withEls = () =>
    ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "shape", name: "a" } },
      { op: "add", slide: 0, element: { type: "shape", name: "b" } },
    ]).deck;

  it("rejects unknown op-level keys with hints", () => {
    const r = applyOps(newDeck(), [{ op: "setTheme", theme: { colours: { bg: "#000" } } }]);
    expect(r).toMatchObject({ ok: false, index: 0 });
    if (!r.ok) expect(r.message).toMatch(/'colours'.*did you mean 'colors'/);
    const r2 = applyOps(withEls(), [{ op: "update", target: "a", slid: 0, props: {} }]);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.message).toMatch(/'slid'.*did you mean 'slide'/);
    expect(applyOps(newDeck(), [{ op: "addSlide", idx: 0 }]).ok).toBe(false);
    expect(applyOps(newDeck(), [{ op: "setTheme", theme: { fonts: { heding: "X" } } }]).ok).toBe(false);
  });

  it("does not hint when the key is too short to be a typo", () => {
    const d = withEls();
    for (const key of ["ab", "foo"]) {
      const r = applyOps(d, [{ op: "update", target: "a", props: { [key]: 1 } }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).not.toMatch(/did you mean/);
    }
  });

  it("null clears an optional prop, but not a required one", () => {
    const d = ok(withEls(), [{ op: "update", target: "a", props: { stroke: { color: "text", width: 2 } } }]).deck;
    const r = ok(d, [{ op: "update", target: "a", props: { stroke: null } }]);
    expect("stroke" in r.deck.slides[0].elements[0]).toBe(false);
    expect(applyOps(d, [{ op: "update", target: "a", props: { x: null } }]).ok).toBe(false);
  });

  it("null on an unknown key is an error with a hint, not a silent no-op", () => {
    const r = applyOps(withEls(), [{ op: "update", target: "a", props: { strok: null } }]);
    expect(r).toMatchObject({ ok: false, message: "element 'a' has no prop 'strok' (did you mean 'stroke'?)" });
  });

  it("rejects negative size but allows zero", () => {
    expect(applyOps(withEls(), [{ op: "update", target: "a", props: { w: -1 } }]).ok).toBe(false);
    expect(applyOps(withEls(), [{ op: "update", target: "a", props: { h: 0 } }]).ok).toBe(true);
  });

  it("rejects non-array ops", () => {
    expect(applyOps(newDeck(), {} as unknown as unknown[])).toEqual({ ok: false, index: -1, message: "ops must be an array" });
  });

  it("created keeps batch order across addSlide and add", () => {
    const r = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "text" } },
      { op: "addSlide" },
      { op: "add", slide: 1, element: { type: "shape" } },
    ]);
    expect(r.created).toEqual([r.deck.slides[0].elements[0].id, r.deck.slides[1].id, r.deck.slides[1].elements[0].id]);
  });

  it("findElement prefers id over name", () => {
    const d = withEls();
    const bId = d.slides[0].elements[1].id;
    const d2 = ok(d, [{ op: "update", target: "a", props: { name: bId } }]).deck;
    expect(findElement(d2, bId)).toEqual({ slideIndex: 0, elementIndex: 1 });
  });

  it("setTheme merges fonts", () => {
    const r = ok(newDeck(), [{ op: "setTheme", theme: { fonts: { heading: "Inter" } } }]);
    expect(r.deck.theme.fonts).toEqual({ heading: "Inter", body: "Pretendard" });
  });

  it("rejects unknown key on add and out-of-range reorder/moveSlide", () => {
    const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", fil: "bg" } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/did you mean 'fill'/);
    expect(applyOps(withEls(), [{ op: "reorder", target: "a", index: 2 }]).ok).toBe(false);
    expect(applyOps(withEls(), [{ op: "reorder", target: "a", index: -1 }]).ok).toBe(false);
    expect(applyOps(newDeck(), [{ op: "moveSlide", slide: 0, index: 1 }]).ok).toBe(false);
  });
});

describe("updateSlide", () => {
  it("changes background and notes", () => {
    const d = ok(twoSlides(), [{ op: "updateSlide", slide: 1, props: { background: "#000000", notes: "hi" } }]).deck;
    expect(d.slides[1]).toMatchObject({ background: "#000000", notes: "hi" });
    expect(d.slides[0].background).toBe("bg");
  });

  it("rejects unknown prop keys with a hint", () => {
    const r = applyOps(newDeck(), [{ op: "updateSlide", slide: 0, props: { backgrond: "#000" } }]);
    expect(r).toMatchObject({ ok: false, index: 0 });
    if (!r.ok) expect(r.message).toMatch(/'backgrond'.*did you mean 'background'/);
  });

  it("rejects a bad slide ref", () => {
    expect(applyOps(newDeck(), [{ op: "updateSlide", slide: 5, props: { notes: "x" } }])).toMatchObject({
      ok: false,
      message: "slide index 5 out of range",
    });
    expect(applyOps(newDeck(), [{ op: "updateSlide", slide: "nope", props: {} }])).toMatchObject({ ok: false });
  });
});

describe("colors and fonts cannot reach the network", () => {
  const bad = (ops: unknown[]) => expect(applyOps(newDeck(), ops).ok).toBe(false);
  const good = (ops: unknown[]) => expect(applyOps(newDeck(), ops).ok).toBe(true);
  const url = "url(https://evil.example/x.png)";

  it("colors are tokens or hex", () => {
    for (const fill of ["accent1", "my-token_2", "#abc", "#abcd", "#a1b2c3", "#a1b2c3d4"])
      good([{ op: "add", slide: 0, element: { type: "shape", fill } }]);
    for (const fill of [url, "#ab", "#abcde", "rgb(0,0,0)", "1abc", ""])
      bad([{ op: "add", slide: 0, element: { type: "shape", fill } }]);
    bad([{ op: "add", slide: 0, element: { type: "shape", stroke: { color: url, width: 1 } } }]);
    bad([{ op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "x", color: url }] }] } }]);
    bad([{ op: "addSlide", background: url }]);
    bad([{ op: "updateSlide", slide: 0, props: { background: url } }]);
  });

  it("theme color values must be hex", () => {
    good([{ op: "setTheme", theme: { colors: { brand: "#0f766e" } } }]);
    bad([{ op: "setTheme", theme: { colors: { brand: "accent1" } } }]);
    bad([{ op: "setTheme", theme: { colors: { brand: url } } }]);
  });

  it("font names reject css injection", () => {
    good([{ op: "setTheme", theme: { fonts: { heading: "Noto Sans KR" } } }]);
    for (const f of [url, "A; color: red", "A{", "A}"]) {
      bad([{ op: "setTheme", theme: { fonts: { body: f } } }]);
      bad([{ op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "x", font: f }] }] } }]);
    }
  });

  it("a deck file with a remote color is rejected", () => {
    const d = newDeck();
    expect(DeckSchema.safeParse(d).success).toBe(true);
    expect(DeckSchema.safeParse({ ...d, theme: { ...d.theme, colors: { bg: url } } }).success).toBe(false);
  });
});
