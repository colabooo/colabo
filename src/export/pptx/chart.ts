// DrawingML chart part (ECMA-376 Part 1 §21.2, c:chartSpace). Child order follows the schema sequences
// (CT_ChartSpace, CT_Chart, CT_BarChart/CT_LineChart/CT_PieChart/CT_DoughnutChart, CT_*Ser, CT_CatAx, CT_ValAx).
// The value axis uses niceScale so PowerPoint draws the ticks the app draws.
import { barFill, sliceLabelColor, axisOf, chartFont, labelFormatCode, BASELINE_OPACITY, cartesianLayout, sparseLabels, groupThousands, CHART_FONT, chartColors, chartPaint, directLabels, DONUT_HOLE, endLabelColor, HIGHLIGHT_MARKER, lineLabels, LEGEND_H, legendLayout, legendShown, pieLayout, valueLabelShown } from "../../core/chart";
import type { ChartEl, Color, Theme } from "../../core/model";
import { column } from "./xlsx";
import { NS, XML_DECL, color, el, emu, esc, lnW, rot, solidFill, sz } from "./xml";

const C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const v = (tag: string, val: string | number) => el(tag, { val });

/** Chart text (axis, value and end labels, legend). wrap="none": the app draws every chart text on one line; PowerPoint
 * otherwise wraps a category name where it judges the room short (chart-pair's 22px "강남" one syllable a line in the
 * 60px the plot leaves it). */
function txPr(theme: Theme, clr: string, opacity: number, size = CHART_FONT) {
  return el("c:txPr", {}, [el("a:bodyPr", { wrap: "none" }), el("a:lstStyle"), el("a:p", {}, [
    el("a:pPr", {}, [el("a:defRPr", { sz: sz(size) }, [solidFill(color(theme, clr, opacity)), el("a:latin", { typeface: "+mn-lt" }), el("a:ea", { typeface: "+mn-ea" })])]),
    el("a:endParaRPr", { lang: "en-US" }),
  ])]);
}
const noLine = el("c:spPr", {}, [el("a:noFill"), el("a:ln", {}, [el("a:noFill")])]);

const strRef = (f: string, items: string[]) =>
  el("c:strRef", {}, [el("c:f", {}, [f]), el("c:strCache", {}, [v("c:ptCount", items.length), ...items.map((s, i) => el("c:pt", { idx: i }, [el("c:v", {}, [esc(s)])]))])]);
const numRef = (f: string, items: number[]) =>
  el("c:numRef", {}, [el("c:f", {}, [f]), el("c:numCache", {}, [el("c:formatCode", {}, ["General"]), v("c:ptCount", items.length), ...items.map((n, i) => el("c:pt", { idx: i }, [el("c:v", {}, [String(n)])]))])]);

const flags = (val: number, ser: number) =>
  [v("c:showLegendKey", 0), v("c:showVal", val), v("c:showCatName", 0), v("c:showSerName", ser), v("c:showPercent", 0), v("c:showBubbleSize", 0)];
/** CT_DLbls: per-point labels first, then the series' own settings. */
function dLbls(theme: Theme, opacity: number, pos: string | undefined, val: number, points: string[] = [], fmt?: string, size = CHART_FONT) {
  return el("c:dLbls", {}, [...points, fmt && el("c:numFmt", { formatCode: fmt, sourceLinked: 0 }), noLine, txPr(theme, "text", opacity, size), pos && v("c:dLblPos", pos), ...flags(val, 0)]);
}
/** Fractions of the chart space (CT_ManualLayout): `inner` places the plot area without its axis labels. */
const fr = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 1e6) / 1e6 : 0); // a 0-wide or 0-high chart: 0, not NaN
function manual(c: { w: number; h: number }, box: { x: number; y: number; w: number; h: number }, target?: "inner") {
  return el("c:layout", {}, [el("c:manualLayout", {}, [target && v("c:layoutTarget", target), v("c:xMode", "edge"), v("c:yMode", "edge"),
    v("c:x", fr(box.x, c.w)), v("c:y", fr(box.y, c.h)), v("c:w", fr(box.w, c.w)), v("c:h", fr(box.h, c.h))])]);
}

/** `background` is the slide background, used for the pie slice borders. The plot area, legend and line end labels
 * are placed by hand (c:manualLayout) from core/chart's geometry, the one the app draws, so PowerPoint's plot matches. */
export function chartXml(c: ChartEl, theme: Theme, opacity: number, background: Color = "bg"): string {
  const last = c.categories.length + 1;
  // Thousands grouped as the app shows them ("4,150"); the workbook keeps the plain numbers.
  const fmt = groupThousands(c) ? "#,##0" : undefined;
  // Value labels in the chart's own format (labelValue), else the axis's.
  const lfmt = labelFormatCode(c) ?? fmt;
  const cat = el("c:cat", {}, [strRef(`Sheet1!$A$2:$A$${last}`, c.categories)]);
  const ser = (j: number, spPr: string, extra: { before?: string[]; after?: string[] } = {}) => {
    const col = column(j + 1), s = c.series[j];
    return el("c:ser", {}, [v("c:idx", j), v("c:order", j), el("c:tx", {}, [strRef(`Sheet1!$${col}$1`, [s.name])]), spPr, ...(extra.before ?? []),
      cat, el("c:val", {}, [numRef(`Sheet1!$${col}$2:$${col}$${last}`, s.values)]), ...(extra.after ?? [])]);
  };
  const fill = (clr: string) => el("c:spPr", {}, [solidFill(color(theme, clr, opacity))]);
  // A one-category line is a single point with no visible segment, so it gets a marker (CT_Marker: symbol, size, spPr).
  const marker = (clr: string, one: boolean) => (one ? el("c:marker", {}, [v("c:symbol", "circle"), v("c:size", 5), fill(clr)]) : el("c:marker", {}, [v("c:symbol", "none")]));
  let plot: string[], plotBox: { x: number; y: number; w: number; h: number };
  if (c.kind === "pie") {
    const colors = chartColors(c, theme);
    const border = el("a:ln", { w: lnW(2) }, [solidFill(color(theme, background, opacity))]);
    const dPts = colors.map((clr, i) => el("c:dPt", {}, [v("c:idx", i), v("c:bubble3D", 0), el("c:spPr", {}, [solidFill(color(theme, clr, opacity)), border])]));
    const one = ser(0, el("c:spPr", {}, [border]), { before: [...dPts, ...(c.labels ? [dLbls(theme, opacity, c.donut ? undefined : "ctr", 1, colors.flatMap((clr, i) => (sliceLabelColor(theme, clr) === "text" ? [] : [el("c:dLbl", {}, [v("c:idx", i), lfmt && el("c:numFmt", { formatCode: lfmt, sourceLinked: 0 }), noLine, txPr(theme, "bg", opacity, chartFont(c)), !c.donut && v("c:dLblPos", "ctr"), ...flags(1, 0)])])), lfmt, chartFont(c))] : [])] });
    plot = [c.donut
      ? el("c:doughnutChart", {}, [v("c:varyColors", 1), one, v("c:firstSliceAng", 0), v("c:holeSize", DONUT_HOLE * 100)])
      : el("c:pieChart", {}, [v("c:varyColors", 1), one, v("c:firstSliceAng", 0)])];
    const { cx, cy, r } = pieLayout(c);
    plotBox = { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r };
  } else {
    const L = cartesianLayout(c, theme), s = L.scale, horiz = L.horiz, n = c.categories.length;
    const paint = chartPaint(c, theme);
    const hide = (i: number) => el("c:dLbl", {}, [v("c:idx", i), v("c:delete", 1)]);
    // Value labels: hidden where core says so; a line's label where lineLabels puts it (hidden where it drops it) (the series default is above):
    // below, or beside the point lifted or lowered into the free corner (c:manualLayout y, a fraction of the chart).
    const places = lineLabels(c, L, (j, i) => paint[j].dot(i));
    // Labels on some points only (ends, focus): off for the series, each shown point its own c:dLbl with showVal on.
    const sparse = sparseLabels(c);
    const points = (j: number, line: boolean) => c.categories.flatMap((_, i) => {
      if (!valueLabelShown(c, j, i)) return directLabels(c) && i === n - 1 ? [] : sparse ? [] : [hide(i)];
      const at = line ? places[j][i] : null;
      if (line && !at) return sparse ? [] : [hide(i)]; // dropped: nothing around the point clears the lines and the other labels
      if (!sparse && (!at || (at.side === "t" && !at.dy))) return [];
      return [el("c:dLbl", {}, [v("c:idx", i), at?.dy ? el("c:layout", {}, [el("c:manualLayout", {}, [v("c:x", 0), v("c:y", fr(at.dy, c.h))])]) : "",
        lfmt && el("c:numFmt", { formatCode: lfmt, sourceLinked: 0 }), noLine, txPr(theme, "text", opacity, chartFont(c)), v("c:dLblPos", at?.side ?? "outEnd"), ...flags(1, 0)])];
    });
    // A line's end label: its series name (and last value) right of the last point, nudged apart (offset in chart fractions).
    const end = (j: number) => {
      const e = L.ends.find((x) => x.series === j);
      if (!e) return [];
      const withValue = e.text !== c.series[j].name;
      return [el("c:dLbl", {}, [v("c:idx", n - 1),
        el("c:layout", {}, [el("c:manualLayout", {}, [v("c:x", 0), v("c:y", fr(e.dy, c.h))])]),
        lfmt && el("c:numFmt", { formatCode: lfmt, sourceLinked: 0 }), noLine, txPr(theme, endLabelColor(c, paint, j), opacity, chartFont(c)), v("c:dLblPos", "r"), ...flags(withValue ? 1 : 0, 1), el("c:separator", {}, [" "])])];
    };
    const labels = (j: number, pos: string) => {
      const ends = end(j), pts = c.labels ? points(j, c.kind === "line") : [];
      return c.labels || ends.length ? [dLbls(theme, opacity, pos, c.labels && !sparse ? 1 : 0, [...pts, ...ends].sort((a, b) => idxOf(a) - idxOf(b)), lfmt, chartFont(c))] : [];
    };
    // Bars: the series fill is its legend key; bars that recede are data points (CT_DPt). A line: its stroke, and a
    // marker in the series colour on each highlighted point.
    const series = c.kind === "bar"
      ? c.series.map((_, j) => ser(j, fill(paint[j].key), { before: [v("c:invertIfNegative", 0),
          ...c.categories.flatMap((_, i) => (paint[j].fill(i) === paint[j].key ? [] : [el("c:dPt", {}, [v("c:idx", i), v("c:invertIfNegative", 0), v("c:bubble3D", 0), fill(paint[j].fill(i))])])),
          ...labels(j, "outEnd")] }))
      : c.series.map((_, j) => ser(j, el("c:spPr", {}, [el("a:ln", { w: lnW(paint[j].width), cap: "rnd" }, [solidFill(color(theme, paint[j].line, opacity)), el("a:round")])]), {
          before: [marker(paint[j].line, n === 1 && !paint[j].dot(0)),
            ...c.categories.flatMap((_, i) => (paint[j].dot(i) ? [el("c:dPt", {}, [v("c:idx", i), el("c:marker", {}, [v("c:symbol", "circle"), v("c:size", HIGHLIGHT_MARKER), el("c:spPr", {}, [solidFill(color(theme, paint[j].fill(i), opacity)), el("a:ln", {}, [el("a:noFill")])])]), v("c:bubble3D", 0)])] : [])),
            ...labels(j, "t")], after: [v("c:smooth", 0)],
        }));
    const barPart = barFill(c, L, theme);
    // Bars fill barFill of each category band: gapWidth is the gap as a percentage of one bar's width.
    const chartEl = c.kind === "bar"
      ? el("c:barChart", {}, [v("c:barDir", horiz ? "bar" : "col"), v("c:grouping", "clustered"), v("c:varyColors", 0), ...series,
          v("c:gapWidth", Math.min(500, Math.round(((1 - barPart) / (barPart / c.series.length)) * 100))), v("c:overlap", 0), v("c:axId", 1), v("c:axId", 2)])
      : el("c:lineChart", {}, [v("c:grouping", "standard"), v("c:varyColors", 0), ...series, v("c:axId", 1), v("c:axId", 2)]);
    const axisText = txPr(theme, "muted", opacity, chartFont(c));
    // No value axis: the value axis is deleted, no gridlines; the category axis line at zero is the baseline.
    // Minimal: deleted too, gridlines kept.
    const axis = axisOf(c);
    const baseline = axis === "none" ? el("c:spPr", {}, [el("a:noFill"), el("a:ln", { w: lnW(1) }, [solidFill(color(theme, "muted", BASELINE_OPACITY * opacity))])]) : noLine;
    const catAx = el("c:catAx", {}, [v("c:axId", 1), el("c:scaling", {}, [v("c:orientation", horiz ? "maxMin" : "minMax")]), v("c:delete", 0), v("c:axPos", horiz ? "l" : "b"),
      v("c:majorTickMark", "none"), v("c:minorTickMark", "none"), v("c:tickLblPos", "low"), baseline, axisText, v("c:crossAx", 2), v("c:crosses", "autoZero"),
      v("c:auto", 1), v("c:lblAlgn", "ctr"), v("c:lblOffset", 100), v("c:noMultiLvlLbl", 0)]);
    const grid = el("c:majorGridlines", {}, [el("c:spPr", {}, [el("a:ln", { w: lnW(1) }, [solidFill(color(theme, "muted", 0.2 * opacity))])])]);
    const valAx = el("c:valAx", {}, [v("c:axId", 2), el("c:scaling", {}, [v("c:orientation", "minMax"), v("c:max", s.max), v("c:min", s.min)]), v("c:delete", axis === "full" ? 0 : 1), v("c:axPos", horiz ? "b" : "l"),
      axis !== "none" && grid, el("c:numFmt", fmt ? { formatCode: fmt, sourceLinked: 0 } : { formatCode: "General", sourceLinked: 1 }), v("c:majorTickMark", "none"), v("c:minorTickMark", "none"), v("c:tickLblPos", "nextTo"), noLine, axisText,
      v("c:crossAx", 1), v("c:crosses", horiz ? "max" : "autoZero"), v("c:crossBetween", "between"), v("c:majorUnit", s.step)]);
    // maxMin puts the first category at the top; crossing at max keeps the value axis at the bottom as in the app.
    plot = [chartEl, catAx, valAx];
    plotBox = { x: L.left, y: L.top, w: L.right - L.left, h: L.base - L.top };
  }
  const lg = legendShown(c) && legendLayout(c);
  // The legend row as the app lays it out, a little wider so PowerPoint's own entry spacing still fits on one line.
  const legend = lg && el("c:legend", {}, [v("c:legendPos", "b"),
    manual(c, { x: Math.max(0, (c.w - lg.width) / 2 - 16), y: lg.y - LEGEND_H / 2, w: Math.min(c.w, lg.width + 32), h: LEGEND_H }), v("c:overlay", 0), txPr(theme, "muted", opacity, chartFont(c))]);
  return XML_DECL + el("c:chartSpace", { "xmlns:c": C, "xmlns:a": NS.a, "xmlns:r": NS.r }, [
    v("c:roundedCorners", 0),
    el("c:chart", {}, [v("c:autoTitleDeleted", 1), el("c:plotArea", {}, [manual(c, plotBox, "inner"), ...plot]), legend, v("c:plotVisOnly", 1), v("c:dispBlanksAs", "gap")]),
    noLine,
    txPr(theme, "muted", opacity, chartFont(c)),
    el("c:externalData", { "r:id": "rId1" }, [v("c:autoUpdate", 0)]),
  ]);
}

const idxOf = (dLbl: string) => Number(/<c:idx val="(\d+)"/.exec(dLbl)![1]);
/** The slide's p:graphicFrame pointing at the chart part through relationship `rId`. */
export function chartFrame(c: ChartEl, id: number, name: string, rId: string): string {
  return el("p:graphicFrame", {}, [
    el("p:nvGraphicFramePr", {}, [el("p:cNvPr", { id, name }), el("p:cNvGraphicFramePr", {}, [el("a:graphicFrameLocks", { noGrp: 1 })]), el("p:nvPr")]),
    el("p:xfrm", { rot: c.rotation ? rot(c.rotation) : undefined }, [el("a:off", { x: emu(c.x), y: emu(c.y) }), el("a:ext", { cx: emu(c.w), cy: emu(c.h) })]),
    el("a:graphic", {}, [el("a:graphicData", { uri: C }, [el("c:chart", { "xmlns:c": C, "r:id": rId })])]),
  ]);
}
