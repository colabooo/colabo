import { describe, it, expect } from "vitest";
import { DeckSchema, newDeck, resolveColor, type Deck, type ShapeEl } from "./model";
import { applyOps, findElement } from "./ops";
import { THEME_IDS, presetTheme } from "./themes";
import { walk } from "./tree";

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

  it("a shape with a stroke and no fill is an outline; with neither it gets the accent fill", () => {
    const r = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "shape", stroke: { color: "text", width: 2 } } },
      { op: "add", slide: 0, element: { type: "shape", stroke: { color: "text", width: 2 }, fill: "surface" } },
      { op: "add", slide: 0, element: { type: "shape" } },
    ]);
    const [outline, filled, plain] = r.deck.slides[0].elements as ShapeEl[];
    expect(outline.fill).toBeUndefined();
    expect(filled.fill).toBe("surface");
    expect(plain.fill).toBe("accent1");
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

  it("fails an op whose input breaks it in a way no check names, as a bad op, the batch untouched", () => {
    const d = newDeck();
    for (const paragraphs of [[null], [{ runs: [null] }]]) {
      const r = applyOps(d, [{ op: "addSlide" }, { op: "add", slide: 0, element: { type: "text", role: "body", paragraphs } }]);
      expect(r).toMatchObject({ ok: false, index: 1, message: expect.stringMatching(/^add: malformed input \(.+\); check the op against the tool's schema$/) });
    }
    expect(d.slides).toHaveLength(1);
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

  it("setTheme preset replaces the palette and fonts, keeps custom tokens, then applies overrides", () => {
    const d = ok(newDeck(), [{ op: "setTheme", theme: { colors: { brand: "#123456" }, fonts: { body: "Georgia" } } }]).deck;
    const r = ok(d, [{ op: "setTheme", preset: "forest" }]);
    expect(r.deck.theme).toEqual({ colors: { ...presetTheme("forest").colors, brand: "#123456" }, fonts: presetTheme("forest").fonts });
    const o = ok(d, [{ op: "setTheme", preset: "harbor", theme: { colors: { accent1: "#2ab3a3" }, fonts: { heading: "Inter" } } }]);
    expect(o.deck.theme.colors).toMatchObject({ bg: presetTheme("harbor").colors.bg, accent1: "#2ab3a3", brand: "#123456" });
    expect(o.deck.theme.fonts).toEqual({ ...presetTheme("harbor").fonts, heading: "Inter" });
  });

  it("setTheme to a preset drops the old preset's receded grey; a theme override alone keeps it", () => {
    const d = { ...newDeck(), theme: presetTheme("plain") };
    expect(ok(d, [{ op: "setTheme", preset: "noir" }]).deck.theme).toEqual(presetTheme("noir"));
    expect(ok(d, [{ op: "setTheme", preset: "ledger" }]).deck.theme.colors.receded).toBe(presetTheme("ledger").colors.receded);
    expect(ok(d, [{ op: "setTheme", theme: { colors: { accent1: "#123456" } } }]).deck.theme.colors.receded).toBe("#949494");
  });
  it("setTheme records the deck's recipe, alone or with a preset, and rejects an unknown one", () => {
    const d = ok(newDeck(), [{ op: "setTheme", preset: "noir", recipe: "keynote" }]).deck;
    expect(d.recipe).toBe("keynote");
    expect(d.theme.fonts).toMatchObject({ heading: "Pretendard", headingWeight: 600 });
    expect(ok(d, [{ op: "setTheme", recipe: "report" }]).deck).toMatchObject({ recipe: "report", theme: d.theme });
    const r = applyOps(d, [{ op: "setTheme", recipe: "poster" }]);
    expect(!r.ok && r.message).toMatch(/unknown recipe 'poster'; use one of plain, keynote, launch, pitch, editorial, lesson, report, ir, review/);
  });

  it("setTheme records the talk's length with or without a recipe; null clears it", () => {
    const d = ok(newDeck(), [{ op: "setTheme", recipe: "keynote", minutes: 15 }]).deck;
    expect(d).toMatchObject({ recipe: "keynote", minutes: 15 });
    expect(ok(d, [{ op: "setTheme", minutes: null }]).deck).not.toHaveProperty("minutes");
    expect(applyOps(d, [{ op: "setTheme", minutes: 0 }]).ok).toBe(false);
  });

  it("setTheme recipe null clears the recipe, keeping the theme; with a preset it changes both", () => {
    const d = ok(newDeck(), [{ op: "setTheme", preset: "noir", recipe: "keynote" }]).deck;
    const cleared = ok(d, [{ op: "setTheme", recipe: null }]).deck;
    expect(cleared).not.toHaveProperty("recipe");
    expect(cleared.theme).toBe(d.theme);
    expect(ok(d, [{ op: "setTheme", preset: "ink", recipe: null }]).deck).not.toHaveProperty("recipe");
    expect(ok(newDeck(), [{ op: "setTheme", recipe: null }]).deck).not.toHaveProperty("recipe"); // nothing to clear: fine
  });

  it("setTheme rejects an unknown preset, listing the valid ones, and needs preset or theme", () => {
    const r = applyOps(newDeck(), [{ op: "setTheme", preset: "purple" }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe(`setTheme: unknown preset 'purple'; use one of ${THEME_IDS.join(", ")}`);
    const empty = applyOps(newDeck(), [{ op: "setTheme" }]);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.message).toMatch(/preset.*theme/);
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
    expect(findElement(d2, bId)).toEqual({ slideIndex: 0, path: [1] });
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
    for (const fill of ["accent1", "#abc", "#abcd", "#a1b2c3", "#a1b2c3d4"])
      good([{ op: "add", slide: 0, element: { type: "shape", fill } }]);
    for (const fill of [url, "#ab", "#abcde", "rgb(0,0,0)", "1abc", ""])
      bad([{ op: "add", slide: 0, element: { type: "shape", fill } }]);
    bad([{ op: "add", slide: 0, element: { type: "shape", stroke: { color: url, width: 1 } } }]);
    bad([{ op: "add", slide: 0, element: { type: "shape", shadow: { color: url, blur: 8, x: 0, y: 4 } } }]);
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

describe("animations", () => {
  const withEls = () =>
    ok(twoSlides(), [
      { op: "add", slide: 0, element: { type: "text", name: "title" } },
      { op: "add", slide: 0, element: { type: "shape", name: "box" } },
      { op: "add", slide: 1, element: { type: "text", name: "other" } },
    ]).deck;
  const set = (deck: Deck, animations: unknown[]) => applyOps(deck, [{ op: "setAnimations", slide: 0, animations }]);
  const msg = (r: ReturnType<typeof applyOps>) => (r.ok ? "" : r.message);

  it("new slides start with no animations and no transition", () => {
    expect(newDeck().slides[0]).toMatchObject({ animations: [], transition: { effect: "none", duration: 0 } });
    expect(twoSlides().slides[1]).toMatchObject({ animations: [], transition: { effect: "none", duration: 0 } });
  });

  it("fills defaults, resolves names to ids and generates ids", () => {
    const d = withEls();
    const [title, box] = d.slides[0].elements;
    const r = set(d, [
      { target: "title", kind: "entrance", effect: "fade" },
      { target: box.id, kind: "entrance", effect: "fly" },
      { target: "box", kind: "exit", effect: "wipe", trigger: "afterPrevious", delay: 200, duration: 1000 },
      { target: "title", kind: "entrance", effect: "appear" },
      { target: "title", kind: "emphasis", effect: "pulse", trigger: "withPrevious" },
    ]);
    if (!r.ok) throw new Error(r.message);
    const a = r.deck.slides[0].animations;
    expect(a[0]).toEqual({ id: a[0].id, target: title.id, kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500 });
    expect(a[0].id).toMatch(/^a_[0-9a-z]{6}$/);
    expect(new Set(a.map((x) => x.id)).size).toBe(5);
    expect(a[1]).toMatchObject({ target: box.id, from: "bottom" });
    expect(a[2]).toMatchObject({ target: box.id, from: "bottom", trigger: "afterPrevious", delay: 200, duration: 1000 });
    expect(a[3].duration).toBe(0);
    expect("from" in a[0]).toBe(false);
  });

  it("replaces the whole list", () => {
    const d = ok(withEls(), [
      { op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade" }] },
      { op: "setAnimations", slide: 0, animations: [{ target: "box", kind: "entrance", effect: "zoom" }] },
    ]).deck;
    expect(d.slides[0].animations.map((a) => a.effect)).toEqual(["zoom"]);
    expect(ok(d, [{ op: "setAnimations", slide: 0, animations: [] }]).deck.slides[0].animations).toEqual([]);
  });

  it("keeps an existing id passed back in, and generates new ones otherwise", () => {
    const d = ok(withEls(), [
      { op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade" }] },
    ]).deck;
    const id = d.slides[0].animations[0].id;
    const kept = ok(d, [{ op: "setAnimations", slide: 0, animations: [{ id, target: "title", kind: "exit", effect: "zoom" }] }]).deck;
    expect(kept.slides[0].animations[0]).toMatchObject({ id, kind: "exit", effect: "zoom" });
    const unknown = ok(d, [{ op: "setAnimations", slide: 0, animations: [{ id: "a_nope", target: "title", kind: "entrance", effect: "fade" }] }]).deck;
    expect(unknown.slides[0].animations[0].id).not.toBe("a_nope");
    const dup = ok(d, [
      {
        op: "setAnimations",
        slide: 0,
        animations: [
          { id, target: "title", kind: "entrance", effect: "fade" },
          { id, target: "box", kind: "entrance", effect: "fade" },
        ],
      },
    ]).deck.slides[0].animations;
    expect(dup[0].id).toBe(id);
    expect(dup[1].id).not.toBe(id);
  });

  it("target must be on that slide", () => {
    const d = withEls();
    expect(msg(set(d, [{ target: "other", kind: "entrance", effect: "fade" }]))).toBe(
      `animations[0]: no element 'other' on slide 1 [${d.slides[0].id}] index 0 (it is on slide 2 [${d.slides[1].id}] index 1)`,
    );
    expect(msg(set(d, [{ target: "ghost", kind: "entrance", effect: "fade" }]))).toBe(
      `animations[0]: no element 'ghost' on slide 1 [${d.slides[0].id}] index 0`,
    );
    const otherId = d.slides[1].elements[0].id;
    expect(set(d, [{ target: otherId, kind: "entrance", effect: "fade" }]).ok).toBe(false);
  });

  it("rejects effects that do not fit the kind", () => {
    const d = withEls();
    expect(
      msg(set(d, [
        { target: "title", kind: "entrance", effect: "fade" },
        { target: "title", kind: "entrance", effect: "fade" },
        { target: "title", kind: "entrance", effect: "pulse" },
      ])),
    ).toBe("animations[2]: effect 'pulse' is not valid for kind 'entrance' (use one of appear, fade, fly, wipe, zoom, float)");
    expect(msg(set(d, [{ target: "title", kind: "emphasis", effect: "fade" }]))).toBe(
      "animations[0]: effect 'fade' is not valid for kind 'emphasis' (use one of pulse, spin, grow)",
    );
    expect(set(d, [{ target: "title", kind: "exit", effect: "spin" }]).ok).toBe(false);
    expect(msg(set(d, [{ target: "title", kind: "enter", effect: "fade" }]))).toMatch(/^invalid op: animations\[0\]\.kind: /);
  });

  it("only fly and wipe take 'from'", () => {
    const d = withEls();
    expect(msg(set(d, [{ target: "title", kind: "entrance", effect: "fade", from: "left" }]))).toBe(
      "animations[0]: 'from' only applies to fly and wipe",
    );
    expect(set(d, [{ target: "title", kind: "entrance", effect: "fly", from: "top" }]).ok).toBe(true);
    expect(set(d, [{ target: "title", kind: "entrance", effect: "fly", from: "up" }]).ok).toBe(false);
  });

  it("validates delay and duration", () => {
    const d = withEls();
    const a = (extra: object) => set(d, [{ target: "title", kind: "entrance", effect: "fade", ...extra }]).ok;
    expect(a({ delay: -1 })).toBe(false);
    expect(a({ duration: -1 })).toBe(false);
    expect(a({ duration: 10001 })).toBe(false);
    expect(a({ duration: 10000, delay: 5000 })).toBe(true);
  });

  it("hints unknown keys inside the list", () => {
    const r = set(withEls(), [{ target: "title", kind: "entrance", efect: "fade" }]);
    expect(msg(r)).toBe("op 'animations[0]' has no prop 'efect' (did you mean 'effect'?)");
    const r2 = applyOps(withEls(), [{ op: "setAnimations", slide: 0, animation: [] }]);
    expect(msg(r2)).toMatch(/'animation'.*did you mean 'animations'/);
  });

  it("deleting an element drops its animations", () => {
    const d = ok(withEls(), [
      {
        op: "setAnimations",
        slide: 0,
        animations: [
          { target: "title", kind: "entrance", effect: "fade" },
          { target: "box", kind: "entrance", effect: "fade" },
          { target: "title", kind: "exit", effect: "fade" },
        ],
      },
      { op: "delete", target: "title" },
    ]).deck;
    const box = d.slides[0].elements[0];
    expect(d.slides[0].animations.map((a) => a.target)).toEqual([box.id]);
  });

  it("update and updateSlide cannot touch animations or transition", () => {
    const d = withEls();
    expect(applyOps(d, [{ op: "update", target: "title", props: { animations: [] } }]).ok).toBe(false);
    expect(applyOps(d, [{ op: "updateSlide", slide: 0, props: { animations: [] } }]).ok).toBe(false);
    expect(applyOps(d, [{ op: "updateSlide", slide: 0, props: { transition: { effect: "fade", duration: 1 } } }]).ok).toBe(false);
  });
});

describe("transitions", () => {
  const tr = (transition: unknown) => applyOps(newDeck(), [{ op: "setTransition", slide: 0, transition }]);
  const get = (transition: unknown) => {
    const r = tr(transition);
    if (!r.ok) throw new Error(r.message);
    return r.deck.slides[0].transition;
  };

  it("fills defaults per effect", () => {
    expect(get({ effect: "fade" })).toEqual({ effect: "fade", duration: 400 });
    expect(get({ effect: "morph" })).toEqual({ effect: "morph", duration: 700 });
    expect(get({ effect: "push" })).toEqual({ effect: "push", duration: 400, from: "bottom" });
    expect(get({ effect: "wipe", from: "top", duration: 1000 })).toEqual({ effect: "wipe", duration: 1000, from: "top" });
    expect(get({ effect: "none" })).toEqual({ effect: "none", duration: 0 });
    expect(get({ effect: "wipe" })).toEqual({ effect: "wipe", duration: 400, from: "right" });
  });

  it("validates effect, from and duration", () => {
    expect(tr({ effect: "fade", from: "left" })).toMatchObject({ ok: false, message: "transition: 'from' only applies to push and wipe" });
    expect(tr({ effect: "none", from: "left" })).toMatchObject({ ok: false, message: "transition: 'from' only applies to push and wipe" });
    expect(tr({ effect: "dissolve" }).ok).toBe(false);
    expect(tr({ effect: "fade", duration: 10001 }).ok).toBe(false);
    expect(tr({ effect: "fade", duration: -1 }).ok).toBe(false);
    const r = tr({ effect: "fade", duraton: 3 });
    expect(r.ok ? "" : r.message).toMatch(/'duraton'.*did you mean 'duration'/);
  });
});

describe("duplicateSlide", () => {
  const src = () =>
    ok(twoSlides(), [
      { op: "updateSlide", slide: 0, props: { background: "surface", notes: "say hi" } },
      { op: "add", slide: 0, element: { type: "text", name: "title" } },
      { op: "add", slide: 0, element: { type: "shape", name: "box" } },
      { op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade" }, { target: "box", kind: "emphasis", effect: "pulse" }] },
      { op: "setTransition", slide: 0, transition: { effect: "fade" } },
    ]).deck;

  it("deep-copies the slide right after the source with new ids and remapped targets", () => {
    const d = src();
    const r = ok(d, [{ op: "duplicateSlide", slide: 0 }]);
    const [a, b] = r.deck.slides;
    expect(r.deck.slides).toHaveLength(3);
    expect(r.created).toEqual([b.id]);
    expect(b.id).not.toBe(a.id);
    expect(b).toMatchObject({ background: "surface", notes: "say hi", transition: a.transition });
    expect(b.elements.map((e) => e.name)).toEqual(["title", "box"]);
    b.elements.forEach((e, i) => {
      expect(e.id).not.toBe(a.elements[i].id);
      expect({ ...e, id: "" }).toEqual({ ...a.elements[i], id: "" });
    });
    b.animations.forEach((x, i) => {
      expect(x.id).not.toBe(a.animations[i].id);
      expect(x.target).toBe(b.elements[i].id);
      expect({ ...x, id: "", target: "" }).toEqual({ ...a.animations[i], id: "", target: "" });
    });
    // editing the copy leaves the source alone
    const e = ok(r.deck, [{ op: "update", target: "title", slide: 1, props: { x: 999 } }]).deck;
    expect(e.slides[0].elements[0].x).not.toBe(999);
    expect(e.slides[1].elements[0].x).toBe(999);
    expect(DeckSchema.safeParse(e).success).toBe(true);
  });

  it("honours index and slide ids, rejects bad refs and unknown keys", () => {
    const d = src();
    const r = ok(d, [{ op: "duplicateSlide", slide: d.slides[1].id, index: 0 }]);
    expect(r.deck.slides[0].id).toBe(r.created[0]);
    expect(r.deck.slides[2].id).toBe(d.slides[1].id);
    expect(applyOps(d, [{ op: "duplicateSlide", slide: 5 }])).toMatchObject({ ok: false, message: "slide index 5 out of range" });
    expect(applyOps(d, [{ op: "duplicateSlide", slide: 0, index: 9 }]).ok).toBe(false);
    const typo = applyOps(d, [{ op: "duplicateSlide", slide: 0, idx: 1 }]);
    expect(typo.ok ? "" : typo.message).toMatch(/'idx'.*did you mean 'index'/);
  });
});

describe("colours must be a theme token or #hex", () => {
  const msg = (ops: unknown[], deck = twoSlides()) => {
    const r = applyOps(deck, ops);
    return r.ok ? "" : r.message;
  };
  const unknown = /colour 'red' is not a theme token \(bg, surface, text, muted, accent1\) or #hex/;

  it("rejects unknown tokens on every colour-bearing field", () => {
    expect(msg([{ op: "add", slide: 0, element: { type: "shape", fill: "red" } }])).toMatch(unknown);
    expect(msg([{ op: "add", slide: 0, element: { type: "shape", stroke: { color: "red", width: 1 } } }])).toMatch(unknown);
    expect(msg([{ op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "x", color: "red" }] }] } }])).toMatch(unknown);
    expect(msg([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }, { op: "update", target: "s", props: { fill: "red" } }])).toMatch(unknown);
    expect(msg([{ op: "add", slide: 0, element: { type: "shape", shadow: { color: "red", blur: 8, x: 0, y: 4 } } }])).toMatch(unknown);
    expect(msg([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }, { op: "update", target: "s", props: { shadow: { color: "red", blur: 8, x: 0, y: 4 } } }])).toMatch(unknown);
    expect(msg([{ op: "addSlide", background: "red" }])).toMatch(unknown);
    expect(msg([{ op: "updateSlide", slide: 0, props: { background: "red" } }])).toMatch(unknown);
  });

  it("accepts tokens once setTheme adds them", () => {
    expect(msg([{ op: "setTheme", theme: { colors: { red: "#ff0000" } } }, { op: "add", slide: 0, element: { type: "shape", fill: "red" } }])).toBe("");
  });

  it("does not re-check untouched legacy colours on update or duplicate", () => {
    const d = twoSlides();
    d.slides[0].background = "legacy";
    d.slides[0].elements.push({ id: "e1", name: "old", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1, fill: "legacy" });
    expect(msg([{ op: "update", target: "old", slide: 0, props: { x: 5 } }, { op: "duplicateSlide", slide: 0 }, { op: "updateSlide", slide: 0, props: { notes: "n" } }], d)).toBe("");
  });
});

describe("shape shadow", () => {
  it("adds, updates and removes a shadow", () => {
    const shadow = { color: "#00000040", blur: 8, x: 0, y: 4 };
    let d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "s", shadow } }]).deck;
    expect(d.slides[0].elements[0]).toMatchObject({ shadow });
    d = ok(d, [{ op: "update", target: "s", props: { shadow: { ...shadow, color: "accent1" } } }]).deck;
    expect(d.slides[0].elements[0]).toMatchObject({ shadow: { color: "accent1" } });
    d = ok(d, [{ op: "update", target: "s", props: { shadow: null } }]).deck;
    expect("shadow" in d.slides[0].elements[0]).toBe(false);
  });

  it("rejects a negative blur, missing fields and text elements", () => {
    const fail = (ops: unknown[]) => expect(applyOps(newDeck(), ops).ok).toBe(false);
    fail([{ op: "add", slide: 0, element: { type: "shape", shadow: { color: "text", blur: -1, x: 0, y: 0 } } }]);
    fail([{ op: "add", slide: 0, element: { type: "shape", shadow: { color: "text", blur: 1 } } }]);
    fail([{ op: "add", slide: 0, element: { type: "text", shadow: { color: "text", blur: 1, x: 0, y: 0 } } }]);
  });
});

describe("groups", () => {
  const rect = (name: string, x: number, y: number, w = 100, h = 100) => ({ type: "shape", name, x, y, w, h });
  // back → front: a, b, c, d
  const four = () =>
    ok(newDeck(), [
      { op: "add", slide: 0, element: rect("a", 0, 0) },
      { op: "add", slide: 0, element: rect("b", 200, 0) },
      { op: "add", slide: 0, element: { type: "text", name: "c", x: 400, y: 100, w: 100, h: 50, paragraphs: [{ runs: [{ text: "hi", size: 30 }] }] } },
      { op: "add", slide: 0, element: rect("d", 600, 0) },
    ]).deck;
  const names = (els: { name: string; type: string; children?: unknown[] }[]): unknown[] =>
    els.map((e) => (e.type === "group" ? { [e.name]: names(e.children as never) } : e.name));

  it("group puts the targets in a new group at the topmost target's place, keeping their order", () => {
    const r = ok(four(), [{ op: "group", targets: ["c", "a"], name: "pair" }]);
    const els = r.deck.slides[0].elements;
    expect(names(els)).toEqual(["b", { pair: ["a", "c"] }, "d"]);
    expect(r.created).toEqual([els[1].id]);
    expect(els[1]).toMatchObject({ type: "group", x: 0, y: 0, w: 500, h: 150 });
  });

  it("group defaults the name and drops the targets' animations", () => {
    const d = ok(four(), [{ op: "setAnimations", slide: 0, animations: [{ target: "a", kind: "entrance", effect: "fade" }, { target: "d", kind: "entrance", effect: "fade" }] }]).deck;
    const r = ok(d, [{ op: "group", targets: ["a", "b"] }]);
    expect(r.deck.slides[0].elements[0].name).toBe("group-1");
    expect(r.deck.slides[0].animations.map((a) => a.target)).toEqual([r.deck.slides[0].elements[2].id]);
  });

  it("group refuses targets with different parents", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }]).deck;
    const r = applyOps(d, [{ op: "group", targets: ["a", "d"] }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/same parent/);
  });

  it("nests groups, and moving a group moves every descendant", () => {
    const d = ok(four(), [
      { op: "group", targets: ["a", "b"], name: "inner" },
      { op: "group", targets: ["inner", "c"], name: "outer" },
      { op: "update", target: "outer", props: { x: 10, y: 20 } },
    ]).deck;
    const s = d.slides[0];
    expect(names(s.elements)).toEqual([{ outer: [{ inner: ["a", "b"] }, "c"] }, "d"]);
    const get = (n: string) => {
      const all = (els: typeof s.elements): typeof s.elements => els.flatMap((e) => [e, ...(e.type === "group" ? all(e.children) : [])]);
      return all(s.elements).find((e) => e.name === n)!;
    };
    expect(get("outer")).toMatchObject({ x: 10, y: 20, w: 500, h: 150 });
    expect(get("inner")).toMatchObject({ x: 10, y: 20, w: 300, h: 100 });
    expect(get("b")).toMatchObject({ x: 210, y: 20 });
    expect(get("c")).toMatchObject({ x: 410, y: 120 });
  });

  it("resizing a group scales descendants and keeps font sizes", () => {
    const d = ok(four(), [{ op: "group", targets: ["b", "c"], name: "g" }, { op: "update", target: "g", props: { w: 600, h: 300 } }]).deck;
    const g = d.slides[0].elements[1];
    if (g.type !== "group") throw new Error("not a group");
    expect(g).toMatchObject({ x: 200, y: 0, w: 600, h: 300 });
    expect(g.children[0]).toMatchObject({ x: 200, y: 0, w: 200, h: 200 });
    expect(g.children[1]).toMatchObject({ x: 600, y: 200, w: 200, h: 100, paragraphs: [{ runs: [{ size: 30 }] }] });
  });

  it("moving a child updates the group box; children cannot be set by update", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }, { op: "update", target: "b", props: { x: 900 } }]).deck;
    expect(d.slides[0].elements[0]).toMatchObject({ x: 0, w: 1000 });
    const r = applyOps(d, [{ op: "update", target: "g", props: { children: [] } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/children/);
  });

  it("rejects rotating a group", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }]).deck;
    const r = applyOps(d, [{ op: "update", target: "g", props: { rotation: 15 } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/groups cannot be rotated; rotate the children or ungroup/);
  });

  it("rejects rotating a table or chart, which PowerPoint draws unrotated", () => {
    for (const element of [{ type: "table", name: "t" }, { type: "chart", name: "c", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }] }]) {
      const added = applyOps(newDeck(), [{ op: "add", slide: 0, element: { ...element, rotation: 30 } }]);
      expect(added.ok).toBe(false);
      if (!added.ok) expect(added.message).toMatch(/tables and charts cannot be rotated/);
      const d = ok(newDeck(), [{ op: "add", slide: 0, element }]).deck;
      const r = applyOps(d, [{ op: "update", target: element.name, props: { rotation: 15 } }]);
      expect(r.ok).toBe(false);
    }
  });

  it("names are unique across the whole slide tree", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }]).deck;
    for (const op of [
      { op: "add", slide: 0, element: { type: "text", name: "a" } },
      { op: "update", target: "d", props: { name: "b" } },
      { op: "group", targets: ["c"], name: "a" },
    ]) {
      const r = applyOps(d, [op]);
      expect(r.ok, JSON.stringify(op)).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/already exists/);
    }
  });

  it("ungroup puts the children back at the group's place and drops its animations", () => {
    const d = ok(four(), [
      { op: "group", targets: ["b", "c"], name: "g" },
      { op: "setAnimations", slide: 0, animations: [{ target: "g", kind: "entrance", effect: "fade" }] },
      { op: "ungroup", target: "g" },
    ]).deck;
    expect(names(d.slides[0].elements)).toEqual(["a", "b", "c", "d"]);
    expect(d.slides[0].animations).toEqual([]);
    expect(applyOps(d, [{ op: "ungroup", target: "a" }])).toMatchObject({ ok: false, message: expect.stringMatching(/not a group/) });
  });

  it("delete and reorder work inside groups; deleting the last child removes the group", () => {
    let d = ok(four(), [{ op: "group", targets: ["a", "b", "c"], name: "g" }, { op: "reorder", target: "a", index: 2 }]).deck;
    expect(names(d.slides[0].elements)).toEqual([{ g: ["b", "c", "a"] }, "d"]);
    d = ok(d, [{ op: "delete", target: "b" }]).deck;
    expect(names(d.slides[0].elements)).toEqual([{ g: ["c", "a"] }, "d"]);
    expect(d.slides[0].elements[0]).toMatchObject({ x: 0, w: 500 });
    d = ok(d, [{ op: "setAnimations", slide: 0, animations: [{ target: "g", kind: "entrance", effect: "fade" }] }, { op: "delete", target: "c" }, { op: "delete", target: "a" }]).deck;
    expect(names(d.slides[0].elements)).toEqual(["d"]);
    expect(d.slides[0].animations).toEqual([]);
  });

  it("add with parent inserts into a group; a whole group can be added with fresh ids and unique names", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }]).deck;
    const r = ok(d, [{ op: "add", slide: 0, parent: "g", index: 0, element: rect("z", -50, 0) }]);
    expect(names(r.deck.slides[0].elements)).toEqual([{ g: ["z", "a", "b"] }, "c", "d"]);
    expect(r.deck.slides[0].elements[0]).toMatchObject({ x: -50 });
    const g = d.slides[0].elements[0];
    const copy = ok(d, [{ op: "add", slide: 0, element: { ...g, name: "g-2" } }]);
    const added = copy.deck.slides[0].elements.at(-1)!;
    expect(names([added])).toEqual([{ "g-2": ["a-2", "b-2"] }]);
    if (added.type !== "group" || g.type !== "group") throw new Error("not a group");
    expect(added.children.map((c) => c.id)).not.toContain(g.children[0].id);
    expect(copy.created).toEqual([added.id]);
    expect(applyOps(d, [{ op: "add", slide: 0, parent: "c", element: rect("y", 0, 0) }])).toMatchObject({ ok: false, message: expect.stringMatching(/not a group/) });
  });

  it("animation targets must be top-level", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }]).deck;
    const r = applyOps(d, [{ op: "setAnimations", slide: 0, animations: [{ target: "c", kind: "entrance", effect: "fade" }, { target: "a", kind: "entrance", effect: "fade" }] }]);
    expect(r).toMatchObject({ ok: false, message: "animations[1]: 'a' is inside group 'g'; animate the group" });
  });

  it("findElement returns a path; duplicateSlide gives descendants fresh ids", () => {
    const d = ok(four(), [{ op: "group", targets: ["a", "b"], name: "g" }, { op: "duplicateSlide", slide: 0 }]).deck;
    expect(findElement(d, "b", 0)).toEqual({ slideIndex: 0, path: [0, 1] });
    const ids = (s: Deck["slides"][number]) => JSON.stringify(s.elements).match(/e_[0-9a-z]{6}/g)!;
    expect(ids(d.slides[1]).some((id) => ids(d.slides[0]).includes(id))).toBe(false);
    expect(DeckSchema.parse(d)).toBeTruthy();
  });
});

it.each([
  {type:"text",paragraphs:[{runs:[{text:"bad",size:-1}]}]},
  {type:"shape",stroke:{color:"#000",width:-1}},
  {type:"shape",radius:-1},
])("rejects negative visual dimensions: %j", element => {
  expect(applyOps(newDeck(), [{op:"add",slide:0,element}]).ok).toBe(false);
});

describe("style keys outside paragraphs", () => {
  const HINT = 'text and its style live in paragraphs[].runs[] — e.g. {"paragraphs":[{"runs":[{"text":"…","size":48,"color":"accent1"}]}]}; to change only the words or only the style of an element, update props {"text":"…"} or {"style":{"color":"accent1"}}';
  const base = () => ok(newDeck(), [
    { op: "add", slide: 0, element: { type: "text", name: "t" } },
    { op: "add", slide: 0, element: { type: "shape", name: "s" } },
  ]).deck;

  // text is an update prop of its own (new words in the element's style), so it is not among them.
  it.each(["size", "color", "bold", "font", "align", "fontSize"])("update %s on text and shape points at runs", (key) => {
    for (const target of ["t", "s"]) {
      const r = applyOps(base(), [{ op: "update", target, props: { [key]: 1 } }]);
      expect(r).toMatchObject({ ok: false, message: `element '${target}' has no prop '${key}'; ${HINT}` });
    }
  });

  it("add with text points at runs", () => {
    const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "text", text: "hi" } }]);
    expect(r).toMatchObject({ ok: false, message: `new text element has no prop 'text'; ${HINT}` });
  });

  it("other typos keep the did-you-mean hint", () => {
    const r = applyOps(base(), [{ op: "update", target: "s", props: { fil: "accent1" } }]);
    expect(r).toMatchObject({ ok: false, message: "element 's' has no prop 'fil' (did you mean 'fill'?)" });
  });
});

describe("stepRun (spec v3 M4)", () => {
  const base = () => ok(newDeck(), [
    { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 80, paragraphs: [{ runs: [{ text: "Four steps" }] }] } },
    { op: "add", slide: 0, element: { type: "group", name: "steps", children: [1, 2, 3].map((n) => ({ type: "text", name: `step-${n}`, x: 80 + 360 * (n - 1), y: 300, w: 320, h: 80, paragraphs: [{ runs: [{ text: `Step ${n}` }] }] })) } },
    { op: "add", slide: 0, element: { type: "text", name: "page-number", x: 1120, y: 666, w: 80, h: 24, paragraphs: [{ runs: [{ text: "", field: "slideNumber" }] }] } },
  ]).deck;
  it("makes the slide the first step and a copy per further step, dimming what is not in focus", () => {
    const d = base(), first = d.slides[0].id;
    const r = ok(d, [{ op: "stepRun", slide: 0, steps: [{ focus: ["step-1"] }, { focus: ["step-2"] }, { focus: ["step-3"] }] }]);
    expect(r.deck.slides).toHaveLength(3);
    expect(r.created).toEqual(r.deck.slides.slice(1).map((s) => s.id));
    expect(r.deck.slides.map((s) => s.stepOf)).toEqual([undefined, first, first]);
    const op = (si: number, name: string) => walk(r.deck.slides[si].elements).find((n) => n.el.name === name)!.el.opacity;
    expect([op(0, "step-1"), op(0, "step-2"), op(0, "step-3")]).toEqual([undefined, 0.3, 0.3]);
    expect([op(2, "step-1"), op(2, "step-3"), op(2, "title"), op(2, "page-number")]).toEqual([0.3, undefined, undefined, undefined]);
    // ids are fresh, names and boxes the same
    expect(new Set(r.deck.slides.flatMap((s) => walk(s.elements).map((n) => n.el.id))).size).toBe(18);
  });
  it("takes dim and a morph between steps; unknown names fail with the list", () => {
    const r = ok(base(), [{ op: "stepRun", slide: 0, steps: [{ focus: ["steps"] }, { focus: ["step-2"] }], dim: 0, transition: "morph" }]);
    expect(r.deck.slides[1].transition).toEqual({ effect: "morph", duration: 600 });
    expect(walk(r.deck.slides[1].elements).find((n) => n.el.name === "step-1")!.el.opacity).toBe(0);
    const f = applyOps(base(), [{ op: "stepRun", slide: 0, steps: [{ focus: ["step-9"] }] }]);
    expect(!f.ok && f.message).toMatch(/no element 'step-9' on slide 1 .* index 0; names: title, steps, step-1/);
  });
  it("a step whose first slide was deleted can be run again; one whose first slide is there is refused", () => {
    const r = ok(base(), [{ op: "stepRun", slide: 0, steps: [{ focus: ["step-1"] }, { focus: ["step-2"] }, { focus: ["step-3"] }] }]);
    const f = applyOps(r.deck, [{ op: "stepRun", slide: 1, steps: [{ focus: ["step-2"] }] }]);
    expect(!f.ok && f.message).toMatch(/is a step of the run from slide 1 .*; run stepRun on that first slide/);
    const again = ok(r.deck, [{ op: "deleteSlide", slide: 0 }, { op: "stepRun", slide: 0, steps: [{ focus: ["step-2"] }, { focus: ["step-3"] }] }]);
    expect(again.deck.slides).toHaveLength(3); // the new copy, and the old run's other copy
    expect(again.deck.slides[1].stepOf).toBe(again.deck.slides[0].id);
    expect(again.deck.slides[0]).not.toHaveProperty("stepOf"); // a first slide now, for holdSizes and insert
  });
  it("a duplicate of a step starts its own run", () => {
    const r = ok(base(), [{ op: "stepRun", slide: 0, steps: [{ focus: ["step-1"] }, { focus: ["step-2"] }] }, { op: "duplicateSlide", slide: 1 }]);
    expect(r.deck.slides[2].stepOf).toBeUndefined();
  });
});

describe("r2: update paragraphs keep what they leave unset (B5)", () => {
  // A report page's body slot as it was: 20px, line height 1.6, muted, one paragraph.
  const body = () => ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "body", paragraphs: [
    { lineHeight: 1.6, align: "left", runs: [{ text: "첫 줄", size: 20, color: "muted", tracking: -10 }] },
    { lineHeight: 1.4, runs: [{ text: "둘째 줄", size: 18, bold: true }, { text: " 꼬리", size: 16, italic: true }] },
  ] } }]).deck;
  const paras = (d: Deck) => (d.slides[0].elements[0] as { paragraphs: unknown }).paragraphs;

  it("runs that set only text and weight keep the slot's size, colour and line height; past the end the first paragraph", () => {
    const d = ok(body(), [{ op: "update", target: "body", props: { paragraphs: [
      { list: "bullet", runs: [{ text: "성장 동력 ", weight: 700 }, { text: "신규 매장" }] },
      { runs: [{ text: "과제" }, { text: " 원가", color: "accent1" }] },
      { runs: [{ text: "셋째" }] },
    ] } }]).deck;
    expect(paras(d)).toEqual([
      // paragraph 0: run 0 takes run 0's style (its weight given); run 1 has no run 1 to match: paragraph 0's first run.
      { lineHeight: 1.6, align: "left", list: "bullet", runs: [{ text: "성장 동력 ", weight: 700, size: 20, color: "muted", tracking: -10 }, { text: "신규 매장", size: 20, color: "muted", tracking: -10 }] },
      // paragraph 1: run by run (bold 18px, then italic 16px); its own colour on the second run wins.
      { lineHeight: 1.4, runs: [{ text: "과제", size: 18, bold: true }, { text: " 원가", color: "accent1", size: 16, italic: true }] },
      // paragraph 2 is past the element's two: the first paragraph's alignment, line height and first run.
      { lineHeight: 1.6, align: "left", runs: [{ text: "셋째", size: 20, color: "muted", tracking: -10 }] },
    ]);
  });

  it("a run that sets weight takes no bold, null drops a key, exact replaces as given", () => {
    const d = ok(body(), [{ op: "update", target: "body", props: { paragraphs: [{ runs: [{ text: "a" }] }, { lineHeight: null, runs: [{ text: "b", weight: 400, size: null }] }] } }]).deck;
    expect(paras(d)).toEqual([
      { lineHeight: 1.6, align: "left", runs: [{ text: "a", size: 20, color: "muted", tracking: -10 }] },
      { runs: [{ text: "b", weight: 400 }] },
    ]);
    const x = ok(body(), [{ op: "update", target: "body", exact: true, props: { paragraphs: [{ runs: [{ text: "그대로" }] }] } }]).deck;
    expect(paras(x)).toEqual([{ runs: [{ text: "그대로" }] }]);
  });

  it("add keeps its meaning (no element to take from), and undo is one step: the input deck is untouched", () => {
    const d0 = body();
    const d = ok(d0, [{ op: "update", target: "body", props: { paragraphs: [{ runs: [{ text: "x" }] }] } }]).deck;
    expect((paras(d0) as { runs: { text: string }[] }[])[0].runs[0].text).toBe("첫 줄");
    expect((paras(d) as unknown[]).length).toBe(1);
    const a = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "t", paragraphs: [{ runs: [{ text: "y" }] }] } }]).deck;
    expect(paras(a)).toEqual([{ runs: [{ text: "y" }] }]);
  });
});

describe("r2: update paragraphs keep a list they leave unset", () => {
  it("a bulleted body stays bulleted when new paragraphs say nothing of the list", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "b", paragraphs: [{ list: "bullet", lineHeight: 1.6, runs: [{ text: "a", size: 20 }] }] } },
      { op: "update", target: "b", props: { paragraphs: [{ runs: [{ text: "x" }] }, { runs: [{ text: "y" }] }] } }]).deck;
    expect((d.slides[0].elements[0] as { paragraphs: { list?: string }[] }).paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet"]);
  });
});
