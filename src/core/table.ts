import { newId, SLIDE_W, type Cell, type Paragraph, type TableEl, type TableRules } from "./model";
import { paragraphsToText } from "./text";
import { CELL_PAD, CELL_RUN_SIZE } from "./textLayout";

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
  if(!row && next.columnAlign) next.columnAlign.splice(at,insert?0:1,...(insert?[next.columnAlign[Math.min(at,next.columnAlign.length-1)]]:[]));
  // The framed column moves with its column; deleting it drops the frame.
  const e=next.emphasisColumn;
  if(!row && e && e.index>=at) { if(insert) e.index++; else if(e.index===at) delete next.emphasisColumn; else e.index--; }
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
  // Only the box and tracks: the caller has merged the other props (a null among them is a deletion).
  const next: Record<string,unknown> = {};
  for(const [tracks,size] of [["columns","w"],["rows","h"]] as const) {
    if(Array.isArray(props[tracks])) { next[tracks]=props[tracks]; next[size]=sum(props[tracks] as number[]); }
    else if(typeof props[size] === "number") next[tracks]=t[tracks].map((v) => v*(props[size] as number)/t[size]);
  }
  return next;
}
// What insert/delete row or column changes (null removes the prop).
export const tableProps = (t:TableEl) => ({columns:t.columns,rows:t.rows,cells:t.cells,columnAlign:t.columnAlign??null,emphasisColumn:t.emphasisColumn??null});

// ---- ruled tables: lines by role, header and total rows, column alignment, padding ----
type Stroke = { color: string; width: number };
type Side = Stroke | null;
const line = (s: Stroke | undefined): Side => (s && s.width > 0 ? s : null);
/** The stroke of the emphasised column's frame. */
const frame = (t: TableEl) => line(t.emphasisColumn?.rule ?? { color: "text", width: 2 });
/** The stroke of horizontal grid line `k` (0 = top edge … rows = bottom edge) and vertical line `k` (0 = left edge).
 * `col`: the segment of the line over that column (the emphasised column closes its frame at the top and bottom edges). */
export function hRule(t: TableEl, k: number, col?: number): Side {
  const e = t.emphasisColumn;
  if (e && col === e.index && (k === 0 || k === t.rows.length)) return frame(t);
  if (!t.rules) return line(t.stroke ?? { color: "muted", width: 1 });
  const r = t.rules, n = t.rows.length;
  return line(k === 0 ? r.top : k === n ? r.bottom : t.header && k === 1 ? r.header : t.total && k === n - 1 ? r.total : r.rows);
}
export function vRule(t: TableEl, k: number): Side {
  const e = t.emphasisColumn;
  if (e && (k === e.index || k === e.index + 1)) return frame(t);
  if (!t.rules) return line(t.stroke ?? { color: "muted", width: 1 });
  return line(k === 0 || k === t.columns.length ? t.rules.sides : t.rules.columns);
}
/** A cell's fill: its own, else the emphasised column's. */
export const cellFill = (t: TableEl, cell: { fill?: string }, col: number) => cell.fill ?? (t.emphasisColumn?.index === col ? t.emphasisColumn.fill : undefined);

/** Size, weight and colour of runs that set none, by row: the header row in the label role, the total row bold. */
export function rowType(t: TableEl, row: number): { size: number; weight?: number; color?: string } {
  // A ruled table is slide type: 22px body, 18px header (a grid table keeps the 18px it always had).
  const size = t.rules ? 22 : CELL_RUN_SIZE;
  if (t.header && row === 0) return { size: t.rules ? 18 : 16, weight: 600, color: "muted" };
  if (t.total && row === t.rows.length - 1) return { size, weight: 700 };
  return { size };
}

/** How far a ruled table is drawn past its box at its left and right edges: the padding where a cell of that outer column
 * has a fill (a row set apart with updateCell, a framed first or last column with a fill), else none. The outer columns'
 * text stays on the table's edges, where the slide's title and the other text start (r6 B11, C11: a fill moved every row's
 * text 12px off that line), the fill keeps its air past it, and the table's rules end where the fill does (r5 B8, C8: a
 * fill ran 12px past them). The app's grid and the PPTX's frame are wider by it, still one plain table. One pass over the
 * anchors (a lookup per cell made every call cubic, r5 review). Never past the slide's edges (W5 review: a table at x 0 was
 * exported at a negative offset). */
export function tableOutset(t: TableEl): { l: number; r: number } {
  if (!t.rules || line(t.rules.sides)) return { l: 0, r: 0 };
  const p = t.padding ?? CELL_PAD, filled = anchors(t).filter(({ col, cell }) => !!cellFill(t, cell, col));
  const l = Math.max(0, Math.min(p, t.x)), r = Math.max(0, Math.min(p, SLIDE_W - t.x - t.w));
  return { l: filled.some(({ col }) => col === 0) ? l : 0, r: filled.some(({ col, cell }) => col + (cell.colSpan ?? 1) === t.columns.length) ? r : 0 };
}
/** The table's columns as drawn: the outer ones wider by the outset. */
export const drawnColumns = (t: TableEl, o = tableOutset(t)) => t.columns.map((w, c) => w + (c === 0 ? o.l : 0) + (c === t.columns.length - 1 ? o.r : 0));
/** How the cell anchored at (row, col) is laid out: padding (px; a ruled table's outer columns take none at the sides
 * unless it has side rules, so their text lines up with the table's edges; what is drawn past the edges, tableOutset, is
 * added to it), the default alignment, size, weight and colour of its text, and whether figures are tabular. A plain grid
 * table gets exactly what it always had. */
export function cellStyle(t: TableEl, row: number, col: number) {
  const a = anchorAt(t, row, col)!, last = a.col + (a.cell.colSpan ?? 1) - 1;
  const x = t.padding ?? CELL_PAD, inset = !t.rules || !!line(t.rules.sides);
  return {
    pad: { t: CELL_PAD, b: CELL_PAD, l: a.col === 0 && !inset ? 0 : x, r: last === t.columns.length - 1 && !inset ? 0 : x },
    align: t.columnAlign?.[a.col], ...rowType(t, a.row), tabular: !!t.rules,
  };
}
/** Whether the table draws anything beyond the plain grid (render and export then take the styled path). */
export const styledTable = (t: TableEl) => !!(t.rules || t.header || t.total || t.columnAlign || t.padding !== undefined || t.emphasisColumn);

/** The cell's paragraphs with the row's type and the column's alignment filled in where they set none (what PPTX
 * writes and lint measures; the app draws the same by inheritance). */
export function cellParagraphs(t: TableEl, row: number, col: number): Paragraph[] {
  const cell = anchorAt(t, row, col)!.cell;
  if (!styledTable(t)) return cell.paragraphs;
  const s = cellStyle(t, row, col);
  return cell.paragraphs.map((p) => ({ ...p, ...(!p.align && s.align && s.align !== "left" && { align: s.align }), runs: p.runs.map((r) => ({
    ...r, size: r.size ?? s.size,
    ...(s.color && !r.color && { color: s.color }),
    // A run's own bold or weight, or a theme heading font (which carries its weight), wins.
    ...(s.weight && r.weight === undefined && !r.bold && r.font !== "heading" && (s.weight === 700 ? { bold: true } : { weight: s.weight })),
  })) }));
}

const NUMBER = /^[-+−–]?[$₩€£¥]?\s*[\d][\d,.]*\s*(%p?|%|[a-zA-Z]{0,3}|[가-힣]{0,2}\s?[가-힣]?)?$/u;
/** Whether `s` reads as a figure ("1,284", "+9.6%", "−0.1%p", "₩12억", "3.2 x", "12억 원"). */
export const isFigure = (s: string) => NUMBER.test(s.trim());
const TOTAL = /^(합계|총계|소계|계|total|subtotal|sum)(?=[\s:(]|$)/iu;
const cellText = (c: Cell) => paragraphsToText(c.paragraphs).trim();

/** A new table's look (the default when it is added without `rules` or `stroke`): a header row over a 2px text-colour
 * rule, 1px rules between rows and at the foot, no vertical lines, 12px between columns, columns whose body
 * cells are mostly figures right aligned, and a last row that starts with "합계"/"Total" set as a total over its own rule. */
export function cleanTable(t: Pick<TableEl, "cells" | "rows">): Partial<TableEl> {
  const body = t.cells.slice(1), n = t.cells[0]?.length ?? 0;
  const total = t.rows.length > 2 && TOTAL.test(cellText(t.cells.at(-1)![0]));
  const figures = Array.from({ length: n }, (_, c) => {
    // Mostly figures is a figure column: one note among them ("신규 지역") keeps it right-aligned (more than half).
    const texts = body.map((r) => cellText(r[c])).filter(Boolean);
    return texts.length > 0 && texts.filter(isFigure).length * 2 > texts.length;
  });
  const rules: TableRules = { header: { color: "text", width: 2 }, rows: { color: "surface", width: 1 }, bottom: { color: "text", width: 1 }, ...(total && { total: { color: "text", width: 1 } }) };
  return { header: true, ...(total && { total: true }), rules, padding: 12, ...(figures.some(Boolean) && { columnAlign: figures.map((f) => (f ? "right" : "left")) }) };
}

/** `el` with a plain grid table's default stroke written out, so a copy added again keeps the grid instead of taking a
 * new table's look (add gives tables without `rules` or `stroke` the cleanTable look). */
export const keepGrid = <E extends { type: string }>(el: E): E =>
  el.type === "table" && !(el as unknown as TableEl).rules && !(el as unknown as TableEl).stroke ? { ...el, stroke: { color: "muted", width: 1 } } : el;

/** `t` filled from tab-separated text (rows on lines, cells split by tabs), the table resized to it: its width kept,
 * the first column twice as wide as the others when there are three or more, header row and body rows at `t`'s own
 * heights, body rows shortened (to 36 at least) when the table would grow past `room` px. Cells take the run style of
 * the cell in the same column of `t`'s first row (header) or second row (body); a ruled table re-reads which columns
 * hold figures and whether the last row is a total.
 * `fill`: rows of a short table open up (to 88px) so it reaches that height, as a table set for the page, not a strip. */
export function fillTable(t: TableEl, tsv: string, room = Infinity, fill = 0): TableEl {
  const lines = tsv.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
  const R = Math.max(1, lines.length), C = Math.max(1, ...lines.map((l) => l.length));
  const unit = t.w / (C >= 3 ? C + 1 : C);
  // A ruled table (a built-in's) sets its columns by their text: each as wide as its longest cell needs, in proportion
  // (Hangul a full em, the rest about half), none under 1/8 of the width (r1 B20: 640/240/240 wrapped the text column).
  const em = (s: string) => [...s.trim()].reduce((n, ch) => n + (/[가-힯]/.test(ch) ? 1 : 0.55), 0);
  const need = Array.from({ length: C }, (_, c) => Math.max(2, ...lines.map((l) => em(l[c] ?? ""))));
  const total = need.reduce((a, b) => a + b, 0), floor = t.w / 8;
  const raw = need.map((n) => Math.max(floor, (t.w * n) / total)), k = t.w / raw.reduce((a, b) => a + b, 0);
  const byText = raw.map((w) => Math.round(w * k));
  byText[C - 1] += t.w - byText.reduce((a, b) => a + b, 0);
  const columns = t.rules && C > 1 ? byText : Array.from({ length: C }, (_, c) => (C >= 3 && c === 0 ? 2 * unit : unit));
  const head = t.rows[0], fit = Math.max(36, Math.min(t.rows[1] ?? head, (room - head) / Math.max(1, R - 1)));
  // Rounded up, so the opened table reaches the height it was asked for (lint vertical-balance asks for 504, not 502).
  const bodyH = R > 1 ? Math.max(fit, Math.min(88, Math.ceil((fill - head) / (R - 1)))) : fit;
  const rows = Array.from({ length: R }, (_, r) => (r === 0 ? head : bodyH));
  const style = (r: number, c: number) => {
    const { text: _t, ...run } = t.cells[Math.min(r === 0 ? 0 : 1, t.rows.length - 1)][Math.min(c, t.columns.length - 1)].paragraphs[0]?.runs[0] ?? { text: "" };
    return run;
  };
  const template = t.cells[Math.min(1, t.rows.length - 1)][0];
  const cells = rows.map((_, r) => columns.map((_, c) => ({
    ...(template.verticalAlign && { verticalAlign: template.verticalAlign }),
    paragraphs: [{ runs: [{ ...style(r, c), text: (lines[r]?.[c] ?? "").trim() }] }],
  })));
  const { columnAlign: _a, total: _t, ...rest } = t;
  const next: TableEl = { ...rest, columns, rows, cells, w: sum(columns), h: sum(rows) };
  if (!t.rules) return next;
  const look = cleanTable(next);
  return { ...next, ...(look.total && { total: true, rules: { ...t.rules, total: t.rules.total ?? look.rules!.total } }), ...(look.columnAlign && { columnAlign: look.columnAlign }) };
}
