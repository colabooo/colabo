import { describe, expect, it } from "vitest";
import { newDeck } from "../../core/model";
import { merge, newTable } from "../../core/table";
import { fitOps } from "../../core/fit";
import { applyOps } from "../../core/ops";
import { slideXml } from "./slide";
describe("PPTX tables", () => {
  it("exports editable native table cells with spans, text defaults, padding and borders", () => {
    const d=newDeck(); const t=newTable(3,3,720,240);
    t.cells[0][0].paragraphs=[{runs:[{text:"Merged & native"}]}];
    t.cells[0][0].fill="accent1";
    d.slides[0].elements=[merge(t,0,0,1,1)];
    const xml=slideXml(d.slides[0],d.theme);
    expect(xml).toContain("<p:graphicFrame>");
    expect(xml).toContain('uri="http://schemas.openxmlformats.org/drawingml/2006/table"');
    expect(xml).toContain('<a:tblPr firstRow="0" bandRow="0"/>');
    expect(xml).toContain('<a:gridCol w="2286000"/>');
    expect(xml).toContain('gridSpan="2" rowSpan="2"');
    expect(xml).toContain('hMerge="1"'); expect(xml).toContain('vMerge="1"');
    expect(xml).toContain('<a:txBody>'); expect(xml).toContain('sz="1350"');
    expect(xml).toContain('marL="76200" marR="76200" marT="76200" marB="76200"');
    expect(xml).toContain('<a:lnL w="9525">');
    expect(xml).toContain('Merged &amp; native');
    expect(xml).not.toContain('tableStyleId');
  });
  it("gives an empty cell paragraph the cell's 18px line, as the app draws it", () => {
    const d=newDeck(); const t=newTable(1,1,240,80);
    t.cells[0][0].paragraphs=[{runs:[]}];
    d.slides[0].elements=[t];
    const xml=slideXml(d.slides[0],d.theme);
    expect(xml).toContain('<a:spcPts val="1620"/>'); // 1.2 × 18px = 21.6px = 16.2pt
    expect(xml).not.toContain('<a:spcPts val="2160"/>');
  });
  it("exports rows grown to fit their text as the row heights and frame height", () => {
    const d=newDeck(); const t=newTable(2,1,240,80); t.id="t";
    t.cells[1][0].paragraphs=[{runs:[{text:"three\nlines\nhere"}]}];
    d.slides[0].elements=[t];
    const r=applyOps(d,fitOps(newDeck(),d,(ps)=>ps[0].runs.length ? 64.8 : 21.6));
    if(!r.ok) throw new Error(r.message);
    const xml=slideXml(r.deck.slides[0],r.deck.theme);
    expect(xml).toContain(`<a:tr h="${40*9525}">`); expect(xml).toContain(`<a:tr h="${81*9525}">`); // 64.8 + 16, rounded up
    expect(xml).toContain(`<a:ext cx="${240*9525}" cy="${121*9525}"/>`);
  });
});
