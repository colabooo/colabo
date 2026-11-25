// How a layout's table is set: row heights and type size, the lit row, the options given at insert.
import { parsed, type TableEl, type Theme } from "../model";
import { CELL_PAD, LINE_HEIGHT, linePx } from "../textLayout";
import { flatLine, paragraphsToText } from "../text";
import { LADDER, face, roleLadder, type ScaleId } from "../../kb";
import { roleStyle, faceOf, textLines, hangulIn } from "./type";
import type { Fill } from "./layouts";

const sizedRow = (row: TableEl["cells"][number], size: number) => row.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => ({ ...x, size })) })) }));
/** A ruled table whose rows are lower than one line of their type with its padding (the app grows those on commit: round r7
 * B6, a table 2px over its share of a page, its words one line each, was told to shorten them): its header row gives up its
 * air first, then in a read deck the body type steps down from 22 inside its body role, so the rows drawn are the rows kept. */
export function tightTable(t: TableEl, room: number, scale: ScaleId): TableEl {
  const n = t.rows.length - 1, line = (z: number) => linePx(LINE_HEIGHT, z) + 2 * CELL_PAD, total = t.rows.reduce((a, b) => a + b, 0);
  if (!t.rules || n < 1 || (total <= room && t.rows.slice(1).every((h) => h >= line(22)))) return t;
  const sizes = scale === "read" ? [22, ...LADDER.filter((z) => z < 22 && z >= face("body", "read", true).size[0])] : [22];
  const least = (z: number) => line(z < 22 ? 16 : 18) + n * line(z), z = sizes.find((s) => least(s) <= room) ?? sizes.at(-1)!;
  const head = Math.max(line(z < 22 ? 16 : 18), Math.min(t.rows[0], room - n * line(z))), body = Math.max(line(z), Math.min(Math.max(...t.rows.slice(1)), Math.floor((room - head) / n)));
  const rows = [head, ...t.rows.slice(1).map(() => body)];
  return { ...t, rows, ...(z < 22 && { cells: t.cells.map((row, r) => sizedRow(row, r ? z : t.header ? 16 : z)) }), h: rows.reduce((a, b) => a + b, 0) };
}
/** A ruled table filled into a box it cannot reach with its rows at their most (fillTable: 88px, four lines of air at
 * 22px): its body type steps up the body then lead role, the rows with it (four times the size at most), while every
 * body cell keeps the lines it had (r5 C13: three rows in a 556px box stopped at y 556, the bottom fifth empty). */
export function growTable(t: TableEl, room: number, scale: ScaleId, theme?: Theme): TableEl {
  const head = t.rows[0], R = t.rows.length, want = R > 1 ? Math.floor((room - head) / (R - 1)) : 0, base = 22;
  if (!t.rules || R < 2 || t.rows.slice(1).some((h) => h < 88) || want <= 88) return t;
  const texts = t.cells.slice(1).flatMap((row) => row.map((c, k) => ({ t: paragraphsToText(c.paragraphs), w: t.columns[k] - 2 * (t.padding ?? 12) })));
  const hg = hangulIn(...texts.map((x) => x.t)), st = roleStyle("body", scale, hg), fc = faceOf(theme, st);
  const keeps = (z: number) => texts.every((x) => !x.t.trim() || textLines(x.t, z, x.w, fc) <= textLines(x.t, base, x.w, fc));
  const ups = [...new Set([...roleLadder("body", scale, hg), ...roleLadder("lead", scale, hg)])].filter((z) => z > base && keeps(z)).sort((a, b) => a - b);
  const z = ups.find((x) => 4 * x >= want) ?? ups.at(-1);
  if (!z) return t;
  // The header row keeps the table's proportion to its body (18 : 22), its label type stepping up with it (r5 review:
  // a 32px body under its 18px header read as two tables), its row taller by its type's growth.
  // A header label that would take another line at that size steps back down (a narrow figure column).
  const heads = t.cells[0].map((c, k) => ({ t: paragraphsToText(c.paragraphs), w: t.columns[k] - 2 * (t.padding ?? 12) }));
  const headKeeps = (s: number) => heads.every((x) => !x.t.trim() || textLines(x.t, s, x.w, fc) <= textLines(x.t, 18, x.w, fc));
  let hz = t.header ? Math.max(18, Math.round((z * 18) / base / 2) * 2) : undefined;
  while (hz !== undefined && hz > 18 && !headKeeps(hz)) hz -= 2;
  const top = hz ? head + Math.ceil((hz - 18) * 1.25) : head;
  const rowH = Math.min(4 * z, Math.floor((room - top) / (R - 1))), rows = [top, ...t.rows.slice(1).map(() => rowH)];
  const cells = t.cells.map((row, r) => (r > 0 ? sizedRow(row, z) : hz ? sizedRow(row, hz) : row));
  return { ...t, rows, cells, h: rows.reduce((a, b) => a + b, 0) };
}
/** The row (index) a table's `focus` names: a body row's number (1 = the first under the header), or its first cell's words. */
export function litRowOf(t: TableEl, focus: string | undefined): number | undefined {
  const k = focus?.trim(), h = t.header ? 1 : 0, words = (c: TableEl["cells"][number][number]) => flatLine(c.paragraphs).trim();
  if (!k || /^(0|none)$/i.test(k)) return undefined;
  const byName = t.cells.findIndex((row, r) => r >= h && words(row[0]) === k), r = byName >= 0 ? byName : /^\d+$/.test(k) ? Number(k) - 1 + h : -1;
  return r >= h && r < t.rows.length ? r : undefined;
}
const litWeight = (k: number) => (k ? 600 : 700);
type Cell = TableEl["cells"][number][number];
/** The row a page is about set apart (round r7 B14: six report pages of tables, steps and lists with no focal colour looked
 * alike): on the surface colour, its words bold, its label in the accent; what was set on it by hand (a fill, a colour, a
 * bolder weight) stays. */
export function litTable(t: TableEl, focus: string | undefined): TableEl {
  const at = litRowOf(t, focus);
  return at === undefined ? t : { ...t, cells: t.cells.map((row, r) => (r !== at ? row : row.map((c, k): Cell => ({ ...c, fill: c.fill ?? "surface", paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => ({ ...x, weight: Math.max(litWeight(k), x.weight ?? 0), ...(!k && x.color === undefined && { color: "accent1" }) })) })) })))) };
}
/** A row's name: its first cell's words. */
export const rowWords = (row: Cell[]) => flatLine(row[0].paragraphs).trim();
/** The row lit now. The group's record (`look`) says which was lit (`row`: its place and its name): that row, wherever it has
 * moved (a row put over it by hand, W6 re-review n7), lit or set plain by hand since: a row the user made look lit is theirs
 * (W6 review 4 n2). With its name edited, the one at `focus`'s or its old place or the only one that looks lit (on a fill, or
 * with the fill taken off: n3). No record (an older build's): the row `focus` names, else the only one that looks lit. */
export function litRowNow(t: TableEl, focus: string | undefined, look: Record<string, string> = {}): number | undefined {
  if (!focus?.trim() || /^(0|none)$/i.test(focus.trim())) return undefined;
  const bold = (row: Cell[]) => row.every((c, k) => c.paragraphs.every((p) => p.runs.every((x) => (x.weight ?? 0) >= litWeight(k) && (k > 0 || x.color === "accent1")))) && rowWords(row) !== "";
  const looks = (row: Cell[]) => bold(row) && row.every((c) => c.fill !== undefined), body = t.cells.map((_, r) => r).slice(t.header ? 1 : 0);
  const only = (which: (row: Cell[]) => boolean) => { const at = body.filter((r) => which(t.cells[r])); return at.length === 1 ? at[0] : undefined; };
  const named = litRowOf(t, focus);
  let row: [number, string] | undefined;
  const v = parsed<unknown>(look.row, null);
  if (Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "string") row = [v[0], v[1]];
  if (row) {
    const same = body.filter((r) => rowWords(t.cells[r]) === row![1]);
    if (same.length) return same.includes(row[0]) ? row[0] : same[0];
    const at = body.includes(row[0]) && bold(t.cells[row[0]]) ? row[0] : undefined;
    return only(looks) ?? at ?? only(bold) ?? named;
  }
  if (named !== undefined && (!look.lit || looks(t.cells[named]))) return named;
  return only(looks) ?? named;
}
/** What a row holds by itself, for the record of the group that lights it: each cell's fill, and its runs' weights and colours. */
export const rowStyle = (row: Cell[]) => row.map((c) => [c.fill ?? null, ...c.paragraphs.flatMap((p) => p.runs.map((x) => [x.weight ?? null, x.color ?? null]))]);
/** A lit row (litTable) set as it was (`style`: rowStyle before; none: plain), but for what was changed by hand since. */
export function unlitRow(row: Cell[], style: unknown): Cell[] {
  const was = Array.isArray(style) ? style as unknown[][] : [];
  return row.map((c, k) => {
    const [fill, ...runs] = was[k] ?? [], { fill: now, ...cell } = c, keep = now !== "surface" ? now : (fill as Cell["fill"] | null | undefined) ?? undefined;
    let i = 0;
    return { ...cell, ...(keep !== undefined && { fill: keep }), paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => {
      const [w, col] = (runs[i++] ?? []) as unknown[], { weight, color, ...run } = x;
      const wt = weight === litWeight(k) ? (w as number | null | undefined) ?? undefined : weight, cl = !k && color === "accent1" ? (col as typeof color | null) ?? undefined : color;
      return { ...run, ...(wt !== undefined && { weight: wt }), ...(cl !== undefined && { color: cl }) };
    }) })) } as Cell;
  });
}
/** A table slot's options given at insert (r2 B15): `table-emphasis` frames a column (1 = first), `table-columns`
 * sets relative column widths ("2,3,3,4", scaled to the table's width), `table-align` each column's alignment
 * ("left,right,right" or "l,r,r"). A list that does not match the table's columns is left out. */
export function tableOptions(t: TableEl, given: Fill): TableEl {
  const list = (slot: string) => (given[slot] ?? "").split(/[,\s]+/).filter(Boolean);
  const n = t.columns.length, out: TableEl = { ...t };
  const em = Number(given["table-emphasis"]?.trim());
  if (Number.isInteger(em) && em >= 1 && em <= n) out.emphasisColumn = { index: em - 1 };
  const ws = list("table-columns").map(Number);
  if (ws.length === n && ws.every((w) => w > 0)) {
    const total = ws.reduce((a, b) => a + b, 0), cols = ws.map((w) => Math.round((t.w * w) / total));
    cols[n - 1] += t.w - cols.reduce((a, b) => a + b, 0);
    out.columns = cols;
  }
  const AL = { l: "left", c: "center", r: "right" } as const, al = list("table-align").map((a) => AL[a[0]?.toLowerCase() as keyof typeof AL]);
  if (al.length === n && al.every(Boolean)) out.columnAlign = al;
  return out;
}
