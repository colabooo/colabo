// DrawingML chart part (ECMA-376 Part 1 §21.2, c:chartSpace). Child order follows the schema sequences
// (CT_ChartSpace, CT_Chart, CT_BarChart/CT_LineChart/CT_PieChart/CT_DoughnutChart, CT_*Ser, CT_CatAx, CT_ValAx).
// The value axis uses niceScale so PowerPoint draws the ticks the app draws.
import { BAR_FILL, CHART_FONT, chartColors, DONUT_HOLE, highlighted, HIGHLIGHT_MARKER, legendShown, niceScale, receded } from "../../core/chart";
import type { ChartEl, Color, Theme } from "../../core/model";
import { column } from "./xlsx";
import { NS, XML_DECL, color, el, emu, esc, lnW, rot, solidFill, sz } from "./xml";

const C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const v = (tag: string, val: string | number) => el(tag, { val });

function txPr(theme: Theme, clr: string, opacity: number) {
  return el("c:txPr", {}, [el("a:bodyPr"), el("a:lstStyle"), el("a:p", {}, [
    el("a:pPr", {}, [el("a:defRPr", { sz: sz(CHART_FONT) }, [solidFill(color(theme, clr, opacity)), el("a:latin", { typeface: "+mn-lt" }), el("a:ea", { typeface: "+mn-ea" })])]),
    el("a:endParaRPr", { lang: "en-US" }),
  ])]);
}
const noLine = el("c:spPr", {}, [el("a:noFill"), el("a:ln", {}, [el("a:noFill")])]);

const strRef = (f: string, items: string[]) =>
  el("c:strRef", {}, [el("c:f", {}, [f]), el("c:strCache", {}, [v("c:ptCount", items.length), ...items.map((s, i) => el("c:pt", { idx: i }, [el("c:v", {}, [esc(s)])]))])]);
const numRef = (f: string, items: number[]) =>
  el("c:numRef", {}, [el("c:f", {}, [f]), el("c:numCache", {}, [el("c:formatCode", {}, ["General"]), v("c:ptCount", items.length), ...items.map((n, i) => el("c:pt", { idx: i }, [el("c:v", {}, [String(n)])]))])]);

function dLbls(theme: Theme, opacity: number, pos: string | undefined) {
  return el("c:dLbls", {}, [noLine, txPr(theme, "text", opacity), pos && v("c:dLblPos", pos),
    v("c:showLegendKey", 0), v("c:showVal", 1), v("c:showCatName", 0), v("c:showSerName", 0), v("c:showPercent", 0), v("c:showBubbleSize", 0)]);
}

/** `background` is the slide background, used for the pie slice borders. */
export function chartXml(c: ChartEl, theme: Theme, opacity: number, background: Color = "bg"): string {
  const colors = chartColors(c, theme);
  const last = c.categories.length + 1;
  const cat = el("c:cat", {}, [strRef(`Sheet1!$A$2:$A$${last}`, c.categories)]);
  const ser = (j: number, spPr: string, extra: { before?: string[]; after?: string[] } = {}) => {
    const col = column(j + 1), s = c.series[j];
    return el("c:ser", {}, [v("c:idx", j), v("c:order", j), el("c:tx", {}, [strRef(`Sheet1!$${col}$1`, [s.name])]), spPr, ...(extra.before ?? []),
      cat, el("c:val", {}, [numRef(`Sheet1!$${col}$2:$${col}$${last}`, s.values)]), ...(extra.after ?? [])]);
  };
  const fill = (clr: string) => el("c:spPr", {}, [solidFill(color(theme, clr, opacity))]);
  const labels = (pos: string | undefined) => (c.labels ? [dLbls(theme, opacity, pos)] : []);
  // A one-category line is a single point with no visible segment, so it gets a marker (CT_Marker: symbol, size, spPr).
  const marker = (clr: string) => c.categories.length === 1
    ? el("c:marker", {}, [v("c:symbol", "circle"), v("c:size", 5), fill(clr)])
    : el("c:marker", {}, [v("c:symbol", "none")]);
  let plot: string[];
  if (c.kind === "pie") {
    const border = el("a:ln", { w: lnW(2) }, [solidFill(color(theme, background, opacity))]);
    const dPts = colors.map((clr, i) => el("c:dPt", {}, [v("c:idx", i), v("c:bubble3D", 0), el("c:spPr", {}, [solidFill(color(theme, clr, opacity)), border])]));
    const one = ser(0, el("c:spPr", {}, [border]), { before: [...dPts, ...labels(c.donut ? undefined : "ctr")] });
    plot = [c.donut
      ? el("c:doughnutChart", {}, [v("c:varyColors", 1), one, v("c:firstSliceAng", 0), v("c:holeSize", DONUT_HOLE * 100)])
      : el("c:pieChart", {}, [v("c:varyColors", 1), one, v("c:firstSliceAng", 0)])];
  } else {
    const s = niceScale(c.series.flatMap((x) => x.values));
    const horiz = c.kind === "bar" && !!c.horizontal;
    // A highlight: bars outside it are receded data points (CT_DPt), so the series (and its legend key) keeps its colour;
    // a line goes receded and each highlighted point gets a marker in the series colour.
    const lit = c.highlight?.length ? c.categories.map((_, i) => highlighted(c, i)) : [], off = receded(theme);
    const dPts = (on: boolean, kids: string[]) => lit.flatMap((l, i) => (l === on ? [el("c:dPt", {}, [v("c:idx", i), ...kids])] : []));
    const series = c.kind === "bar"
      ? c.series.map((_, j) => ser(j, fill(colors[j]), { before: [v("c:invertIfNegative", 0), ...dPts(false, [v("c:invertIfNegative", 0), v("c:bubble3D", 0), fill(off)]), ...labels("outEnd")] }))
      : c.series.map((_, j) => ser(j, el("c:spPr", {}, [el("a:ln", { w: lnW(2), cap: "rnd" }, [solidFill(color(theme, lit.length ? off : colors[j], opacity)), el("a:round")])]), {
          before: [lit.length ? el("c:marker", {}, [v("c:symbol", "none")]) : marker(colors[j]),
            ...dPts(true, [el("c:marker", {}, [v("c:symbol", "circle"), v("c:size", HIGHLIGHT_MARKER), el("c:spPr", {}, [solidFill(color(theme, colors[j], opacity)), el("a:ln", {}, [el("a:noFill")])])]), v("c:bubble3D", 0)]),
            ...labels("t")], after: [v("c:smooth", 0)],
        }));
    // Bars fill BAR_FILL of each category band: gapWidth is the gap as a percentage of one bar's width.
    const chartEl = c.kind === "bar"
      ? el("c:barChart", {}, [v("c:barDir", horiz ? "bar" : "col"), v("c:grouping", "clustered"), v("c:varyColors", 0), ...series,
          v("c:gapWidth", Math.min(500, Math.round(((1 - BAR_FILL) / (BAR_FILL / c.series.length)) * 100))), v("c:overlap", 0), v("c:axId", 1), v("c:axId", 2)])
      : el("c:lineChart", {}, [v("c:grouping", "standard"), v("c:varyColors", 0), ...series, v("c:axId", 1), v("c:axId", 2)]);
    const axisText = txPr(theme, "muted", opacity);
    const catAx = el("c:catAx", {}, [v("c:axId", 1), el("c:scaling", {}, [v("c:orientation", horiz ? "maxMin" : "minMax")]), v("c:delete", 0), v("c:axPos", horiz ? "l" : "b"),
      v("c:majorTickMark", "none"), v("c:minorTickMark", "none"), v("c:tickLblPos", "low"), noLine, axisText, v("c:crossAx", 2), v("c:crosses", "autoZero"),
      v("c:auto", 1), v("c:lblAlgn", "ctr"), v("c:lblOffset", 100), v("c:noMultiLvlLbl", 0)]);
    const grid = el("c:majorGridlines", {}, [el("c:spPr", {}, [el("a:ln", { w: lnW(1) }, [solidFill(color(theme, "muted", 0.2 * opacity))])])]);
    const valAx = el("c:valAx", {}, [v("c:axId", 2), el("c:scaling", {}, [v("c:orientation", "minMax"), v("c:max", s.max), v("c:min", s.min)]), v("c:delete", 0), v("c:axPos", horiz ? "b" : "l"),
      grid, el("c:numFmt", { formatCode: "General", sourceLinked: 1 }), v("c:majorTickMark", "none"), v("c:minorTickMark", "none"), v("c:tickLblPos", "nextTo"), noLine, axisText,
      v("c:crossAx", 1), v("c:crosses", horiz ? "max" : "autoZero"), v("c:crossBetween", "between"), v("c:majorUnit", s.step)]);
    // maxMin puts the first category at the top; crossing at max keeps the value axis at the bottom as in the app.
    plot = [chartEl, catAx, valAx];
  }
  const legend = legendShown(c) && el("c:legend", {}, [v("c:legendPos", "b"), v("c:overlay", 0), txPr(theme, "muted", opacity)]);
  return XML_DECL + el("c:chartSpace", { "xmlns:c": C, "xmlns:a": NS.a, "xmlns:r": NS.r }, [
    v("c:roundedCorners", 0),
    el("c:chart", {}, [v("c:autoTitleDeleted", 1), el("c:plotArea", {}, [el("c:layout"), ...plot]), legend, v("c:plotVisOnly", 1), v("c:dispBlanksAs", "gap")]),
    noLine,
    txPr(theme, "muted", opacity),
    el("c:externalData", { "r:id": "rId1" }, [v("c:autoUpdate", 0)]),
  ]);
}

/** The slide's p:graphicFrame pointing at the chart part through relationship `rId`. */
export function chartFrame(c: ChartEl, id: number, name: string, rId: string): string {
  return el("p:graphicFrame", {}, [
    el("p:nvGraphicFramePr", {}, [el("p:cNvPr", { id, name }), el("p:cNvGraphicFramePr", {}, [el("a:graphicFrameLocks", { noGrp: 1 })]), el("p:nvPr")]),
    el("p:xfrm", { rot: c.rotation ? rot(c.rotation) : undefined }, [el("a:off", { x: emu(c.x), y: emu(c.y) }), el("a:ext", { cx: emu(c.w), cy: emu(c.h) })]),
    el("a:graphic", {}, [el("a:graphicData", { uri: C }, [el("c:chart", { "xmlns:c": C, "r:id": rId })])]),
  ]);
}
