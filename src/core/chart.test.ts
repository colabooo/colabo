import { describe, expect, it } from "vitest";
import { ChartElSchema, newDeck, resolveColor, type ChartEl } from "./model";
import { contrastRatio } from "./color";
import { familyAdvances } from "../fonts/registry";
import { labelBox, labelClear, labelPlace, lineLabels, addCategory, addSeries, cartesianLayout, CHART_PAD, chartPaint, endLabelW, recededSteps, renameCategory, renameSeries, chartColors, fmtValue, legendShown, newChart, niceScale, pieSlices, receded, removeCategory, removeSeries, scaleTicks, setValue, valueScale, withKind } from "./chart";
import { THEMES, presetTheme } from "./themes";
import { applyOps } from "./ops";
import { outline } from "./outline";

const chart = (over: Partial<ChartEl> = {}): ChartEl => ({ id: "c", name: "c", x: 0, y: 0, ...newChart(), ...over } as ChartEl);
const issue = (c: unknown) => { const r = ChartElSchema.safeParse(c); return r.success ? "" : r.error.issues[0].message; };

describe("chart model", () => {
  it("accepts the default chart", () => expect(issue(chart())).toBe(""));
  it("rejects series whose length differs from the categories", () =>
    expect(issue(chart({ series: [{ name: "Sales", values: [1, 2] }] }))).toBe("series 'Sales' has 2 values but there are 3 categories"));
  it("takes exactly one non-negative pie series", () => {
    expect(issue(chart({ kind: "pie", series: [{ name: "a", values: [1, 2, 3] }, { name: "b", values: [1, 2, 3] }] }))).toBe("a pie chart takes exactly one series (got 2)");
    expect(issue(chart({ kind: "pie", series: [{ name: "a", values: [1, -2, 3] }] }))).toBe("pie values must be ≥ 0 and add up to more than 0");
    expect(issue(chart({ kind: "pie", series: [{ name: "a", values: [0, 0, 0] }] }))).toBe("pie values must be ≥ 0 and add up to more than 0");
  });
  it("rejects values outside ±1e15 so sums and scales stay finite", () => {
    expect(issue(chart({ series: [{ name: "Sales", values: [1, -2e15, 3e15] }] }))).toBe("series 'Sales' value -2000000000000000 is outside ±1e15");
    expect(issue(chart({ series: [{ name: "Sales", values: [1e15, -1e15, 0] }] }))).toBe("");
  });
  it("keeps horizontal to bars and donut to pies", () => {
    expect(issue(chart({ kind: "line", horizontal: true }))).toBe("horizontal applies only to bar charts");
    expect(issue(chart({ donut: true }))).toBe("donut applies only to pie charts");
  });
  it("adds through apply with defaults and checks series colours against the theme", () => {
    const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "chart" } }]);
    expect(r.ok && r.deck.slides[0].elements[0]).toMatchObject({ type: "chart", kind: "bar", w: 640, h: 360, name: "chart-1" });
    const bad = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "chart", series: [{ name: "s", values: [1, 2, 3], color: "accent9" }] } }]);
    expect(!bad.ok && bad.message).toContain("colour 'accent9' is not a theme token");
  });
  it("outlines as kind, size and categories", () => {
    const d = newDeck();
    d.slides[0].elements = [chart()];
    expect(outline(d)).toContain('chart:bar "c" [c] (0,0 640×360) 3×1: Category 1, Category 2, Category 3');
  });
});

describe("chart highlight", () => {
  const two = [{ name: "Plan", values: [1, 2, 3] }, { name: "Actual", values: [2, 3, 5] }];
  it("names categories or series; a wrong or mixed list fails with both lists", () => {
    expect(issue(chart({ highlight: ["Category 2"] }))).toBe("");
    expect(issue(chart({ series: two, highlight: ["Actual"] }))).toBe("");
    expect(issue(chart({ series: two, highlight: ["Nope"] }))).toBe("highlight 'Nope' is not a category or a series; categories: Category 1, Category 2, Category 3; series: Plan, Actual");
    expect(issue(chart({ series: two, highlight: ["Plan", "Category 1"] }))).toBe("highlight names categories or series, not both; categories: Category 1, Category 2, Category 3; series: Plan, Actual");
  });
  it("follows a renamed or removed series", () => {
    const c = chart({ series: two, highlight: ["Actual"] });
    expect(renameSeries(c, 1, "Real")).toMatchObject({ highlight: ["Real"] });
    expect(removeSeries(c, 1)).toMatchObject({ highlight: null });
    expect(renameCategory(c, 0, "A")).not.toHaveProperty("highlight");
  });
  it("tints accent1 for several bar series under a category highlight (a theme whose accent3 is grey still reads)", () => {
    const c = chart({ series: [...two, { name: "Last", values: [1, 1, 1] }], highlight: ["Category 3"] });
    const theme = presetTheme("cobalt"), keys = chartPaint(c, theme).map((p) => p.key);
    expect(keys[0]).toBe("accent1");
    expect(new Set(keys).size).toBe(3);
    expect(keys.slice(1).every((k) => k.startsWith("#") && !recededSteps(theme, 3).includes(k))).toBe(true);
  });
  it("recedes several series in tones that stay apart, below muted and visible on every theme", () => {
    // plain recedes to its pale grey (#e6e6e6, house style, set by the theme): the computed steps are not its own.
    for (const t of THEMES.filter((x) => x.id !== "plain")) {
      const theme = presetTheme(t.id), [a, b, c] = recededSteps(theme, 3);
      expect(a, t.id).toBe(receded(theme));
      expect(new Set([a, b, c]).size).toBe(3);
      for (const x of [a, b, c]) expect(contrastRatio(x, theme.colors.bg), `${t.id} ${x}`).toBeGreaterThanOrEqual(1.8);
    }
  });
});

describe("niceScale", () => {
  it("always includes zero with a 1·2·5 step", () => {
    expect(niceScale([0, 0])).toEqual({ min: 0, max: 1, step: 0.2 });
    expect(niceScale([1, 2, 3])).toEqual({ min: 0, max: 3, step: 1 });
    expect(niceScale([12, 47, 33])).toEqual({ min: 0, max: 50, step: 10 });
    expect(niceScale([-20, 35])).toEqual({ min: -20, max: 40, step: 20 });
    expect(niceScale([0.12, 0.34])).toEqual({ min: 0, max: 0.4, step: 0.1 });
    expect(niceScale([-5, -1])).toEqual({ min: -5, max: 0, step: 1 });
  });
  it("lists ticks without float noise", () => {
    expect(scaleTicks({ min: 0, max: 0.4, step: 0.1 })).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(fmtValue(0.1 + 0.2)).toBe("0.3");
  });
});

describe("valueScale: a chart's own axis ends (r2 B7)", () => {
  const c = (values: number[], more: { min?: number; max?: number } = {}) => ({ series: [{ name: "s", values }], ...more });
  it("takes the ends given, a nice step over them, the data widening an end it passes", () => {
    expect(valueScale(c([46, 34, 15, 5]))).toEqual({ min: 0, max: 50, step: 10 }); // as niceScale
    // 0–70: 70 / 5 = 14 → step 20; ticks from the min by the step up to the max (60; 80 is past it).
    expect(valueScale(c([46, 34, 15, 5], { max: 70 }))).toEqual({ min: 0, max: 70, step: 20 });
    expect(scaleTicks(valueScale(c([46, 34, 15, 5], { max: 70 })))).toEqual([0, 20, 40, 60]);
    // A max under the data: the axis reaches the data's 46 (46 / 5 = 9.2 → step 10).
    expect(valueScale(c([46, 34], { max: 40 }))).toEqual({ min: 0, max: 46, step: 10 });
    // A min alone keeps the data's nice max (niceScale 0–150, step 50 → max 150); 100–150: 50 / 5 = 10 → step 10.
    expect(valueScale(c([120, 150], { min: 100 }))).toEqual({ min: 100, max: 150, step: 10 });
  });
  it("two charts with one max draw equal values at equal lengths and 46 shorter than 61", () => {
    const bar = (values: number[], cats: string[]) => ({ id: "c", name: "c", type: "chart" as const, kind: "bar" as const, horizontal: true, x: 0, y: 0, w: 520, h: 300, labels: true, categories: cats, series: [{ name: "s", values }], max: 70, format: { suffix: "%" } });
    const a = cartesianLayout(bar([61, 22, 11, 6], ["매장 내", "포장", "배달", "기업 케이터링"])), b = cartesianLayout(bar([46, 34, 15, 5], ["빵", "음료", "케이크·디저트", "기타"]));
    const len = (L: typeof a, v: number) => L.pos(v) - L.pos(0);
    // Each plot spans its own width (category names differ), so lengths are in proportion: v / 70 of the span.
    expect(len(a, 61) / (a.right - a.left)).toBeCloseTo(61 / 70, 9);
    expect(len(b, 46) / (b.right - b.left)).toBeCloseTo(46 / 70, 9);
    expect(len(b, 46) / (b.right - b.left)).toBeLessThan(len(a, 61) / (a.right - a.left));
  });
  it("the schema refuses min ≥ max and ends on a pie", () => {
    const base = { id: "c", name: "c", type: "chart", x: 0, y: 0, w: 100, h: 100, categories: ["a"], series: [{ name: "s", values: [1] }] };
    expect(ChartElSchema.safeParse({ ...base, kind: "bar", min: 5, max: 5 }).success).toBe(false);
    expect(ChartElSchema.safeParse({ ...base, kind: "pie", max: 5 }).success).toBe(false);
    expect(ChartElSchema.safeParse({ ...base, kind: "bar", min: 0, max: 5 }).success).toBe(true);
  });
});

describe("the receded grey by name (r2 B9)", () => {
  it("series colour \"receded\" draws the grey a highlight gives the other bars; muted stays the darker text grey", () => {
    const theme = newDeck().theme; // bg #ffffff, text #18181b, muted #71717a, no receded token
    // Light theme: halfway from bg to text: 255 + (24 − 255) / 2 = 139.5 → 8c; 255 + (27 − 255) / 2 = 141 → 8d.
    const grey = "#8c8c8d";
    const c = { id: "c", name: "c", type: "chart", kind: "bar", x: 0, y: 0, w: 400, h: 300, categories: ["a", "b"], series: [{ name: "s", values: [1, 2], color: "receded" }] } as ChartEl;
    expect(chartColors(c, theme)).toEqual([grey]);
    const lit = chartPaint({ ...c, series: [{ name: "s", values: [1, 2] }], highlight: ["b"] }, theme)[0];
    expect(lit.fill(0)).toBe(grey); // the receded bar beside the highlighted one
    expect(chartColors({ ...c, series: [{ name: "s", values: [1, 2], color: "muted" }] }, theme)).toEqual(["muted"]);
    // ledger names its own receded (the prior-period grey): the name takes it.
    expect(chartColors(c, presetTheme("ledger"))).toEqual([presetTheme("ledger").colors.receded.toLowerCase()]);
    // An op may name it on any theme; an unknown token still fails.
    expect(applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "chart", categories: ["a"], series: [{ name: "s", values: [1], color: "receded" }] } }]).ok).toBe(true);
    expect(applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "chart", categories: ["a"], series: [{ name: "s", values: [1], color: "grey9" }] } }]).ok).toBe(false);
  });
});

describe("chart helpers", () => {
  const theme = newDeck().theme; // accent1, muted only
  it("colours series from the accents, then muted; pies colour slices", () => {
    expect(chartColors(chart({ series: [{ name: "a", values: [1, 2, 3], color: "#ff0000" }, { name: "b", values: [1, 2, 3] }] }), theme)).toEqual(["#ff0000", "muted"]);
    expect(chartColors(chart({ kind: "pie" }), { ...theme, colors: { ...theme.colors, accent2: "#111111" } })).toEqual(["accent1", "accent2", "muted"]);
  });
  it("gives fallbacks distinct shades that keep 3:1 contrast on white", () => {
    const four = chart({ kind: "pie", categories: ["a", "b", "c", "d"], series: [{ name: "s", values: [1, 2, 3, 4] }] });
    const fb = chartColors(four, theme).slice(1);
    expect(fb[0]).toBe("muted");
    expect(new Set(fb).size).toBe(3);
    for (const c of fb) expect(contrastRatio(resolveColor(theme, c), "#ffffff")).toBeGreaterThanOrEqual(3);
  });
  it("shows the legend for pies and multi-series charts unless set", () => {
    expect(legendShown(chart())).toBe(false);
    expect(legendShown(chart({ kind: "pie" }))).toBe(true);
    expect(legendShown(chart({ legend: true }))).toBe(true);
  });
  it("splits a pie clockwise from 12 o'clock", () =>
    expect(pieSlices([1, 1, 2])).toEqual([{ start: 0, end: 90 }, { start: 90, end: 180 }, { start: 180, end: 360 }]));
  it("recedes the categories outside a highlight: a third of the way to the text on dark, half on light, still visible", () => {
    expect(receded(presetTheme("noir"))).toBe("#585858"); // #0a0a0b → #f4f4f1
    expect(receded(theme)).toBe("#8c8c8d"); // #ffffff → #18181b
    for (const t of THEMES.filter((x) => x.id !== "plain")) { // plain sets its receded grey by hand (#e6e6e6, house style)
      const th = presetTheme(t.id), bg = th.colors.bg, off = receded(th);
      expect(contrastRatio(off, bg), t.id).toBeGreaterThan(2.5);
      expect(contrastRatio(off, bg), t.id).toBeLessThan(contrastRatio(th.colors.muted, bg));
    }
  });
  it("edits data as update props that keep every series the category length", () => {
    const c = chart();
    expect(addCategory(c)).toEqual({ categories: [...c.categories, "Category 4"], series: [{ name: "Series 1", values: [1, 2, 3, 0] }] });
    expect(removeCategory(chart({ categories: ["a"], series: [{ name: "s", values: [1] }] }), 0)).toBeNull();
    expect(addSeries(c)!.series).toEqual([...c.series, { name: "Series 2", values: [0, 0, 0] }]);
    expect(removeSeries(c, 0)).toBeNull();
    expect(setValue(c, 0, 1, 7)).toEqual({ series: [{ name: "Series 1", values: [1, 7, 3] }] });
  });
  it("returns null when an edit would leave a pie invalid", () => {
    const pie = (values: number[]) => chart({ kind: "pie", series: [{ name: "a", values }] });
    expect(withKind(chart({ series: [{ name: "a", values: [0, 0, 0] }] }), "pie")).toBeNull();
    expect(setValue(pie([1, 2, 3]), 0, 1, -1)).toBeNull();
    expect(removeCategory(pie([0, 5, 0]), 1)).toBeNull();
  });
  it("switching to pie keeps one series, clears bar/pie-only flags", () => {
    const two = chart({ horizontal: true, series: [{ name: "a", values: [1, -2, 3] }, { name: "b", values: [4, 5, 6] }] });
    expect(withKind(two, "pie")).toEqual({ kind: "pie", horizontal: null, donut: null, series: [{ name: "a", values: [1, 0, 3] }] });
    expect(withKind(two, "line")).toEqual({ kind: "line", horizontal: null, donut: null });
  });
});

describe("several lines named at their ends", () => {
  // pitch-cobalt slide 5: the plan against the actual, the actual highlighted, value labels on.
  const c = chart({ kind: "line", w: 760, h: 440, labels: true, highlight: ["월 예약 시간"], categories: ["5월", "6월", "7월", "8월", "9월", "10월"],
    series: [{ name: "월 예약 시간", values: [820, 1240, 1910, 2630, 3480, 4150] }, { name: "사업 계획", values: [800, 1100, 1500, 2000, 2600, 3300] }] });
  it("reserve only the room their names need, past the half band after the last point", () => {
    const L = cartesianLayout(c), room = c.w - CHART_PAD - L.endX, need = Math.max(...L.ends.map((e) => endLabelW(e.text)));
    expect(room).toBeGreaterThanOrEqual(need - 1e-9);
    expect(room - need).toBeLessThan(1);
    // the plot (to the last point) takes most of the box
    expect(L.mid(5) / c.w).toBeGreaterThan(0.75);
  });
  it("estimate Korean names close to how Pretendard sets them at 16px", () => {
    expect(endLabelW("월 예약 시간 4,150")).toBeGreaterThan(118); // drawn 118 px wide
    expect(endLabelW("월 예약 시간 4,150")).toBeLessThan(136);
  });
  it("with the theme, size names by the body family's measured advances (a little over, never cut)", () => {
    const pretendard = familyAdvances("Pretendard");
    expect(endLabelW("월 예약 시간 4,150", 16, pretendard)).toBeGreaterThan(118);
    expect(endLabelW("월 예약 시간 4,150", 16, pretendard)).toBeLessThan(130);
    const theme = newDeck().theme, L = cartesianLayout(c, theme), need = Math.max(...L.ends.map((e) => endLabelW(e.text, 16, pretendard)));
    expect(c.w - CHART_PAD - L.endX - need).toBeGreaterThanOrEqual(-1e-9);
    expect(L.right).toBeGreaterThan(cartesianLayout(c).right); // tighter than the generic estimate: a wider plot
    // a body in Instrument Serif needs less room than Pretendard
    expect(cartesianLayout(c, { ...theme, fonts: { ...theme.fonts, body: "Instrument Serif" } }).right).toBeGreaterThan(L.right);
  });
  it("give a highlighted line weight over the receded ones; without a highlight all lines stay 2px", () => {
    expect(chartPaint(c, newDeck().theme).map((p) => p.width)).toEqual([4, 2]);
    expect(chartPaint({ ...c, highlight: undefined }, newDeck().theme).map((p) => p.width)).toEqual([2, 2]);
    expect(chartPaint({ ...c, highlight: ["7월"] }, newDeck().theme).map((p) => p.width)).toEqual([2, 2]);
  });
});

describe("line value labels clear of the line", () => {
  const line = (values: number[], over: Partial<ChartEl> = {}) =>
    chart({ kind: "line", w: 760, h: 440, labels: true, categories: values.map((_, i) => `C${i + 1}`), series: [{ name: "a", values }], ...over });
  const side = (c: ChartEl, j: number, i: number) => labelPlace(c, j, i).side;
  it("sit above a flat or peaking point and below a dip", () => {
    expect([0, 1, 2].map((i) => side(line([3, 3, 3]), 0, i))).toEqual(["t", "t", "t"]);
    expect(side(line([1, 9, 1]), 0, 1)).toBe("t");
    expect(side(line([9, 1, 9]), 0, 1)).toBe("b");
  });
  it("move beside a point on a steep run, into the corner the line leaves free", () => {
    const up = line([0, 50, 100]), down = line([100, 50, 0]);
    expect(labelPlace(up, 0, 1)).toMatchObject({ side: "l" }); // rising: up and to the left is free
    expect(labelPlace(up, 0, 1).dy).toBeLessThan(0);
    expect(labelPlace(down, 0, 1)).toMatchObject({ side: "r" });
    expect(labelPlace(down, 0, 1).dy).toBeLessThan(0);
    for (const c of [up, down]) expect(labelClear(c, 0, 1, labelPlace(c, 0, 1))).toBe(true);
    expect(labelClear(up, 0, 1, { side: "t", dy: 0 })).toBe(false);
  });
  it("offset a label by the stroke's half width, so the highlighted 4px line keeps the same clearance", () => {
    const c = line([2, 2, 2], { series: [{ name: "a", values: [2, 2, 2] }, { name: "b", values: [1, 1, 1] }] }), L = cartesianLayout(c);
    const y = (hl?: string[]) => labelBox({ ...c, highlight: hl }, L, 0, 1, { side: "t", dy: 0 }, false).y;
    expect(y() - y(["a"])).toBe(1);
    expect(L.pos(2) - y()).toBe(13); // half the label line and the 2px stroke's half
  });
  it("clear the other series' lines and each other, dropping what nothing clears but the highlighted last point", () => {
    const boxes = (c: ChartEl) => {
      const L = cartesianLayout(c), places = lineLabels(c, L, () => false);
      return { L, places, boxes: places.flatMap((ps, j) => ps.flatMap((p, i) => (p ? [labelBox(c, L, j, i, p, false).box] : []))) };
    };
    const crossing = chart({ kind: "line", w: 760, h: 440, labels: true, highlight: ["a"], categories: ["1", "2", "3", "4", "5", "6"],
      series: [{ name: "a", values: [10, 30, 20, 40, 35, 50] }, { name: "b", values: [31, 12, 38, 21, 36, 30] }, { name: "c", values: [20, 22, 24, 26, 28, 30] }] });
    const { L, places, boxes: bs } = boxes(crossing);
    for (const [j, i] of places.flatMap((ps, j) => ps.flatMap((p, i) => (p ? [[j, i]] : [])))) {
      const box = labelBox(crossing, L, j, i, places[j][i]!, false).box;
      for (const [k, s] of crossing.series.entries()) if (k !== j) for (let m = 0; m + 1 < s.values.length; m++)
        for (let t = 0; t <= 16; t++) {
          const x = L.mid(m) + (L.mid(m + 1) - L.mid(m)) * t / 16, y = L.pos(s.values[m]) + (L.pos(s.values[m + 1]) - L.pos(s.values[m])) * t / 16;
          expect(x < box.x0 - 2 || x > box.x1 + 2 || y < box.y0 - 2 || y > box.y1 + 2, `label ${j},${i} on series ${k}`).toBe(true);
        }
    }
    for (const [n, a] of bs.entries()) for (const b of bs.slice(n + 1)) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
    // Thirty points in 300px: neighbouring labels overlap, so some drop; the last stays.
    const crowd = line(Array.from({ length: 30 }, () => 10), { w: 300 }), r = boxes(crowd);
    expect(r.places[0].filter((p) => !p).length).toBeGreaterThan(0);
    expect(r.places[0][29]).not.toBeNull();
    expect(JSON.stringify(boxes(crowd).places)).toBe(JSON.stringify(r.places));
  });
  it("keep a lower line's labels under its points, beside them only on a steep run", () => {
    const two = chart({ kind: "line", labels: true, series: [{ name: "Plan", values: [1, 2, 3] }, { name: "Actual", values: [2, 3, 5] }] });
    expect(side(two, 0, 0)).toBe("b");
    expect(side(two, 1, 0)).toBe("t");
  });
});

describe("valueScale with negative data (r2)", () => {
  it("a max alone keeps the data's nice min: −20…35 → niceScale min −20; 0–70 … −20–70: 90 / 5 = 18 → step 20", () => {
    expect(valueScale({ series: [{ name: "s", values: [-20, 35] }], max: 70 })).toEqual({ min: -20, max: 70, step: 20 });
  });
});
