import { t } from "../../i18n";
import { SectionHead } from "../SectionHead";
import { useState } from "react";
import type { Cell, Element, TableEl, Theme } from "../../core/model";
import { anchors, anchorAt, deleteCol, deleteRow, insertCol, insertRow, merge, tableProps, unmerge } from "../../core/table";
import { ColorField } from "../ColorField";
import { Num } from "../Scrub";
import { updateEach } from "../policy";
import { useStore, type TableCell } from "../store";

/** The cell of `t` at the selected table cell `c` (none when `c` is in another table). */
export function currentCell(t: TableEl, c: TableCell | null): Cell | undefined {
  return c?.id===t.id ? anchorAt(t,c.row,c.col)?.cell : undefined;
}
export function mapCell(t:TableEl,c:TableCell|null,f:(cell:Cell)=>Cell) {
  const a=c?.id===t.id && anchorAt(t,c.row,c.col);
  if(!a) return null;
  const cells=structuredClone(t.cells);cells[a.row][a.col]=f(cells[a.row][a.col]);
  return {cells};
}
export function Table({els,theme}:{els:Element[];theme:Theme}) {
  const selected=useStore((s)=>s.tableCell);
  const [error,setError]=useState("");
  if(els.length!==1 || els[0].type!=="table") return null;
  const table=els[0],c=selected?.id===table.id?selected:null;
  const start=c&&anchorAt(table,c.row,c.col),end=c&&anchorAt(table,c.endRow,c.endCol);
  const r0=start&&end?Math.min(start.row,end.row):0,c0=start&&end?Math.min(start.col,end.col):0;
  const r1=start&&end?Math.max(start.row+(start.cell.rowSpan??1),end.row+(end.cell.rowSpan??1))-1:0;
  const c1=start&&end?Math.max(start.col+(start.cell.colSpan??1),end.col+(end.cell.colSpan??1))-1:0;
  const action=(f:(table:TableEl)=>TableEl)=>{
    try {setError("");updateEach([table],(e)=>e.type==="table"?tableProps(f(e)):null);} catch(e) {setError(e instanceof Error?e.message:String(e));}
  };
  const picked=anchors(table).filter((a)=>a.row>=r0&&a.row<=r1&&a.col>=c0&&a.col<=c1);
  return <>
    <SectionHead title={t("table")} />
    <div className="grid2">
      <button disabled={!c} onClick={()=>action((e)=>insertRow(e,c!.row+1))}>{t("addRow")}</button>
      <button disabled={!c||table.rows.length===1} onClick={()=>action((e)=>deleteRow(e,c!.row))}>{t("deleteRow")}</button>
      <button disabled={!c} onClick={()=>action((e)=>insertCol(e,c!.col+1))}>{t("addColumn")}</button>
      <button disabled={!c||table.columns.length===1} onClick={()=>action((e)=>deleteCol(e,c!.col))}>{t("deleteColumn")}</button>
      <button disabled={!c||(r0===r1&&c0===c1)} onClick={()=>action((e)=>merge(e,r0,c0,r1,c1))}>{t("mergeCells")}</button>
      <button disabled={!start||((start.cell.rowSpan??1)===1&&(start.cell.colSpan??1)===1)} onClick={()=>action((e)=>unmerge(e,c!.row,c!.col))}>{t("unmergeCells")}</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {c&&<ColorField name={t("cellFill")} theme={theme} values={picked.map((a)=>a.cell.fill)} apply={(fill)=>updateEach([table],(e)=>{
      if(e.type!=="table") return null;
      const cells=structuredClone(e.cells);
      for(const {row,col} of anchors(e).filter((a)=>a.row>=r0&&a.row<=r1&&a.col>=c0&&a.col<=c1)) {
        if(fill) cells[row][col].fill=fill; else delete cells[row][col].fill;
      }
      return {cells};
    })}/>}
    <ColorField name={t("tableStroke")} theme={theme} values={[table.stroke?.color??"muted"]} apply={(color)=>updateEach([table],(e)=>e.type==="table"?{stroke:{color:color||"muted",width:color?(e.stroke?.width||1):0}}:null)}/>
    <Num label="W" name={t("tableStrokeWidth")} els={[table]} get={(e)=>e.type==="table"?e.stroke?.width??1:1} set={(e,f)=>e.type==="table"?{stroke:{color:e.stroke?.color??"muted",width:Math.max(0,Math.round(f(e.stroke?.width??1)*10)/10)}}:{}}/>
  </>;
}
