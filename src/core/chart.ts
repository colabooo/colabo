import { updated } from "./tree";
import { familyAdvances, figuresAdvance, textAdvance, type Advances } from "../fonts/registry";
import { ChartElSchema, highlightMode, resolveColor, type ChartEl, type ChartKind, type Color, type Theme } from "./model";

type Scale = { min: number; max: number; step: number };
const fix = (v: number) => Number(v.toPrecision(12));

/** About 5 intervals of 1·2·5 × 10ⁿ over lo…hi. */
const niceStep = (lo: number, hi: number) => {
  const raw = (hi - lo) / 5, mag = 10 ** Math.floor(Math.log10(raw));
  return fix([1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw * (1 - 1e-9))!);
};
/** Value-axis range shared by the app render and the PPTX axis: includes 0, about 5 intervals of 1·2·5 × 10ⁿ. */
export function niceScale(values: number[]): Scale {
  const lo = Math.min(0, ...values);
  let hi = Math.max(0, ...values);
  if (lo === hi) hi = 1;
  const step = niceStep(lo, hi);
  return { min: fix(Math.floor(lo / step + 1e-9) * step), max: fix(Math.ceil(hi / step - 1e-9) * step), step };
}
/** A chart's value axis: niceScale of its data, or the `min` / `max` it sets (each widened to the data past it), with a
 * nice step over the range; ticks run from the min by the step up to the max (PowerPoint's majorUnit from c:min). */
export function valueScale(c: Pick<ChartEl, "series" | "min" | "max">): Scale {
  const vs = c.series.flatMap((s) => s.values), auto = niceScale(vs);
  if (c.min === undefined && c.max === undefined) return auto;
  const min = c.min === undefined ? Math.min(auto.min, c.max!) : Math.min(c.min, ...vs);
  const max = c.max === undefined ? Math.max(auto.max, c.min!) : Math.max(c.max, ...vs);
  return max > min ? { min, max, step: niceStep(min, max) } : auto;
}

export const scaleTicks = (s: Scale) => Array.from({ length: Math.floor((s.max - s.min) / s.step + 1e-9) + 1 }, (_, i) => fix(s.min + i * s.step));
export const fmtValue = (v: number) => String(fix(v));
/** Number format of a chart's axis and labels: thousands grouped ("4,150") when every value is a whole number and
 * one reaches 1,000 (PPTX numFmt "#,##0"), else as typed (General). */
export const groupThousands = (c: Pick<ChartEl, "series">) => {
  const vs = c.series.flatMap((s) => s.values);
  return vs.every(Number.isInteger) && vs.some((v) => Math.abs(v) >= 1000);
};
/** A value as the chart shows it. */
export const chartValue = (c: Pick<ChartEl, "series">, v: number) => (groupThousands(c) ? fix(v).toLocaleString("en-US", { maximumFractionDigits: 12 }) : fmtValue(v));

/** A value label as the chart writes it: with `format`, fixed decimals (thousands grouped as chartValue groups them),
 * prefix and suffix, "+" on positives with `sign` and the real minus (U+2212) on negatives (none on a value that
 * rounds to zero); without one, chartValue. */
export function labelValue(c: Pick<ChartEl, "series" | "format">, v: number): string {
  const f = c.format;
  if (!f) return chartValue(c, v);
  const a = Math.abs(v), d = f.decimals;
  const digits = d === undefined ? chartValue(c, a) : groupThousands(c) ? a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : a.toFixed(d);
  const zero = Number(digits.replace(/,/g, "")) === 0;
  return `${zero ? "" : v < 0 ? "−" : f.sign && v > 0 ? "+" : ""}${f.prefix ?? ""}${digits}${f.suffix ?? ""}`;
}
/** The PPTX number format of the value labels (c:numFmt formatCode) that writes them as labelValue does: positive;
 * negative; zero sections, literals quoted. With decimals the first two are conditions at half the last decimal, so a
 * value that rounds to zero takes the unsigned zero section (plain sections write 0.04 as "+0.0" and −0.04 as "−0.0").
 * Undefined without a format (the axis format applies). */
export function labelFormatCode(c: Pick<ChartEl, "series" | "format">): string | undefined {
  const f = c.format;
  if (!f) return undefined;
  const q = (t: string | undefined) => (t ? `"${t}"` : "");
  const num = f.decimals === undefined ? (groupThousands(c) ? "#,##0" : "General") : `${groupThousands(c) ? "#,##0" : "0"}${f.decimals ? `.${"0".repeat(f.decimals)}` : ""}`;
  const body = `${q(f.prefix)}${num}${q(f.suffix)}`;
  const half = f.decimals === undefined ? undefined : (0.5 / 10 ** f.decimals).toFixed(f.decimals + 1); // 0.05, never 5e-7
  const [pos, neg] = half === undefined ? ["", ""] : [`[>=${half}]`, `[<=-${half}]`];
  return `${pos}${f.sign ? q("+") : ""}${body};${neg}${q("−")}${body};${body}`;
}

/** Appearance shared by the app render and the PPTX chart part. Text is fixed-size like PowerPoint chart text:
 * 16px = 12pt, PowerPoint's own chart text size, the smallest that reads on a projected slide. */
export const CHART_FONT = 16;
/** A chart's text size (px). */
export const chartFont = (c: Pick<ChartEl, "fontSize">) => c.fontSize ?? CHART_FONT;
/** Fraction of each category band the bars fill (side by side); the rest is the gap. Bars whose value labels would touch
 * each other, or run into a taller bar beside them, fill more of it (barFill), up to BAR_FILL_MAX. */
export const BAR_FILL = 0.6, BAR_FILL_MAX = 0.9;
/** The upright bars as drawn at `fill`: box, its end and, where one shows, its value label's text and width (px): `tw` the
 * estimate a little over, `lw` by the font's own figures, 2% over (W6 re-review n3: labels 10px apart were said to touch). */
const bars = (c: ChartEl, L: CartesianLayout, fill: number, theme?: Theme) => {
  const F = chartFont(c), k = c.series.length, w = (L.band * fill) / k, a = theme && familyAdvances(theme.fonts.body);
  return c.categories.flatMap((_, i) => c.series.map((s, j) => {
    const v = L.pos(s.values[i]), t = valueLabelShown(c, j, i) ? labelValue(c, s.values[i]) : undefined, x = L.mid(i) - (L.band * fill) / 2 + w * j;
    const top = Math.min(L.origin, v), bottom = Math.max(L.origin, v), under = s.values[i] < 0;
    return { x, w, top, bottom, end: under ? bottom : top, mid: (under ? bottom : top) + (under ? 1 : -1) * 0.75 * F, t: t ?? "", tw: t === undefined ? 0 : endLabelW(t, F, a), lw: t === undefined ? 0 : theme ? figuresAdvance(t, theme.fonts.body) * F * 1.02 : endLabelW(t, F), i };
  }));
};
/** The first value label on upright bars that touches another (under 2px apart at about one height), or runs into a bar
 * beside its own ("bar": that bar is taller, W6 review M4), by an estimate a little over; with the other's text and the
 * category; or undefined. */
export function touchingLabels(c: ChartEl, theme?: Theme, L = cartesianLayout(c, theme), fill = barFill(c, L, theme)): { label: string; other: string; category: string; by: "label" | "bar" } | undefined {
  if (c.kind !== "bar" || c.horizontal || !c.labels) return undefined;
  const F = chartFont(c), all = bars(c, L, fill, theme).sort((p, q) => p.x - q.x), shown = all.filter((p) => p.t), mid = (p: (typeof all)[number]) => p.x + p.w / 2;
  const at = shown.findIndex((p, n) => { const q = shown[n + 1]; return !!q && mid(q) - mid(p) < (p.lw + q.lw) / 2 + 2 && Math.abs(q.end - p.end) < F; });
  if (at >= 0) return { label: shown[at].t, other: shown[at + 1].t, category: c.categories[shown[at].i], by: "label" };
  // A label stands 0.75 of its type off its bar's end (render/Chart), its figures about 0.8 of it high.
  for (const p of shown) {
    const q = all.find((b) => b !== p && Math.abs(mid(b) - mid(p)) < (b.w + p.tw) / 2 - 1e-6 && b.top < p.mid + 0.4 * F && b.bottom > p.mid - 0.4 * F);
    if (q) return { label: p.t, other: q.t, category: c.categories[p.i], by: "bar" };
  }
  return undefined;
}
/** The part of each band a chart's bars fill, the same in the app and the PPTX (round r7 B7: "32.8%34.2%" over a pair). */
export function barFill(c: ChartEl, L: CartesianLayout, theme?: Theme): number {
  if (c.kind !== "bar" || c.horizontal || c.series.length < 2 || !c.labels) return BAR_FILL;
  for (let fill = BAR_FILL; fill < BAR_FILL_MAX; fill += 0.06) if (!touchingLabels(c, theme, L, fill)) return fix(fill);
  return BAR_FILL_MAX;
}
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
/** How far from the background toward the text the data outside a highlight sits: on a dark background muted
 * (about two thirds of the way) is bright enough to compete with the highlight, so it drops to a third. Several
 * receded series step from there toward the background on light themes and toward the text on dark ones, staying
 * below muted, so they stay apart from each other and behind the highlight. */
const RECEDE = { dark: [1 / 3, 0.5], light: [0.5, 0.3] };
/** `k` receded tones (#hex), the first the one a single series takes; the same in the app and the PPTX. */
export function recededSteps(theme: Theme, k: number): string[] {
  const b = rgb(resolveColor(theme, "bg")), x = rgb(resolveColor(theme, "text"));
  if (!b || !x) return Array(k).fill(resolveColor(theme, "muted"));
  const [from, to] = RECEDE[luma(b) < luma(x) ? "dark" : "light"];
  const steps = Array.from({ length: k }, (_, j) => mix(b, x, k < 2 ? from : from + ((to - from) * j) / (k - 1)));
  // A theme's own `receded` token (ledger: the prior-period grey) is the first step.
  const own = theme.colors.receded;
  return own && rgb(own) ? [own.toLowerCase(), ...steps.slice(1)] : steps;
}
/** Colour (#hex) of the bars, lines and legend keys outside a highlight, the same in the app and the PPTX. */
export const receded = (theme: Theme): string => recededSteps(theme, 1)[0];

/** A series colour as drawn: "receded" is the grey a highlight gives the other bars (receded), on every theme; `muted`
 * stays the theme's muted text colour, a darker grey (r2 B9: two greys side by side). */
const seriesColor = (theme: Theme, color: Color | undefined): Color | undefined => (color === "receded" ? receded(theme) : color);
/** Series colours (bar, line) or slice colours (pie): set colours first, then the theme's accents, then shades of muted. */
export function chartColors(c: ChartEl, theme: Theme): Color[] {
  const auto = AUTO.filter((t) => Object.hasOwn(theme.colors, t));
  const n = c.kind === "pie" ? c.categories.length : c.series.length;
  // A pie's lit slices (highlight, or the first of two: a share and the rest) take the accents; the rest recede, as the bars
  // a highlight leaves do (round r7 A10, A15: the remainder in the theme's second accent, near-black on a light theme, was
  // heavier than the share the slide was about).
  if (c.kind === "pie" && (c.highlight?.length || n === 2)) {
    let a = 0, o = 0;
    const off = recededSteps(theme, c.categories.filter((_, i) => !litSlice(c, i)).length);
    return c.categories.map((_, i) => { if (!litSlice(c, i)) return off[o++]; const k = a++; return auto[k] ?? fallback(theme, k - auto.length); });
  }
  return Array.from({ length: n }, (_, i) => seriesColor(theme, c.kind === "pie" ? undefined : c.series[i].color) ?? auto[i] ?? fallback(theme, i - auto.length));
}
/** Whether a pie's slice `i` is one it is about: the highlighted, or the first of two. */
export const litSlice = (c: Pick<ChartEl, "highlight" | "categories">, i: number) => (c.highlight?.length ? c.highlight.includes(c.categories[i]) : c.categories.length !== 2 || i === 0);
/** The colour of a value label on a slice: the theme's text or background, whichever reads better on it. */
export function sliceLabelColor(theme: Theme, slice: Color): "text" | "bg" {
  const s = rgb(resolveColor(theme, slice)), [t, b] = ["text", "bg"].map((k) => rgb(resolveColor(theme, k)));
  if (!s || !t || !b) return "text";
  const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (p: number[], q: number[]) => (Math.max(lum(p), lum(q)) + 0.05) / (Math.min(lum(p), lum(q)) + 0.05);
  return ratio(b, s) > ratio(t, s) ? "bg" : "text";
}

/** With a category highlight, whether category `i` keeps its series colour (else it recedes). */
const highlighted = (c: ChartEl, i: number) => highlightMode(c) !== "category" || c.highlight!.includes(c.categories[i]);
/** Marker size (pt, PPTX c:size) of a highlighted line point; the app draws the same diameter. */
export const HIGHLIGHT_MARKER = 7;
/** Its radius in px. */
export const DOT_R = Math.round(((HIGHLIGHT_MARKER * 4) / 3 / 2) * 1000) / 1000;

/** Line charts with several series name each line at its end instead of a legend (unless the legend is turned on). */
export const directLabels = (c: ChartEl) => c.kind === "line" && c.series.length > 1 && c.legend !== true;
export const legendShown = (c: ChartEl) => c.legend ?? (c.kind === "pie" || (c.series.length > 1 && !directLabels(c)));

/** How each series is drawn: `line` (line stroke and legend key of a line), `key` (legend key), `fill(i)` (bar i),
 * `dot(i)` (a marker on line point i), `label(i)` (whether value label i shows, with `labels` on). The same in the
 * app and the PPTX. A category highlight keeps those categories' bars in the series colours and recedes the rest (each
 * series its own receded tone), and recedes lines, dotting the highlighted points. A series highlight keeps those series
 * in colour (accent1 first unless they set one) and recedes the others, each in its own tone. */
type SeriesPaint = { line: Color; key: Color; fill: (i: number) => Color; dot: (i: number) => boolean; width: number };
/** Line widths (px): a highlighted series stands out with twice the weight of the lines it is set against. */
const LINE_W = 2, LIT_LINE_W = 4;
/** Stroke width (px) of line `j`. */
const lineWidth = (c: ChartEl, j: number) => (highlightMode(c) === "series" && c.highlight!.includes(c.series[j].name) ? LIT_LINE_W : LINE_W);
export function chartPaint(c: ChartEl, theme: Theme): SeriesPaint[] {
  const mode = highlightMode(c), k = c.series.length, colors = chartColors(c, theme);
  if (mode === "series") {
    const lit = c.series.map((s) => c.highlight!.includes(s.name));
    const auto = AUTO.filter((t) => Object.hasOwn(theme.colors, t));
    const off = recededSteps(theme, lit.filter((l) => !l).length);
    let a = 0, o = 0;
    return c.series.map((s, j) => {
      const col: Color = lit[j] ? seriesColor(theme, s.color) ?? auto[a++] ?? colors[j] : off[o++];
      return { line: col, key: col, fill: () => col, dot: () => false, width: lineWidth(c, j) };
    });
  }
  const steps = recededSteps(theme, k);
  // Several bar series under a category highlight: the highlighted bars in tints of accent1 (a series' own colour wins),
  // so the highlight reads as one hue against the greys whatever the theme's accent2/3 are (some are greys themselves).
  const a = rgb(resolveColor(theme, "accent1")), b = rgb(resolveColor(theme, "bg"));
  if (mode === "category" && c.kind === "bar" && k > 1 && a && b) colors.forEach((_, j) => { colors[j] = seriesColor(theme, c.series[j].color) ?? (j ? mix(a, b, Math.min(0.7, (0.6 * j) / (k - 1))) : "accent1"); });
  return c.series.map((_, j) => {
    if (mode !== "category") return { line: colors[j], key: colors[j], fill: () => colors[j], dot: () => false, width: LINE_W };
    const lit = (i: number) => highlighted(c, i);
    const line = c.kind === "line" ? steps[j] : colors[j];
    return { line, key: line, fill: (i) => (lit(i) ? colors[j] : steps[j]), dot: lit, width: LINE_W };
  });
}

/** Colour of a line's end label: its line's colour, except receded lines (the highlight is elsewhere), which take muted. */
export function endLabelColor(c: ChartEl, paint: SeriesPaint[], j: number): Color {
  const mode = highlightMode(c);
  return mode === "category" || (mode === "series" && !c.highlight!.includes(c.series[j].name)) ? "muted" : paint[j].line;
}

// ---- geometry, shared by the app render and the PPTX plot-area layout (c:manualLayout) ----
export const CHART_PAD = 8;
export const LEGEND_H = 32;
const CAT_H = 28, LABEL_H = 24, END_GAP = 10;
/** Room for category and value labels, in proportion to the chart's text size. */
const catH = (c: Pick<ChartEl, "fontSize">) => (CAT_H * chartFont(c)) / CHART_FONT, labelH = (c: Pick<ChartEl, "fontSize">) => (LABEL_H * chartFont(c)) / CHART_FONT;
/** Estimated advance of `s` at `size` px: Hangul and CJK about 1 em, other characters 0.6 em. */
// ponytail: an estimate, not a measurement; measure with canvas if labels clip.
export const chartTextW = (s: string, size = CHART_FONT) => [...s].reduce((w, ch) => w + (ch.codePointAt(0)! > 0x2e80 ? size : size * 0.6), 0);
/** Estimated width of a line's end label at chart size: with the chart text's family (`a`, the theme body), its measured
 * advances (no kerning, digits at the wider ones' pace, so a little over); without, close to how Pretendard sets it (Hangul 0.94 em, digits 0.62, spaces and stops 0.28–0.3),
 * still a little wide so the name is never cut off. */
// ponytail: an estimate kept to end labels (the axes keep chartTextW so existing charts do not move); measure if it clips.
export const endLabelW = (s: string, size = CHART_FONT, a?: Advances) => a ? textAdvance(s, a) * size :
  [...s].reduce((w, ch) => w + size * (ch.codePointAt(0)! > 0x2e80 ? 0.94 : ch === " " ? 0.28 : /[.,:;'’]/.test(ch) ? 0.3 : /[A-Z]/.test(ch) ? 0.68 : /\d/.test(ch) ? 0.62 : 0.6), 0);

/** End label of a line: its series, the text (name, then the last value when value labels show there), its
 * centre y after nudging labels apart, and how far that is from the last point (PPTX dLbl offset). */
type EndLabel = { series: number; text: string; y: number; dy: number };
type CartesianLayout = {
  scale: Scale; ticks: number[]; horiz: boolean;
  /** The plot area (inner, without axis labels), in px from the chart's top left. */
  left: number; top: number; right: number; base: number;
  /** Where bars start and the no-axis baseline sits: zero, or the axis end nearest it when the axis does not reach zero
   * (min above 0, max below 0), as PowerPoint's autoZero crossing; px along the value axis. */
  origin: number;
  band: number; mid: (i: number) => number; pos: (v: number) => number;
  ends: EndLabel[]; endX: number;
};

/** Pixels a unit of value takes along a bar or line chart's value axis as drawn (lint chart-scale compares charts by it). */
export const pxPerUnit = (c: ChartEl, theme?: Theme) => { const L = cartesianLayout(c, theme); return ((L.horiz ? L.right - L.left : L.base - L.top) || 0) / ((L.scale.max - L.scale.min) || 1); };
/** The value axis drawn: gridlines with tick labels (full), gridlines only (minimal), a baseline only (none). */
export const axisOf = (c: Pick<ChartEl, "axis">) => c.axis ?? "full";
/** The baseline's strength (muted) where a chart has no axis. */
export const BASELINE_OPACITY = 0.5;
/** `theme`: the deck's, for its body family's advances (end labels); without it the generic estimate. */
export function cartesianLayout(c: ChartEl, theme?: Theme): CartesianLayout {
  const scale = valueScale(c);
  const ticks = scaleTicks(scale);
  const horiz = c.kind === "bar" && !!c.horizontal;
  const bottom = c.h - CHART_PAD - (legendShown(c) ? LEGEND_H : 0);
  const F = chartFont(c), tw = (t: string) => chartTextW(t, F);
  const top = CHART_PAD + (c.labels && !horiz ? labelH(c) : 0);
  // Without tick labels the plot takes their room (a horizontal bar keeps its category names on the left).
  const ticked = axisOf(c) === "full";
  const left = Math.max(c.labelWidth ?? 0, CHART_PAD + (horiz || ticked ? Math.max(...(horiz ? c.categories : ticks.map((t) => chartValue(c, t))).map((s) => tw(s))) + CHART_PAD : 0));
  const valueW = c.labels && horiz ? Math.max(...c.series.flatMap((s) => s.values).map((v) => tw(labelValue(c, v)))) + 8 : 0;
  const n = c.categories.length, last = n - 1;
  const endText = directLabels(c) ? c.series.map((s, j) => (labelAt(c, j, last) ? `${s.name} ${labelValue(c, s.values[last])}` : s.name)) : [];
  const endW = endText.length ? Math.min(0.4 * c.w, Math.max(...endText.map((t) => endLabelW(t, F, theme && familyAdvances(theme.fonts.body))))) + END_GAP : 0;
  // End labels start END_GAP past the last point, which sits half a band in from the plot's right edge: only what the
  // names need beyond that half band is kept clear (right = A − (endW − band/2), band = (right − left)/n).
  const room = c.w - CHART_PAD - valueW, n2 = 2 * c.categories.length;
  const right = Math.max(left, endW > (room - left) / n2 ? ((room - endW - left / n2) * n2) / (n2 - 1) : room);
  const base = Math.max(top, bottom - (horiz && !ticked ? 0 : catH(c))); // clamp: tiny boxes give an empty plot, never negative sizes
  const span = horiz ? right - left : base - top;
  const pos = (v: number) => { const d = ((v - scale.min) / (scale.max - scale.min)) * span; return horiz ? left + d : base - d; };
  const band = (horiz ? base - top : right - left) / n;
  const mid = (i: number) => (horiz ? top : left) + band * (i + 0.5);
  // End labels nudged apart (at least one line between centres), kept inside the plot's height.
  const gap = F * 1.25;
  const order = endText.map((_, j) => j).sort((a, b) => pos(c.series[a].values[last]) - pos(c.series[b].values[last]));
  const ys: number[] = [];
  for (const j of order) ys[j] = Math.max(pos(c.series[j].values[last]), ...order.slice(0, order.indexOf(j)).map((p) => ys[p] + gap));
  const over = order.length ? ys[order.at(-1)!] - Math.max(base, top + gap * (order.length - 1)) : 0;
  if (over > 0) for (const j of order) ys[j] -= over;
  const ends = endText.map((text, j) => ({ series: j, text, y: ys[j], dy: ys[j] - pos(c.series[j].values[last]) }));
  return { scale, ticks, horiz, left, top, right, base, origin: pos(Math.min(scale.max, Math.max(scale.min, 0))), band, mid, pos, ends, endX: mid(last) + END_GAP };
}

/** Whether value label (series j, category i) is wanted: true labels, with several series, only what is highlighted. */
function labelAt(c: ChartEl, j: number, i: number): boolean {
  if (!c.labels || c.kind === "pie" || c.labels === "all") return !!c.labels;
  const many = c.series.length > 1, mode = highlightMode(c), last = c.categories.length - 1;
  const lit = mode === "series" ? c.highlight!.includes(c.series[j].name) : mode === "category" ? highlighted(c, i) : false;
  // ends: first, last (of every series) and what is highlighted; focus: the highlight only.
  if (c.labels === "ends") return i === 0 || i === last || lit;
  if (c.labels === "focus") return mode === "series" ? lit && i === last : mode === "category" ? lit : i === last;
  if (mode === "series") return lit;
  if (mode === "category") return !many || lit;
  return true;
}
/** Whether value labels are on some points only (PPTX: off for the series, on for those points). */
export const sparseLabels = (c: ChartEl) => c.labels === "ends" || c.labels === "focus";
/** Whether value label (series j, category i) shows: wanted, and not on the last point of a line that carries an end
 * label (the value joins that label). */
export const valueLabelShown = (c: ChartEl, j: number, i: number) => labelAt(c, j, i) && !(directLabels(c) && i === c.categories.length - 1);
/** A line's value label goes below its point when another series is higher at that category (two lines' labels
 * would otherwise collide); the top series' label stays above. */
const labelBelow = (c: ChartEl, j: number, i: number) => c.kind === "line" && c.series.some((s, k) => k !== j && (s.values[i] > c.series[j].values[i] || (s.values[i] === c.series[j].values[i] && k < j)));

/** The pie's circle: centre and radius, in px from the chart's top left. */
export function pieLayout(c: ChartEl) {
  const bottom = c.h - CHART_PAD - (legendShown(c) ? LEGEND_H : 0);
  const cx = c.w / 2, cy = (CHART_PAD + bottom) / 2;
  return { cx, cy, r: Math.max(0, Math.min(c.w - 2 * CHART_PAD, bottom - CHART_PAD) / 2) };
}

/** Legend entries (key + gap + name) laid out centred on one row at the foot: each entry's x and the row's width. */
export function legendLayout(c: ChartEl): { xs: number[]; width: number; y: number } {
  const names = c.kind === "pie" ? c.categories : c.series.map((s) => s.name);
  const widths = names.map((n) => 16 + chartTextW(n, chartFont(c)));
  const width = widths.reduce((a, b) => a + b, 0) + 16 * (names.length - 1);
  let x = (c.w - width) / 2;
  const xs = widths.map((w) => { const at = x; x += w + 16; return at; });
  return { xs, width, y: c.h - CHART_PAD - LEGEND_H / 2 };
}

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
/** The highlight after the categories or series change, as an update prop: unchanged (omitted), or the names still
 * present (null if none). `names` are the new names of what the highlight names (categories or series). */
const keepHighlight = (c: ChartEl, names: string[], renamed?: [string, string]) => {
  if (!c.highlight?.length) return {};
  const next = [...new Set(c.highlight.map((h) => (renamed && h === renamed[0] && !names.includes(h) ? renamed[1] : h)).filter((h) => names.includes(h)))];
  return JSON.stringify(next) === JSON.stringify(c.highlight) ? {} : { highlight: next.length ? next : null };
};
const bySeries = (c: ChartEl) => highlightMode(c) === "series";
export const renameCategory = (c: ChartEl, i: number, name: string) => {
  const categories = c.categories.map((x, k) => (k === i ? name : x));
  return valid(c, { categories, ...(!bySeries(c) && keepHighlight(c, categories, [c.categories[i], name])) });
};
export const setValue = (c: ChartEl, j: number, i: number, v: number) =>
  valid(c, mapSeries(c, (s, k) => (k === j ? { ...s, values: s.values.map((x, n) => (n === i ? v : x)) } : s)));
export const addCategory = (c: ChartEl) =>
  valid(c, { categories: [...c.categories, `Category ${c.categories.length + 1}`], ...mapSeries(c, (s) => ({ ...s, values: [...s.values, 0] })) });
export const removeCategory = (c: ChartEl, i: number) => {
  const categories = c.categories.filter((_, k) => k !== i);
  return valid(c, { categories, ...(!bySeries(c) && keepHighlight(c, categories)), ...mapSeries(c, (s) => ({ ...s, values: s.values.filter((_, k) => k !== i) })) });
};
export const renameSeries = (c: ChartEl, j: number, name: string) => {
  const { series } = mapSeries(c, (s, k) => (k === j ? { ...s, name } : s));
  return valid(c, { series, ...(bySeries(c) && keepHighlight(c, series.map((s) => s.name), [c.series[j].name, name])) });
};
export const setSeriesColor = (c: ChartEl, j: number, color: Color | undefined) =>
  valid(c, mapSeries(c, (s, k) => { if (k !== j) return s; const { color: _old, ...rest } = s; return color ? { ...rest, color } : rest; }));
export const addSeries = (c: ChartEl) => valid(c, { series: [...c.series, { name: `Series ${c.series.length + 1}`, values: c.categories.map(() => 0) }] });
export const removeSeries = (c: ChartEl, j: number) => {
  const series = c.series.filter((_, k) => k !== j);
  return valid(c, { series, ...(bySeries(c) && keepHighlight(c, series.map((s) => s.name))) });
};

// ---- where a line's value label sits, shared by the app (Chart.tsx) and the PPTX (c:dLblPos, c:manualLayout y) ----
/** Above (t) or below (b) the point, centred; or left (l) / right (r) of it, `dy` px off the point's height. */
type LabelPlace = { side: "t" | "b" | "l" | "r"; dy: number };
/** Label `place` of point (j, i): its anchor (x, y, text-anchor) and the box its text takes, in chart px. Above and below
 * clear the dot or, without one, the stroke's half width; a label beside the point sits in the corner the line leaves
 * free, its box's near corner that far plus 3px off the point both ways. The box is the estimated text width × font size. */
export function labelBox(c: ChartEl, L: CartesianLayout, j: number, i: number, place: LabelPlace, dot: boolean) {
  const v = c.series[j].values[i], px = L.mid(i), py = L.pos(v), w = chartTextW(labelValue(c, v), chartFont(c)), h = chartFont(c);
  const clear = Math.max(dot ? DOT_R : 0, lineWidth(c, j) / 2), { side, dy } = place;
  const y = side === "t" ? py - labelH(c) / 2 - clear : side === "b" ? py + labelH(c) / 2 + clear : py + dy;
  const x = side === "l" ? px - clear - 3 : side === "r" ? px + clear + 3 : px;
  const x0 = side === "l" ? x - w : side === "r" ? x : x - w / 2;
  return { x, y, anchor: side === "l" ? "end" as const : side === "r" ? "start" as const : "middle" as const, box: { x0, x1: x0 + w, y0: y - h / 2, y1: y + h / 2 } };
}
/** The two corner places of each side, above first: dy so the box clears the point by its dot or half stroke plus 3px. */
const beside = (c: ChartEl, j: number, dot: boolean, side: "l" | "r", up: boolean): LabelPlace => {
  const off = chartFont(c) / 2 + Math.max(dot ? DOT_R : 0, lineWidth(c, j) / 2) + 3;
  return { side, dy: up ? -off : off };
};
type Box = { x0: number; x1: number; y0: number; y1: number };
const boxDist = (b: Box, x: number, y: number) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
/** Whether label `place` of point (j, i) keeps 2px clear of the line's strokes into and out of the point (at their
 * width) and stays inside the plot's left edge and the chart box. */
export function labelClear(c: ChartEl, j: number, i: number, place: LabelPlace, L = cartesianLayout(c), dot = false): boolean {
  const { box } = labelBox(c, L, j, i, place, dot), vs = c.series[j].values, need = lineWidth(c, j) / 2 + 2;
  if (box.x0 < L.left || box.x1 > c.w || box.y0 < 0 || box.y1 > c.h) return false;
  const p = [L.mid(i), L.pos(vs[i])];
  // ponytail: sampled distance to each segment (64 steps), plenty at chart sizes; exact segment–box distance if it ever misses.
  return [i - 1, i + 1].filter((k) => k >= 0 && k < vs.length).every((k) => {
    const q = [L.mid(k), L.pos(vs[k])];
    return Array.from({ length: 65 }, (_, s) => s / 64).every((t) => boxDist(box, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) >= need);
  });
}
/** Where line `j`'s value label at category `i` goes: above its point, or below when another line is higher there
 * (labelBelow); when the line's own strokes cross that place (a steep run), beside the point in a corner on the same
 * side (above or below) that the strokes leave free; with one line, below or above the other way first. Unchanged
 * when nothing clears. `dot`: the point has a highlight marker. */
export function labelPlace(c: ChartEl, j: number, i: number, L = cartesianLayout(c), dot = false): LabelPlace {
  const below = labelBelow(c, j, i), pref: LabelPlace = { side: below ? "b" : "t", dy: 0 };
  const corners = (up: boolean) => (["l", "r"] as const).map((s) => beside(c, j, dot, s, up));
  const order = c.series.length > 1 ? [pref, ...corners(!below)]
    : [pref, { side: "b" as const, dy: 0 }, ...corners(true), ...corners(false)];
  return order.find((p) => labelClear(c, j, i, p, L, dot)) ?? pref;
}

const overlapping = (a: Box, b: Box, pad = 2) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
/** Whether `box` keeps 2px clear of every stroke of the other series (at their width). */
function othersClear(c: ChartEl, j: number, box: Box, L: CartesianLayout): boolean {
  return c.series.every((s, k) => k === j || s.values.every((v, m) => {
    if (m === s.values.length - 1) return true;
    const p = [L.mid(m), L.pos(v)], q = [L.mid(m + 1), L.pos(s.values[m + 1])], need = lineWidth(c, k) / 2 + 2;
    // ponytail: sampled like labelClear; a box far from the segment's span is skipped first.
    if (Math.max(p[0], q[0]) < box.x0 - need || Math.min(p[0], q[0]) > box.x1 + need) return true;
    return Array.from({ length: 65 }, (_, t) => t / 64).every((t) => boxDist(box, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) >= need);
  }));
}
/** Every line value label's place, or null where none is shown: the shown labels in order (the highlighted series'
 * last label first, then by series and category), each taking the first of its places (labelPlace's order, then the
 * other side and its corners) that clears its own strokes (labelClear), every other series' strokes and the labels
 * already placed (end labels included). A label no place clears is dropped, except that first one, which keeps
 * labelPlace's choice. The app and the PPTX both draw these. `dot(j, i)`: the point has a highlight marker. */
export function lineLabels(c: ChartEl, L: CartesianLayout, dot: (j: number, i: number) => boolean): (LabelPlace | null)[][] {
  const out: (LabelPlace | null)[][] = c.series.map((s) => s.values.map(() => null));
  if (c.kind !== "line") return out;
  const F = chartFont(c), placed: Box[] = L.ends.map((e) => ({ x0: L.endX, x1: L.endX + chartTextW(e.text, F), y0: e.y - F / 2, y1: e.y + F / 2 }));
  const shown = c.series.flatMap((s, j) => s.values.flatMap((_, i) => (valueLabelShown(c, j, i) ? [[j, i] as const] : [])));
  const lit = (j: number) => c.series.length === 1 || (highlightMode(c) === "series" && c.highlight!.includes(c.series[j].name));
  const keep = shown.filter(([j]) => lit(j)).at(-1);
  for (const pair of keep ? [keep, ...shown.filter((p) => p !== keep)] : shown) {
    const [j, i] = pair, d = dot(j, i), below = labelBelow(c, j, i), pref = labelPlace(c, j, i, L, d);
    const corners = (up: boolean) => (["l", "r"] as const).map((s) => beside(c, j, d, s, up));
    const places = [pref, { side: below ? "b" as const : "t" as const, dy: 0 }, ...corners(!below), { side: below ? "t" as const : "b" as const, dy: 0 }, ...corners(below)];
    const free = places.find((p) => {
      const { box } = labelBox(c, L, j, i, p, d);
      return labelClear(c, j, i, p, L, d) && othersClear(c, j, box, L) && !placed.some((b) => overlapping(b, box));
    });
    const at = free ?? (pair === keep ? pref : null);
    if (!at) continue;
    out[j][i] = at;
    placed.push(labelBox(c, L, j, i, at, d).box);
  }
  return out;
}
