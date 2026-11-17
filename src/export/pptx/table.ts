import type { TableEl, Theme } from "../../core/model";
import { anchorAt } from "../../core/table";
import { CELL_PAD, CELL_RUN_SIZE } from "../../core/textLayout";
import { ANCHOR, txBody } from "./text";
import { color, el, emu, lnW, rot, solidFill } from "./xml";

/** Native DrawingML table; every grid slot is emitted, including horizontal/vertical merge continuations. */
export function tableXml(t: TableEl, id: number, name: string, theme: Theme, opacity: number): string {
  const stroke=t.stroke??{color:"muted",width:1};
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
    const body=txBody(cell.paragraphs,theme,opacity,anchor,"left","a:txBody",CELL_RUN_SIZE);
    const border=["a:lnL","a:lnR","a:lnT","a:lnB"].map((tag)=>el(tag,{w:lnW(stroke.width)},[stroke.width?solidFill(color(theme,stroke.color,opacity)):el("a:noFill")]));
    return el("a:tc",attrs,[body,el("a:tcPr",{marL:emu(CELL_PAD),marR:emu(CELL_PAD),marT:emu(CELL_PAD),marB:emu(CELL_PAD),anchor},[...border,cell.fill?solidFill(color(theme,cell.fill,opacity)):el("a:noFill")])]);
  })));
  return el("p:graphicFrame",{},[
    el("p:nvGraphicFramePr",{},[el("p:cNvPr",{id,name}),el("p:cNvGraphicFramePr"),el("p:nvPr")]),
    el("p:xfrm",{rot:t.rotation?rot(t.rotation):undefined},[el("a:off",{x:emu(t.x),y:emu(t.y)}),el("a:ext",{cx:emu(t.w),cy:emu(t.h)})]),
    el("a:graphic",{},[el("a:graphicData",{uri:"http://schemas.openxmlformats.org/drawingml/2006/table"},[
      el("a:tbl",{},[el("a:tblPr",{firstRow:0,bandRow:0}),el("a:tblGrid",{},t.columns.map((w)=>el("a:gridCol",{w:emu(w)}))),...rows]),
    ])]),
  ]);
}
