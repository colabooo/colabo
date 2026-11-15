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
      `animations[0]: no element 'other' on slide 0 [${d.slides[0].id}] (it is on slide 1)`,
    );
    expect(msg(set(d, [{ target: "ghost", kind: "entrance", effect: "fade" }]))).toBe(
      `animations[0]: no element 'ghost' on slide 0 [${d.slides[0].id}]`,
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
