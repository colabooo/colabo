// @vitest-environment happy-dom
// Formats the same in the model, the app, the editor and the PPTX: list paragraphs, value-label formats and
// every-series labels, mostly-figure table columns (round r1 B7, B14, B15, B20). Expected values are worked by hand.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { labelFormatCode, labelValue, valueLabelShown } from "./core/chart";
import { newDeck, type ChartEl, type Deck, type Element, type Paragraph } from "./core/model";
import { applyOps } from "./core/ops";
import { cleanTable } from "./core/table";
import { listIndent, listMarkers } from "./core/textLayout";
import { fromDom } from "./editor/richtext";
import { chartXml } from "./export/pptx/chart";
import { orderProblems, parseXml } from "./export/pptx/ooxmlCheck";
import { txBody } from "./export/pptx/text";
import { Chart } from "./render/Chart";
import { SlideView } from "./render/SlideView";
import { toDom } from "./render/paragraphDom";

const fails = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (r.ok) throw new Error("expected a failure"); return r.message; };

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
