import { newId, type Cell, type TableEl } from "./model";

const sum = (ns: number[]) => ns.reduce((a,b) => a+b,0);
const empty = (): Cell => ({ paragraphs: [] });
export function newTable(rows: number, cols: number, w: number, h: number): TableEl {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw new Error("table needs positive dimensions and row/column counts");
  return { id: newId("e"), name: "table", type: "table", x: 0, y: 0, w, h,
    columns: Array(cols).fill(w/cols), rows: Array(rows).fill(h/rows),
    cells: Array.from({length: rows}, () => Array.from({length: cols}, empty)) };
}

/** Visible anchors in row-major order; covered slots belong to the anchor and are never rendered. */
export function anchors(t: TableEl): { row: number; col: number; cell: Cell }[] {
  const covered = new Set<string>();
  return t.cells.flatMap((row,r) => row.flatMap((cell,c) => {
    if (covered.has(`${r}:${c}`)) return [];
    for(let y=r; y<r+(cell.rowSpan??1); y++) for(let x=c; x<c+(cell.colSpan??1); x++) covered.add(`${y}:${x}`);
    return [{row:r,col:c,cell}];
  }));
}
/** A table cell's text id, `<table id>:<row>:<col>`: the renderer's `data-text-for`, the cell editor's id, lint's overflow key. */
export const cellKey = (id: string, row: number, col: number) => `${id}:${row}:${col}`;
/** The table id and cell of a `cellKey`; null for a plain element id. */
export function parseCellKey(key: string): { id: string; row: number; col: number } | null {
  const m = /^(.+):(\d+):(\d+)$/.exec(key);
  return m ? { id: m[1], row: Number(m[2]), col: Number(m[3]) } : null;
}
export function anchorAt(t: TableEl, row: number, col: number) {
  return anchors(t).find((a) => row >= a.row && row < a.row+(a.cell.rowSpan??1) && col >= a.col && col < a.col+(a.cell.colSpan??1)) ?? null;
}
export function cellBox(t: TableEl, row: number, col: number) {
  const a = anchorAt(t,row,col);
  if (!a) throw new Error("cell outside table");
  return {x:sum(t.columns.slice(0,a.col)),y:sum(t.rows.slice(0,a.row)),w:sum(t.columns.slice(a.col,a.col+(a.cell.colSpan??1))),h:sum(t.rows.slice(a.row,a.row+(a.cell.rowSpan??1)))};
}
export function cellAt(t: TableEl, x: number, y: number): {row:number;col:number} | null {
  if (x<0 || y<0 || x>=t.w || y>=t.h) return null;
  const index = (ns:number[],v:number) => ns.findIndex((_,i) => sum(ns.slice(0,i+1))>v);
  const a = anchorAt(t,index(t.rows,y),index(t.columns,x));
  return a && {row:a.row,col:a.col};
}
function spans(cell: Cell, rows: number, cols: number): Cell {
  const {rowSpan: _r, colSpan: _c, ...rest} = cell;
  return {...rest,...(rows>1 && {rowSpan:rows}),...(cols>1 && {colSpan:cols})};
}
function axis(t: TableEl, at: number, row: boolean, insert: boolean): TableEl {
  const sizes = row ? t.rows : t.columns;
  if (!Number.isInteger(at) || at<0 || at>(insert?sizes.length:sizes.length-1)) throw new Error("index outside table");
  if (!insert && sizes.length === 1) throw new Error("cannot delete final row or column");
  const next = structuredClone(t), ns = row ? next.rows : next.columns;
  ns.splice(at,insert?0:1,...(insert?[sizes[Math.min(at,sizes.length-1)]]:[]));
  next.w=sum(next.columns); next.h=sum(next.rows);
  next.cells=next.rows.map(() => next.columns.map(empty));
  for (const a of anchors(t)) {
    let start=row?a.row:a.col, count=row?(a.cell.rowSpan??1):(a.cell.colSpan??1);
    if(insert) { if(start>=at) start++; else if(start+count>at) count++; }
    else { if(start>at) start--; else if(start+count>at) count--; }
    if(!count) continue;
    const r=row?start:a.row, c=row?a.col:start;
    next.cells[r][c]=spans(structuredClone(a.cell),row?count:(a.cell.rowSpan??1),row?(a.cell.colSpan??1):count);
  }
  return next;
}
export const insertRow = (t:TableEl,at:number) => axis(t,at,true,true);
export const deleteRow = (t:TableEl,at:number) => axis(t,at,true,false);
export const insertCol = (t:TableEl,at:number) => axis(t,at,false,true);
export const deleteCol = (t:TableEl,at:number) => axis(t,at,false,false);

export function merge(t: TableEl, r0:number,c0:number,r1:number,c1:number): TableEl {
  if (![r0,c0,r1,c1].every(Number.isInteger) || r0<0 || c0<0 || r1<r0 || c1<c0 || r1>=t.rows.length || c1>=t.columns.length) throw new Error("invalid merge range");
  const inside = anchors(t).filter((a) => a.row<=r1 && a.col<=c1 && a.row+(a.cell.rowSpan??1)>r0 && a.col+(a.cell.colSpan??1)>c0);
  if(inside.some((a) => a.row<r0 || a.col<c0 || a.row+(a.cell.rowSpan??1)>r1+1 || a.col+(a.cell.colSpan??1)>c1+1)) throw new Error("merge range cuts an existing merged cell");
  const next=structuredClone(t);
  const paragraphs=inside.flatMap((a) => a.cell.paragraphs.filter((p) => p.runs.some((r) => r.text.length))).map((p) => structuredClone(p));
  for(let r=r0;r<=r1;r++) for(let c=c0;c<=c1;c++) next.cells[r][c]=spans({...next.cells[r][c],paragraphs:[]},1,1);
  next.cells[r0][c0]=spans({...next.cells[r0][c0],paragraphs},r1-r0+1,c1-c0+1);
  return next;
}
export function unmerge(t:TableEl,row:number,col:number): TableEl {
  const a=anchorAt(t,row,col); if(!a) throw new Error("cell outside table");
  const next=structuredClone(t); next.cells[a.row][a.col]=spans(next.cells[a.row][a.col],1,1); return next;
}
/** Dimensions explicitly given as tracks win; changing only the box scales the existing tracks. */
export function tableSize(t: TableEl, props: Record<string,unknown>): Record<string,unknown> {
  const next: Record<string,unknown> = {...props};
  for(const [tracks,size] of [["columns","w"],["rows","h"]] as const) {
    if(Array.isArray(props[tracks])) next[size]=sum(props[tracks] as number[]);
    else if(typeof props[size] === "number") next[tracks]=t[tracks].map((v) => v*(props[size] as number)/t[size]);
  }
  return next;
}
export const tableProps = (t:TableEl) => ({columns:t.columns,rows:t.rows,cells:t.cells});
