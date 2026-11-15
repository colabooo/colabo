import { useState } from "react";
import type { Cell, Element, TableEl, Theme } from "../../core/model";
import { anchors, anchorAt, deleteCol, deleteRow, insertCol, insertRow, merge, tableProps, unmerge } from "../../core/table";
import { ColorField } from "../ColorField";
import { Num, updateEach } from "../Scrub";
import { getState, useStore } from "../store";

export function currentCell(t: TableEl): Cell | undefined {
  const c=getState().tableCell;
  return c?.id===t.id ? anchorAt(t,c.row,c.col)?.cell : undefined;
}
export function mapCell(t:TableEl,f:(cell:Cell)=>Cell) {
  const c=getState().tableCell, a=c?.id===t.id && anchorAt(t,c.row,c.col);
  if(!a) return null;
  const cells=structuredClone(t.cells);cells[a.row][a.col]=f(cells[a.row][a.col]);
  return {cells};
}
export function Table({els,theme}:{els:Element[];theme:Theme}) {
  const selected=useStore((s)=>s.tableCell);
  const [error,setError]=useState("");
  if(els.length!==1 || els[0].type!=="table") return null;
  const t=els[0],c=selected?.id===t.id?selected:null;
  const start=c&&anchorAt(t,c.row,c.col),end=c&&anchorAt(t,c.endRow,c.endCol);
  const r0=start&&end?Math.min(start.row,end.row):0,c0=start&&end?Math.min(start.col,end.col):0;
  const r1=start&&end?Math.max(start.row+(start.cell.rowSpan??1),end.row+(end.cell.rowSpan??1))-1:0;
  const c1=start&&end?Math.max(start.col+(start.cell.colSpan??1),end.col+(end.cell.colSpan??1))-1:0;
  const action=(f:(t:TableEl)=>TableEl)=>{
    try {setError("");updateEach([t],(e)=>e.type==="table"?tableProps(f(e)):null);} catch(e) {setError(e instanceof Error?e.message:String(e));}
  };
  const picked=anchors(t).filter((a)=>a.row>=r0&&a.row<=r1&&a.col>=c0&&a.col<=c1);
  return <>
    <h3>Table</h3>
    <div className="grid2">
      <button disabled={!c} onClick={()=>action((e)=>insertRow(e,c!.row+1))}>Add row</button>
      <button disabled={!c||t.rows.length===1} onClick={()=>action((e)=>deleteRow(e,c!.row))}>Delete row</button>
      <button disabled={!c} onClick={()=>action((e)=>insertCol(e,c!.col+1))}>Add column</button>
      <button disabled={!c||t.columns.length===1} onClick={()=>action((e)=>deleteCol(e,c!.col))}>Delete column</button>
      <button disabled={!c||(r0===r1&&c0===c1)} onClick={()=>action((e)=>merge(e,r0,c0,r1,c1))}>Merge cells</button>
      <button disabled={!start||((start.cell.rowSpan??1)===1&&(start.cell.colSpan??1)===1)} onClick={()=>action((e)=>unmerge(e,c!.row,c!.col))}>Unmerge cells</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {c&&<ColorField name="Cell fill" theme={theme} values={picked.map((a)=>a.cell.fill)} apply={(fill)=>updateEach([t],(e)=>{
      if(e.type!=="table") return null;
      const cells=structuredClone(e.cells);
      for(const {row,col} of anchors(e).filter((a)=>a.row>=r0&&a.row<=r1&&a.col>=c0&&a.col<=c1)) {
        if(fill) cells[row][col].fill=fill; else delete cells[row][col].fill;
      }
      return {cells};
    })}/>}
    <ColorField name="Table stroke" theme={theme} values={[t.stroke?.color??"muted"]} apply={(color)=>updateEach([t],(e)=>e.type==="table"?{stroke:{color:color||"muted",width:color?(e.stroke?.width||1):0}}:null)}/>
    <Num label="W" name="Table stroke width" els={[t]} get={(e)=>e.type==="table"?e.stroke?.width??1:1} set={(e,f)=>e.type==="table"?{stroke:{color:e.stroke?.color??"muted",width:Math.max(0,Math.round(f(e.stroke?.width??1)*10)/10)}}:{}}/>
  </>;
}
