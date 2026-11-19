// @vitest-environment happy-dom
// Design system v3 depth (V3-3): gradient paints, greyscale and shadowed pictures, the night/daylight/ledger themes,
// product-stage and quote-on-image, and the gradient-use, text-on-image and photo-treatment lint.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { WIDE_PNG } from "./core/fixtures/images";
import { getAsset, putAsset } from "./core/assets";
import { recededSteps } from "./core/chart";
import { cssPaint, newDeck, newSlide, type Deck, type Element, type Gradient, type ShapeEl, type TextEl } from "./core/model";
import { applyOps } from "./core/ops";
import { presetTheme } from "./core/themes";
import { slideXml } from "./export/pptx/slide";
import { lintDeck } from "./lint/rules";
import { SlideView } from "./render/SlideView";
import { toDom } from "./render/paragraphDom";
import { fromDom } from "./editor/richtext";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const night = () => ok(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }]);
const LIN: Gradient = { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.9 }, { color: "#0b2f3c", pos: 1 }] };
const leaves = (g: Element): Element[] => (g.type === "group" ? g.children.flatMap(leaves) : [g]);
const named = (d: Deck, name: string, s = 0) => d.slides[s].elements.flatMap(leaves).find((e) => e.name === name)!;

describe("gradient paints", () => {
  it("draw as CSS: linear at 90° − angle, radial a circle out to the corners (an ellipse in an ellipse), theme gradients by name", () => {
    const t = night().theme;
    expect(cssPaint(t, LIN)).toBe("linear-gradient(0deg, #050506e6 0%, #0b2f3c 100%)");
    // PowerPoint 2016 draws a:path circle as a circle to the farthest corner, also in a wide box: so does the app.
    expect(cssPaint(t, "gradient.bloom")).toBe("radial-gradient(circle farthest-corner, #5ec8f280 0%, #5ec8f200 70%)");
    expect(cssPaint(t, "gradient.bloom", true)).toBe("radial-gradient(farthest-corner, #5ec8f280 0%, #5ec8f200 70%)");
    expect(cssPaint(t, "accent1")).toBe("#5ec8f2");
  });

  it("export as a:gradFill on shapes, slide backgrounds and text runs (OOXML angle clockwise from →)", () => {
    const t = night().theme;
    const slide = { ...newSlide(), background: "gradient.floor", elements: [
      { id: "a", name: "a", type: "shape", geometry: "rect", x: 0, y: 0, w: 100, h: 100, fill: LIN },
      { id: "b", name: "b", type: "shape", geometry: "ellipse", x: 0, y: 0, w: 100, h: 100, fill: "gradient.bloom" },
      { id: "c", name: "c", type: "text", x: 0, y: 0, w: 100, h: 100, paragraphs: [{ runs: [{ text: "Hero", color: "gradient.hero" }] }] },
    ] as Element[] };
    const x = slideXml(slide, t);
    // Eight spans between the two stops (PowerPoint eases each span; see densify), the first an eighth along.
    expect(x).toContain('<p:bgPr><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="050506"/></a:gs><a:gs pos="12500"><a:srgbClr val="060A0D"/></a:gs>');
    expect(x).toContain('<a:gs pos="87500"><a:srgbClr val="0A2A35"/></a:gs><a:gs pos="100000"><a:srgbClr val="0B2F3C"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>');
    expect(x.match(/<p:bgPr>.*?<\/a:gsLst>/)![0].match(/<a:gs /g)).toHaveLength(9);
    expect(x).toContain('<a:gs pos="0"><a:schemeClr val="lt1"><a:alpha val="90000"/></a:schemeClr></a:gs><a:gs pos="12500">');
    expect(x).toContain('<a:gs pos="100000"><a:srgbClr val="0B2F3C"/></a:gs></a:gsLst><a:lin ang="16200000" scaled="0"/>');
    // The ellipse's light follows its outline (a:path shape), the stops √2 out: 0.7 lands at 0.99 of the edge.
    expect(x).toContain('<a:gs pos="98995"><a:srgbClr val="5EC8F2"><a:alpha val="0"/></a:srgbClr></a:gs></a:gsLst><a:path path="shape"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>');
    expect(slideXml({ ...newSlide(), background: "gradient.bloom", elements: [] }, t)).toContain('<a:path path="circle">');
    expect(x).toMatch(/<a:rPr [^>]*><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="7FD8F0"\/><\/a:gs><a:gs pos="12500">.*<a:gs pos="50000">/);
  });

  it("are checked as paints: a theme gradient the deck lacks fails and lists the ones it has; presets bring theirs", () => {
    const r = applyOps(newDeck(), [{ op: "updateSlide", slide: 0, props: { background: "gradient.floor" } }]);
    expect(!r.ok && r.message).toMatch(/'gradient.floor' is not one of this theme's gradients \(it has none/);
    const d = night();
    expect(Object.keys(d.theme.gradients!)).toEqual(["hero", "floor", "bloom"]);
    // A preset without gradients keeps the deck's, as custom colour tokens stay.
    expect(ok(d, [{ op: "setTheme", preset: "ink" }]).theme.gradients).toEqual(d.theme.gradients);
    const bad = applyOps(d, [{ op: "add", slide: 0, element: { type: "shape", fill: { kind: "linear", stops: [{ color: "nope", pos: 0 }, { color: "bg", pos: 1 }] } } }]);
    expect(!bad.ok && bad.message).toMatch(/colour 'nope' is not a theme token/);
  });

  it("render a gradient run through its glyphs, and keep it through the text editor's DOM", () => {
    const d = night(), run = { text: "Hero", color: "gradient.hero" };
    const html = renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), elements: [{ id: "t", name: "t", type: "text", x: 0, y: 0, w: 100, h: 100, paragraphs: [{ runs: [run] }] }] }, theme: d.theme }));
    expect(html).toContain("background-clip:text");
    expect(html).toContain("linear-gradient(90deg, #7fd8f0 0%, #a6e3a1 50%, #f2d27a 100%)");
    const root = document.createElement("div");
    root.append(toDom([{ runs: [{ text: "Own", color: LIN }, { text: " theme", color: "gradient.hero" }] }], d.theme));
    expect(fromDom(root)).toEqual([{ runs: [{ text: "Own", color: LIN }, { text: " theme", color: "gradient.hero" }] }]);
  });
});

describe("pictures", () => {
  it("export greyscale as a:grayscl and a shadow as the picture's outerShdw", async () => {
    const id = await putAsset(WIDE_PNG);
    const x = slideXml({ ...newSlide(), elements: [{ id: "i", name: "i", type: "image", assetId: id, x: 0, y: 0, w: 160, h: 80, fit: "cover", grayscale: true, shadow: { color: "#00000080", blur: 24, x: 0, y: 12 } }] }, newDeck().theme, undefined, new Map([[id, "rId2"]]));
    expect(x).toContain('<a:blip r:embed="rId2"><a:grayscl/></a:blip>');
    expect(x).toContain('<a:effectLst><a:outerShdw blurRad="228600" dist="114300" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="50196"/></a:srgbClr></a:outerShdw></a:effectLst></p:spPr>');
    const html = renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), elements: [{ id: "i", name: "i", type: "image", assetId: id, x: 0, y: 0, w: 160, h: 80, fit: "cover", grayscale: true, shadow: { color: "#00000080", blur: 24, x: 0, y: 12 } }] }, theme: newDeck().theme }));
    expect(html).toContain("grayscale(1)");
    expect(html).toContain("drop-shadow(0px 12px 24px #00000080)");
  });
});

describe("themes night, daylight, ledger", () => {
  it("ledger recedes chart marks to its own receded grey first", () => {
    expect(recededSteps(presetTheme("ledger"), 3)[0]).toBe("#87939f");
    expect(recededSteps(presetTheme("report"), 1)[0]).not.toBe("#87939f");
  });
});

describe("depth layouts", () => {
  it("product-stage puts the theme's bloom behind the picture only when the theme has one", () => {
    const d = ok(night(), [{ op: "insertComponent", slide: 0, component: "product-stage", text: { kicker: "NEW", label: "무대 위의\n제품" } }]);
    expect((named(d, "bloom") as ShapeEl).fill).toBe("gradient.bloom");
    const plain = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "product-stage", text: { label: "On stage" } }]);
    expect(plain.slides[0].elements.flatMap(leaves).some((e) => e.name === "bloom")).toBe(false);
  });

  it("feature-name paints its name with a named theme gradient", () => {
    const d = ok(night(), [{ op: "insertComponent", slide: 0, component: "feature-name", text: { kicker: "01", name: "그라데이션", gradient: "hero" } }]);
    expect((named(d, "name") as TextEl).paragraphs[0].runs[0].color).toBe("gradient.hero");
    expect(lintDeck(d).filter((w) => w.rule === "gradient-use")).toEqual([]);
  });

  it("spec-callout leaders run from each name to the point it names on the picture", () => {
    const d = ok(night(), [{ op: "insertComponent", slide: 0, component: "spec-callout", text: { "spec-1": "주 카메라", "spec-1-at": "0.5,0.25" } }]);
    const img = named(d, "image"), dot = named(d, "target-1"), ln = named(d, "leader-1");
    expect(img.x + img.w).toBeLessThanOrEqual(1280);
    expect(dot.x + dot.w / 2).toBeCloseTo(img.x + 0.5 * img.w, 0);
    expect(dot.y + dot.h / 2).toBeCloseTo(img.y + 0.25 * img.h, 0);
    // The rotated line's far end reaches the dot's edge.
    const r = ((ln.rotation ?? 0) * Math.PI) / 180, end = { x: ln.x + ln.w / 2 + (Math.cos(r) * ln.w) / 2, y: ln.y + (Math.sin(r) * ln.w) / 2 };
    expect(Math.hypot(end.x - (dot.x + 10), end.y - (dot.y + 10))).toBeCloseTo(10, 0);
  });

  it("bar-compare with two rows fills the stage: thick bars, values larger than the names", () => {
    const d = ok(night(), [{ op: "insertComponent", slide: 0, component: "bar-compare", text: { title: "장당 단어 수", "name-1": "레퍼런스", "value-1": "4단어", "bar-1": "4", "name-2": "우리 샘플", "value-2": "22어절", "bar-2": "22", focus: "2" } }]);
    const size = (n: string) => (named(d, n) as TextEl).paragraphs[0].runs[0].size!;
    expect(named(d, "fill-1").h).toBeGreaterThanOrEqual(12);
    expect(size("value-1")).toBeGreaterThan(size("name-1") * 1.4);
    expect(named(d, "fill-2").y + 16).toBeGreaterThan(480);
  });

  it("a read deck's agenda is a ruled list with section numbers and, given, page numbers", () => {
    const d = ok(newDeck(), [{ op: "setTheme", preset: "ledger", recipe: "ir" }, { op: "insertComponent", slide: 0, component: "agenda-progress", text: { "item-1": "실적 요약", "item-2": "사업부별", "item-3": "전망", current: "2", "page-1": "3", "page-2": "5", "page-3": "9" } }]);
    expect((named(d, "num-2") as TextEl).paragraphs[0].runs[0]).toMatchObject({ text: "02", color: "accent1" });
    expect((named(d, "page-3") as TextEl).paragraphs[0].runs[0].text).toBe("9");
    expect(d.slides[0].elements.flatMap(leaves).filter((e) => /^rule-/.test(e.name))).toHaveLength(4);
  });
});

describe("depth lint", () => {
  it("gradient-use: one gradient a slide, none beside data", () => {
    const d = ok(night(), [{ op: "updateSlide", slide: 0, props: { background: "gradient.floor" } }, { op: "add", slide: 0, element: { type: "shape", name: "glow", geometry: "ellipse", x: 100, y: 100, w: 300, h: 300, fill: "gradient.bloom" } },
      { op: "addSlide" }, { op: "add", slide: 1, element: { type: "chart", kind: "bar", categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }], x: 80, y: 176, w: 760, h: 440 } }, { op: "updateSlide", slide: 1, props: { background: "gradient.floor" } }]);
    const ws = lintDeck(d).filter((w) => w.rule === "gradient-use").map((w) => w.message);
    expect(ws[0]).toMatch(/^2 gradients on one slide \(the background, "glow"\)/);
    expect(ws[1]).toMatch(/a gradient on a slide with a chart/);
  });

  it("text-on-image: needs a scrim or panel (recipe decks) and checks the text through it against the photo", async () => {
    const id = await putAsset(WIDE_PNG);
    getAsset(id)!.grid = Array(64).fill("#f0f0f0ff"); // a bright photo
    const quote = (scrim: unknown) => ok(night(), [
      { op: "add", slide: 0, element: { type: "image", name: "photo", assetId: id, x: 0, y: 0, w: 1280, h: 720, fit: "cover" } },
      ...(scrim ? [{ op: "add", slide: 0, element: { type: "shape", name: "scrim", geometry: "rect", x: 0, y: 160, w: 1280, h: 560, fill: scrim } }] : []),
      { op: "add", slide: 0, element: { type: "text", name: "quote", x: 80, y: 440, w: 900, h: 180, paragraphs: [{ runs: [{ text: "사진 위의 문장", size: 48 }] }] } },
    ]);
    const msgs = (d: Deck) => lintDeck(d).filter((w) => w.rule === "text-on-image").map((w) => w.message);
    expect(msgs(quote(undefined))[0]).toMatch(/with nothing under it; put a scrim/);
    expect(msgs(quote({ kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.3 }, { color: "bg", pos: 1, alpha: 0 }] }))[0]).toMatch(/through its scrim at its weakest point; needs 3.0:1/);
    expect(msgs(quote({ kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.92 }, { color: "bg", pos: 0.55, alpha: 0.82 }, { color: "bg", pos: 1, alpha: 0 }] }))).toEqual([]);
    // The layout's own scrim passes on a bright photo.
    const q = ok(night(), [{ op: "insertComponent", slide: 0, component: "quote-on-image", text: { "quote-text": "사람이 보는 앞에서\n고쳐지는 슬라이드", attribution: "베타 사용자" } }]);
    const img = named(q, "image") as Element & { type: "image" };
    const filled = ok(q, [{ op: "update", target: img.id, props: { assetId: id } }]);
    expect(lintDeck(filled).filter((w) => w.rule === "text-on-image" || w.rule === "gradient-use")).toEqual([]);
    // A deck without a recipe keeps its old lint: text straight on a photo is not named.
    const old = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "photo", assetId: id, x: 0, y: 0, w: 1280, h: 720, fit: "cover" } }, { op: "add", slide: 0, element: { type: "text", name: "t", x: 80, y: 80, w: 400, h: 80, paragraphs: [{ runs: [{ text: "hi" }] }] } }]);
    expect(msgs(old)).toEqual([]);
  });

  it("photo-treatment: greyscale and colour photos mixed (screens aside) is named once", async () => {
    const id = await putAsset(WIDE_PNG);
    const img = (name: string, grayscale?: boolean) => ({ op: "add", slide: 0, element: { type: "image", name, assetId: id, x: 0, y: 0, w: 160, h: 80, fit: "cover", ...(grayscale && { grayscale }) } });
    const d = ok(newDeck(), [img("a", true), img("b"), img("screenshot")]);
    expect(lintDeck(d).filter((w) => w.rule === "photo-treatment").map((w) => w.message)).toEqual(["(info) 1 of 2 photos are black-and-white and the rest in colour; give every photo in the deck one treatment"]);
    expect(lintDeck(ok(newDeck(), [img("a", true), img("screenshot")])).some((w) => w.rule === "photo-treatment")).toBe(false);
  });
});

