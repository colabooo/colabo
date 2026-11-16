import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { newChart } from "../../core/chart";
import { newDeck, type ChartEl, type Deck } from "../../core/model";
import { chartWorkbook } from "./xlsx";
import { chartXml } from "./chart";
import { exportPptx } from "./package";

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
  it("writes horizontal bars top-down, lines without markers, pies and donuts with slice colours", () => {
    expect(chartXml(chart({ horizontal: true }), theme, 1)).toMatch(/<c:barDir val="bar"\/>[\s\S]*<c:catAx>[\s\S]*<c:orientation val="maxMin"\/>/);
    expect(chartXml(chart({ kind: "line" }), theme, 1)).toContain('<c:marker><c:symbol val="none"/></c:marker>');
    const pie = chartXml(chart({ kind: "pie" }), theme, 1);
    expect(pie).toContain("<c:pieChart>");
    expect(pie.match(/<c:dPt>/g)).toHaveLength(3);
    expect(pie).toContain('<c:legendPos val="b"/>');
    expect(chartXml(chart({ kind: "pie", donut: true }), theme, 1)).toContain('<c:holeSize val="50"/>');
  });
});

describe("chart package", () => {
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
  it("adds no chart parts or xlsx type to a deck without charts", () => {
    const parts = unzipSync(exportPptx(newDeck()));
    expect(Object.keys(parts).some((p) => p.includes("chart"))).toBe(false);
    expect(strFromU8(parts["[Content_Types].xml"])).not.toContain("xlsx");
  });
});
