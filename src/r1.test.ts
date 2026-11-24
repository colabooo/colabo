// @vitest-environment happy-dom
// Round r1 tool surface: update text / style / scaleText, list paragraphs (model, app, editor, PPTX), value-label
// formats and every-series labels (app and PPTX), and mostly-figure table columns. Expected values are worked by hand.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { labelFormatCode, labelValue, valueLabelShown } from "./core/chart";
import { newDeck, type ChartEl, type Deck, type Element, type Paragraph, type TextEl } from "./core/model";
import { applyOps } from "./core/ops";
import { cleanTable } from "./core/table";
import { listIndent, listMarkers } from "./core/textLayout";
import { walk } from "./core/tree";
import { fromDom } from "./editor/richtext";
import { chartXml } from "./export/pptx/chart";
import { orderProblems, parseXml } from "./export/pptx/ooxmlCheck";
import { txBody } from "./export/pptx/text";
import { Chart } from "./render/Chart";
import { SlideView } from "./render/SlideView";
import { toDom } from "./render/paragraphDom";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`); return r.deck; };
const fails = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (r.ok) throw new Error("expected a failure"); return r.message; };
const find = (d: Deck, name: string) => walk(d.slides[0].elements).find((n) => n.el.name === name)!.el as TextEl;

describe("update text: new words in the element's own style (round r1 B5, A23)", () => {
  const styled = (first: string) => ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "headline", x: 80, y: 132, w: 1120, h: 72, paragraphs: [
    { align: "left", lineHeight: 1.4, runs: [{ text: first, size: 24, weight: 700, color: "accent1" }] },
    { lineHeight: 1.6, list: "bullet", runs: [{ text: "second", size: 18, color: "muted" }] }] } }]);
  it("line i takes paragraph i's style, lines past the end the last one's", () => {
    const d = ok(styled("이전 문장"), [{ op: "update", target: "headline", props: { text: "새 문장\n둘째 줄\n셋째 줄" } }]);
    expect(find(d, "headline").paragraphs).toEqual([
      { align: "left", lineHeight: 1.4, runs: [{ text: "새 문장", size: 24, weight: 700, color: "accent1" }] },
      { lineHeight: 1.6, list: "bullet", runs: [{ text: "둘째 줄", size: 18, color: "muted" }] },
      { lineHeight: 1.6, list: "bullet", runs: [{ text: "셋째 줄", size: 18, color: "muted" }] },
    ]);
  });
  it("Latin turning Korean takes the Korean line height of its role (1.4 → 1.55); Korean stays as it was", () => {
    const d = ok(styled("Old line"), [{ op: "update", target: "headline", props: { text: "새 문장" } }]);
    expect(find(d, "headline").paragraphs[0].lineHeight).toBe(1.55);
    expect(find(ok(styled("이전"), [{ op: "update", target: "headline", props: { text: "새 문장" } }]), "headline").paragraphs[0].lineHeight).toBe(1.4);
  });
  it("given runs set only what they change", () => {
    const d = ok(styled("이전"), [{ op: "update", target: "headline", props: { text: [{ runs: [{ text: "회색으로", color: "text" }] }] } }]);
    expect(find(d, "headline").paragraphs).toEqual([{ align: "left", lineHeight: 1.4, runs: [{ text: "회색으로", size: 24, weight: 700, color: "text" }] }]);
  });
  it("a number slot sets its unit at half size again, from text or from a lone run (round r1 C13)", () => {
    const grid = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "87%", "label-1": "a", "metric-2": "3곳", "label-2": "b" } }]);
    const big = find(grid, "metric-1").paragraphs[0].runs[0].size!;
    const runs = (d: Deck, n: string) => find(d, n).paragraphs[0].runs.map((r) => [r.text, r.size, r.color]);
    expect(runs(ok(grid, [{ op: "update", target: "metric-2", props: { text: "12만 개" } }]), "metric-2")).toEqual([["12", big, undefined], ["만 개", big / 2, undefined]]);
    expect(runs(ok(grid, [{ op: "update", target: "metric-2", props: { text: [{ runs: [{ text: "40%", color: "text" }] }] } }]), "metric-2")).toEqual([["40", big, "text"], ["%", big / 2, "text"]]);
    // insertComponent given runs to recolour a number keeps the half-size unit too.
    const ins = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": [{ runs: [{ text: "87%", color: "text" }] }], "label-1": "a", "metric-2": "3곳", "label-2": "b" } }]);
    expect(runs(ins, "metric-1")).toEqual([["87", big, "text"], ["%", big / 2, "text"]]);
  });
  it("style lays fields over every run and paragraph and leaves the rest; list null ends a list", () => {
    const d = ok(styled("이전"), [{ op: "update", target: "headline", props: { style: { color: "text", list: null } } }]);
    expect(find(d, "headline").paragraphs).toEqual([
      { align: "left", lineHeight: 1.4, runs: [{ text: "이전", size: 24, weight: 700, color: "text" }] },
      { lineHeight: 1.6, runs: [{ text: "second", size: 18, color: "text" }] },
    ]);
    expect(find(ok(styled("이전"), [{ op: "update", target: "headline", props: { style: { list: "number", align: "center" } } }]), "headline").paragraphs.map((p) => [p.list, p.align])).toEqual([["number", "center"], ["number", "center"]]);
    expect(fails(styled("이전"), [{ op: "update", target: "headline", props: { style: { colour: "text" } } }])).toMatch(/style/);
    expect(fails(ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "img" } }]), [{ op: "update", target: "img", props: { text: "x" } }])).toMatch(/text and style apply to text and shapes/);
  });
});

describe("update scaleText: a new width scales the type with the box (round r1 C10)", () => {
  const box = () => ok(newDeck(), [{ op: "add", slide: 0, element: { type: "group", name: "agenda", children: [
    { type: "text", name: "item-1", x: 80, y: 200, w: 1120, h: 40, paragraphs: [{ runs: [{ text: "하나", size: 36 }, { text: "둘" }] }] }] } }]);
  it("1120 → 560 halves the type (36 → 18; an unsized run from 24 → 12) and the height (40 → 20)", () => {
    const d = ok(box(), [{ op: "update", target: "agenda", props: { x: 500, w: 560, scaleText: true } }]);
    const t = find(d, "item-1");
    expect([t.x, t.w, t.h, t.paragraphs[0].runs.map((r) => r.size)]).toEqual([500, 560, 20, [18, 12]]);
    // Without it the type stays.
    expect(find(ok(box(), [{ op: "update", target: "agenda", props: { w: 560 } }]), "item-1").paragraphs[0].runs[0].size).toBe(36);
  });
  it("needs a new w, and true", () => {
    expect(fails(box(), [{ op: "update", target: "agenda", props: { x: 10, scaleText: true } }])).toMatch(/scaleText needs a new w/);
    expect(fails(box(), [{ op: "update", target: "agenda", props: { w: 10, scaleText: 1 } }])).toMatch(/scaleText must be true/);
  });
});

describe("list paragraphs (round r1 B7, B15)", () => {
  const ps = (...kinds: (Paragraph["list"] | undefined)[]): Paragraph[] => kinds.map((list, i) => ({ ...(list && { list }), runs: [{ text: `항목 ${i + 1}`, size: 20 }] }));
  it("markers: numbers count the numbered paragraphs in a row; the indent is 1.5 × the size, whole px", () => {
    expect(listMarkers(ps("number", "number", "bullet", "number", "dash", undefined, "number"))).toEqual(["1.", "2.", "•", "1.", "–", undefined, "1."]);
    expect(listIndent(ps("bullet")[0], 24)).toBe(30); // 1.5 × 20
    expect(listIndent({ runs: [{ text: "x", size: 23 }] }, 24)).toBe(35); // 34.5 rounds up
    expect(listIndent({ runs: [{ text: "x" }] }, 18)).toBe(27); // an unsized run at the cell size
  });
  it("the app hangs the marker in the indent; a plain paragraph has neither", () => {
    const el: Element = { id: "t", name: "t", type: "text", x: 0, y: 0, w: 600, h: 300, paragraphs: ps("number", "number", undefined) };
    const html = renderToStaticMarkup(createElement(SlideView, { slide: { ...newDeck().slides[0], elements: [el] }, theme: newDeck().theme }));
    expect(html.match(/padding-left:30px/g)).toHaveLength(2);
    expect(html).toMatch(/data-marker="".*?>1\.<\/span>.*?>2\.<\/span>/);
    expect(html.match(/data-marker/g)).toHaveLength(2);
  });
  it("the editor keeps the list through its DOM, and its markers outside the text", () => {
    const root = document.createElement("div");
    root.append(toDom(ps("bullet", undefined, "number"), newDeck().theme, 24));
    expect([...root.children].map((b) => (b as HTMLElement).dataset.marker)).toEqual(["•", undefined, "1."]);
    const back = fromDom(root);
    expect(back.map((p) => p.list)).toEqual(["bullet", undefined, "number"]);
    expect(back.map((p) => p.runs.map((r) => r.text).join(""))).toEqual(["항목 1", "항목 2", "항목 3"]);
  });
  it("PPTX: marL and a negative indent of the same EMU, the bullet after the line spacing (a:pPr order)", () => {
    // 30px × 9525 = 285750 EMU.
    const xml = txBody(ps("bullet", "dash", "number", undefined), newDeck().theme, 1, "t", "left");
    const pPrs = [...xml.matchAll(/<a:pPr[^>]*?(?:\/>|>.*?<\/a:pPr>)/g)].map((m) => m[0]);
    expect(pPrs[0]).toMatch(/^<a:pPr marL="285750" indent="-285750" algn="l" latinLnBrk="0"><a:lnSpc>.*<\/a:lnSpc><a:buChar char="•"\/><\/a:pPr>$/);
    expect(pPrs[1]).toContain('<a:buChar char="–"/>');
    expect(pPrs[2]).toContain('<a:buAutoNum type="arabicPeriod"/>');
    expect(pPrs[3]).not.toMatch(/marL|buChar|buAutoNum/);
    for (const x of pPrs) expect(orderProblems(parseXml(x), "x")).toEqual([]);
  });
  it("the model refuses an unknown list kind", () => {
    expect(fails(newDeck(), [{ op: "add", slide: 0, element: { type: "text", paragraphs: [{ list: "roman", runs: [{ text: "x" }] }] } }])).toMatch(/list/);
  });
});

describe("value-label format (round r1 B14)", () => {
  const c = (format?: ChartEl["format"], values = [131.5, 141, -1.4]) => ({ series: [{ name: "s", values }], ...(format && { format }) });
  it("fixed decimals, prefix and suffix, a sign on changes, the real minus", () => {
    expect(labelValue(c(), 141)).toBe("141");
    expect(labelValue(c({ decimals: 1 }), 141)).toBe("141.0");
    expect(labelValue(c({ decimals: 1, suffix: "%", sign: true }), 6.6)).toBe("+6.6%");
    expect(labelValue(c({ decimals: 1, suffix: "%", sign: true }), -1.4)).toBe("−1.4%");
    expect(labelValue(c({ decimals: 1, suffix: "%" }), -1.4)).toBe("−1.4%"); // a format always writes U+2212
    expect(labelValue(c({ decimals: 1, sign: true }), -0.04)).toBe("0.0"); // rounds to zero: no sign
    expect(labelValue(c({ decimals: 1, sign: true }), 0)).toBe("0.0");
    expect(labelValue(c({ prefix: "$", suffix: "억" }), 4.2)).toBe("$4.2억");
    // Whole values reaching 1,000 group thousands, decimals included.
    expect(labelValue(c({ decimals: 2 }, [1200, 1500]), 1200)).toBe("1,200.00");
  });
  it("the PPTX format code writes the same: positive; negative; zero", () => {
    expect(labelFormatCode(c())).toBeUndefined();
    // With decimals, a value that rounds to zero takes the zero section, unsigned, as labelValue writes it: the sections
    // are conditions at half the last decimal (PowerPoint 2016 reads 2.4, −1.4, 0.04, −0.04, 0 as +2.4% −1.4% 0.0% 0.0%
    // 0.0%; plain positive;negative;zero sections gave +0.0% and −0.0%).
    expect(labelFormatCode(c({ decimals: 1, suffix: "%", sign: true }))).toBe('[>=0.05]"+"0.0"%";[<=-0.05]"−"0.0"%";0.0"%"');
    expect(labelFormatCode(c({ decimals: 2, suffix: "%" }))).toBe('[>=0.005]0.00"%";[<=-0.005]"−"0.00"%";0.00"%"');
    expect(labelFormatCode(c({ decimals: 6 }))).toMatch(/^\[>=0\.0000005\]0\.000000;\[<=-0\.0000005\]/);
    expect(labelFormatCode(c({ suffix: "억" }))).toBe('General"억";"−"General"억";General"억"');
    expect(labelFormatCode(c({ decimals: 0 }, [1200, 1500]))).toBe('[>=0.5]#,##0;[<=-0.5]"−"#,##0;#,##0');
  });
  const chart = (extra: object = {}): ChartEl => ({ id: "c", name: "c", type: "chart", kind: "bar", x: 0, y: 0, w: 760, h: 440, categories: ["1Q", "2Q", "3Q"],
    series: [{ name: "매출", values: [131.5, 141, 139.8] }, { name: "원가", values: [-1.4, 4.1, 6.6] }], labels: true, ...extra }) as ChartEl;
  it("app and PPTX agree on a formatted chart", () => {
    const f = { decimals: 1, sign: true };
    const svg = renderToStaticMarkup(createElement(Chart, { el: chart({ format: f }), theme: newDeck().theme }));
    expect(svg).toContain(">+141.0<");
    expect(svg).toContain(">−1.4<");
    const xml = chartXml(chart({ format: f }), newDeck().theme, 1);
    expect(xml).toContain('<c:numFmt formatCode="[&gt;=0.05]&quot;+&quot;0.0;[&lt;=-0.05]&quot;−&quot;0.0;0.0" sourceLinked="0"/>');
    // The axis keeps its own format.
    expect(xml).toMatch(/<c:valAx>.*<c:numFmt formatCode="General" sourceLinked="1"\/>/);
  });
  it('labels "all" labels every series even with a highlight; true only the highlighted one', () => {
    const hl = { highlight: ["매출"] };
    expect([0, 1].map((j) => valueLabelShown(chart({ ...hl, labels: true }), j, 1))).toEqual([true, false]);
    expect([0, 1].map((j) => valueLabelShown(chart({ ...hl, labels: "all" }), j, 1))).toEqual([true, true]);
    expect(fails(newDeck(), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }], format: { decimals: 7 } } }])).toMatch(/decimals/);
    expect(fails(newDeck(), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }], format: { suffix: '"' } } }])).toMatch(/suffix/);
  });
});

describe("table columns that are mostly figures stay right-aligned (round r1 B20)", () => {
  const t = (col: string[]) => ({ rows: col.map(() => 40).concat(40), cells: [[{ paragraphs: [{ runs: [{ text: "구분" }] }] }, { paragraphs: [{ runs: [{ text: "값" }] }] }], ...col.map((v) => [{ paragraphs: [{ runs: [{ text: "행" }] }] }, { paragraphs: [{ runs: [{ text: v }] }] }])] });
  it("more than half figures is a figure column: 2 of 3 is, 1 of 2 is not", () => {
    expect(cleanTable(t(["1,284", "신규 지역", "87"])).columnAlign).toEqual(["left", "right"]);
    expect(cleanTable(t(["1,284", "신규 지역"])).columnAlign).toBeUndefined();
    expect(cleanTable(t(["1,284", "870"])).columnAlign).toEqual(["left", "right"]);
  });
});
