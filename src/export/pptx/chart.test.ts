import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { cartesianLayout, chartValue, labelPlace, lineLabels, newChart } from "../../core/chart";
import { newDeck, type ChartEl, type Deck } from "../../core/model";
import { chartWorkbook } from "./xlsx";
import { chartXml } from "./chart";
import { exportPptx } from "./package";
import { putAsset } from "../../core/assets";
import { WIDE_PNG } from "../../core/fixtures/images";

const chart = (over: Partial<ChartEl> = {}) => ({ id: "c1", name: "Revenue", x: 320, y: 180, ...newChart(), ...over }) as ChartEl;
const theme = newDeck().theme;
const deckWith = (...els: ChartEl[]): Deck => { const d = newDeck(); d.slides[0].elements = els; return d; };

describe("chart workbook", () => {
  it("holds categories in A, series names in row 1, values below", () => {
    const parts = unzipSync(chartWorkbook(chart({ series: [{ name: "Sales & <net>", values: [1, 2.5, -3] }] })));
    expect(Object.keys(parts).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = strFromU8(parts["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('<c r="B1" t="inlineStr"><is><t>Sales &amp; &lt;net&gt;</t></is></c>');
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t>Category 1</t></is></c>');
    expect(sheet).toContain('<c r="B4"><v>-3</v></c>');
  });
});

describe("chart part", () => {
  it("writes a clustered column chart with the shared axis scale", () => {
    const xml = chartXml(chart(), theme, 1);
    expect(xml).toContain('<c:barDir val="col"/><c:grouping val="clustered"/>');
    expect(xml).toContain('<c:scaling><c:orientation val="minMax"/><c:max val="3"/><c:min val="0"/></c:scaling>');
    expect(xml).toContain('<c:majorUnit val="1"/>');
    expect(xml).toContain("<c:f>Sheet1!$B$2:$B$4</c:f>");
    expect(xml).toContain('<c:pt idx="2"><c:v>3</c:v></c:pt>');
    expect(xml).toContain('<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>');
    expect(xml).not.toContain("<c:legend>");
  });
  it("writes a chart's own value-axis ends (r2 B7: two charts on one measure share a max)", () => {
    // max 70 over 46/34/15/5: the step is the nice one for 0–70 (70 / 5 = 14 → 20), the ends as given.
    const xml = chartXml(chart({ categories: ["빵", "음료", "케이크", "기타"], series: [{ name: "비중", values: [46, 34, 15, 5] }], max: 70 }), theme, 1);
    expect(xml).toContain('<c:scaling><c:orientation val="minMax"/><c:max val="70"/><c:min val="0"/></c:scaling>');
    expect(xml).toContain('<c:majorUnit val="20"/>');
  });
  it("writes horizontal bars top-down, lines without markers, pies and donuts with slice colours", () => {
    expect(chartXml(chart({ horizontal: true }), theme, 1)).toMatch(/<c:barDir val="bar"\/>[\s\S]*<c:catAx>[\s\S]*<c:orientation val="maxMin"\/>/);
    const horiz = chartXml(chart({ horizontal: true }), theme, 1);
    expect(horiz).toMatch(/<c:catAx>[\s\S]*<c:crosses val="autoZero"\/>[\s\S]*<\/c:catAx>/);
    expect(horiz).toMatch(/<c:valAx>[\s\S]*<c:crossAx val="1"\/><c:crosses val="max"\/>[\s\S]*<\/c:valAx>/);
    expect(chartXml(chart(), theme, 1)).not.toContain('<c:crosses val="max"/>');
    expect(chartXml(chart({ kind: "line" }), theme, 1)).toContain('<c:marker><c:symbol val="none"/></c:marker>');
    expect(chartXml(chart({ kind: "line", categories: ["A"], series: [{ name: "a", values: [5] }] }), theme, 1))
      .toContain('<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></c:spPr></c:marker>');
    const pie = chartXml(chart({ kind: "pie" }), theme, 1);
    expect(pie).toContain("<c:pieChart>");
    expect(pie.match(/<c:dPt>/g)).toHaveLength(3);
    expect(pie).toContain('<c:legendPos val="b"/>');
    expect(chartXml(chart({ kind: "pie", donut: true }), theme, 1)).toContain('<c:holeSize val="50"/>');
  });
  it("highlights bar categories with receded data points (the series keeps its colour for the legend)", () => {
    const xml = chartXml(chart({ highlight: ["Category 2"], labels: true }), theme, 1);
    const muted = (i: number) => `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="8C8C8D"/></a:solidFill></c:spPr></c:dPt>`;
    expect(xml).toContain(`<c:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${muted(0)}${muted(2)}<c:dLbls>`);
    expect(xml.match(/<c:dPt>/g)).toHaveLength(2);
    expect(chartXml(chart(), theme, 1)).not.toContain("<c:dPt>");
  });
  it("highlights line points: a receded line and a series-colour marker on each highlighted point", () => {
    const xml = chartXml(chart({ kind: "line", highlight: ["Category 3"] }), theme, 1);
    expect(xml).toContain('<c:spPr><a:ln w="19050" cap="rnd"><a:solidFill><a:srgbClr val="8C8C8D"/></a:solidFill><a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>'
      + '<c:dPt><c:idx val="2"/><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker><c:bubble3D val="0"/></c:dPt><c:cat>');
  });
});

describe("chart layout and highlight in the part", () => {
  const two = [{ name: "Plan", values: [1, 2, 3] }, { name: "Actual", values: [2, 3, 5] }];
  const manual = (xml: string) => /<c:plotArea><c:layout><c:manualLayout>(.*?)<\/c:manualLayout><\/c:layout>/.exec(xml)?.[1];
  it("places the plot area by hand from the app's geometry (inner, edge fractions of the chart)", () => {
    const c = chart();
    const L = cartesianLayout(c);
    const f = (n: number, of: number) => Math.round((n / of) * 1e6) / 1e6;
    expect(manual(chartXml(c, theme, 1))).toBe(`<c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${f(L.left, c.w)}"/><c:y val="${f(L.top, c.h)}"/>`
      + `<c:w val="${f(L.right - L.left, c.w)}"/><c:h val="${f(L.base - L.top, c.h)}"/>`);
    expect(manual(chartXml(chart({ kind: "pie" }), theme, 1))).toContain('<c:layoutTarget val="inner"/>');
    // legend row pinned at the foot, after legendPos and before overlay (CT_Legend order)
    expect(chartXml(chart({ kind: "pie" }), theme, 1)).toMatch(/<c:legend><c:legendPos val="b"\/><c:layout><c:manualLayout><c:xMode val="edge"\/><c:yMode val="edge"\/>.*<\/c:layout><c:overlay val="0"\/>/);
    // 12 pt text, gap width explicit
    expect(chartXml(c, theme, 1)).toContain('<a:defRPr sz="1200">');
    expect(chartXml(c, theme, 1)).toContain('<c:gapWidth val="67"/>');
  });
  it("names several lines at their ends with a last-point series-name label, nudged by a manual offset; no legend", () => {
    const xml = chartXml(chart({ kind: "line", series: [{ name: "Plan", values: [1, 2, 3] }, { name: "Actual", values: [2, 3, 3] }] }), theme, 1);
    expect(xml).not.toContain("<c:legend>");
    const ends = [...xml.matchAll(/<c:dLbl><c:idx val="2"\/><c:layout><c:manualLayout><c:x val="0"\/><c:y val="([-\d.]+)"\/><\/c:manualLayout><\/c:layout>.*?<c:dLblPos val="r"\/><c:showLegendKey val="0"\/><c:showVal val="0"\/><c:showCatName val="0"\/><c:showSerName val="1"\/>/g)];
    expect(ends).toHaveLength(2);
    // both end at 3: one label is pushed apart from the other
    expect(ends.map((m) => Number(m[1])).filter((y) => y !== 0)).toHaveLength(1);
  });
  it("highlights a series: its own colour, the others in receded tones; labels only on it", () => {
    const xml = chartXml(chart({ series: two, highlight: ["Actual"], labels: true }), theme, 1);
    const fills = [...xml.matchAll(/<c:ser>.*?<c:spPr><a:solidFill>(.*?)<\/a:solidFill>/g)].map((m) => m[1]);
    expect(fills).toEqual(['<a:srgbClr val="8C8C8D"/>', '<a:schemeClr val="accent1"/>']);
    expect(xml).not.toContain("<c:dPt>");
    expect(xml.match(/<c:delete val="1"\/>/g)).toHaveLength(3); // Plan's three labels
  });
  it("draws a highlighted line at 3pt against 1.5pt receded ones, as the app does", () => {
    const xml = chartXml(chart({ kind: "line", series: two, highlight: ["Actual"] }), theme, 1);
    expect([...xml.matchAll(/<c:ser>.*?<a:ln w="(\d+)" cap="rnd">/g)].map((m) => m[1])).toEqual(["19050", "38100"]);
  });
  it("places a line's value labels where the app does: beside a point on a steep run, lifted into the free corner", () => {
    const c = chart({ kind: "line", labels: true, series: [{ name: "a", values: [0, 50, 100] }] });
    const xml = chartXml(c, theme, 1), at = labelPlace(c, 0, 1, cartesianLayout(c, theme));
    expect(at.side).toBe("l");
    const m = /<c:dLbl><c:idx val="1"\/><c:layout><c:manualLayout><c:x val="0"\/><c:y val="([-\d.]+)"\/><\/c:manualLayout><\/c:layout>.*?<c:dLblPos val="l"\/>/.exec(xml)!;
    expect(Number(m[1])).toBeCloseTo(at.dy / c.h, 5);
    // the start under its point (the line leaves upward), the top above it: the series default, no dLbl
    expect(labelPlace(c, 0, 0, cartesianLayout(c, theme)).side).toBe("b");
    expect(xml).toMatch(/<c:dLbl><c:idx val="0"\/><c:dLblPos val="b"\/>|<c:dLbl><c:idx val="0"\/>.*?<c:dLblPos val="b"\/>/);
    expect(xml).not.toMatch(/<c:dLbl><c:idx val="2"\/>/);
  });
  it("hides the line value labels the app drops (crowded points), keeping the last", () => {
    const c = chart({ kind: "line", w: 300, labels: true, categories: Array.from({ length: 30 }, (_, i) => `${i}`), series: [{ name: "a", values: Array(30).fill(10) }] });
    const dropped = lineLabels(c, cartesianLayout(c, theme), () => false)[0].flatMap((p, i) => (p ? [] : [i]));
    expect(dropped.length).toBeGreaterThan(0);
    const xml = chartXml(c, theme, 1);
    expect([...xml.matchAll(/<c:dLbl><c:idx val="(\d+)"\/><c:delete val="1"\/>/g)].map((m) => Number(m[1]))).toEqual(dropped);
  });
  it("puts a lower line's value labels under its points", () => {
    const xml = chartXml(chart({ kind: "line", series: two, labels: true, legend: true }), theme, 1);
    expect(xml.match(/<c:dLblPos val="b"\/>/g)).toHaveLength(3);
  });
});

describe("chart package", () => {
  it("borders pie slices with the slide background", () => {
    const d = deckWith(chart({ kind: "pie" }));
    d.slides[0].background = "#111111";
    const xml = strFromU8(unzipSync(exportPptx(d))["ppt/charts/chart1.xml"]);
    expect(xml).toContain('<a:ln w="19050"><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:ln>');
  });
  it("embeds one chart part, relationship and workbook per chart", () => {
    const parts = unzipSync(exportPptx(deckWith(chart(), chart({ id: "c2", name: "Share", kind: "pie" }))));
    expect(Object.keys(parts).filter((p) => p.startsWith("ppt/charts/") || p.startsWith("ppt/embeddings/")).sort()).toEqual([
      "ppt/charts/_rels/chart1.xml.rels", "ppt/charts/_rels/chart2.xml.rels", "ppt/charts/chart1.xml", "ppt/charts/chart2.xml",
      "ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx", "ppt/embeddings/Microsoft_Excel_Worksheet2.xlsx",
    ]);
    const slide = strFromU8(parts["ppt/slides/slide1.xml"]);
    expect(slide.match(/<c:chart xmlns:c="http:\/\/schemas.openxmlformats.org\/drawingml\/2006\/chart" r:id="rId\d"\/>/g)).toHaveLength(2);
    const rels = strFromU8(parts["ppt/slides/_rels/slide1.xml.rels"]);
    expect(rels).toContain('Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"');
    expect(strFromU8(parts["ppt/charts/_rels/chart1.xml.rels"])).toContain('relationships/package" Target="../embeddings/Microsoft_Excel_Worksheet1.xlsx"');
    const types = strFromU8(parts["[Content_Types].xml"]);
    expect(types).toContain('<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>');
    expect(types).toContain('<Override PartName="/ppt/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>');
  });
  it("numbers chart relationships after notes and images and multiplies in group opacity", async () => {
    const assetId = await putAsset(WIDE_PNG);
    const d = newDeck();
    d.slides[0].notes = "notes";
    d.slides[0].elements = [
      { id: "i", name: "photo", type: "image", assetId, fit: "fill", x: 0, y: 0, w: 100, h: 100 },
      { id: "g", name: "Group", type: "group", x: 320, y: 180, w: 640, h: 360, opacity: 0.5, children: [chart()] },
    ];
    const parts = unzipSync(exportPptx(d));
    const rels = strFromU8(parts["ppt/slides/_rels/slide1.xml.rels"]);
    expect(rels).toContain('Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide"');
    expect(rels).toContain('Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"');
    expect(rels).toContain('Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"');
    expect(strFromU8(parts["ppt/slides/slide1.xml"])).toContain('r:id="rId4"/>');
    const part = strFromU8(parts["ppt/charts/chart1.xml"]);
    expect(part).toContain('<a:alpha val="50000"/>');
    expect(part).not.toMatch(/<a:solidFill><a:(srgbClr|schemeClr) val="\w+"\/><\/a:solidFill>/);
  });
  it("adds no chart parts or xlsx type to a deck without charts", () => {
    const parts = unzipSync(exportPptx(newDeck()));
    expect(Object.keys(parts).some((p) => p.includes("chart"))).toBe(false);
    expect(strFromU8(parts["[Content_Types].xml"])).not.toContain("xlsx");
  });
});

describe("chart number format", () => {
  it("groups thousands in the app and the part alike when every value is whole and one reaches 1,000", () => {
    const c = chart({ series: [{ name: "Hours", values: [820, 1240, 4150] }], labels: true });
    expect(chartValue(c, 4150)).toBe("4,150");
    expect(chartValue(chart(), 3)).toBe("3");
    expect(chartValue(chart({ series: [{ name: "s", values: [1000.5, 2, 3] }] }), 1000.5)).toBe("1000.5");
    const xml = chartXml(c, theme, 1);
    expect(xml).toContain('<c:dLbls><c:numFmt formatCode="#,##0" sourceLinked="0"/>');
    expect(xml).toMatch(/<c:valAx>.*<c:numFmt formatCode="#,##0" sourceLinked="0"\/>/);
    expect(chartXml(chart(), theme, 1)).toContain('<c:numFmt formatCode="General" sourceLinked="1"/>');
  });
});

describe("chart axis and value-label modes (spec v3 M3)", () => {
  const bars = (over: Partial<ChartEl> = {}) => chart({ categories: ["Q1", "Q2", "Q3", "Q4", "Q5"], series: [{ name: "Revenue", values: [79, 81, 80, 86, 93] }], highlight: ["Q5"], ...over });
  const valAx = (xml: string) => /<c:valAx>.*<\/c:valAx>/.exec(xml)![0];
  it("full keeps today's axis; minimal deletes the value axis and keeps the grid; none drops the grid too", () => {
    expect(valAx(chartXml(bars(), theme, 1))).toMatch(/<c:delete val="0"\/>.*<c:majorGridlines>/);
    expect(valAx(chartXml(bars({ axis: "minimal" }), theme, 1))).toMatch(/<c:delete val="1"\/>.*<c:majorGridlines>/);
    const none = chartXml(bars({ axis: "none" }), theme, 1);
    expect(valAx(none)).toContain('<c:delete val="1"/>');
    expect(valAx(none)).not.toContain("c:majorGridlines");
    // The baseline is the category axis line.
    expect(/<c:catAx>.*<\/c:catAx>/.exec(none)![0]).toContain('<a:ln w="9525"><a:solidFill>');
  });
  it("without tick labels the plot area starts at the chart's padding", () => {
    expect(cartesianLayout(bars({ axis: "none" })).left).toBe(8);
    expect(cartesianLayout(bars()).left).toBeGreaterThan(30);
  });
  it("ends and focus: the series shows no values, the chosen points each carry a dLbl with showVal on", () => {
    const shown = (xml: string) => [...xml.matchAll(/<c:dLbl><c:idx val="(\d+)"\/>.*?<\/c:dLbl>/g)].filter((m) => m[0].includes('<c:showVal val="1"/>')).map((m) => Number(m[1]));
    const ends = chartXml(bars({ labels: "ends", highlight: ["Q3"] }), theme, 1);
    expect(ends).toMatch(/<c:dLbls>(<c:dLbl>.*<\/c:dLbl>)+<c:spPr>.*<c:showVal val="0"\/>/);
    expect(shown(ends)).toEqual([0, 2, 4]);
    expect(shown(chartXml(bars({ labels: "focus" }), theme, 1))).toEqual([4]);
    expect(shown(chartXml(bars({ labels: "focus", highlight: undefined }), theme, 1))).toEqual([4]);
  });
});

describe("chart text on one line, as the app draws it", () => {
  it("every text body of a chart part keeps its line: PowerPoint 2016 wrapped chart-pair's 22px \"강남\" one syllable a line in a 60px gap", () => {
    const bars = chart({ horizontal: true, categories: ["강남", "송파", "마포"], series: [{ name: "건수", values: [42, 31, 18] }], labels: true, legend: true, fontSize: 22 });
    for (const c of [bars, { ...bars, horizontal: false }, { ...bars, kind: "line" as const }, { ...bars, kind: "pie" as const }]) {
      const xml = chartXml(c, theme, 1);
      const bodies = xml.match(/<a:bodyPr[^>]*\/>/g) ?? [];
      expect(bodies.length).toBeGreaterThan(0);
      for (const b of bodies) expect(b).toBe('<a:bodyPr wrap="none"/>');
    }
    expect(chartXml(bars, theme, 1)).toMatch(/<c:catAx>.*<c:txPr><a:bodyPr wrap="none"\/>/);
  });
});
