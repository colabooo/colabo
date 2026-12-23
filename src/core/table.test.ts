import { describe, expect, it } from "vitest";
import { TableElSchema, newDeck, type TableEl } from "./model";
import { applyOps } from "./ops";
import { listComponents } from "./components";
import { cellParagraphs, cellStyle, cleanTable, deleteCol, fillTable, deleteRow, hRule, insertCol, insertRow, isFigure, keepGrid, merge, newTable, styledTable, tableProps, unmerge, vRule } from "./table";
import { outline } from "./outline";

const text = (s: string) => [{ runs: [{ text: s }] }];
describe("tables", () => {
  it("creates a rectangular grid and validates dimensions and covered cells", () => {
    const t = newTable(3, 4, 720, 240);
    expect(t.columns).toEqual([180,180,180,180]);
    expect(TableElSchema.safeParse(t).success).toBe(true);
    expect(TableElSchema.safeParse({...t, cells: t.cells.slice(1)}).success).toBe(false);
    expect(TableElSchema.safeParse({...t, w: 1}).success).toBe(false);
    const m = merge(t,0,0,1,1);
    m.cells[1][1].paragraphs = text("covered");
    expect(TableElSchema.safeParse(m).success).toBe(false);
    m.cells[1][1].paragraphs = []; m.cells[0][1].rowSpan = 2;
    expect(TableElSchema.safeParse(m).success).toBe(false);
    expect(() => newTable(0,2,20,20)).toThrow();
  });
  it("merges all nonempty paragraphs in row order and unmerges without losing the anchor", () => {
    const t = newTable(2,2,200,100);
    t.cells[0][0].paragraphs = text("a"); t.cells[1][0].paragraphs = text("b");
    const m = merge(t,0,0,1,1);
    expect(m.cells[0][0]).toMatchObject({rowSpan:2,colSpan:2,paragraphs:[...text("a"),...text("b")]});
    expect(m.cells[1][0].paragraphs).toEqual([]);
    expect(unmerge(m,1,1).cells[0][0]).toEqual({paragraphs:[...text("a"),...text("b")]});
    expect(() => merge(m,0,0,0,1)).toThrow();
  });
  it("adjusts spans on inserted/deleted rows and columns and preserves a removed origin", () => {
    let t = newTable(3,3,300,150); t.cells[0][0].paragraphs = text("keep");
    t = merge(t,0,0,1,1);
    const r = insertRow(t,1), c = insertCol(t,1);
    expect(r.cells[0][0].rowSpan).toBe(3); expect(c.cells[0][0].colSpan).toBe(3);
    expect(r.h).toBe(200); expect(c.w).toBe(400);
    for (const next of [deleteRow(t,0),deleteCol(t,0),deleteRow(r,1),deleteCol(c,1)]) {
      expect(TableElSchema.safeParse(next).success).toBe(true);
      expect(next.cells[0][0].paragraphs).toEqual(text("keep"));
    }
    expect(() => deleteRow(newTable(1,2,100,50),0)).toThrow();
    expect(() => deleteCol(newTable(2,1,100,50),0)).toThrow();
  });
  it("adds, scales and updates a cell through the same atomic op path", () => {
    const d = newDeck(); const add = applyOps(d,[{op:"add",slide:0,element:{type:"table"}}]);
    expect(add.ok).toBe(true); if (!add.ok) return;
    const id = add.created[0];
    const r = applyOps(add.deck,[{op:"update",target:id,props:{w:1440,h:480}},{op:"updateCell",target:id,row:1,col:1,props:{paragraphs:text("ok"),fill:"accent1"}}]);
    expect(r.ok).toBe(true); if(!r.ok) return;
    expect(r.deck.slides[0].elements[0]).toMatchObject({columns:[480,480,480],rows:[160,160,160]});
    const size = applyOps(r.deck,[{op:"update",target:id,props:{columns:[100,200,300]}}]);
    expect(size.ok && size.deck.slides[0].elements[0].w).toBe(600);
    const before = structuredClone(r.deck);
    expect(applyOps(r.deck,[{op:"updateCell",target:id,row:0,col:0,props:{paragraphs:text("first")}},{op:"updateCell",target:id,row:99,col:0,props:{fill:"bg"}}]).ok).toBe(false);
    expect(r.deck).toEqual(before);
    expect(applyOps(r.deck,[{op:"updateCell",target:id,row:0,col:0,props:{fill:"missing"}}]).ok).toBe(false);
    expect(outline(r.deck)).toContain('3×3:');
    const covered = applyOps(add.deck,[{op:"update",target:id,props:merge(add.deck.slides[0].elements[0] as ReturnType<typeof newTable>,0,0,1,1)}]);
    // Full table updates cannot replace identity, so send only structural properties.
    expect(covered.ok).toBe(false);
  });
});
it("rejects overflowing/overlapping spans and covered cell updates atomically",()=>{
 const d=newDeck(),t=merge(newTable(3,3,300,150),0,0,1,1);d.slides[0].elements=[t];
 expect(TableElSchema.safeParse({...t,cells:t.cells.map((row,r)=>row.map((c,col)=>r===2&&col===2?{...c,rowSpan:2}:c))}).success).toBe(false);
 const before=structuredClone(d);
 expect(applyOps(d,[{op:"updateCell",target:t.id,row:0,col:0,props:{fill:"bg"}},{op:"updateCell",target:t.id,row:1,col:1,props:{paragraphs:text("hidden")}}]).ok).toBe(false);
 expect(d).toEqual(before);
 const bad=structuredClone(t);bad.cells[0][2].rowSpan=3;bad.cells[1][1].colSpan=2;
 expect(TableElSchema.safeParse(bad).success).toBe(false);
});
it("scales table tracks with an ancestor group and exports first row text in outline",()=>{
 const d=newDeck(),t=newTable(2,2,200,100);t.name="data";t.cells[0][0].paragraphs=text("Header");d.slides[0].elements=[{id:"g",name:"g",type:"group",x:0,y:0,w:200,h:100,children:[t]}];
 const r=applyOps(d,[{op:"update",target:"g",props:{w:400,h:300}}]);expect(r.ok).toBe(true);
 if(r.ok) { const g=r.deck.slides[0].elements[0];expect(g.type==="group"&&g.children[0]).toMatchObject({w:400,h:300,columns:[200,200],rows:[150,150]});expect(outline(r.deck)).toContain('2×2: Header'); }
});
it("refuses a group transform that would leave invalid table tracks",()=>{
 const d=newDeck(),t=newTable(2,2,200,100);d.slides[0].elements=[{id:"g",name:"g",type:"group",x:0,y:0,w:200,h:100,children:[t]}];
 expect(applyOps(d,[{op:"update",target:"g",props:{w:0}}]).ok).toBe(false);
});
it("scales default tracks when an add supplies a custom box",()=>{
 const r=applyOps(newDeck(),[{op:"add",slide:0,element:{type:"table",w:360,h:120}}]);
 expect(r.ok).toBe(true);if(r.ok) expect(r.deck.slides[0].elements[0]).toMatchObject({columns:[120,120,120],rows:[40,40,40],w:360,h:120});
});

describe("ruled tables", () => {
  const rows = [["구분", "3분기 실적", "달성률"], ["매출", "1,284", "104%"], ["매출원가", "922", "+12.1%"], ["합계", "2,206", "−0.1%p"]];
  const cells = rows.map((r) => r.map((t) => ({ paragraphs: text(t) })));
  const added = (element: object) => { const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "table", ...element } }]); if (!r.ok) throw new Error(r.message); return r.deck.slides[0].elements[0] as import("./model").TableEl; };
  it("gives a new table the ruled look: header, rules by role, figure columns right, a total row when it says so", () => {
    const t = added({ cells, columns: [400, 200, 200], rows: [48, 56, 56, 56] });
    expect(t).toMatchObject({ header: true, total: true, padding: 12, columnAlign: ["left", "right", "right"],
      rules: { header: { color: "text", width: 2 }, rows: { color: "surface", width: 1 }, bottom: { color: "text", width: 1 }, total: { color: "text", width: 1 } } });
    expect(t.stroke).toBeUndefined();
    // the agent's own settings win; a stroke keeps the plain grid
    expect(added({ cells, columns: [400, 200, 200], rows: [48, 56, 56, 56], header: false })).toMatchObject({ header: false, total: true });
    expect(added({ cells, columns: [400, 200, 200], rows: [48, 56, 56, 56], stroke: { color: "muted", width: 1 } })).not.toHaveProperty("rules");
  });
  it("reads figures and totals", () => {
    for (const f of ["1,284", "+9.6%", "−0.1%p", "₩12억", "+5.1억 원", "87", "4.6x"]) expect(isFigure(f), f).toBe(true);
    for (const f of ["매출", "Q4 target", "구매팀", ""]) expect(isFigure(f), f).toBe(false);
    expect(cleanTable({ cells: rows.slice(0, 3).map((r) => r.map((t) => ({ paragraphs: text(t) }))), rows: [1, 1, 1] }).total).toBeUndefined();
  });
  it("draws rules by role, outer columns without side padding, and fills in the row's type where runs set none", () => {
    const t = added({ cells, columns: [400, 200, 200], rows: [48, 56, 56, 56] });
    expect([0, 1, 2, 3, 4].map((k) => hRule(t, k)?.width ?? 0)).toEqual([0, 2, 1, 1, 1]);
    expect([0, 1, 2, 3].map((k) => vRule(t, k))).toEqual([null, null, null, null]);
    expect(cellStyle(t, 1, 0).pad).toEqual({ t: 8, b: 8, l: 0, r: 12 });
    expect(cellStyle(t, 1, 2).pad).toEqual({ t: 8, b: 8, l: 12, r: 0 });
    expect(cellParagraphs(t, 0, 1)).toEqual([{ align: "right", runs: [{ text: "3분기 실적", size: 18, weight: 600, color: "muted" }] }]);
    expect(cellParagraphs(t, 3, 0)).toEqual([{ runs: [{ text: "합계", size: 22, bold: true }] }]);
    // a run's own weight, bold, colour and the theme heading font win
    const own = { ...t, cells: t.cells.map((r, i) => (i ? r : r.map(() => ({ paragraphs: [{ runs: [{ text: "x", bold: true, color: "text" }, { text: "y", font: "heading" }] }] })))) };
    expect(cellParagraphs(own, 0, 0)[0].runs).toEqual([{ text: "x", bold: true, color: "text", size: 18 }, { text: "y", font: "heading", size: 18, color: "muted" }]);
  });
  it("leaves a plain grid table exactly as it was", () => {
    const t = newTable(2, 2, 200, 100);
    expect(styledTable(t)).toBe(false);
    expect(cellParagraphs(t, 0, 0)).toBe(t.cells[0][0].paragraphs);
    expect(cellStyle(t, 0, 0).pad).toEqual({ t: 8, b: 8, l: 8, r: 8 });
    expect(hRule(t, 1)).toEqual({ color: "muted", width: 1 });
    expect(keepGrid(t).stroke).toEqual({ color: "muted", width: 1 });
    expect(keepGrid({ ...t, rules: {} })).not.toHaveProperty("stroke");
  });
  it("keeps column alignment in step with inserted and deleted columns", () => {
    const t = { ...newTable(1, 3, 300, 40), columnAlign: ["left", "right", "center"] as ("left" | "right" | "center")[] };
    expect(insertCol(t, 1).columnAlign).toEqual(["left", "right", "right", "center"]);
    expect(deleteCol(t, 0).columnAlign).toEqual(["right", "center"]);
    expect(TableElSchema.safeParse({ ...t, columnAlign: ["left"] }).error?.issues[0].message).toBe("columnAlign has 1 entries for 3 columns");
  });
  it("inserts and deletes a column through an update, alignment and the framed column moving with it", () => {
    const deck = newDeck();
    deck.slides[0].elements.push({ ...newTable(1, 3, 300, 40), id: "t", columnAlign: ["left", "right", "right"], emphasisColumn: { index: 2 } });
    const edit = (f: (t: TableEl) => TableEl) => {
      const t = deck.slides[0].elements[0] as TableEl, r = applyOps(deck, [{ op: "update", target: "t", props: tableProps(f(t)) }]);
      if (!r.ok) throw new Error(r.message);
      return r.deck.slides[0].elements[0] as TableEl;
    };
    expect(edit((t) => insertCol(t, 1))).toMatchObject({ columns: [100, 100, 100, 100], columnAlign: ["left", "right", "right", "right"], emphasisColumn: { index: 3 } });
    expect(edit((t) => deleteCol(t, 0))).toMatchObject({ columns: [100, 100], columnAlign: ["right", "right"], emphasisColumn: { index: 1 } });
    expect(edit((t) => deleteCol(t, 2))).not.toHaveProperty("emphasisColumn");
  });
});

describe("tables filled from tab-separated text", () => {
  it("takes the rows and columns given, the first column wider, figures right and a total row", () => {
    const r = applyOps(newDeck(), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { table: "구분\t실적\t목표\t달성률\n매출\t1,284\t1,235\t104%\n영업이익\t87\t85\t102%\n합계\t1,371\t1,320\t104%\n", source: "출처: 재무팀" } }]);
    if (!r.ok) throw new Error(r.message);
    const t = (r.deck.slides[0].elements[0] as import("./model").GroupEl).children[0] as import("./model").TableEl;
    // Three rows open up so the table reaches y 504 (lint vertical-balance): from y 244, (504 − 244 − 48) / 3 = 70.67,
    // rounded up to 71 (70 would stop at 502).
    expect(t.rows).toEqual([48, 71, 71, 71]);
    expect(t.y + t.h).toBe(505);
    // Columns by their text (r1 B20): widest cells in em (Hangul 1, else 0.55) are 4 ("영업이익"), 2.75 ("1,284"), 2.75,
    // 3 ("달성률"): 1120 × 4/12.5 = 358.4, 246.4, 246.4, 268.8, rounded and the last made up to 1120.
    expect(t.columns).toEqual([358, 246, 246, 270]);
    expect(t.cells.map((row) => row.map((c) => c.paragraphs[0].runs[0].text))).toEqual([["구분", "실적", "목표", "달성률"], ["매출", "1,284", "1,235", "104%"], ["영업이익", "87", "85", "102%"], ["합계", "1,371", "1,320", "104%"]]);
    expect(t).toMatchObject({ total: true, header: true, columnAlign: ["left", "right", "right", "right"] });
    // many rows shorten to stay above the foot band; two columns by their text ("행 11" 2.65 em, "11" under the 2 em
    // floor: 1120 × 2.65/4.65 = 638); no total row
    const long = fillTable(t, Array.from({ length: 12 }, (_, i) => `행 ${i}\t${i}`).join("\n"), 624 - 244);
    expect(long.rows[1]).toBe(36);
    expect(long.columns).toEqual([638, 482]);
    expect(long.total).toBeUndefined();
    // opening up stops at 88px a row; without a fill height rows keep the template's height
    expect(fillTable(t, "a\tb\nc\td", 380, 260).rows).toEqual([48, 88]);
    expect(fillTable(t, "a\tb\nc\td", 380).rows).toEqual([48, 71]); // the template's body row (71, above)
  });
  it("set in a report page's body (its table slot): the table's 2px header rule is the page's one rule", () => {
    const tsv = "구분\t실적\t목표\n매출\t1,284\t1,235\n합계\t1,371\t1,320";
    const r = applyOps(newDeck(), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "손익 요약", headline: "목표 달성", table: tsv } }]);
    if (!r.ok) throw new Error(r.message);
    const g = r.deck.slides[0].elements[0] as import("./model").GroupEl, names = g.children.map((c) => c.name);
    expect(names).toContain("table");
    expect(names).not.toContain("rule");
    expect(names).not.toContain("body");
    const t = g.children.find((c) => c.name === "table") as import("./model").TableEl;
    expect(t).toMatchObject({ x: 80, y: 244, w: 1120, header: true, total: true, rules: { header: { color: "text", width: 2 } } });
    expect(t.rules?.top).toBeUndefined();
    // without a table, the page keeps its rule and body; the slot is listed for the agent
    const plain = applyOps(newDeck(), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "요약", body: "첫째" } }]);
    expect(plain.ok && (plain.deck.slides[0].elements[0] as import("./model").GroupEl).children.map((c) => c.name)).toEqual(expect.arrayContaining(["rule", "body"]));
    expect(listComponents()).toMatch(/built-in report-page "Report page"[^\n]*text slots: [^\n]*\btable\b/);
  });
});
