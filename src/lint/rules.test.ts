import { describe, expect, it } from "vitest";
import { contrastRatio, hue } from "./color";
import { lintDeck } from "./rules";
import { newDeck, type Deck, type Element, type Paragraph } from "../core/model";

const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}): Paragraph => ({ runs: [{ text, ...run }] });

function text(id: string, x: number, y: number, w: number, h: number, ps: Paragraph[] = [p("hi")]): Element {
  return { id, name: id, type: "text", x, y, w, h, paragraphs: ps };
}

function shape(id: string, x: number, y: number, w: number, h: number, fill?: string, ps?: Paragraph[]): Element {
  return { id, name: id, type: "shape", geometry: "rect", x, y, w, h, ...(fill && { fill }), ...(ps && { paragraphs: ps }) };
}

function deck(...slides: Element[][]): Deck {
  const d = newDeck();
  d.slides = slides.map((elements, i) => ({ id: `s${i + 1}`, background: "bg", elements, notes: "" }));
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
    expect(lintDeck(d, { slides: ["s2"] })).toEqual([]);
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

  it("restricts to opts.slides and orders by slide then z-order", () => {
    const d = deck([text("a", -10, 0, 100, 50)], [text("b", -10, 0, 100, 50), text("c", 1250, 0, 100, 50)]);
    expect(lintDeck(d, { slides: ["s2"] }).map((w) => w.element)).toEqual(["b", "c"]);
    expect(lintDeck(d).map((w) => w.element)).toEqual(["a", "b", "c"]);
  });
});
