import type { Deck, Paragraph, Slide, TableEl, Theme } from "./model";
import { anchors, cellParagraphs, cellStyle } from "./table";
import { chainOf, walk } from "./tree";

/** Laid-out height of cell text `ps` wrapped at `width` (18px default size, the paragraphs' line heights), in px. */
export type TextHeight = (ps: Paragraph[], width: number, theme: Theme) => number;

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

/** Rows grown so every cell fits its text plus padding, as PowerPoint treats row heights as minimums; null when all fit.
 * Rows never shrink. A row-spanning cell's extra need goes to its last row, after single-row cells have grown theirs.
 * An empty cell keeps one 18px line, as PPTX export writes it. */
export function fitRows(t: TableEl, height: (ps: Paragraph[], width: number) => number): number[] | null {
  const rows = [...t.rows];
  const cells = anchors(t).sort((a, b) => (a.cell.rowSpan ?? 1) - (b.cell.rowSpan ?? 1));
  for (const { row, col, cell } of cells) {
    const last = row + (cell.rowSpan ?? 1) - 1;
    const { pad } = cellStyle(t, row, col), ps = cellParagraphs(t, row, col);
    const w = Math.max(0, sum(t.columns.slice(col, col + (cell.colSpan ?? 1))) - pad.l - pad.r);
    const extra = Math.ceil(height(ps.length ? ps : [{ runs: [] }], w) + pad.t + pad.b) - sum(rows.slice(row, last + 1));
    if (extra > 1e-6) rows[last] += extra;
  }
  return rows.some((r, i) => r !== t.rows[i]) ? rows : null;
}

/** Ops growing the rows of each table `next` added or changed since `prev` (every table when the theme changed, but for one
 * the user locked: only its own change grows it). */
export function fitOps(prev: Deck, next: Deck, height: TextHeight) {
  const theme = prev.theme === next.theme;
  const slides = new Set(theme ? prev.slides : []);
  // A touched slide is cloned whole, so tables are compared by content, not identity.
  const locked = (s: Slide, id: string) => chainOf(s, id).some((e) => e.locked);
  const old = new Map(prev.slides.flatMap((s) => walk(s.elements).flatMap((n) => n.el.type === "table" && (theme || locked(s, n.el.id)) ? [[n.el.id, JSON.stringify(n.el)] as const] : [])));
  return next.slides.filter((s) => !slides.has(s)).flatMap((s) => walk(s.elements).flatMap(({ el }) => {
    const rows = el.type === "table" && old.get(el.id) !== JSON.stringify(el) && fitRows(el, (ps, w) => height(ps, w, next.theme));
    return rows ? [{ op: "update" as const, slide: s.id, target: el.id, props: { rows } }] : [];
  }));
}
