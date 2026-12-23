// @vitest-environment happy-dom
// The design system at its edges, against numbers worked out by hand (comments) or stated in the plan repo's
// specs/design-system.md, never against the code's own output: gradient stops in PPTX and CSS, pictures, the first-line shift and
// line boxes in PPTX, the talk's pace, layouts, chart axes and type size.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cellFill } from "./core/table";
import { cssPaint, newDeck, newSlide, resolveColor, type Deck, type Element, type GroupEl, type TableEl, type TextEl } from "./core/model";
import { applyOps } from "./core/ops";
import { styleLine } from "./core/outline";
import { presetTheme } from "./core/themes";
import { walk } from "./core/tree";
import { chartXml } from "./export/pptx/chart";
import { slideXml } from "./export/pptx/slide";
import { txBody } from "./export/pptx/text";
import { rule } from "./kb";
import { SlideView } from "./render/SlideView";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const html = (els: Element[], theme = newDeck().theme) => renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), elements: els }, theme }));
const inserted = (recipe: Deck["recipe"] | null, preset: string, component: string, text: Record<string, string>) =>
  ok(newDeck(), [{ op: "setTheme", preset, recipe }, { op: "insertComponent", slide: 0, component, text }]).slides[0].elements[0] as GroupEl;
const named = (g: GroupEl, name: string) => walk(g.children).find((n) => n.el.name === name)?.el;
const size = (e: Element | undefined) => (e as TextEl).paragraphs[0].runs[0].size!;

describe("gradient stops", () => {
  it("PPTX spreads each span's alpha evenly over its eight segments", () => {
    // 0.5 → 0 over one span: 0.5 − 0.5 × j / 8 for j = 0…8, × 100000.
    const x = slideXml({ ...newSlide(), elements: [{ id: "r", name: "r", type: "shape", geometry: "rect", x: 0, y: 0, w: 400, h: 200, fill: { kind: "radial", stops: [{ color: "accent1", pos: 0, alpha: 0.5 }, { color: "accent1", pos: 1, alpha: 0 }] } }] }, newDeck().theme);
    expect([...x.matchAll(/<a:gs pos="(\d+)">.*?<a:alpha val="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])])).toEqual(
      [[0, 50000], [12500, 43750], [25000, 37500], [37500, 31250], [50000, 25000], [62500, 18750], [75000, 12500], [87500, 6250], [100000, 0]]);
  });
  it("stops given out of order are drawn in position order, in CSS as in PPTX", () => {
    const t = newDeck().theme, g = { kind: "linear" as const, stops: [{ color: "text", pos: 1 }, { color: "bg", pos: 0 }] };
    // newDeck: bg #ffffff, text #18181b; angle 0 is left → right, CSS 90deg.
    expect(cssPaint(t, g)).toBe("linear-gradient(90deg, #ffffff 0%, #18181b 100%)");
    const x = slideXml({ ...newSlide(), background: g, elements: [] }, t);
    expect(x).toMatch(/<a:gsLst><a:gs pos="0"><a:schemeClr val="lt1"\/><\/a:gs>/);
    expect(x).toMatch(/<a:gs pos="100000"><a:schemeClr val="dk1"\/><\/a:gs><\/a:gsLst>/);
  });
  it("a stop's alpha multiplies a translucent hex's own (CSS)", () => {
    // #ff000080 is alpha 128/255 = 0.502; × 0.5 = 0.251 → 64 = 0x40.
    expect(cssPaint(newDeck().theme, { kind: "linear", stops: [{ color: "#ff000080", pos: 0, alpha: 0.5 }, { color: "#00f", pos: 1 }] })).toBe("linear-gradient(90deg, #ff000040 0%, #00f 100%)");
  });
  it("one colour for a theme gradient is its first stop (swatches, JPEG backgrounds)", () => {
    expect(resolveColor(presetTheme("night"), "gradient.floor")).toBe("#050506"); // night floor: #050506 → #0b2f3c
  });
  it("render: text clips the gradient in both engines' syntax, every line the whole gradient; an ellipse's radial is its own ellipse", () => {
    const night = presetTheme("night");
    const run = html([{ id: "t", name: "t", type: "text", x: 0, y: 0, w: 400, h: 200, paragraphs: [{ runs: [{ text: "Hero", color: "gradient.hero" }] }] }], night);
    for (const css of ["-webkit-background-clip:text", ";background-clip:text", "-webkit-box-decoration-break:clone", ";box-decoration-break:clone", "-webkit-text-fill-color:transparent"]) expect(run).toContain(css);
    const fill = (geometry: string) => html([{ id: "s", name: "s", type: "shape", geometry, x: 0, y: 0, w: 400, h: 200, fill: "gradient.bloom" } as Element], night);
    expect(fill("ellipse")).toContain("radial-gradient(farthest-corner,");
    expect(fill("rect")).toContain("radial-gradient(circle farthest-corner,");
  });
});

describe("text in PPTX", () => {
  it("moves a tight first line by (ascent + descent − line) / 2 of the face that draws it: Hangul by its Hangul face", () => {
    // Heading Inter (vmetrics 0.9688 + 0.2412), Hangul Pretendard (0.9521 + 0.2412), as night had. 200px at 0.9: line 180.
    // Hangul: (1.1933 × 200 − 180) / 2 = 29.33px = 279368 EMU; Latin: (1.21 × 200 − 180) / 2 = 31px = 295275 EMU.
    const body = (text: string) => txBody([{ lineHeight: 0.9, runs: [{ text, size: 200, font: "heading" }] }], { ...presetTheme("night"), fonts: { ...presetTheme("night").fonts, heading: "Inter", headingEa: "Pretendard" } }, 1, "t", "left");
    expect(body("가나다")).toContain('lIns="0" tIns="279368" rIns="0" bIns="-279368"');
    expect(body("ABC")).toContain('lIns="0" tIns="295275" rIns="0" bIns="-295275"');
  });
  it("a line's label rides in a box one whole-px line tall, centred on the line", () => {
    // 24px at 1.2: 28.8 drawn 28px (WebKit); the box from y 300 − 14 = 286 (2724150 EMU), 28px (266700) tall.
    const x = slideXml({ ...newSlide(), elements: [{ id: "l", name: "l", type: "shape", geometry: "line", x: 100, y: 300, w: 400, h: 0, paragraphs: [{ runs: [{ text: "label" }] }] }] }, newDeck().theme);
    expect(x).toContain('<p:cNvPr id="3" name="l text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="2724150"/><a:ext cx="3810000" cy="266700"/>');
  });
  it("the paragraph's strut takes the largest run's face", () => {
    const h = html([{ id: "t", name: "t", type: "text", x: 0, y: 0, w: 900, h: 200, paragraphs: [{ runs: [{ text: "a", size: 20, font: "mono" }, { text: "B", size: 96, font: "heading" }] }] }], presetTheme("noir"));
    const strut = /<p style="[^"]*font-family:([^;"]+)/.exec(h)![1], big = [...h.matchAll(/<span style="[^"]*font-size:96px;font-family:([^;"]+)/g)].map((m) => m[1]);
    expect(big).toEqual([strut]);
    expect(h).not.toMatch(new RegExp(`<p style="[^"]*font-family:${/<span style="[^"]*font-size:20px;font-family:([^;"]+)/.exec(h)![1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });
});

describe("recipes and the knowledge base", () => {
  it("the style line gives the slide count that fills the talk at the recipe's pace", () => {
    // pitch: 30–90 s a slide; 10 minutes = 600 s → ceil(600 / 90) = 7 to floor(600 / 30) = 20 slides.
    expect(styleLine(ok(newDeck(), [{ op: "setTheme", recipe: "pitch", minutes: 10 }]), undefined)).toContain("1 slide; at 30–90 s a slide about 0.5–1.5 minutes; ≈ 7–20 slides for 10 minutes");
  });
  it("a recipe a per-recipe rule does not list reads its 'none' entry", () => {
    expect(rule("words.max", "no-such-recipe")).toBe(40); // words.max.none: the old 40-word rule
  });
});

describe("layouts", () => {
  it("quote-on-image: without an attribution the quote moves down into the room the line would take", () => {
    const withLine = inserted("keynote", "night", "quote-on-image", { "quote-text": "사람이 보는 앞에서", attribution: "베타" });
    const alone = inserted("keynote", "night", "quote-on-image", { "quote-text": "사람이 보는 앞에서" });
    const q = (g: GroupEl) => named(g, "quote-text")!;
    expect(named(alone, "attribution")).toBeUndefined();
    expect(q(withLine).y + q(withLine).h).toBeLessThanOrEqual(named(withLine, "attribution")!.y);
    expect(q(alone).y).toBeGreaterThan(q(withLine).y);
    expect(q(alone).y + q(alone).h).toBeLessThanOrEqual(680);
  });
  it("spec-callout: a point given off the picture lands on its edge", () => {
    const g = inserted("keynote", "night", "spec-callout", { "spec-1": "주 카메라", "spec-1-at": "1.5,0" });
    const img = named(g, "image")!, dot = named(g, "target-1")!;
    expect(dot.x + dot.w / 2).toBeCloseTo(img.x + img.w, 0);
    expect(dot.y + dot.h / 2).toBeCloseTo(img.y, 0);
  });
  it("bar-compare: two rows draw 16px bars, three 12px, both with values 1.6× the names; four rows keep thin bars to scale", () => {
    const rows = (n: number) => Object.fromEntries([1, 2, 3, 4].slice(0, n).flatMap((i) => [[`name-${i}`, `모델 ${i}`], [`value-${i}`, `${i * 10}초`], [`bar-${i}`, String([100, 50, 25, 75][i - 1])]]));
    for (const [n, bar] of [[2, 16], [3, 12]] as const) {
      const g = inserted("keynote", "night", "bar-compare", { title: "지속 성능", ...rows(n) });
      // r4 (C7): square ends with 2px corners, no pill shapes (colabo-design); r3 drew radius bar / 2.
      expect([named(g, "fill-1")!.h, (named(g, "fill-1") as { radius?: number }).radius]).toEqual([bar, 2]);
      expect(size(named(g, "value-1"))).toBeGreaterThan(size(named(g, "name-1")) * 1.4);
    }
    // 100, 50, 25, 75 of the longest (100) across 1120px.
    const four = inserted("keynote", "night", "bar-compare", { title: "지속 성능", ...rows(4) });
    expect([1, 2, 3, 4].map((i) => named(four, `fill-${i}`)!.w)).toEqual([1120, 560, 280, 840]);
  });
  it("agenda: upcoming rows fade in a talk deck, not in a read deck", () => {
    const text = { "item-1": "실적", "item-2": "사업부", "item-3": "전망", current: "2" };
    expect(named(inserted(null, "ink", "agenda-progress", text), "item-3")!.opacity).toBe(0.35);
    expect(named(inserted("ir", "ledger", "agenda-progress", text), "item-3")!.opacity).toBeUndefined();
  });
  it("product-stage: the light is an ellipse behind the picture", () => {
    expect(named(inserted("keynote", "night", "product-stage", { label: "무대" }), "bloom")).toMatchObject({ type: "shape", geometry: "ellipse", fill: "gradient.bloom" });
  });
  it("framed table column: its fill only under cells that set none", () => {
    const t = { emphasisColumn: { index: 1, fill: "surface" } } as TableEl;
    expect([cellFill(t, {}, 1), cellFill(t, { fill: "accent1" }, 1), cellFill(t, {}, 0)]).toEqual(["surface", "accent1", undefined]);
  });
});

describe("chart axis and type size", () => {
  const chart = (over: object) => ({ id: "c", name: "c", type: "chart", kind: "bar", x: 0, y: 0, w: 760, h: 440, categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }], ...over }) as Extract<Element, { type: "chart" }>;
  it("only an axis-less chart draws the category line as its baseline (muted, 50%)", () => {
    const catAx = (axis: string) => /<c:catAx>.*?<\/c:catAx>/.exec(chartXml(chart({ axis }), newDeck().theme, 1))![0];
    expect(catAx("none")).toContain('<c:spPr><a:noFill/><a:ln w="9525"><a:solidFill><a:schemeClr val="dk2"><a:alpha val="50000"/></a:schemeClr></a:solidFill></a:ln></c:spPr>');
    for (const axis of ["full", "minimal"]) expect(catAx(axis)).toContain("<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>");
  });
  it("fontSize sizes every chart text: 24px is 18pt (sz 1800) in PPTX and the SVG's font size in the app", () => {
    const x = chartXml(chart({ fontSize: 24, labels: true, legend: true, series: [{ name: "s", values: [1, 2] }, { name: "t", values: [2, 1] }] }), newDeck().theme, 1);
    const sizes = [...x.matchAll(/<a:defRPr sz="(\d+)"/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(3);
    expect(new Set(sizes)).toEqual(new Set(["1800"]));
    expect(html([chart({ fontSize: 24 })])).toMatch(/<svg[^>]*font-size="24"/);
  });
});

describe("chart axis modes in the layout and the app", () => {
  const chart = (over: object) => ({ id: "c", name: "c", type: "chart", kind: "bar", x: 0, y: 0, w: 760, h: 440, categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }], ...over }) as Extract<Element, { type: "chart" }>;
  it("without tick labels (minimal, none) the plot takes their room on the left; the category band grows with the text size", async () => {
    const { cartesianLayout } = await import("./core/chart");
    const L = (over: object) => cartesianLayout(chart(over));
    expect(L({ axis: "minimal" }).left).toBe(L({ axis: "none" }).left);
    expect(L({ axis: "full" }).left).toBeGreaterThan(L({ axis: "minimal" }).left);
    // The room under the plot for category names is in proportion to the text size: twice the size, twice the room.
    const under = (fontSize: number) => 440 - L({ fontSize }).base;
    expect(under(32) - under(16)).toBeCloseTo(under(16) - 8, 5); // 8: the chart's padding, the same at any size
  });
  it("the app draws tick labels only on a full axis, and an axis-less chart's baseline at half strength", () => {
    const full = html([chart({ axis: "full" })]), minimal = html([chart({ axis: "minimal" })]), none = html([chart({ axis: "none" })]);
    expect(full).toMatch(/>1\.5<\/text>/);
    expect(minimal).not.toMatch(/>1\.5<\/text>/);
    expect(none).toMatch(/<line [^>]*stroke-opacity="0.5"/);
    expect(minimal).not.toMatch(/stroke-opacity="0.5"/);
  });
});

describe("stepRun", () => {
  it("the element in focus shows at full strength, whatever it was before", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "a", x: 0, y: 0, w: 100, h: 100, opacity: 0.5 } }, { op: "add", slide: 0, element: { type: "shape", name: "b", x: 200, y: 0, w: 100, h: 100 } },
      { op: "stepRun", slide: 0, steps: [{ focus: ["a"] }, { focus: ["b"] }] }]);
    expect(d.slides.map((s) => s.elements.map((e) => e.opacity))).toEqual([[undefined, 0.3], [0.3, undefined]]);
  });
});
