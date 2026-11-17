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
/** k-th fallback: muted blended toward text, so shades stay apart and at least as contrasty as muted on a light bg. */
function fallback(theme: Theme, k: number): Color {
  const t = SHADES[k % SHADES.length];
  const m = rgb(resolveColor(theme, "muted")), x = rgb(resolveColor(theme, "text"));
  if (!t || !m || !x) return "muted";
  return "#" + m.map((v, i) => Math.round(v + (x[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
/** Series colours (bar, line) or slice colours (pie): set colours first, then the theme's accents, then shades of muted. */
export function chartColors(c: ChartEl, theme: Theme): Color[] {
  const auto = AUTO.filter((t) => Object.hasOwn(theme.colors, t));
  const n = c.kind === "pie" ? c.categories.length : c.series.length;
  return Array.from({ length: n }, (_, i) => (c.kind === "pie" ? undefined : c.series[i].color) ?? auto[i] ?? fallback(theme, i - auto.length));
}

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
/** Merges props the way `update` does (null deletes a key) and keeps them only if the result is still a valid chart. */
function valid(c: ChartEl, props: Props): Props | null {
  const merged: Props = { ...c, ...props };
  for (const [k, v] of Object.entries(props)) if (v === null) delete merged[k];
  return ChartElSchema.safeParse(merged).success ? props : null;
}

export function withKind(c: ChartEl, kind: ChartKind): Props | null {
  const first = c.series[0];
  return valid(c, { kind, horizontal: null, donut: null, ...(kind === "pie" && { series: [{ ...first, values: first.values.map((v) => Math.max(0, v)) }] }) });
}
export const renameCategory = (c: ChartEl, i: number, name: string) => valid(c, { categories: c.categories.map((x, k) => (k === i ? name : x)) });
export const setValue = (c: ChartEl, j: number, i: number, v: number) =>
  valid(c, mapSeries(c, (s, k) => (k === j ? { ...s, values: s.values.map((x, n) => (n === i ? v : x)) } : s)));
export const addCategory = (c: ChartEl) =>
  valid(c, { categories: [...c.categories, `Category ${c.categories.length + 1}`], ...mapSeries(c, (s) => ({ ...s, values: [...s.values, 0] })) });
export const removeCategory = (c: ChartEl, i: number) =>
  valid(c, { categories: c.categories.filter((_, k) => k !== i), ...mapSeries(c, (s) => ({ ...s, values: s.values.filter((_, k) => k !== i) })) });
export const renameSeries = (c: ChartEl, j: number, name: string) => valid(c, mapSeries(c, (s, k) => (k === j ? { ...s, name } : s)));
export const setSeriesColor = (c: ChartEl, j: number, color: Color | undefined) =>
  valid(c, mapSeries(c, (s, k) => { if (k !== j) return s; const { color: _old, ...rest } = s; return color ? { ...rest, color } : rest; }));
export const addSeries = (c: ChartEl) => valid(c, { series: [...c.series, { name: `Series ${c.series.length + 1}`, values: c.categories.map(() => 0) }] });
export const removeSeries = (c: ChartEl, j: number) => valid(c, { series: c.series.filter((_, k) => k !== j) });
