import { describe, expect, it } from "vitest";
import { contrastRatio, hue } from "./color";
import { lintDeck } from "./rules";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";

const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}): Paragraph => ({ runs: [{ text, ...run }] });

function text(id: string, x: number, y: number, w: number, h: number, ps: Paragraph[] = [p("hi")]): Element {
  return { id, name: id, type: "text", x, y, w, h, paragraphs: ps };
}

function shape(id: string, x: number, y: number, w: number, h: number, fill?: string, ps?: Paragraph[]): Element {
  return { id, name: id, type: "shape", geometry: "rect", x, y, w, h, ...(fill && { fill }), ...(ps && { paragraphs: ps }) };
}

function deck(...slides: Element[][]): Deck {
  const d = newDeck();
  d.slides = slides.map((elements, i) => ({ ...newSlide(), id: `s${i + 1}`, elements }));
  return d;
}

const rules = (d: Deck, opts?: Parameters<typeof lintDeck>[1]) => lintDeck(d, opts).map((w) => w.rule);

describe("color", () => {
  it("computes WCAG contrast", () => {
    expect(contrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777", "#fff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#ffffff80", "#000000")).toBeCloseTo(21, 5);
  });

  it("computes HSL", () => {
    const { h, s, l } = hue("#7c3aed");
    expect(h).toBeCloseTo(262, 0);
    expect(s).toBeGreaterThan(80);
    expect(l).toBeCloseTo(58, 0);
  });
});

describe("lintDeck", () => {
  it("off-canvas: flags boxes outside the slide with direction and px", () => {
    const w = lintDeck(deck([text("a", -20, 0, 100, 50), shape("b", 1200, 700, 81, 25)]));
    expect(w.filter((x) => x.rule === "off-canvas")).toEqual([
      { slide: "s1", element: "a", rule: "off-canvas", message: expect.stringContaining("left 20px") },
      { slide: "s1", element: "b", rule: "off-canvas", message: expect.stringMatching(/right 1px.*bottom 5px/) },
    ]);
    expect(rules(deck([text("a", 0, 0, 1280, 720)]))).not.toContain("off-canvas");
    expect(rules(deck([text("a", -0.5, 0, 100, 50)]))).not.toContain("off-canvas");
  });

  it("text-overlap: flags text boxes that intersect, ignores text over a plain shape", () => {
    expect(rules(deck([text("a", 0, 0, 200, 100), shape("b", 150, 50, 200, 100, undefined, [p("x")])]))).toContain("text-overlap");
    expect(rules(deck([shape("bg", 0, 0, 400, 400, "#ffffff"), text("a", 0, 0, 200, 100), text("b", 200, 0, 200, 100)]))).not.toContain("text-overlap");
  });

  it("text-overlap: skips pairs that are never visible at the same click step", () => {
    const anim = (id: string, target: string, kind: "entrance" | "exit", trigger: "onClick" | "withPrevious" = "onClick") =>
      ({ id, target, kind, effect: "fade" as const, trigger, delay: 0, duration: 300 });
    const swap = deck([text("a", 0, 0, 200, 100), text("b", 0, 0, 200, 100)]);
    swap.slides[0].animations = [anim("x1", "a", "exit"), anim("x2", "b", "entrance", "withPrevious")];
    expect(rules(swap)).not.toContain("text-overlap");
    const both = deck([text("a", 0, 0, 200, 100), text("b", 0, 0, 200, 100)]);
    both.slides[0].animations = [anim("x1", "a", "entrance"), anim("x2", "b", "entrance")];
    expect(rules(both)).toContain("text-overlap");
  });

  it("contrast: checks run colour against the shape behind or the background", () => {
    const fail = lintDeck(deck([text("sub", 0, 0, 200, 100, [p("x", { color: "#9ca3af", size: 18 })])]));
    expect(fail).toEqual([
      { slide: "s1", element: "sub", rule: "contrast", message: expect.stringMatching(/2\.\d:1 .*#9ca3af on #ffffff.*4\.5:1/) },
    ]);
    // large text needs only 3:1; #949494 on white is about 3.03
    expect(rules(deck([text("t", 0, 0, 200, 100, [p("x", { color: "#949494", size: 24 })])]))).not.toContain("contrast");
    expect(rules(deck([text("t", 0, 0, 200, 100, [p("x", { color: "#949494", size: 19, bold: true })])]))).not.toContain("contrast");
    // white text on a dark shape behind it passes; on the white slide it fails
    expect(rules(deck([shape("box", 0, 0, 400, 400, "#111111"), text("t", 0, 0, 200, 100, [p("x", { color: "#ffffff" })])]))).not.toContain("contrast");
    expect(rules(deck([shape("box", 300, 300, 100, 100, "#111111"), text("t", 0, 0, 200, 100, [p("x", { color: "#ffffff" })])]))).toContain("contrast");
    // a shape's own fill is its text background
    expect(rules(deck([shape("btn", 0, 0, 200, 100, "accent1", [p("go", { color: "#ffffff" })])]))).not.toContain("contrast");
  });

  it("font-count: deck-level warning on the first slide at 3+ fonts", () => {
    const d = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" }), p("z")])],[text("b", 0, 0, 100, 50, [p("y", { font: "Lora" })])]);
    expect(lintDeck(d)).toEqual([{ slide: "s1", rule: "font-count", message: expect.stringContaining("3 fonts") }]);
    expect(lintDeck(d)[0].message).toContain("stick to 1–2 font families");
    // deck-level rules attach to the first linted slide, so linting any slide surfaces them
    expect(lintDeck(d, { slides: ["s2"] })).toEqual([{ slide: "s2", rule: "font-count", message: expect.stringContaining("3 fonts") }]);
    expect(rules(deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" })])]))).not.toContain("font-count");
  });

  it("near-align: flags 1-6px misses once per pair", () => {
    const w = lintDeck(deck([text("a", 80, 0, 100, 50), text("b", 81, 300, 100, 50)]));
    expect(w).toEqual([{ slide: "s1", element: "b", rule: "near-align", message: expect.stringContaining("x=81 vs x=80") }]);
    expect(rules(deck([text("a", 80, 0, 100, 50), text("b", 80, 300, 100, 50)]))).not.toContain("near-align");
    expect(rules(deck([text("a", 80, 0, 100, 50), text("b", 90, 300, 100, 50)]))).not.toContain("near-align");
  });

  it("ai-palette: flags purple/indigo accents and shape fills", () => {
    const d = deck([shape("blob", 0, 0, 100, 100, "#6366f1")]);
    d.theme.colors.accent2 = "#7c3aed";
    expect(lintDeck(d)).toEqual([
      { slide: "s1", element: "blob", rule: "ai-palette", message: expect.stringContaining("purple/indigo") },
      { slide: "s1", rule: "ai-palette", message: expect.stringContaining("accent2") },
    ]);
    expect(rules(deck([shape("blob", 0, 0, 100, 100, "#0f766e")]))).toEqual([]);
    const two = deck([], []);
    two.theme.colors.accent1 = "#7c3aed";
    expect(lintDeck(two, { slides: ["s2"] })).toEqual([{ slide: "s2", rule: "ai-palette", message: expect.stringContaining("accent1") }]);
  });

  it("emoji-bullet: flags paragraphs that start with an emoji", () => {
    expect(rules(deck([text("l", 0, 0, 400, 100, [p("🚀 Fast"), p("Cheap")])]))).toEqual(["emoji-bullet"]);
    expect(rules(deck([text("l", 0, 0, 400, 100, [p("Fast 🚀"), p("1. Cheap")])]))).toEqual([]);
  });

  it("text-density: flags more than 40 words on a slide", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
    const w = lintDeck(deck([text("a", 0, 0, 600, 300, [p(words(30))]), text("b", 0, 400, 600, 300, [p(words(11))])]));
    expect(w).toEqual([{ slide: "s1", rule: "text-density", message: expect.stringContaining("41 words") }]);
    expect(rules(deck([text("a", 0, 0, 600, 300, [p(words(40))])]))).toEqual([]);
  });

  it("text-overflow: reports ids from the injected measurer", () => {
    const d = deck([text("a", 0, 0, 100, 50), text("b", 0, 100, 100, 50)]);
    expect(lintDeck(d, { overflow: () => ["b"] })).toEqual([
      { slide: "s1", element: "b", rule: "text-overflow", message: expect.stringContaining('"b"') },
    ]);
    expect(lintDeck(d, { overflow: () => [] })).toEqual([]);
    expect(lintDeck(d)).toEqual([]);
  });

  it("near-align: skips x when already aligned on any x kind, y independent, one hit per axis", () => {
    expect(rules(deck([text("a", 80, 0, 100, 50), text("b", 80, 300, 300, 50)]))).not.toContain("near-align");
    expect(rules(deck([text("a", 100, 0, 200, 50), text("b", 150, 300, 100, 50)]))).not.toContain("near-align");
    const y = lintDeck(deck([text("a", 0, 100, 100, 50), text("b", 500, 103, 100, 50)]));
    expect(y).toEqual([{ slide: "s1", element: "b", rule: "near-align", message: expect.stringContaining("y=103 vs y=100") }]);
    const both = lintDeck(deck([text("a", 80, 100, 100, 50), text("b", 82, 103, 100, 50)])).filter((w) => w.rule === "near-align");
    expect(both.map((w) => w.message)).toEqual([expect.stringContaining("x=82 vs x=80"), expect.stringContaining("y=103 vs y=100")]);
  });

  it("contrast: non-hex colours get one clear warning, never NaN", () => {
    const run = lintDeck(deck([text("t", 0, 0, 200, 100, [p("x", { color: "white" })])]));
    expect(run).toEqual([{ slide: "s1", element: "t", rule: "contrast",
      message: 'colour "white" on "t" is not a theme token or #hex; use a theme token or #hex so contrast can be checked' }]);
    // a non-hex shape fill is not a backdrop; the slide background is used instead
    expect(lintDeck(deck([shape("box", 0, 0, 400, 400, "transparent"), text("t", 0, 0, 200, 100)]))).toEqual([]);
    const d = deck([text("t", 0, 0, 200, 100)]);
    d.slides[0].background = "transparent";
    expect(lintDeck(d)).toEqual([{ slide: "s1", element: "t", rule: "contrast", message: expect.stringContaining('colour "transparent"') }]);
    expect(rules(deck([shape("blob", 0, 0, 100, 100, "white")]))).toEqual([]);
    expect(JSON.stringify(lintDeck(d))).not.toContain("NaN");
  });

  it("contrast: advises lightening text on dark backgrounds", () => {
    const d = deck([text("t", 0, 0, 200, 100, [p("x", { color: "#444444", size: 18 })])]);
    d.slides[0].background = "#000000";
    expect(lintDeck(d)[0].message).toMatch(/lighten the text or change the background/);
    expect(lintDeck(deck([text("t", 0, 0, 200, 100, [p("x", { color: "#9ca3af", size: 18 })])]))[0].message)
      .toMatch(/darken the text or change the background/);
  });

  it("contrast backdrop ignores lines; text over a translucent shape is not checked", () => {
    const white = [p("x", { color: "#ffffff" })];
    expect(rules(deck([{ ...shape("ln", 0, 0, 400, 400, "#000000"), geometry: "line" } as Element, text("t", 0, 0, 200, 100, white)]))).toContain("contrast");
    // The real backdrop is a blend we don't compute; the slide background would give a wrong ratio.
    expect(rules(deck([{ ...shape("veil", 0, 0, 400, 400, "#000000"), opacity: 0.5 }, text("t", 0, 0, 200, 100, white)]))).not.toContain("contrast");
    expect(rules(deck([shape("veil", 0, 0, 400, 400, "#00000080"), text("t", 0, 0, 200, 100, white)]))).not.toContain("contrast");
  });

  it("contrast is not checked over an image, unless a solid shape sits between", () => {
    const img = (id: string): Element => ({ id, name: id, type: "image", assetId: "a1", fit: "cover", x: 0, y: 0, w: 1280, h: 720 });
    const white = [p("x", { color: "#ffffff" })];
    // White text on the white slide background would fail, but it sits on a photo.
    expect(rules(deck([img("photo"), text("t", 0, 0, 200, 100, white)]))).not.toContain("contrast");
    // A solid card above the photo is the backdrop again.
    expect(rules(deck([img("photo"), shape("card", 0, 0, 400, 400, "#ffffff"), text("t", 0, 0, 200, 100, white)]))).toContain("contrast");
    // A translucent veil above a solid card still blocks the check.
    expect(rules(deck([shape("card", 0, 0, 400, 400, "#ffffff"), shape("veil", 0, 0, 400, 400, "#00000080"), text("t", 0, 0, 200, 100, white)]))).not.toContain("contrast");
    // An image off to the side does not matter.
    expect(rules(deck([{ ...img("photo"), x: 600, w: 100, h: 100 }, text("t", 0, 0, 200, 100, white)]))).toContain("contrast");
  });

  it("contrast backdrop: alpha hex fills are not solid; a non-hex own fill falls through", () => {
    const white = [p("x", { color: "#ffffff" })];
    const dark = (...els: Element[]) => { const d = deck(els); d.slides[0].background = "#000000"; return d; };
    expect(rules(dark(shape("veil", 0, 0, 400, 400, "#ffffff80"), text("t", 0, 0, 200, 100, white)))).not.toContain("contrast");
    expect(rules(dark(shape("veil", 0, 0, 400, 400, "#fff8"), text("t", 0, 0, 200, 100, white)))).not.toContain("contrast");
    expect(rules(dark(shape("card", 0, 0, 400, 400, "#ffffffff"), text("t", 0, 0, 200, 100, white)))).toContain("contrast");
    expect(lintDeck(dark(shape("btn", 0, 0, 200, 100, "transparent", white)))).toEqual([]);
    expect(rules(dark(shape("btn", 0, 0, 200, 100, "#ffffff80", white)))).not.toContain("contrast");
  });

  it("ai-palette ignores line fills", () => {
    expect(rules(deck([{ ...shape("ln", 0, 0, 100, 100, "#7c3aed"), geometry: "line" } as Element]))).toEqual([]);
  });

  it("emoji-bullet ignores text symbols like © and ™, catches FE0F emoji", () => {
    expect(rules(deck([text("l", 0, 0, 400, 100, [p("© 2026 Acme"), p("™ mark"), p("‼ wow")])]))).toEqual([]);
    expect(rules(deck([text("l", 0, 0, 400, 100, [p("❤️ love")])]))).toEqual(["emoji-bullet"]);
  });

  it("font-count normalises names", () => {
    const d = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" }), p("y", { font: " inter " }), p("z", { font: "pretendard" })])]);
    expect(rules(d)).not.toContain("font-count");
  });

  it("text-overflow ignores ids not on the slide", () => {
    expect(lintDeck(deck([text("a", 0, 0, 100, 50)]), { overflow: () => ["ghost"] })).toEqual([]);
  });

  it("restricts to opts.slides and orders by slide then z-order", () => {
    const d = deck([text("a", -10, 0, 100, 50)], [text("b", -10, 0, 100, 50), text("c", 1250, 0, 100, 50)]);
    expect(lintDeck(d, { slides: ["s2"] }).map((w) => w.element)).toEqual(["b", "c"]);
    expect(lintDeck(d).map((w) => w.element)).toEqual(["a", "b", "c"]);
  });

  it("groups: rules run on leaves, siblings in a group overlap, the group box itself is not linted", () => {
    const g: Element = { id: "g", name: "g", type: "group", x: 0, y: 0, w: 2000, h: 100, children: [text("a", 0, 0, 100, 50), text("b", 50, 0, 100, 50), shape("wide", 0, 0, 2000, 100)] };
    const w = lintDeck(deck([g]));
    expect(w.filter((x) => x.rule === "text-overlap").map((x) => x.element)).toEqual(["b"]);
    expect(w.filter((x) => x.rule === "off-canvas").map((x) => x.element)).toEqual(["wide"]);
  });
});

describe("chart rules", () => {
  const chart = (over: Record<string, unknown>): Element => ({ id: "c", name: "c", type: "chart", kind: "bar", x: 100, y: 100, w: 640, h: 360, categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }], ...over }) as Element;
  const series = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `s${i}`, values: [1, 2] }));

  it("flags five or more series, passes four", () => {
    expect(rules(deck([chart({ series: series(5) })]))).toContain("chart-series");
    expect(rules(deck([chart({ series: series(4) })]))).not.toContain("chart-series");
  });
  it("flags seven or more pie slices, passes six", () => {
    const pie = (n: number) => chart({ kind: "pie", categories: Array.from({ length: n }, (_, i) => `c${i}`), series: [{ name: "s", values: Array(n).fill(1) }] });
    expect(rules(deck([pie(7)]))).toContain("pie-slices");
    expect(rules(deck([pie(6)]))).not.toContain("pie-slices");
  });
  it("flags a series colour under 3:1 against the slide background", () => {
    expect(lintDeck(deck([chart({ series: [{ name: "pale", values: [1, 2], color: "#dddddd" }] })])).find((w) => w.rule === "contrast")?.message)
      .toBe('"c" series "pale" colour #dddddd on #ffffff is 1.36:1; graphics need 3:1 (WCAG 1.4.11)');
    expect(rules(deck([chart({})]))).not.toContain("contrast");
  });
});
