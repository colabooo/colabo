import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cartesianLayout, lineLabels, newChart } from "../core/chart";
import { newDeck, newSlide, type ChartEl } from "../core/model";
import { SlideView } from "./SlideView";

const theme = newDeck().theme;
const chart = (over: Partial<ChartEl> = {}) => ({ id: "c", name: "c", x: 100, y: 100, ...newChart(), ...over }) as ChartEl;
const html = (c: ChartEl) => renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), elements: [c] }, theme }));
const heights = (h: string) => [...h.matchAll(/<rect data-bar=""[^>]*height="([\d.]+)"/g)].map((m) => Number(m[1]));

describe("chart render", () => {
  it("draws one bar per value, proportional to the value", () => {
    const hs = heights(html(chart()));
    expect(hs).toHaveLength(3);
    expect(hs[1] / hs[0]).toBeCloseTo(2, 5);
    expect(hs[2] / hs[0]).toBeCloseTo(3, 5);
  });
  it("grows bars from the axis's end nearest zero when the axis does not reach zero, inside the plot (as PowerPoint's autoZero)", () => {
    const rects = (c: ChartEl) => [...html(c).matchAll(/<rect data-bar=""[^>]*y="([\d.-]+)"[^>]*height="([\d.]+)"/g)].map((m) => ({ y: Number(m[1]), h: Number(m[2]) }));
    const up = chart({ series: [{ name: "a", values: [14, 16, 18] }], min: 10, max: 20 }), L = cartesianLayout(up, theme);
    for (const r of rects(up)) expect(r.y + r.h).toBeCloseTo(L.base, 5); // from 10 at the plot's foot, not from 0 below it
    expect(rects(up).map((r) => r.h)).toEqual([14, 16, 18].map((v) => L.base - L.pos(v)));
    const down = chart({ series: [{ name: "a", values: [-14, -16, -18] }], min: -20, max: -10 }), D = cartesianLayout(down, theme);
    for (const r of rects(down)) expect(r.y).toBeCloseTo(D.top, 5); // from −10 at the plot's top
    const ws = [...html({ ...up, horizontal: true }).matchAll(/<rect data-bar="" x="([\d.-]+)"/g)].map((m) => Number(m[1]));
    expect(ws).toEqual(Array(3).fill(cartesianLayout({ ...up, horizontal: true }, theme).left));
  });
  it("draws horizontal bars with widths along the value axis", () => {
    const ws = [...html(chart({ horizontal: true })).matchAll(/<rect data-bar=""[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(ws[2] / ws[0]).toBeCloseTo(3, 5);
  });
  it("draws the line value labels lineLabels keeps, no more", () => {
    const c = chart({ kind: "line", w: 300, labels: true, categories: Array.from({ length: 30 }, (_, i) => `${i}`), series: [{ name: "a", values: Array(30).fill(10) }] });
    const kept = lineLabels(c, cartesianLayout(c, theme), () => false)[0].filter(Boolean).length;
    expect(kept).toBeLessThan(30);
    const tens = (x: ChartEl) => html(x).match(/>10<\/text>/g)?.length ?? 0;
    expect(tens(c) - tens({ ...c, labels: false })).toBe(kept);
  });
  it("draws one polyline per line series", () => {
    expect(html(chart({ kind: "line", series: [{ name: "a", values: [1, 2, 3] }, { name: "b", values: [3, 2, 1] }] })).match(/data-line=""/g)).toHaveLength(2);
  });
  it("marks a one-category line with a point in the series colour, and only then", () => {
    const one = html(chart({ kind: "line", categories: ["A"], series: [{ name: "a", values: [5] }] }));
    expect(one).toMatch(/<circle data-point=""[^>]*r="3"[^>]*fill="#2563eb"/);
    expect(html(chart({ kind: "line" }))).not.toContain("data-point");
  });
  it("borders pie slices with the slide background, falling back to the theme bg", () => {
    const h = renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), background: "#111111", elements: [chart({ kind: "pie" })] }, theme }));
    expect(h).toContain("--slide-bg:#111111");
    expect(h).toMatch(/data-slice=""[^>]*style="stroke:var\(--slide-bg, #ffffff\)"/);
  });
  it("draws pie and donut slices, legend shown for pies", () => {
    const pie = html(chart({ kind: "pie" }));
    expect(pie.match(/data-slice=""/g)).toHaveLength(3);
    expect(pie.match(/data-legend=""/g)).toHaveLength(3);
    expect(html(chart({ kind: "pie", donut: true }))).toMatch(/data-slice=""[^>]*d="M[^"]*A[^"]*L[^"]*A[^"]*Z"/);
  });
  it("hides the legend for a single series and writes value labels on request", () => {
    expect(html(chart())).not.toContain("data-legend");
    const series = [{ name: "a", values: [1.5, 2, 3] }];
    expect(html(chart({ series, labels: true }))).toContain(">1.5</text>");
    expect(html(chart({ series }))).not.toContain(">1.5</text>");
  });
  it("never emits negative or NaN sizes in tiny boxes", () => {
    for (const c of [chart({ w: 20, h: 20 }), chart({ horizontal: true, h: 30 }), chart({ kind: "line", w: 20, h: 20 })]) {
      expect(html(c)).not.toMatch(/(width|height)="-|NaN/);
    }
  });
  it("uses the theme body font and resolved series colours", () => {
    const h = html(chart());
    expect(h).toContain('font-family="Pretendard, sans-serif"');
    expect(h).toContain('fill="#2563eb"');
  });
  it("highlights categories: bars keep the series colour there and recede elsewhere; the legend keeps the series colour", () => {
    const fills = (h: string) => [...h.matchAll(/<rect data-bar=""[^>]*fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills(html(chart({ highlight: ["Category 3"] })))).toEqual(["#8c8c8d", "#8c8c8d", "#2563eb"]);
    const two = html(chart({ highlight: ["Category 1"], series: [{ name: "a", values: [1, 2, 3] }, { name: "b", values: [3, 2, 1], color: "text" }] }));
    // each series recedes in its own tone, so the series stay apart outside the highlight
    expect(fills(two)).toEqual(["#2563eb", "#8c8c8d", "#8c8c8d", "#18181b", "#bababb", "#bababb"]);
    expect(two).toMatch(/data-legend=""><rect[^>]*fill="#2563eb"/);
  });
  it("highlights line points: the line recedes and each highlighted point gets a dot in the series colour", () => {
    const h = html(chart({ kind: "line", highlight: ["Category 2"] }));
    expect(h).toMatch(/<polyline data-line=""[^>]*stroke="#8c8c8d"/);
    expect(h.match(/<circle data-point=""[^>]*r="4.667"[^>]*fill="#2563eb"/g)).toHaveLength(1);
    expect(html(chart({ kind: "line", highlight: ["Category 2"], legend: true }))).toMatch(/data-legend=""><line[^>]*stroke="#8c8c8d"/);
    const labelY = (h: string, v: string) => Number(new RegExp(`<text x="[\\d.]+" y="([\\d.]+)"[^>]*>${v}</text>`).exec(h)![1]);
    const series = [{ name: "a", values: [2.2, 2.3, 2.2] }];
    const plain = html(chart({ kind: "line", labels: true, series })), lit = html(chart({ kind: "line", labels: true, series, highlight: ["Category 2"] }));
    expect(labelY(plain, "2.3") - labelY(lit, "2.3")).toBeCloseTo(4.667 - 1, 3); // lifted clear of the dot, not just the stroke
    expect(labelY(lit, "2.2")).toBe(labelY(plain, "2.2"));
    // a steep run: the middle label moves left of its point, into the corner the line leaves free
    const steep = html(chart({ kind: "line", labels: true, series: [{ name: "a", values: [0, 50, 100] }] }));
    const [, mx, my] = steep.match(/points="[\d.]+,[\d.]+ ([\d.]+),([\d.]+)/)!.map(Number);
    const at = /<text x="([\d.]+)" y="([\d.]+)" text-anchor="([a-z]+)"[^>]*>50<\/text>/.exec(steep)!;
    expect([Number(at[1]) < mx, Number(at[2]) < my, at[3]]).toEqual([true, true, "end"]);
  });
  const two = [{ name: "Plan", values: [1, 2, 3] }, { name: "Actual", values: [2, 3, 5] }];
  it("names the lines of a several-series line chart at their ends instead of a legend; a legend on request", () => {
    const h = html(chart({ kind: "line", series: two }));
    expect(h).not.toContain("data-legend");
    expect([...h.matchAll(/<text data-end-label=""[^>]*>([^<]+)<\/text>/g)].map((m) => m[1])).toEqual(["Plan", "Actual"]);
    const on = html(chart({ kind: "line", series: two, legend: true }));
    expect(on).toContain("data-legend");
    expect(on).not.toContain("data-end-label");
    expect(html(chart({ kind: "line" }))).not.toContain("data-end-label"); // one line: the title names it
  });
  it("highlights a series: it keeps its colour, the others recede in tones of their own", () => {
    const strokes = (h: string) => [...h.matchAll(/<polyline data-line=""[^>]*stroke="([^"]+)"/g)].map((m) => m[1]);
    const three = [...two, { name: "Last year", values: [1, 1, 2] }];
    expect(strokes(html(chart({ kind: "line", series: three, highlight: ["Actual"] })))).toEqual(["#8c8c8d", "#2563eb", "#bababb"]);
    expect([...html(chart({ kind: "line", series: three, highlight: ["Actual"] })).matchAll(/<polyline data-line=""[^>]*stroke-width="(\d+)"/g)].map((m) => m[1])).toEqual(["2", "4", "2"]);
    const bars = [...html(chart({ series: two, highlight: ["Plan"] })).matchAll(/<rect data-bar=""[^>]*fill="([^"]+)"/g)].map((m) => m[1]);
    expect(bars).toEqual(["#2563eb", "#2563eb", "#2563eb", "#8c8c8d", "#8c8c8d", "#8c8c8d"]);
  });
  it("with several series, labels only what is highlighted; a lower line's labels go under its points", () => {
    const vals = (h: string) => [...h.matchAll(/<text x="[\d.]+" y="[\d.]+"[^>]*fill="#18181b">([^<]+)<\/text>/g)].map((m) => m[1]);
    expect(vals(html(chart({ series: two, labels: true, highlight: ["Actual"] })))).toEqual(["2", "3", "5"]);
    expect(vals(html(chart({ series: two, labels: true, highlight: ["Category 2"] })))).toEqual(["2", "3"]);
    // the last value joins the end label
    const line = html(chart({ kind: "line", series: two, labels: true }));
    expect(line).toContain(">Actual 5</text>");
    const labels = [...line.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*fill="#18181b">([^<]+)<\/text>/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), t: m[3] }));
    const points = line.match(/points="([^"]+)"/g)!.map((p) => p.slice(8, -1).split(" ").map((xy) => xy.split(",").map(Number)));
    const at = (j: number, i: number) => labels.find((l) => l.x === points[j][i][0] && l.t === String(two[j].values[i]))!;
    expect(at(0, 0).y).toBeGreaterThan(points[0][0][1]); // Plan, the lower line: under its point
    expect(at(1, 0).y).toBeLessThan(points[1][0][1]); // Actual: above
  });
});
