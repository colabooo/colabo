import { describe, expect, it } from "vitest";
import { contrastRatio, hue } from "../core/color";
import { lintDeck } from "./rules";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { applyOps } from "../core/ops";
import { walk } from "../core/tree";
const applyOk = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };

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

  it("font-count: deck-level warning on the first slide past the theme's fonts", () => {
    const d = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" }), p("z")])],[text("b", 0, 0, 100, 50, [p("y", { font: "Lora" })])]);
    const unknown = { rule: "font-unknown", message: expect.stringContaining('"Lora" is not bundled with Colabo') };
    expect(lintDeck(d)).toEqual([{ slide: "s1", rule: "font-count", message: expect.stringContaining("3 font families") }, { slide: "s1", ...unknown }]);
    expect(lintDeck(d)[0].message).toContain('run font "heading" for titles');
    expect(lintDeck(d)[1].message).toContain("use a bundled font: Pretendard, Inter, Geist, JetBrains Mono, Paperlogy, MaruBuri, Instrument Serif, Black Han Sans");
    // deck-level rules attach to the first linted slide, so linting any slide surfaces them
    expect(lintDeck(d, { slides: ["s2"] })).toEqual([{ slide: "s2", rule: "font-count", message: expect.stringContaining("3 font families") }, { slide: "s2", ...unknown }]);
    expect(rules(deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" })])]))).not.toContain("font-count");
    // one family besides the theme's is already a second system
    expect(rules(deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" }), p("z")])]))).toContain("font-count");
  });

  it("near-align: flags 1-6px misses once per pair", () => {
    const w = lintDeck(deck([text("a", 80, 100, 100, 50), text("b", 81, 300, 100, 50)]));
    expect(w).toEqual([{ slide: "s1", element: "b", rule: "near-align", message: expect.stringContaining("x=81 vs x=80") }]);
    expect(rules(deck([text("a", 80, 100, 100, 50), text("b", 80, 300, 100, 50)]))).not.toContain("near-align");
    expect(rules(deck([text("a", 80, 100, 100, 50), text("b", 90, 300, 100, 50)]))).not.toContain("near-align");
  });
  it("near-align: page furniture is compared with furniture only (r3 C14: a head-band label 2px from a body arrow)", () => {
    // The section label in the head band (y 30–54) ends at x 600, an arrow in the body at 602: unrelated.
    expect(rules(deck([text("section-label", 80, 30, 520, 24), text("arrow", 546, 340, 56, 20)]))).not.toContain("near-align");
    // A foot-line source 3px from the slide number's box: both furniture, still flagged.
    expect(rules(deck([text("source", 80, 664, 960, 28), text("page-number", 1120, 667, 80, 28)]))).toContain("near-align");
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

  it("font-count counts the theme's heading, body and mono as one, tokens included, and knows the bundled and common fonts", () => {
    const d = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Paperlogy" }), p("y", { font: "JetBrains Mono" }), p("z"), p("h", { font: "heading" }), p("m", { font: "mono" })])]);
    d.theme.fonts = { ...d.theme.fonts, heading: "Paperlogy", mono: "JetBrains Mono" };
    expect(rules(d)).toEqual([]);
    const e = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Arial" }), p("y", { font: "Malgun Gothic" })])]);
    expect(rules(e)).not.toContain("font-unknown");
  });

  it("font-count normalises names", () => {
    const d = deck([text("a", 0, 0, 100, 50, [p("x", { font: "Inter" }), p("y", { font: " inter " }), p("z", { font: "pretendard" })])]);
    d.theme.fonts.heading = "Inter";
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

describe("composition rules", () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  const title = (size = 56) => text("title", 80, 64, 1120, 80, [p("Churn fell after onboarding changes", { size, bold: true })]);
  const img = (id: string, x: number, y: number, w: number, h: number): Element => ({ id, name: id, type: "image", assetId: "a1", fit: "cover", x, y, w, h });
  const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);

  it("vertical-balance: flags content that stops above 70% of the height with the bottom empty", () => {
    const top = deck([title(), text("body", 80, 180, 1120, 240, [p(words(25))])]);
    expect(only(top, "vertical-balance")).toEqual([{ slide: "s1", rule: "vertical-balance",
      message: "content ends at y=420 (58% of the height), leaving the bottom 300px empty; centre the content in the space under the title, anchor it to the bottom, or give the slide one larger focal element" }]);
    // Reaching 70% (504px) passes: 180 + 324 = 504; 180 + 323 = 503 does not.
    expect(only(deck([title(), text("body", 80, 180, 1120, 324, [p(words(25))])]), "vertical-balance")).toEqual([]);
    expect(only(deck([title(), text("body", 80, 180, 1120, 323, [p(words(25))])]), "vertical-balance")).toHaveLength(1);
    // A source line or page number in the foot band (y 620 and below) is on every page: it does not say where the
    // content ends (round r1 B16: a report page with its body high read as finished because of its source line).
    expect(only(deck([title(), text("body", 80, 180, 1120, 240, [p(words(25))]), text("source", 80, 620, 600, 40, [p("Source: survey", { size: 18 })])]), "vertical-balance")).toHaveLength(1);
    // Real content below 504 still counts: a block from 500 to 540 is not in the foot band (it starts above 620).
    expect(only(deck([title(), text("body", 80, 180, 1120, 240, [p(words(25))]), text("note", 80, 500, 600, 40, [p("A note", { size: 18 })])]), "vertical-balance")).toEqual([]);
  });

  it("vertical-balance: skips cover and section slides, full-bleed images and title-only slides", () => {
    // ≤ 3 short text elements and nothing else: a cover or section slide may sit high on purpose.
    expect(only(deck([title(96), text("sub", 80, 180, 1120, 60, [p("Q3 review · Nov 2026")])]), "vertical-balance")).toEqual([]);
    expect(only(deck([img("photo", 0, 0, 1280, 720), title(), text("body", 80, 180, 1120, 240, [p(words(25))])]), "vertical-balance")).toEqual([]);
    expect(only(deck([title()]), "vertical-balance")).toEqual([]);
    // A full-slide backdrop shape is not content; a small image high up still is.
    expect(only(deck([shape("bg", 0, 0, 1280, 720, "surface"), title(), text("body", 80, 180, 1120, 240, [p(words(25))])]), "vertical-balance")).toHaveLength(1);
    expect(only(deck([title(), img("shot", 80, 180, 400, 200), text("cap", 520, 180, 400, 60, [p("caption")])]), "vertical-balance")).toHaveLength(1);
  });

  it("weak-hierarchy: a big title over four or more small texts and nothing else asks for a focal element", () => {
    const steps = [0, 1, 2].map((i) => text(`step-${i}`, 80 + i * 380, 200, 340, 200, [p(words(6), { size: 24 })]));
    expect(only(deck([title(), ...steps]), "weak-hierarchy")).toEqual([{ slide: "s1", element: "title", rule: "weak-hierarchy",
      message: '"title" is 56px and every other text is 24px or smaller (4 text elements, no image, chart or table); add one focal element: a key number or phrase at 36–96px, an image or a chart' }]);
    expect(only(deck([title(), ...steps.slice(1)]), "weak-hierarchy")).toEqual([]); // 3 text elements
    expect(only(deck([title(44), ...steps]), "weak-hierarchy")).toEqual([]);
    expect(only(deck([title(), ...steps.slice(1), text("num", 80, 500, 400, 120, [p("18%", { size: 96 })])]), "weak-hierarchy")).toEqual([]);
    expect(only(deck([title(), ...steps, img("shot", 80, 420, 400, 200)]), "weak-hierarchy")).toEqual([]);
    // A mid level between title and body is hierarchy enough.
    expect(only(deck([title(), ...steps.slice(1), text("lead", 80, 420, 800, 60, [p("Most of it in March", { size: 36 })])]), "weak-hierarchy")).toEqual([]);
  });

  it("small-text: flags slides where most non-title words are 18px or smaller", () => {
    const d = deck([title(), text("body", 80, 200, 1120, 300, [p(words(12), { size: 18 }), p(words(4), { size: 28 })])]);
    expect(only(d, "small-text")).toEqual([{ slide: "s1", rule: "small-text",
      message: "12 of 16 words outside the title are 18px or smaller; set main text at 24px or more and keep 18px for captions and sources" }]);
    expect(only(deck([title(), text("body", 80, 200, 1120, 300, [p(words(8), { size: 18 }), p(words(8))])]), "small-text")).toEqual([]); // half is fine
    expect(only(deck([title(), text("cap", 80, 600, 600, 40, [p(words(6), { size: 14 })])]), "small-text")).toEqual([]); // a caption alone
    expect(only(deck([text("title", 80, 64, 1120, 80, [p(words(20), { size: 18 })])]), "small-text")).toEqual([]); // the title itself is not counted
  });

  it("ordinary slides stay quiet: a four-line cover, a title + chart with a source line, a title + image with a caption", () => {
    // display type at display line height (display-leading)
    const display = () => { const t = title(96) as Element & { paragraphs: { lineHeight?: number }[] }; t.paragraphs[0].lineHeight = 1; return t; };
    const cover = deck([display(), text("sub", 80, 200, 1120, 40, [p("Growth team quarterly update", { size: 24 })]),
      text("who", 80, 560, 600, 30, [p("Jane Doe", { size: 20 })]), text("when", 80, 600, 600, 30, [p("Nov 2026", { size: 18 })])]);
    expect(lintDeck(cover)).toEqual([]);
    // A display-size title is the focal element even with a longer subtitle and a label or two.
    const wordy = deck([display(), text("mark", 80, 20, 400, 40, [p("Colabo", { size: 24 })]),
      text("sub", 80, 200, 1120, 40, [p(words(14), { size: 24 })]), text("when", 80, 600, 600, 30, [p("Nov 2026", { size: 24 })]),
      shape("tag", 900, 460, 112, 40, "surface", [p("Claude", { size: 18 })])]);
    expect(lintDeck(wordy)).toEqual([]);
    const chart: Element = { id: "c", name: "c", type: "chart", kind: "bar", x: 80, y: 180, w: 1120, h: 400, categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }] };
    const source = text("source", 80, 600, 1120, 40, [p(words(14), { size: 16 })]);
    expect(only(deck([title(), chart, source]), "small-text")).toEqual([]);
    expect(only(deck([title(), img("shot", 80, 180, 1120, 400), source]), "small-text")).toEqual([]);
    // More small text than a caption still counts on such a slide.
    expect(only(deck([title(), chart, text("source", 80, 600, 1120, 80, [p(words(24), { size: 16 })])]), "small-text")).toHaveLength(1);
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

describe("image-slot", () => {
  it("warns about an image slot left empty, naming how to fill it", () => {
    const slot: Element = { id: "i", name: "photo", type: "image", fit: "cover", x: 640, y: 0, w: 640, h: 720 };
    const w = lintDeck(deck([slot])).filter((x) => x.rule === "image-slot");
    expect(w).toEqual([{ slide: "s1", element: "i", rule: "image-slot", message: 'image slot "photo" is empty: it exports as a placeholder panel; fill it with update props {"path":"/absolute/photo.jpg"} or delete it' }]);
    expect(rules(deck([{ ...slot, assetId: "img_x" } as Element]))).not.toContain("image-slot");
  });
});

describe("design system v2 rules", () => {
  const group = (name: string, children: Element[]): Element => ({ id: `g-${name}-${children[0].id}`, name, type: "group", x: 0, y: 0, w: 1, h: 1, children });
  const body = (id: string, n = 8) => text(id, 80, 200, 1120, 300, [p(Array.from({ length: n }, (_, i) => `word${i}`).join(" "))]);
  const only = (d: Deck, rule: string, opts?: Parameters<typeof lintDeck>[1]) => lintDeck(d, opts).filter((w) => w.rule === rule);

  it("layout-repeat: the same built-in layout on two slides in a row", () => {
    const d = deck([group("metric-grid", [body("a")])], [group("metric-grid-2", [body("b")])], [group("metric-grid", [body("c")])]);
    expect(only(d, "layout-repeat")).toEqual([]);
    const e = deck([group("bento", [body("a")])], [group("bento", [body("b")])]);
    expect(only(e, "layout-repeat")).toEqual([{ slide: "s2", rule: "layout-repeat", message: expect.stringContaining('"bento" layout') }]);
    // page furniture is on every slide by design
    expect(only(deck([group("page-furniture", [body("a")])], [group("page-furniture", [body("b")])]), "layout-repeat")).toEqual([]);
  });

  it("furniture-drift: page furniture a pixel or more from where the other slides have it", () => {
    const num = (id: string, x: number) => ({ ...text(id, x, 668, 80, 24), name: "page-number" });
    // Most slides at 1120: 1126 (6px), 1123 (3px) and 1121 (1px) drift; 1120.4 rounds to the same place (0.4px).
    const d = deck([num("a", 1120)], [num("b", 1120)], [num("c", 1126)], [num("d", 1123)], [num("e", 1121)], [num("f", 1120.4)]);
    expect(only(d, "furniture-drift").map((w) => w.element)).toEqual(["c", "d", "e"]);
    // Two layouts' heads 2px apart (round r1 B13: a section label at y 28 on one page, y 30 on the others).
    const label = (id: string, y: number) => ({ ...text(id, 80, y, 600, 24), name: "section-label" });
    expect(only(deck([label("p", 30)], [label("q", 30)], [label("r", 28)]), "furniture-drift").map((w) => w.element)).toEqual(["r"]);
  });

  it("deck-rhythm: one background across 9+ slides, and 8 content slides in a row", () => {
    const content = () => [text("t", 80, 64, 1120, 80, [p("A title that states a point", { size: 56 })]), body("b", 30)];
    const d = deck(...Array.from({ length: 9 }, content));
    expect(only(d, "deck-rhythm").map((w) => w.message)).toEqual([expect.stringContaining("all 9 slides share one background"), expect.stringContaining("slides 1–8 are 8 content slides")]);
    d.slides[4].background = "text";
    d.slides[4].elements = [text("s", 80, 300, 1120, 120, [p("Section", { size: 96 })])];
    expect(only(d, "deck-rhythm")).toEqual([]);
    expect(only(deck(...Array.from({ length: 9 }, content)), "deck-rhythm", { slides: ["s1"] })).toEqual([]); // a whole-deck check
  });

  it("display-leading: wrapping Latin display above 1.1, multi-line Korean titles under 1.2", () => {
    const latin = text("t", 80, 200, 600, 300, [{ runs: [{ text: "A long display line that wraps", size: 96 }] }]);
    expect(only(deck([latin]), "display-leading")).toHaveLength(1);
    expect(only(deck([text("t", 80, 200, 1120, 300, [{ lineHeight: 1, runs: [{ text: "A long display line that wraps", size: 96 }] }])]), "display-leading")).toEqual([]);
    const ko = text("k", 80, 200, 1120, 300, [{ lineHeight: 1, runs: [{ text: "회의 자료는", size: 96 }] }, { lineHeight: 1, runs: [{ text: "같이 만듭니다", size: 96 }] }]);
    expect(only(deck([ko]), "display-leading")[0].message).toContain("Hangul needs 1.2–1.3");
  });

  it("ko-orphan comes from the measure; accent-area counts accent fills on content slides", () => {
    const t = text("t", 80, 64, 1120, 80, [p("제목", { size: 56 })]);
    expect(only(deck([t]), "ko-orphan", { orphans: () => ["t"] })).toEqual([{ slide: "s1", element: "t", rule: "ko-orphan", message: expect.stringContaining("one word alone") }]);
    const loud = deck([t, shape("panel", 0, 200, 1280, 300, "accent1"), body("b", 30)]);
    expect(only(loud, "accent-area")[0].message).toContain("accent1 fills 42%");
    expect(only(deck([shape("panel", 0, 0, 1280, 720, "accent1"), text("s", 80, 300, 1120, 120, [p("Section", { size: 96 })])]), "accent-area")).toEqual([]); // a section
  });

  it("chart-legend, missing-source and label-title", () => {
    const chart = (series: number, extra = {}): Element => ({ id: "c", name: "c", type: "chart", kind: "bar", x: 80, y: 180, w: 1120, h: 400, categories: ["a", "b"],
      series: Array.from({ length: series }, (_, i) => ({ name: `s${i}`, values: [1, 2] })), ...extra });
    const title = text("t", 80, 64, 1120, 80, [p("Revenue doubled in Q4", { size: 56 })]);
    expect(only(deck([title, chart(1, { legend: true })]), "chart-legend")).toHaveLength(1);
    expect(only(deck([title, chart(3)]), "chart-legend")).toHaveLength(1);
    expect(only(deck([title, chart(3, { highlight: ["b"] })]), "chart-legend")).toEqual([]);
    expect(only(deck([title, chart(1)]), "missing-source")).toHaveLength(1);
    expect(only(deck([title, chart(1), text("source", 80, 640, 600, 24, [p("Finance, 2026", { size: 16 })])]), "missing-source")).toEqual([]);
    expect(only(deck([title, chart(1), text("note", 80, 640, 600, 24, [p("출처: 재무팀", { size: 16 })])]), "missing-source")).toEqual([]);
    const label = (s: string) => only(deck([text("t", 80, 64, 1120, 80, [p(s, { size: 56 })]), body("b", 25)]), "label-title");
    expect(label("Market overview")).toHaveLength(1);
    expect(label("시장 현황")).toHaveLength(1);
    expect(label("시장이 두 배로 컸습니다")).toEqual([]);
    expect(label("Churn fell 18%")).toEqual([]);
  });

  it("text-density follows the report recipe and asks report pages for a head message", () => {
    const d = deck([text("t", 80, 64, 1120, 80, [p("A title that states a point", { size: 56 })]), body("b", 60)]);
    expect(only(d, "text-density")).toHaveLength(1);
    d.recipe = "report";
    expect(only(d, "text-density").map((w) => w.message)).toEqual([expect.stringContaining("without a head message")]);
    d.slides[0].elements.push({ ...text("h", 80, 132, 1120, 60, [p("결론 문장", { size: 26 })]), name: "headline" });
    expect(only(d, "text-density")).toEqual([]);
  });

  it("small-text leaves page furniture in the head and foot bands alone", () => {
    const t = text("t", 80, 64, 1120, 80, [p("A title that states a point", { size: 56 })]);
    const furniture = [text("a", 80, 30, 520, 24, [p("Section name and deck name here", { size: 14 })]), text("b", 80, 664, 900, 24, [p("Source line with several words in it", { size: 14 })])];
    expect(only(deck([t, ...furniture, body("c", 6)]), "small-text")).toEqual([]);
    const long = text("long", 80, 664, 1120, 24, [p(Array.from({ length: 45 }, (_, i) => `w${i}`).join(" "), { size: 14 })]);
    expect(only(deck([t, long, body("c", 6)]), "text-density")).toEqual([]);
  });
});

describe("double-rule", () => {
  const rules = (d: Deck) => lintDeck(d).filter((w) => w.rule === "double-rule");
  const tableClean = (y = 244) => ({ op: "insertComponent", slide: 0, component: "table-clean", y, text: { table: "구분\t실적\n매출\t1,284" } });
  it("flags table-clean put under a report page's rule (the old route), with a hint to the table slot", () => {
    // A report page with a body keeps its rule; its body deleted and a table put there doubles it.
    let d = applyOk(newDeck(), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "손익", headline: "매출 1,284억 원", body: "첫째" } }]);
    const body = walk(d.slides[0].elements).find((n) => n.el.name === "body")!.el.id;
    d = applyOk(d, [{ op: "delete", target: body }, tableClean()]);
    const ws = rules(d);
    expect(ws).toHaveLength(1);
    // r2 B4: the message names the line to delete (the page's rule, above the table) and the warning sits on it.
    const rule = walk(d.slides[0].elements).find((n) => n.el.name === "rule")!.el.id;
    expect(ws[0].message).toMatch(new RegExp(`"rule" and "table" header rule .*double line; delete "rule" \\[${rule}\\], or on a report page fill its "table" slot`));
    expect(ws[0].element).toBe(rule);
  });
  it("passes the report page's own table slot, a lone table, and rules apart or of other widths", () => {
    expect(rules(applyOk(newDeck(), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "손익", table: "구분\t실적\n매출\t1,284" } }]))).toEqual([]);
    expect(rules(applyOk(newDeck(), [tableClean()]))).toEqual([]);
    const line = (y: number, w = 1120) => ({ op: "add", slide: 0, element: { type: "shape", geometry: "line", name: `l${y}`, x: 80, y, w, h: 0, stroke: { color: "text", width: 1 } } });
    // layout.doubleRule.gap 32: 200 → 233 is 33px apart (passes), 200 → 232 is 32px (doubled), 200 → 260 is 60px.
    expect(rules(applyOk(newDeck(), [line(200), line(260)]))).toEqual([]);
    expect(rules(applyOk(newDeck(), [line(200), line(233)]))).toEqual([]);
    expect(rules(applyOk(newDeck(), [line(200), line(232)]))).toHaveLength(1);
    expect(rules(applyOk(newDeck(), [line(200), line(204)]))).toHaveLength(1);
    // Widths need not match (round r1 B8/B10: a 544px grid rule 24px under a 1120px page rule): 600 of 1120 overlaps
    // all of the shorter one. Side by side they share no stretch: a 600px rule from x 700 overlaps x 700–1200, 500px,
    // under half of its 600 (300 is half; 500 ≥ 300 still doubles), so only a rule that starts at x 1000 (200px shared,
    // under 300) passes.
    expect(rules(applyOk(newDeck(), [line(200), line(224, 600)]))).toHaveLength(1);
    const lineAt = (x: number, y: number, w: number) => ({ op: "add", slide: 0, element: { type: "shape", geometry: "line", name: `m${x}`, x, y, w, h: 0, stroke: { color: "text", width: 1 } } });
    expect(rules(applyOk(newDeck(), [line(200), lineAt(700, 224, 600)]))).toHaveLength(1);
    expect(rules(applyOk(newDeck(), [line(200), lineAt(1000, 224, 600)]))).toEqual([]);
    // Text between the two rules makes them a block's frame, not a double line.
    expect(rules(applyOk(newDeck(), [line(200), line(232), { op: "add", slide: 0, element: { type: "text", name: "between", x: 80, y: 206, w: 400, h: 20, paragraphs: [{ runs: [{ text: "row", size: 14 }] }] } }]))).toEqual([]);
  });
});

describe("lint by recipe (src/kb/rules.json)", () => {
  const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");
  const withRecipe = (recipe: Deck["recipe"], ...slides: Element[][]) => ({ ...deck(...slides), recipe });
  const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);

  it("text-density reads words.max per recipe; changing the value in rules.json changes the lint", async () => {
    const { RULES } = await import("../kb");
    const slide = [text("t", 80, 64, 1120, 80, [p("Title", { size: 56 })]), text("b", 80, 200, 1120, 300, [p(words(14), { size: 32 })])];
    expect(only(withRecipe("keynote", slide), "text-density")[0]?.message).toMatch(/^15 words \(b 14, t 1\); a keynote slide carries at most 12 \(aim 6\)/);
    expect(only(withRecipe("pitch", slide), "text-density")).toEqual([]);
    expect(only(deck(slide), "text-density")).toEqual([]); // no recipe: 40 as before
    const v = RULES["words.max"].value as Record<string, number>, was = v.keynote;
    try { v.keynote = 20; expect(only(withRecipe("keynote", slide), "text-density")).toEqual([]); } finally { v.keynote = was; }
  });

  it("text-density holds a statement slot to words.statement.max", () => {
    const d = withRecipe("keynote", [text("claim", 120, 200, 1040, 280, [p("에이전트가 만든 슬라이드는 어딘가 다 비슷해 보이고 그래서 아무도 기억하지 못합니다", { size: 64 })])]);
    expect(only(d, "text-density")[0]?.message).toMatch(/"claim" is a 11-word statement; keep it to 9/);
  });

  it("weak-hierarchy: a shown deck's focal text must out-size the next by type.focalRatio.min; a read deck's barely", () => {
    // 56 over 32: 1.75×, under keynote's 2.5 with the 32px line above its 28px floor (type.body.min.keynote).
    const slide = [text("t", 80, 64, 1120, 80, [p("Title", { size: 56 })]), text("b", 80, 300, 1120, 60, [p("Body line", { size: 32 })])];
    expect(only(withRecipe("keynote", slide), "weak-hierarchy")[0]?.message).toMatch(/1.75×\); a keynote slide needs its focal text 2.5× the next/);
    expect(only(withRecipe("report", slide), "weak-hierarchy")).toEqual([]);
  });

  it("small-text: the floor is type.body.min for the recipe; nothing under type.caption.min anywhere", () => {
    const slide = [text("t", 80, 64, 1120, 80, [p("Title", { size: 88 })]), text("b", 80, 300, 1120, 200, [p(words(12), { size: 24 })])];
    // Shown decks check each text the audience reads: 24px under keynote's 28 is named; pitch's 22 passes it.
    expect(only(withRecipe("keynote", slide), "small-text")[0]?.message).toMatch(/^"b" is 24px; a keynote deck sets text the audience reads \(a label that explains a number included\) at 28px or more/);
    expect(only(withRecipe("pitch", slide), "small-text")).toEqual([]);
    // Read decks keep the word count: 12 of 12 words at 17px under report's 18.
    const read = [slide[0], text("b", 80, 300, 1120, 200, [p(words(12), { size: 17 })])];
    expect(only(withRecipe("report", read), "small-text")[0]?.message).toMatch(/12 of 12 words outside the title are under 18px/);
    expect(only(deck([...slide, text("tiny", 80, 600, 400, 20, [p("fine print", { size: 12 })])]), "small-text")[0]?.message).toMatch(/under 14px/);
  });

  it("display-leading checks Hangul line height by size band in recipe decks, the old rule without one", () => {
    const two = (size: number, lh: number) => text("t", 80, 200, 1120, 300, [{ lineHeight: lh, runs: [{ text: "가나다라 마바사", size }] }, { lineHeight: lh, runs: [{ text: "아자차카 타파하", size }] }]);
    expect(only(withRecipe("keynote", [two(64, 1.2)]), "display-leading")[0]?.message).toMatch(/statement text needs at least 1.3/);
    expect(only(withRecipe("keynote", [two(64, 1.4)]), "display-leading")).toEqual([]);
    expect(only(withRecipe("report", [two(24, 1.2)]), "display-leading")[0]?.message).toMatch(/body text needs at least 1.4/);
    expect(only(deck([two(24, 1.2)]), "display-leading")).toEqual([]);
    expect(only(deck([two(64, 1.15)]), "display-leading")).toHaveLength(1);
  });

  it("furniture-mismatch: no page numbers on shown decks, a page number on every content page of read decks", () => {
    const num = text("page-number", 1120, 666, 80, 24, [{ runs: [{ text: "2", field: "slideNumber", size: 14 }] }]);
    const body = [text("t", 80, 64, 1120, 80, [p("결론을 말하는 제목입니다", { size: 40 })]), text("b", 80, 200, 1120, 300, [p(words(30), { size: 20 })])];
    const cover = [text("c", 80, 200, 1120, 200, [p("Cover", { size: 96 })])];
    expect(only(withRecipe("keynote", cover, [...body, num], cover), "furniture-mismatch")[0]?.message).toMatch(/a keynote deck shows no page number/);
    expect(only(withRecipe("report", cover, body, cover), "furniture-mismatch")[0]?.message).toMatch(/a report deck numbers every content page/);
    // r2: one rule for read pages — the section label and the page number; a deck name is optional.
    const label = text("section-label", 80, 30, 600, 24, [p("1. 실적", { size: 14 })]);
    expect(only(withRecipe("report", cover, [...body, num], cover), "furniture-mismatch")[0]?.message).toMatch(/puts the section label on every content page/);
    expect(only(withRecipe("report", cover, [...body, num, label], cover), "furniture-mismatch")).toEqual([]);
    expect(only(deck(cover, [...body, num], cover), "furniture-mismatch")).toEqual([]);
  });

  it("missing-source is a warning where the recipe requires sources, a note elsewhere", () => {
    const slide = [text("t", 80, 64, 1120, 80, [p("매출이 두 배가 됐습니다", { size: 40 })]), text("n", 80, 200, 600, 200, [p("38%", { size: 96 })]), text("b", 720, 200, 480, 300, [p(words(24), { size: 20 })])];
    expect(only(withRecipe("ir", slide), "missing-source")[0]?.message).toMatch(/^a chart or key number .*; an ir deck sources every figure\. Lint takes as a source/);
    expect(only(withRecipe("keynote", slide), "missing-source")[0]?.message).toMatch(/^\(info\)/);
  });
});

describe("spec v3 lint rules", () => {
  const withRecipe = (recipe: Deck["recipe"], ...slides: Element[][]) => ({ ...deck(...slides), recipe });
  const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
  const titled = (t = "A title for the page") => [text("title", 80, 64, 1120, 80, [p(t, { size: 56 })]), text("body", 80, 200, 1120, 300, [p(words(8), { size: 28 })])];
  const chart = (over: Record<string, unknown> = {}): Element => ({ id: "c", name: "chart", type: "chart", kind: "bar", x: 80, y: 220, w: 760, h: 400, categories: ["2Q26", "3Q26"], series: [{ name: "Revenue", values: [1, 2] }], ...over } as Element);

  it("focal-size: a text-only slide of a shown deck needs one large focal text", () => {
    const small = [text("t", 80, 200, 1120, 80, [p("A claim", { size: 48 })])];
    expect(only(withRecipe("keynote", small), "focal-size")[0]?.message).toMatch(/largest text is 48px; a keynote slide .* 64px or more/);
    expect(only(withRecipe("report", small), "focal-size")).toEqual([]);
    expect(only(deck(small), "focal-size")).toEqual([]);
  });

  it("composition-run: more than deck.compositionRun.max title-and-body slides in a row warns once; read decks are exempt", () => {
    const slides = [titled(), titled(), titled(), titled()];
    expect(only(withRecipe("keynote", ...slides), "composition-run")).toHaveLength(1);
    expect(only(withRecipe("keynote", ...slides.slice(0, 3)), "composition-run")).toEqual([]);
    expect(only(withRecipe("report", ...slides), "composition-run")).toEqual([]);
  });

  it("step-run and layout-repeat: a run is one slide; past deck.stepRun.max it warns", () => {
    const base = applyOk({ ...newDeck(), recipe: "keynote" }, [{ op: "insertComponent", slide: 0, component: "focus-list", text: { "item-1": "하나", "item-2": "둘", "item-3": "셋" } }]);
    const run = applyOk(base, [{ op: "stepRun", slide: 0, steps: [1, 2, 3].map((n) => ({ focus: [`item-${n}`] })) }]);
    expect(only(run, "layout-repeat")).toEqual([]);
    const long = applyOk(base, [{ op: "stepRun", slide: 0, steps: Array.from({ length: 7 }, (_, n) => ({ focus: [`item-${(n % 3) + 1}`] })) }]);
    expect(only(long, "step-run")[0]?.message).toMatch(/is 7 slides; keep it to 6/);
  });

  it("kpi-line: read decks state the conclusion of every chart page", () => {
    const label = [text("title", 80, 64, 1120, 60, [p("매출", { size: 40 })]), chart(), text("source", 80, 664, 800, 24, [p("출처: 회사 자료, 단위: 억 원", { size: 14 })])];
    expect(only(withRecipe("ir", label), "kpi-line")).toHaveLength(1);
    expect(only(withRecipe("ir", [...label, text("verdict", 80, 120, 1120, 60, [p("전년 대비 18% 증가", { size: 32 })])]), "kpi-line")).toEqual([]);
    expect(only(withRecipe("ir", [text("title", 80, 64, 1120, 60, [p("매출이 전년보다 18% 늘어 분기 최고를 기록했습니다", { size: 36 })]), chart()]), "kpi-line")).toEqual([]);
    expect(only(withRecipe("keynote", label), "kpi-line")).toEqual([]);
  });

  it("unit-missing: read decks put a unit on every chart slide", () => {
    const bare = [text("title", 80, 64, 1120, 60, [p("Revenue grew in the third quarter", { size: 40 })]), chart()];
    expect(only(withRecipe("ir", bare), "unit-missing")).toHaveLength(1);
    expect(only(withRecipe("ir", [...bare, text("unit", 80, 196, 400, 20, [p("$ in billions", { size: 14 })])]), "unit-missing")).toEqual([]);
    expect(only(withRecipe("keynote", bare), "unit-missing")).toEqual([]);
  });

  it("chart-axis (info) when a chart's axis is not the recipe's", () => {
    expect(only(withRecipe("keynote", [chart()]), "chart-axis")[0]?.message).toMatch(/^\(info\) "chart" draws a full axis; a keynote deck's charts use "none"/);
    expect(only(withRecipe("keynote", [chart({ axis: "none" })]), "chart-axis")).toEqual([]);
  });

  it("accent-hues counts the deck's non-neutral hues against the recipe", () => {
    const tinted = [shape("a", 80, 200, 100, 100, "#c2321b"), shape("b", 300, 200, 100, 100, "#1d6b45"), text("t", 80, 64, 600, 80, [p("Two hues", { size: 64 })])];
    expect(only(withRecipe("keynote", tinted), "accent-hues")[0]?.message).toMatch(/uses 2 accent hues .* keeps to 1/);
    expect(only(withRecipe("ir", tinted), "accent-hues")).toEqual([]);
  });

  it("closing-empty: a last slide of thanks or Q&A only", () => {
    const thanks = [text("t", 80, 300, 1120, 100, [p("감사합니다", { size: 88 })])];
    expect(only(deck([text("c", 80, 200, 1120, 200, [p("Cover", { size: 96 })])], thanks), "closing-empty")).toHaveLength(1);
    expect(only(withRecipe("ir", [text("c", 80, 200, 1120, 200, [p("Cover", { size: 96 })])], thanks), "closing-empty")).toEqual([]);
    expect(only(deck([text("c", 80, 200, 1120, 200, [p("Cover", { size: 96 })])], [text("t", 80, 300, 1120, 100, [p("Q&A", { size: 88 })])]), "closing-empty")).toHaveLength(1);
  });
});

describe("r2: chart-scale (B7)", () => {
  const deck = (a: object, b: object) => {
    const d = newDeck();
    d.recipe = "report";
    const chart = (name: string, x: number, more: object) => ({ id: name, name, type: "chart", kind: "bar", horizontal: true, x, y: 244, w: 520, h: 300, labels: true, categories: ["a", "b", "c", "d"], ...more });
    d.slides[0].elements = [chart("channel", 80, a), chart("category", 680, b)] as Element[];
    return d;
  };
  const hits = (d: Deck) => lintDeck(d).filter((w) => w.rule === "chart-scale");
  // Auto axes: 61 / 5 = 12.2 → step 20 → 0–80; 46 / 5 = 9.2 → step 10 → 0–50.
  it("two shares on their own axes (0–80 and 0–50) are flagged on the second, naming the max to share", () => {
    const w = hits(deck({ series: [{ name: "s", values: [61, 22, 11, 6] }], format: { suffix: "%" } }, { series: [{ name: "s", values: [46, 34, 15, 5] }], format: { suffix: "%" } }));
    expect(w).toHaveLength(1);
    expect(w[0].element).toBe("category");
    expect(w[0].message).toContain('"channel" runs its value axis 0–80 and "category" 0–50');
    expect(w[0].message).toContain('{"max":80}');
  });
  it("the same max on both passes; different units, or unformatted values far apart, are not one measure", () => {
    expect(hits(deck({ series: [{ name: "s", values: [61, 22] }], format: { suffix: "%" }, max: 70 }, { series: [{ name: "s", values: [46, 34] }], format: { suffix: "%" }, max: 70 }))).toEqual([]);
    expect(hits(deck({ series: [{ name: "s", values: [61, 22] }], format: { suffix: "%" } }, { series: [{ name: "s", values: [46, 34] }], format: { suffix: "억" } }))).toEqual([]);
    expect(hits(deck({ series: [{ name: "s", values: [1200, 1500] }] }, { series: [{ name: "s", values: [3, 5] }] }))).toEqual([]);
    // Unformatted and overlapping (12–47 against 30–80): one measure, two axes (0–50, 0–80).
    expect(hits(deck({ series: [{ name: "s", values: [12, 47] }] }, { series: [{ name: "s", values: [30, 80] }] }))).toHaveLength(1);
  });
});

describe("r2: chart-scale compares both ends", () => {
  it("one max, different mins (a negative series): flagged", () => {
    const d = newDeck();
    d.recipe = "report";
    const chart = (name: string, x: number, values: number[]) => ({ id: name, name, type: "chart", kind: "bar", x, y: 244, w: 520, h: 300, categories: ["a", "b"], series: [{ name: "s", values }], format: { suffix: "%" }, max: 50 });
    d.slides[0].elements = [chart("a", 80, [40, 10]), chart("b", 680, [40, -10])] as Element[];
    // a: 0–50; b: −10–50 (niceScale's min −10 kept, the given max 50).
    expect(lintDeck(d).filter((w) => w.rule === "chart-scale").map((w) => w.message)[0]).toContain('"a" runs its value axis 0–50 and "b" -10–50');
  });
});
