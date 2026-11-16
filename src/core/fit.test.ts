import { expect, it } from "vitest";
import { newDeck, type Paragraph } from "./model";
import { applyOps } from "./ops";
import { merge, newTable } from "./table";
import { fitOps, fitRows } from "./fit";

const text = (s: string) => [{ runs: [{ text: s }] }];
// One 20px line per 10 characters (an empty paragraph is one line), wrapping at the given width.
const lines = (ps: Paragraph[], w: number) => ps.reduce((n, p) => n + Math.max(1, Math.ceil(p.runs.map((r) => r.text).join("").length * 10 / w)), 0) * 20;

it("grows a row to its tallest cell plus 8px padding and never shrinks it", () => {
  const t = newTable(2, 2, 216, 200); // 108px columns: 92px text width, 100px rows
  t.cells[0][1].paragraphs = text("x".repeat(46)); // 5 lines = 100 + 16
  t.cells[1][0].paragraphs = text("short");
  expect(fitRows(t, lines)).toEqual([116, 100]);
  t.rows = [116, 100];
  expect(fitRows(t, lines)).toBeNull();
});
it("measures an empty cell as one empty line and rounds the need up", () => {
  const t = newTable(1, 2, 200, 20);
  expect(fitRows(t, () => 21.6)).toEqual([38]);
  const seen: Paragraph[][] = [];
  fitRows(t, (ps) => (seen.push(ps), 0));
  expect(seen[0]).toEqual([{ runs: [] }]);
});
it("measures a spanned cell across its columns and gives its extra need to the last spanned row", () => {
  const m = merge(newTable(3, 2, 200, 90), 0, 0, 1, 1); // rows 30 each
  const widths: number[] = [];
  m.cells[0][0].paragraphs = text("tall");
  m.cells[2][0].paragraphs = text("x");
  const r = fitRows(m, (ps, w) => (widths.push(w), ps === m.cells[0][0].paragraphs ? 100 : 40));
  expect(widths).toContain(184);
  expect(r).toEqual([30, 86, 56]);
});
it("counts rows grown by single-row cells before distributing a span", () => {
  const t = newTable(2, 2, 200, 60);
  t.cells[0][1] = { paragraphs: text("a"), rowSpan: 2 };
  t.cells[1][1] = { paragraphs: [] };
  t.cells[0][0].paragraphs = text("b");
  // b needs 60 in row 0; the span needs 70 over both rows, already met by 60 + 30.
  expect(fitRows(t, (ps) => (ps === t.cells[0][0].paragraphs ? 44 : ps === t.cells[0][1].paragraphs ? 54 : 0))).toEqual([60, 30]);
});
it("fits only tables a change touched, or every table when the theme changes", () => {
  const d = newDeck(), a = newTable(1, 1, 100, 20), b = newTable(1, 1, 100, 20);
  a.id = "a"; b.id = "b";
  d.slides[0].elements = [a, b];
  const tall = () => 40;
  const r = applyOps(d, [{ op: "updateCell", target: "a", row: 0, col: 0, props: { paragraphs: text("x") } }]);
  if (!r.ok) throw new Error(r.message);
  expect(fitOps(d, r.deck, tall)).toEqual([{ op: "update", slide: d.slides[0].id, target: "a", props: { rows: [56] } }]);
  expect(fitOps(r.deck, r.deck, tall)).toEqual([]);
  const th = applyOps(d, [{ op: "setTheme", theme: { fonts: { body: "Georgia" } } }]);
  if (!th.ok) throw new Error(th.message);
  expect(fitOps(d, th.deck, tall).map((o) => o.target)).toEqual(["a", "b"]);
});
