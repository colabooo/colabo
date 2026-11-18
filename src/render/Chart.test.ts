import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newChart } from "../core/chart";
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
  it("draws horizontal bars with widths along the value axis", () => {
    const ws = [...html(chart({ horizontal: true })).matchAll(/<rect data-bar=""[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(ws[2] / ws[0]).toBeCloseTo(3, 5);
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
  it("highlights categories: bars keep the series colour there and go muted elsewhere; the legend keeps the series colour", () => {
    const fills = (h: string) => [...h.matchAll(/<rect data-bar=""[^>]*fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills(html(chart({ highlight: ["Category 3"] })))).toEqual(["#71717a", "#71717a", "#2563eb"]);
    const two = html(chart({ highlight: ["Category 1"], series: [{ name: "a", values: [1, 2, 3] }, { name: "b", values: [3, 2, 1], color: "text" }] }));
    expect(fills(two)).toEqual(["#2563eb", "#71717a", "#71717a", "#18181b", "#71717a", "#71717a"]);
    expect(two).toMatch(/data-legend=""><rect[^>]*fill="#2563eb"/);
  });
  it("highlights line points: the line goes muted and each highlighted point gets a dot in the series colour", () => {
    const h = html(chart({ kind: "line", highlight: ["Category 2"] }));
    expect(h).toMatch(/<polyline data-line=""[^>]*stroke="#71717a"/);
    expect(h.match(/<circle data-point=""[^>]*r="4.667"[^>]*fill="#2563eb"/g)).toHaveLength(1);
    expect(html(chart({ kind: "line", highlight: ["Category 2"], legend: true }))).toMatch(/data-legend=""><rect[^>]*fill="#71717a"/);
    const labelY = (h: string, v: string) => Number(new RegExp(`<text x="[\\d.]+" y="([\\d.]+)"[^>]*>${v}</text>`).exec(h)![1]);
    const series = [{ name: "a", values: [1.5, 2.5, 3.5] }];
    const plain = html(chart({ kind: "line", labels: true, series })), lit = html(chart({ kind: "line", labels: true, series, highlight: ["Category 2"] }));
    expect(labelY(plain, "2.5") - labelY(lit, "2.5")).toBeCloseTo(4.667, 3); // lifted clear of the dot
    expect(labelY(lit, "1.5")).toBe(labelY(plain, "1.5"));
  });
});
