import type { TableEl, Theme } from "../../core/model";
import { anchorAt, cellFill, cellParagraphs, cellStyle, drawnColumns, hRule, styledTable, tableOutset, vRule } from "../../core/table";
import { CELL_PAD, CELL_RUN_SIZE } from "../../core/textLayout";
import { ANCHOR, txBody } from "./text";
import { color, el, emu, lnW, rot, solidFill } from "./xml";

/** Native DrawingML table; every grid slot is emitted, including horizontal/vertical merge continuations. */
export function tableXml(t: TableEl, id: number, name: string, theme: Theme, opacity: number): string {
  const stroke=t.stroke??{color:"muted",width:1}, styled=styledTable(t), out=tableOutset(t), columns=drawnColumns(t,out);
  const rows=t.cells.map((row,r)=>el("a:tr",{h:emu(t.rows[r])},row.map((cell,c)=>{
    const a=anchorAt(t,r,c)!;
    const root=a.row===r && a.col===c;
    const attrs=root ? {gridSpan:(cell.colSpan??1)>1?cell.colSpan:undefined,rowSpan:(cell.rowSpan??1)>1?cell.rowSpan:undefined} : {
      ...(c>a.col && {hMerge:1}),...(r>a.row && {vMerge:1}),
      ...(c===a.col && (a.cell.colSpan??1)>1 && {gridSpan:a.cell.colSpan}),
      ...(r===a.row && (a.cell.rowSpan??1)>1 && {rowSpan:a.cell.rowSpan}),
    };
    // Unsized runs and empty paragraphs take the cell's 18px, as SlideView sizes them.
    const anchor=ANCHOR[cell.verticalAlign??"top"];
    const own=cellFill(t,a.cell,a.col), fill=own?solidFill(color(theme,own,opacity)):el("a:noFill");
    if(styled){
      // A ruled table: each grid slot's lines by role (none inside a merged region); the cell's type and alignment
      // written into its runs; margins as the app pads (CT_TableCellProperties: lnL, lnR, lnT, lnB, fill).
      const s=cellStyle(t,a.row,a.col);
      const span={rs:a.cell.rowSpan??1,cs:a.cell.colSpan??1};
      const side=(st:{color:string;width:number}|null)=>st?[solidFill(color(theme,st.color,opacity))]:[el("a:noFill")];
      const lines:[string,{color:string;width:number}|null][]=[["a:lnL",c===a.col?vRule(t,c):null],["a:lnR",c===a.col+span.cs-1?vRule(t,c+1):null],["a:lnT",r===a.row?hRule(t,r,c):null],["a:lnB",r===a.row+span.rs-1?hRule(t,r+1,c):null]];
      const body=txBody(root?cellParagraphs(t,r,c):cell.paragraphs,theme,opacity,anchor,"left","a:txBody",s.size);
      return el("a:tc",attrs,[body,el("a:tcPr",{marL:emu(s.pad.l+(a.col===0?out.l:0)),marR:emu(s.pad.r+(a.col+span.cs===t.columns.length?out.r:0)),marT:emu(s.pad.t),marB:emu(s.pad.b),anchor},[...lines.map(([tag,st])=>el(tag,{w:lnW(st?.width??0)},side(st))),fill])]);
    }
    const body=txBody(cell.paragraphs,theme,opacity,anchor,"left","a:txBody",CELL_RUN_SIZE);
    const border=["a:lnL","a:lnR","a:lnT","a:lnB"].map((tag)=>el(tag,{w:lnW(stroke.width)},[stroke.width?solidFill(color(theme,stroke.color,opacity)):el("a:noFill")]));
    return el("a:tc",attrs,[body,el("a:tcPr",{marL:emu(CELL_PAD),marR:emu(CELL_PAD),marT:emu(CELL_PAD),marB:emu(CELL_PAD),anchor},[...border,fill])]);
  })));
  return el("p:graphicFrame",{},[
    el("p:nvGraphicFramePr",{},[el("p:cNvPr",{id,name}),el("p:cNvGraphicFramePr"),el("p:nvPr")]),
    el("p:xfrm",{rot:t.rotation?rot(t.rotation):undefined},[el("a:off",{x:emu(t.x-out.l),y:emu(t.y)}),el("a:ext",{cx:emu(t.w+out.l+out.r),cy:emu(t.h)})]),
    el("a:graphic",{},[el("a:graphicData",{uri:"http://schemas.openxmlformats.org/drawingml/2006/table"},[
      el("a:tbl",{},[el("a:tblPr",{firstRow:0,bandRow:0}),el("a:tblGrid",{},columns.map((w)=>el("a:gridCol",{w:emu(w)}))),...rows]),
    ])]),
  ]);
}
