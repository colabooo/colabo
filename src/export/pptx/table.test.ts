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
    expect(xml).toContain('<a:spcPts val="1575"/>'); // 1.2 × 18px = 21.6px, drawn 21px = 15.75pt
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
  it("exports a ruled table: lines by role per cell edge, outer margins 0, the row's type and column alignment in the runs", () => {
    const d=newDeck();
    const r=applyOps(d,[{op:"add",slide:0,element:{type:"table",columns:[400,200],rows:[48,56,56],cells:[["구분","실적"],["매출","1,284"],["합계","2,206"]].map((row)=>row.map((t)=>({paragraphs:[{runs:[{text:t}]}]})))}}]);
    if(!r.ok) throw new Error(r.message);
    const xml=slideXml(r.deck.slides[0],r.deck.theme);
    const tcs=[...xml.matchAll(/<a:tc>(.*?)<\/a:tc>/g)].map((m)=>m[1]);
    expect(tcs).toHaveLength(6);
    const lines=(tc:string)=>[...tc.matchAll(/<a:ln([LRTB]) w="(\d+)">(<a:noFill\/>|<a:solidFill><a:schemeClr val="(\w+)"\/><\/a:solidFill>)/g)].map((m)=>`${m[1]}${Number(m[2])/9525}${m[4]??""}`);
    expect(lines(tcs[0])).toEqual(["L0","R0","T0","B2dk1"]); // header: 2px text rule below
    expect(lines(tcs[2])).toEqual(["L0","R0","T2dk1","B1dk1"]); // body over the total row's rule
    expect(lines(tcs[5])).toEqual(["L0","R0","T1dk1","B1dk1"]); // total: its rule above, the foot rule below
    expect(tcs[0]).toContain('marL="0" marR="114300"');
    expect(tcs[1]).toContain('marL="114300" marR="0"');
    expect(tcs[1]).toContain('<a:pPr algn="r"');
    expect(tcs[0]).toMatch(/<a:rPr lang="ko-KR" sz="1350"><a:solidFill><a:schemeClr val="dk2"\/><\/a:solidFill><a:latin typeface="Pretendard SemiBold"\/>/);
    expect(tcs[4]).toMatch(/<a:rPr lang="ko-KR" sz="1650" b="1">/);
  });
  it("keeps a plain grid table's export as it was", () => {
    const d=newDeck(); const t=newTable(1,2,200,40); t.stroke={color:"#d9d3cc",width:1};
    t.cells[0][0].paragraphs=[{runs:[{text:"앱에서 만든 것",bold:true,color:"#ffffff",size:24}]}];
    d.slides[0].elements=[t];
    const xml=slideXml(d.slides[0],d.theme);
    expect(xml.match(/<a:ln[LRTB] w="9525"><a:solidFill><a:srgbClr val="D9D3CC"\/><\/a:solidFill><\/a:ln[LRTB]>/g)).toHaveLength(8);
    expect(xml.match(/marL="76200" marR="76200" marT="76200" marB="76200"/g)).toHaveLength(2);
  });
});

describe("PPTX table emphasis column (spec v3 M6)", () => {
  it("frames one column: a 2px rule down both sides, closed above the header and under the last row", () => {
    const d = newDeck();
    const r = applyOps(d, [{ op: "add", slide: 0, element: { type: "table", name: "pl", x: 80, y: 200, cells: [["구분", "2Q26", "3Q26"], ["매출", "1,180", "1,284"], ["영업이익", "80", "87"]].map((row) => row.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))),
      columns: [400, 300, 300], rows: [48, 56, 56], emphasisColumn: { index: 2, fill: "surface" } } }]);
    if (!r.ok) throw new Error(r.message);
    const xml = slideXml(r.deck.slides[0], r.deck.theme);
    const cells = [...xml.matchAll(/<a:tc>.*?<\/a:tc>/g)].map((m) => m[0]);
    const two = '<a:solidFill><a:schemeClr val="dk1"/></a:solidFill>';
    const side = (c: string, tag: string) => new RegExp(`<a:${tag} w="(\\d+)">(.*?)</a:${tag}>`).exec(c)!;
    // Column 2 of every row: both sides 2px text; header top and last-row bottom closed.
    for (const i of [2, 5, 8]) { expect(side(cells[i], "lnL")[1]).toBe("19050"); expect(side(cells[i], "lnR")[2]).toBe(two); }
    expect(side(cells[2], "lnT")[1]).toBe("19050");
    expect(side(cells[8], "lnB")[1]).toBe("19050");
    expect(side(cells[8], "lnT")[0]).toBe(side(cells[7], "lnT")[0]); // inside the frame: the table's own row rule
    expect(side(cells[0], "lnT")[1]).toBe("0"); // other columns keep no top rule
    expect(cells[5]).toContain('<a:schemeClr val="lt2"/></a:solidFill></a:tcPr>'); // the frame's fill under cells that set none
    expect(applyOps(d, [{ op: "add", slide: 0, element: { type: "table", name: "x", x: 0, y: 0, emphasisColumn: { index: 3 } } }]).ok).toBe(false);
  });
});
