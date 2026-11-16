import { t } from "../i18n";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { Slide, TableEl } from "../core/model";
import { anchorAt, cellBox } from "../core/table";
import { chainOf, walk } from "../core/tree";
import { followVisible } from "./FollowFrame";
import { startScrub } from "./Scrub";
import { getState, setTableCell, useStore } from "./store";
import type { View } from "./viewport";

export function startTableResize(t:TableEl,axis:"columns"|"rows",index:number) {
  return startScrub([t],(el,f)=>{
    if(el.type!=="table") return {};
    const tracks=[...el[axis]]; tracks[index]=Math.max(1,f(tracks[index]));
    return {[axis]:tracks,[axis==="columns"?"w":"h"]:tracks.reduce((a,b)=>a+b,0)};
  });
}

/** Selection and boundary handles stay outside the content DOM, so previews never remount an active editor. */
export function TableEdit({slide,view}:{slide:Slide;view:View}) {
  const cell=useStore((s)=>s.tableCell),editing=useStore((s)=>s.editing);
  const cancelResize=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>cancelResize.current?.(),[]);
  const table=cell && walk(slide.elements).find((n)=>n.el.id===cell.id)?.el;
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      // While the follow frame shows, App's Esc stops following first; the next Esc clears the cell.
      // Only an Esc aimed at the canvas (or nothing focused) clears the cell; menus, the Inspector and its popovers
      // handle their own Esc later in bubbling, so this capture handler must not take it.
      const elsewhere=e.target instanceof Element && e.target!==document.body && !e.target.closest(".center,.canvas");
      if(e.key!=="Escape" || elsewhere || getState().editing || getState().dragging.length || !getState().tableCell || followVisible(getState().ai)) return;
      e.preventDefault();e.stopImmediatePropagation();setTableCell(null);
    };
    window.addEventListener("keydown",key,true);
    return ()=>window.removeEventListener("keydown",key,true);
  },[]);
  if(!cell || table?.type!=="table" || chainOf(slide,table.id).some((e)=>e.locked)) return null;
  const a=anchorAt(table,cell.row,cell.col),b=anchorAt(table,cell.endRow,cell.endCol);
  if(!a || !b) return null;
  const boxes=[cellBox(table,a.row,a.col),cellBox(table,b.row,b.col)];
  const left=Math.min(...boxes.map((b)=>b.x)),top=Math.min(...boxes.map((b)=>b.y));
  const width=Math.max(...boxes.map((b)=>b.x+b.w))-left,height=Math.max(...boxes.map((b)=>b.y+b.h))-top;
  const resize=(e:ReactPointerEvent,axis:"columns"|"rows",index:number)=>{
    if(e.button!==0) return;
    e.preventDefault();e.stopPropagation();
    cancelResize.current?.();
    const g=startTableResize(table,axis,index);
    const angle=(table.rotation??0)*Math.PI/180;
    let x=e.clientX,y=e.clientY;
    const move=(ev:PointerEvent)=>{
      const dx=(ev.clientX-x)/view.zoom,dy=(ev.clientY-y)/view.zoom;
      const d=axis==="columns"?dx*Math.cos(angle)+dy*Math.sin(angle):-dx*Math.sin(angle)+dy*Math.cos(angle);
      if(!g.move(d,ev.shiftKey)) return cancel();
      x=ev.clientX;y=ev.clientY;
    };
    const clean=()=>{cancelResize.current=null;window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",cancel);window.removeEventListener("keydown",key,true);};
    const up=()=>{clean();g.end();};
    const cancel=()=>{clean();g.cancel();};
    const key=(ev:KeyboardEvent)=>{if(ev.key==="Escape"){ev.preventDefault();ev.stopImmediatePropagation();cancel();}};
    cancelResize.current=cancel;
    window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);window.addEventListener("pointercancel",cancel);window.addEventListener("keydown",key,true);
  };
  return <div data-table-edit={table.id} style={{position:"absolute",left:table.x,top:table.y,width:table.w,height:table.h,transform:table.rotation?`rotate(${table.rotation}deg)`:undefined,pointerEvents:"none"}}>
    <div style={{position:"absolute",left,top,width,height,boxSizing:"border-box",outline:`${1/view.zoom}px solid var(--select)`,background:editing?undefined:"var(--select-soft)"}}/>
    {!editing && (["columns","rows"] as const).flatMap((axis)=>table[axis].map((_,i)=>{
      const pos=table[axis].slice(0,i+1).reduce((a,b)=>a+b,0),column=axis==="columns";
      return <div key={`${axis}:${i}`} role="separator" aria-label={t(column?"columnBoundary":"rowBoundary",{n:i+1})} aria-orientation={column?"vertical":"horizontal"} onPointerDown={(e)=>resize(e,axis,i)} style={{position:"absolute",left:column?pos-3/view.zoom:0,top:column?0:pos-3/view.zoom,width:column?6/view.zoom:table.w,height:column?table.h:6/view.zoom,cursor:column?"col-resize":"row-resize",pointerEvents:"auto"}}/>;
    }))}
  </div>;
}
