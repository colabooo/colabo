// Exported packages checked against OOXML itself (./ooxmlCheck: CT_* child order, simple-type ranges, relationships,
// content types, shape ids), not against fragments of what the writer is known to produce. The decks: every built-in
// component in three recipes and themes, the v3 depth features, charts in every axis and label mode, tables, step runs,
// and the sample decks on this Mac's desktop when they are there (copied to a temp dir and read only).
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { putAsset, putAssets } from "../../core/assets";
import { BUILTIN_COMPONENTS } from "../../core/components";
import { decodeDeck } from "../../core/file";
import { WIDE_PNG } from "../../core/fixtures/images";
import { newDeck, type Deck } from "../../core/model";
import { applyOps } from "../../core/ops";
import { exportPptx } from "./package";
import { idProblems, orderProblems, parseXml, pptxProblems, valueProblems } from "./ooxmlCheck";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`); return r.deck; };

/** One slide per built-in component, in a theme and recipe. */
function components(preset: string, recipe: string | null): Deck {
  let d = ok(newDeck(), [{ op: "setTheme", preset, recipe }]);
  BUILTIN_COMPONENTS.forEach((c, i) => {
    d = ok(d, [...(i ? [{ op: "addSlide" }] : []), { op: "insertComponent", slide: i, component: c.id }]);
  });
  return d;
}

let photo = "";
function depth(): Deck {
  const g = (kind: string, stops: unknown[], angle?: number) => ({ kind, ...(angle !== undefined && { angle }), stops });
  return ok(newDeck(), [
    { op: "setTheme", preset: "night", recipe: "keynote", minutes: 15 },
    { op: "updateSlide", slide: 0, props: { background: "gradient.floor", notes: "말할 것\nsecond line" } },
    { op: "add", slide: 0, element: { type: "shape", name: "glow", geometry: "ellipse", x: 40, y: 100, w: 720, h: 520, fill: "gradient.bloom" } },
    { op: "add", slide: 0, element: { type: "shape", name: "rad", geometry: "rect", x: 0, y: 0, w: 760, h: 300, fill: g("radial", [{ color: "#ff0000", pos: 0.9, alpha: 0.2 }, { color: "accent1", pos: 0.1 }]) } },
    { op: "add", slide: 0, element: { type: "shape", name: "lin3", geometry: "roundRect", x: 10, y: 10, w: 300, h: 100, fill: g("linear", [{ color: "bg", pos: 0, alpha: 0 }, { color: "#00ff0080", pos: 0.5 }, { color: "text", pos: 1, alpha: 0.5 }], 0.0000001), shadow: { color: "#00000080", blur: 30, x: -4, y: 9 }, stroke: { color: "muted", width: 3 }, paragraphs: [{ runs: [{ text: "그라데이션 이름", color: "gradient.hero", size: 80 }] }] } },
    { op: "add", slide: 0, element: { type: "shape", name: "tri", geometry: "triangle", x: 900, y: 10, w: 200, h: 100, fill: g("linear", [{ color: "accent1", pos: 1 }, { color: "accent2", pos: 0 }], 45), paragraphs: [{ runs: [{ text: "삼각형 text" }] }] } },
    { op: "add", slide: 0, element: { type: "shape", name: "ln", geometry: "line", x: 100, y: 600, w: 400, h: 0, shadow: { color: "text", blur: 0, x: 0, y: 0 }, paragraphs: [{ runs: [{ text: "label" }] }] } },
    { op: "add", slide: 0, element: { type: "text", name: "t", x: 80, y: 400, w: 900, h: 200, paragraphs: [{ lineHeight: 0.9, runs: [{ text: "71%", size: 280, font: "heading" }, { text: " 줄", size: 40, color: { kind: "radial", stops: [{ color: "accent1", pos: 0 }, { color: "bg", pos: 1 }] } }] }, { runs: [{ text: "slide ", size: 14 }, { text: "1", field: "slideNumber", size: 14 }] }] } },
    // List paragraphs: bullets, dashes and numbers, aligned and spaced, in a text box and a shape.
    { op: "add", slide: 0, element: { type: "text", name: "list", x: 80, y: 100, w: 600, h: 200, paragraphs: [{ list: "bullet", lineHeight: 1.6, runs: [{ text: "원재료비 상승", size: 20 }] }, { list: "dash", align: "right", runs: [{ text: "dash" }] }, { list: "number", runs: [{ text: "하나" }] }, { list: "number", runs: [{ text: "둘", field: "slideNumber" }] }, { runs: [] }] } },
    { op: "add", slide: 0, element: { type: "shape", name: "listed", geometry: "rect", x: 700, y: 100, w: 300, h: 200, fill: "surface", paragraphs: [{ list: "number", runs: [{ text: "단계", size: 18 }] }] } },
    { op: "addSlide", background: "gradient.bloom" },
    { op: "add", slide: 1, element: { type: "image", name: "photo", assetId: photo, x: 0, y: 0, w: 1280, h: 720, fit: "cover", grayscale: true } },
    { op: "add", slide: 1, element: { type: "image", name: "round", assetId: photo, x: 100, y: 100, w: 300, h: 200, fit: "contain", radius: 24, shadow: { color: "#0008", blur: 40, x: 0, y: 20 }, stroke: { color: "muted", width: 1 }, opacity: 0.5 } },
    { op: "add", slide: 1, element: { type: "image", name: "mask", assetId: photo, x: 500, y: 100, w: 200, h: 200, fit: "fill", mask: "ellipse", crop: { l: 0.1, t: 0.2, r: 0.3, b: 0.1 }, grayscale: true, shadow: { color: "accent1", blur: 8, x: 3, y: -3 } } },
    { op: "add", slide: 1, element: { type: "image", name: "slot", x: 800, y: 100, w: 200, h: 200, fit: "cover" } },
    { op: "addSlide" },
    { op: "insertComponent", slide: 2, component: "quote-on-image", text: { "quote-text": "사람이 보는 앞에서\n고쳐지는 슬라이드", attribution: "베타" } },
    { op: "addSlide" },
    { op: "insertComponent", slide: 3, component: "focus-list", text: { "item-1": "하나", "item-2": "둘", "item-3": "셋" } },
    { op: "stepRun", slide: 3, steps: [{ focus: ["item-1"] }, { focus: ["item-2"] }, { focus: ["item-3"] }], transition: "morph" },
    { op: "setAnimations", slide: 0, animations: [{ target: "tri", kind: "entrance", effect: "fly", trigger: "onClick" }, { target: "t", kind: "emphasis", effect: "pulse", trigger: "afterPrevious" }] },
    { op: "setTransition", slide: 1, transition: { effect: "push", duration: 700, from: "left" } },
  ]);
}

function charts(): Deck {
  let d = ok(newDeck(), [{ op: "setTheme", preset: "ledger", recipe: "ir" }]);
  const kinds = [{ kind: "bar" }, { kind: "bar", horizontal: true }, { kind: "line" }, { kind: "pie" }, { kind: "pie", donut: true }];
  let i = 0;
  // Value-label formats in turn: none, fixed decimals with a signed percent, a prefix, a quoted suffix with grouping.
  const formats = [undefined, { decimals: 1, suffix: "%", sign: true }, { prefix: "$", decimals: 2 }, { suffix: " 억", decimals: 0 }];
  for (const k of kinds) for (const axis of ["full", "minimal", "none"]) for (const labels of [false, true, "all", "ends", "focus"]) {
    if (k.kind === "pie" && (axis !== "full" || typeof labels === "string")) continue;
    const series = k.kind === "pie" ? [{ name: "s", values: [3, 2, 1] }] : [{ name: "Revenue", values: [1200, 1500, 900] }, { name: "Cost", values: [-200, 300.5, 2000] }];
    d = ok(d, [...(i ? [{ op: "addSlide" }] : []), { op: "add", slide: i, element: { type: "chart", ...k, ...(k.kind !== "pie" && { axis, highlight: ["2Q"] }), labels, ...(formats[i % 4] && { format: formats[i % 4] }), fontSize: 10 + (i % 39), legend: i % 2 === 0, categories: ["1Q", "2Q", "3Q"], series, x: 80, y: 176, w: 760, h: 440 } }]);
    i++;
  }
  // Value axes with their own ends (bar to a shared max, line from a raised min).
  d = ok(d, [{ op: "addSlide" }, { op: "add", slide: i, element: { type: "chart", kind: "bar", horizontal: true, max: 70, categories: ["a", "b"], series: [{ name: "s", values: [46, 34] }], x: 80, y: 176, w: 520, h: 300 } },
    { op: "add", slide: i, element: { type: "chart", kind: "line", min: 100, categories: ["a", "b"], series: [{ name: "s", values: [120, 150] }], x: 680, y: 176, w: 520, h: 300 } }]);
  i++;
  return ok(d, [{ op: "addSlide" }, { op: "add", slide: i, element: { type: "table", name: "tb", columns: [300, 200, 200], rows: [48, 56, 56], emphasisColumn: { index: 2, fill: "surface", rule: { color: "accent1", width: 3 } },
    cells: [["구분", "전기", "당기"], ["매출", "1,284", "1,420"], ["합계", "2,206", "2,400"]].map((row) => row.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))) } }]);
}

/** The sample decks (photos) are copied into a temp dir and read only; they are never part of the repository. */
function samples(ext: string): [string, Uint8Array][] {
  const dir = join(homedir(), "Desktop", "colabo-samples");
  if (!existsSync(dir)) return [];
  const tmp = mkdtempSync(join(tmpdir(), "colabo-samples-"));
  return readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => { copyFileSync(join(dir, f), join(tmp, f)); return [f, readFileSync(join(tmp, f))] as [string, Uint8Array]; });
}

describe("PPTX against OOXML", () => {
  beforeAll(async () => { photo = await putAsset(WIDE_PNG); });

  it("the checker itself catches what it is for", () => {
    const sp = (kids: string) => parseXml(`<p:sp>${kids}</p:sp>`);
    expect(orderProblems(sp("<p:nvSpPr/><p:spPr/><p:txBody/>"), "x")).toEqual([]);
    expect(orderProblems(sp("<p:spPr/><p:nvSpPr/>"), "x")[0]).toMatch(/<p:nvSpPr> after <p:spPr>/);
    expect(orderProblems(parseXml('<a:rPr lang="en-US"><a:latin typeface="x"/><a:solidFill/></a:rPr>'), "x")[0]).toMatch(/<a:solidFill> after <a:latin>/);
    expect(orderProblems(parseXml("<a:rPr><a:latin/><a:latin/></a:rPr>"), "x")[0]).toMatch(/breaks the sequence/);
    expect(orderProblems(parseXml("<a:blip><a:grayscl/><a:alphaModFix/></a:blip>"), "x")).toEqual([]); // a choice, any order
    expect(orderProblems(parseXml("<a:pPr><a:bogus/></a:pPr>"), "x")[0]).toMatch(/not allowed/);
    expect(valueProblems(parseXml('<a:gsLst><a:gs pos="50000"/><a:gs pos="10000"/></a:gsLst>'), "x")[0]).toMatch(/out of order/);
    expect(valueProblems(parseXml('<a:gsLst><a:gs pos="0"/></a:gsLst>'), "x")[0]).toMatch(/needs 2 or more/);
    expect(valueProblems(parseXml('<a:gs pos="100001"/>'), "x")[0]).toMatch(/0\.\.100000/);
    expect(valueProblems(parseXml('<a:off x="1.5" y="0"/>'), "x")[0]).toMatch(/not an integer/);
    expect(valueProblems(parseXml('<a:off x="9.525e+23" y="0"/>'), "x")[0]).toMatch(/not an integer/);
    expect(valueProblems(parseXml('<a:lin ang="21600000"/>'), "x")[0]).toMatch(/0\.\.21599999/);
    expect(valueProblems(parseXml('<a:alpha val="-1"/>'), "x")).toHaveLength(1);
    expect(orderProblems(parseXml('<c:scaling><c:orientation val="minMax"/><c:min val="0"/><c:max val="70"/></c:scaling>'), "x")[0]).toMatch(/<c:max> after <c:min>/);
    expect(valueProblems(parseXml('<c:scaling><c:orientation val="minMax"/><c:max val="0"/><c:min val="0"/></c:scaling>'), "x")[0]).toMatch(/max 0 is not above min 0/);
    expect(valueProblems(parseXml('<c:scaling><c:orientation val="minMax"/><c:max val="70"/><c:min val="-10"/></c:scaling>'), "x")).toEqual([]);
    expect(idProblems(parseXml('<p:spTree><p:cNvPr id="2"/><p:cNvPr id="2"/></p:spTree>'), "s")).toHaveLength(1);
    expect(() => parseXml("<a><b></a></b>")).toThrow();
  });

  const decks: [string, () => Deck][] = [
    ["components, noir keynote", () => components("noir", "keynote")],
    ["components, ledger ir", () => components("ledger", "ir")],
    ["components, ink (no recipe)", () => components("ink", null)],
    ["components, daylight launch", () => components("daylight", "launch")],
    ["depth", depth],
    ["charts and tables", charts],
  ];
  for (const [name, make] of decks)
    it(`${name}: every part is schema-ordered, in range and fully linked`, () => {
      expect(pptxProblems(exportPptx(make()))).toEqual([]);
    });

  it("the sample decks and the PPTX files exported from them, when this machine has them", async () => {
    for (const [name, bytes] of samples(".colabo")) {
      const { deck, assets } = decodeDeck(bytes);
      await putAssets(assets);
      expect(pptxProblems(exportPptx(deck)), name).toEqual([]);
    }
    for (const [name, bytes] of samples(".pptx")) expect(pptxProblems(bytes), name).toEqual([]);
  });
});
