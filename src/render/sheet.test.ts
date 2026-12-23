import { describe, expect, it } from "vitest";
import { sheetPlan } from "./sheet";

describe("sheetPlan", () => {
  it.each([
    // total, start, cols, rows, height, first, last, next
    [1, 0, 3, 1, 323, 0, 0, null],
    [12, 0, 3, 4, 1256, 0, 11, null],
    [13, 0, 4, 4, 972, 0, 12, null],
    [24, 0, 4, 6, 1452, 0, 23, null],
    [30, 0, 4, 6, 1452, 0, 23, 24],
    [30, 24, 3, 2, 634, 24, 29, null],
  ])("%i slides from %i: %i columns, %i rows, %i px tall", (total, start, cols, rows, height, first, last, next) => {
    const p = sheetPlan(total, start);
    expect({ cols: p.cols, rows: p.rows, height: p.height, width: p.width, next: p.next }).toEqual({ cols, rows, height, width: 1536, next });
    expect([p.cells[0].index, p.cells.at(-1)!.index]).toEqual([first, last]);
    expect(p.cells).toHaveLength(last - first + 1);
  });

  it("lays cells 16:9 with 12 px gaps and margins and a 20 px number strip above each", () => {
    const three = sheetPlan(12, 0), four = sheetPlan(13, 0);
    expect([three.cellW, three.cellH, four.cellW, four.cellH]).toEqual([496, 279, 369, 208]);
    expect(three.cells.slice(0, 4).map(({ x, y }) => [x, y])).toEqual([[12, 32], [520, 32], [1028, 32], [12, 343]]);
    const last = three.cells.at(-1)!;
    expect([last.x + three.cellW + 12, last.y + three.cellH + 12]).toEqual([1536, three.height]);
  });
});
