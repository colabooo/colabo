import { updated } from "./tree";
import { ChartElSchema, resolveColor, type ChartEl, type ChartKind, type Color, type Theme } from "./model";

export type Scale = { min: number; max: number; step: number };
const fix = (v: number) => Number(v.toPrecision(12));

/** Value-axis range shared by the app render and the PPTX axis: includes 0, about 5 intervals of 1·2·5 × 10ⁿ. */
export function niceScale(values: number[]): Scale {
  const lo = Math.min(0, ...values);
  let hi = Math.max(0, ...values);
  if (lo === hi) hi = 1;
  const raw = (hi - lo) / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = fix([1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw * (1 - 1e-9))!);
  return { min: fix(Math.floor(lo / step + 1e-9) * step), max: fix(Math.ceil(hi / step - 1e-9) * step), step };
}

export const scaleTicks = (s: Scale) => Array.from({ length: Math.round((s.max - s.min) / s.step) + 1 }, (_, i) => fix(s.min + i * s.step));
export const fmtValue = (v: number) => String(fix(v));

/** Appearance shared by the app render and the PPTX chart part. Text is fixed-size like PowerPoint chart text. */
export const CHART_FONT = 14;
/** Fraction of each category band the bars fill (side by side); the rest is the gap. */
export const BAR_FILL = 0.6;
/** Doughnut hole radius as a fraction of the outer radius. */
export const DONUT_HOLE = 0.5;

const AUTO = ["accent1", "accent2", "accent3"];
const SHADES = [0, 0.4, 0.7, 0.2, 0.55, 0.85];
const rgb = (hex: string) => {
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex)?.[1];
  if (!h) return null;
  const f = h.length === 3 ? [...h].map((d) => d + d).join("") : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const mix = (a: number[], b: number[], t: number) => "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
/** k-th fallback: muted blended toward text, so shades stay apart and at least as contrasty as muted on a light bg. */
function fallback(theme: Theme, k: number): Color {
  const t = SHADES[k % SHADES.length];
  const m = rgb(resolveColor(theme, "muted")), x = rgb(resolveColor(theme, "text"));
  if (!t || !m || !x) return "muted";
  return mix(m, x, t);
}

const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** How far from the background toward the text the categories outside a highlight sit: on a dark background muted
 * (about two thirds of the way) is bright enough to compete with the highlight, so they drop to a third. */
const RECEDE = { dark: 1 / 3, light: 0.5 };
/** Colour (#hex) of the bars, lines and legend keys outside a highlight, the same in the app and the PPTX. */
export function receded(theme: Theme): string {
  const b = rgb(resolveColor(theme, "bg")), x = rgb(resolveColor(theme, "text"));
  if (!b || !x) return resolveColor(theme, "muted");
  return mix(b, x, luma(b) < luma(x) ? RECEDE.dark : RECEDE.light);
}
/** Series colours (bar, line) or slice colours (pie): set colours first, then the theme's accents, then shades of muted. */
export function chartColors(c: ChartEl, theme: Theme): Color[] {
  const auto = AUTO.filter((t) => Object.hasOwn(theme.colors, t));
  const n = c.kind === "pie" ? c.categories.length : c.series.length;
  return Array.from({ length: n }, (_, i) => (c.kind === "pie" ? undefined : c.series[i].color) ?? auto[i] ?? fallback(theme, i - auto.length));
}

/** With a highlight, whether category `i` keeps its series colour (else it is drawn muted). */
export const highlighted = (c: ChartEl, i: number) => !c.highlight?.length || c.highlight.includes(c.categories[i]);
/** Marker size (pt, PPTX c:size) of a highlighted line point; the app draws the same diameter. */
export const HIGHLIGHT_MARKER = 7;

export const legendShown = (c: ChartEl) => c.legend ?? (c.kind === "pie" || c.series.length > 1);

export function pieSlices(values: number[]): { start: number; end: number }[] {
  const total = values.reduce((a, b) => a + b, 0);
  let at = 0;
  return values.map((v) => { const start = at; at += (v / total) * 360; return { start: fix(start), end: fix(at) }; });
}

export function newChart(): Omit<ChartEl, "id" | "name" | "x" | "y"> {
  return { type: "chart", kind: "bar", w: 640, h: 360, categories: ["Category 1", "Category 2", "Category 3"], series: [{ name: "Series 1", values: [1, 2, 3] }] };
}

// Editing helpers: each returns `update` props, or null when the edit would leave the chart invalid.
type Props = Record<string, unknown>;
const mapSeries = (c: ChartEl, f: (s: ChartEl["series"][number], j: number) => ChartEl["series"][number]) => ({ series: c.series.map(f) });
/** Keeps props only if `update` would leave a valid chart (the schema part of its check; editing offers theme colours only). */
const valid = (c: ChartEl, props: Props): Props | null => (ChartElSchema.safeParse(updated(c, props)).success ? props : null);

export function withKind(c: ChartEl, kind: ChartKind): Props | null {
  const first = c.series[0];
  return valid(c, { kind, horizontal: null, donut: null, ...(kind === "pie" && { ...(c.highlight && { highlight: null }), series: [{ ...first, values: first.values.map((v) => Math.max(0, v)) }] }) });
}
/** The highlight after the categories change, as an update prop: unchanged (omitted), or the names still present (null if none). */
const keepHighlight = (c: ChartEl, categories: string[], renamed?: [string, string]) => {
  if (!c.highlight?.length) return {};
  const next = [...new Set(c.highlight.map((h) => (renamed && h === renamed[0] && !categories.includes(h) ? renamed[1] : h)).filter((h) => categories.includes(h)))];
  return JSON.stringify(next) === JSON.stringify(c.highlight) ? {} : { highlight: next.length ? next : null };
};
export const renameCategory = (c: ChartEl, i: number, name: string) => {
  const categories = c.categories.map((x, k) => (k === i ? name : x));
  return valid(c, { categories, ...keepHighlight(c, categories, [c.categories[i], name]) });
};
export const setValue = (c: ChartEl, j: number, i: number, v: number) =>
  valid(c, mapSeries(c, (s, k) => (k === j ? { ...s, values: s.values.map((x, n) => (n === i ? v : x)) } : s)));
export const addCategory = (c: ChartEl) =>
  valid(c, { categories: [...c.categories, `Category ${c.categories.length + 1}`], ...mapSeries(c, (s) => ({ ...s, values: [...s.values, 0] })) });
export const removeCategory = (c: ChartEl, i: number) => {
  const categories = c.categories.filter((_, k) => k !== i);
  return valid(c, { categories, ...keepHighlight(c, categories), ...mapSeries(c, (s) => ({ ...s, values: s.values.filter((_, k) => k !== i) })) });
};
export const renameSeries = (c: ChartEl, j: number, name: string) => valid(c, mapSeries(c, (s, k) => (k === j ? { ...s, name } : s)));
export const setSeriesColor = (c: ChartEl, j: number, color: Color | undefined) =>
  valid(c, mapSeries(c, (s, k) => { if (k !== j) return s; const { color: _old, ...rest } = s; return color ? { ...rest, color } : rest; }));
export const addSeries = (c: ChartEl) => valid(c, { series: [...c.series, { name: `Series ${c.series.length + 1}`, values: c.categories.map(() => 0) }] });
export const removeSeries = (c: ChartEl, j: number) => valid(c, { series: c.series.filter((_, k) => k !== j) });
