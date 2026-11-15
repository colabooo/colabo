import { describe, expect, it } from "vitest";
import { TableElSchema, newDeck } from "./model";
import { applyOps } from "./ops";
import { cellAt, deleteCol, deleteRow, insertCol, insertRow, merge, newTable, unmerge } from "./table";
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
    expect(cellAt(m,150,80)).toEqual({row:0,col:0});
    expect(cellAt(m,-1,0)).toBe(null);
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
