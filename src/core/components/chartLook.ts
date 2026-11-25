// How a layout's chart is set: its axis and value labels, where its scale ends, its data from an insert's text.
import { covers, face, mode as kbMode, num as kbNum, type ScaleId } from "../../kb";
import type { Fill } from "./layouts";

/** A chart with no value axis and few bars ends its scale at its longest bar: an axis's round end over it is only headroom
 * (round r7 C10: two bars stood under an empty third of the chart). */
const FEW_BARS = 5;
export function barsEnd(d: { categories: string[]; series: { values: number[] }[] }, recipe?: string): number | undefined {
  const vs = d.series.flatMap((s) => s.values), hi = Math.max(...vs);
  return recipe && d.categories.length <= FEW_BARS && Math.min(...vs) >= 0 && hi > 0 && chartLook({ categories: d.categories, series: d.series, kind: "bar" }, recipe).axis === "none" ? hi : undefined;
}
export const tightScale = <T extends { categories: string[]; series: { values: number[] }[] }>(d: T, f: Fill, recipe?: string): T & { max?: number } => {
  const max = f.chart?.trim() ? barsEnd(d, recipe) : undefined;
  return max === undefined ? d : { ...d, max };
};
/** A chart's data from an insert's `chart` slot: tab-separated rows, the first the header (the category label, then each
 * series' name), then a category and its values per row ("1,284", "38%", "−2.5" read as numbers); `focus` names the
 * category lit (its name or 1-based number; default the last) or, with several series, the series lit (default the
 * last). Without it, `placeholder` (the preview's data). */
export function chartData(f: Fill, placeholder: { categories: string[]; series: { name: string; values: number[]; color?: string }[]; highlight: string[] }): { categories: string[]; series: { name: string; values: number[]; color?: string }[]; highlight: string[]; format?: { decimals?: number; suffix?: string } } {
  const rows = (f.chart ?? "").split("\n").map((r) => r.split("\t").map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (rows.length < 2) return placeholder;
  const [head, ...body] = rows, categories = body.map((r) => r[0] ?? "");
  const value = (c: string | undefined) => { const v = Number((c ?? "").replace(/[,\s%]/g, "").replace(/[−–]/g, "-").replace(/[^\d.+-]/g, "")); return Number.isFinite(v) ? v : 0; };
  // Several series are periods or groups set side by side: the one lit is a series (r3 B6: the last category was lit and
  // the earlier period drawn darker than the current) — the series `focus` names, else the last (the current period),
  // in the accent; the others recede. `focus` naming a category (or its number) lights that category instead.
  const names = head.slice(1).map((name, j) => name || `Series ${j + 1}`), k = f.focus?.trim();
  const off = /^(0|none)$/i.test(k ?? ""), bySeries = names.length > 1 && !off && (k ? names.includes(k) : true), lit = bySeries ? (k && names.includes(k) ? k : names.at(-1)!) : undefined;
  const series = names.map((name, j) => ({ name, values: body.map((r) => value(r[j + 1])), ...((lit ? name === lit : j === 0) && { color: "accent1" }) }));
  // Its name first: a year is a name, not a row's number ("2025" lit nothing, and a re-run of the layout lost its lit bar).
  const named = k ? categories.indexOf(k) : -1, i = named >= 0 || !k ? (k ? named : categories.length - 1) : /^\d+$/.test(k) ? Number(k) - 1 : -1;
  // Labels written as the figures were typed: their most decimals ("118.0" beside "104.5"), "%" when every figure has it.
  const cells = body.flatMap((r) => r.slice(1, head.length)).filter(Boolean), decimals = Math.max(0, ...cells.map((c) => /\.(\d+)/.exec(c.replace(/[^\d.]/g, ""))?.[1].length ?? 0));
  const pct = cells.length > 0 && cells.every((c) => /%\s*$/.test(c)), format = { ...(decimals && { decimals: Math.min(6, decimals) }), ...(pct && { suffix: "%" }) };
  return { categories, series: series.length ? series : [{ name: "", values: body.map(() => 0) }], highlight: lit ? [lit] : i >= 0 && i < categories.length && !off ? [categories[i]] : [], ...(Object.keys(format).length && { format }) };
}
/** A chart as a deck with `recipe` sets it: the recipe's axis and value labels ("all" every point: of every series when
 * there are several, so a prior period's bars are labelled beside the current's), its scale's data size (type-scale.json data: shown and talk decks at the reading
 * floor). In shown and talk decks a chart of chart.labelAll.max categories or fewer with one series labels every value
 * and so draws no grid (r3 B13: the other bars' values had to be said aloud; unlabelled grid lines read as decoration). */
export function chartDefaults<T extends { axis?: string; labels?: unknown; fontSize?: number; categories?: unknown; series?: unknown }>(e: T, recipe: string, scale: ScaleId): T {
  return { ...e, ...chartLook(e, recipe), fontSize: face("data", scale, false).size[1] };
}
/** The axis and value labels a chart takes in a deck with `recipe` (chartDefaults; lint chart-axis compares by it).
 * `own`: the labels the chart sets itself, when it does. */
export function chartLook(e: { categories?: unknown; series?: unknown; kind?: unknown }, recipe: string, own?: unknown): { axis: string; labels: true | string } {
  const l = kbMode("chart.valueLabels", recipe), axis = kbMode("chart.axis", recipe) as string;
  const n = Array.isArray(e.categories) ? e.categories.length : undefined, one = !Array.isArray(e.series) || e.series.length <= 1;
  if (covers("chart.labelAll.max", recipe) && e.kind !== "pie" && n !== undefined && n <= kbNum("chart.labelAll.max", recipe) && one)
    return { labels: true, axis: axis === "minimal" ? "none" : axis };
  const labels = l === "all" ? (one ? true : "all") : l, shown = own ?? labels;
  // Bars that carry every value need no grid: its lines run through the labels and say nothing they do not (round r7 B13).
  const every = e.kind !== "line" && e.kind !== "pie" && (shown === "all" || (shown === true && one));
  return { axis: every && axis === "minimal" ? "none" : axis, labels };
}
