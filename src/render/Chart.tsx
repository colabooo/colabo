import { BAR_FILL, CHART_FONT, chartColors, DONUT_HOLE, fmtValue, highlighted, HIGHLIGHT_MARKER, legendShown, niceScale, pieSlices, receded, scaleTicks } from "../core/chart";
import { resolveColor, type ChartEl, type Theme } from "../core/model";

// Fixed sizes like PowerPoint chart text: they don't scale with the box.
const FONT = CHART_FONT, PAD = 8, LEGEND_H = 28, CAT_H = 24, LABEL_H = 20, LABEL_W = 40;
const DOT = Math.round(((HIGHLIGHT_MARKER * 4) / 3 / 2) * 1000) / 1000; // radius in px of the PPTX marker (pt diameter)
// ponytail: estimated text width (CJK ≈ 1em, other ≈ 0.6em); measure with canvas if labels clip.
const textW = (s: string) => [...s].reduce((w, ch) => w + (ch.codePointAt(0)! > 0x2e80 ? FONT : FONT * 0.6), 0);

export function Chart({ el, theme }: { el: ChartEl; theme: Theme }) {
  const colors = chartColors(el, theme).map((c) => resolveColor(theme, c));
  const tone = { muted: resolveColor(theme, "muted"), off: receded(theme), text: resolveColor(theme, "text"), bg: resolveColor(theme, "bg") };
  const legend = legendShown(el);
  const bottom = el.h - PAD - (legend ? LEGEND_H : 0);
  return (
    <svg width={el.w} height={el.h} style={{ position: "absolute", inset: 0, overflow: "visible" }} fontFamily={`${theme.fonts.body}, sans-serif`} fontSize={FONT}>
      {el.kind === "pie" ? <Pie el={el} colors={colors} tone={tone} bottom={bottom} /> : <Cartesian el={el} colors={colors} tone={tone} bottom={bottom} />}
      {/* A highlighted line chart draws its lines receded (as PowerPoint's legend keys show them). */}
      {legend && <Legend names={el.kind === "pie" ? el.categories : el.series.map((s) => s.name)} colors={el.kind === "line" && el.highlight?.length ? colors.map(() => tone.off) : colors} muted={tone.muted} y={el.h - PAD - LEGEND_H / 2} w={el.w} />}
    </svg>
  );
}

type Tone = { muted: string; off: string; text: string; bg: string };

function Cartesian({ el, colors, tone, bottom }: { el: ChartEl; colors: string[]; tone: Tone; bottom: number }) {
  const s = niceScale(el.series.flatMap((x) => x.values));
  const ticks = scaleTicks(s);
  const horiz = el.kind === "bar" && !!el.horizontal;
  const top = PAD + (el.labels && !horiz ? LABEL_H : 0);
  const left = PAD + Math.max(...(horiz ? el.categories : ticks.map(fmtValue)).map(textW)) + PAD;
  const right = Math.max(left, el.w - PAD - (el.labels && horiz ? LABEL_W : 0));
  const base = Math.max(top, bottom - CAT_H); // clamp: tiny boxes give an empty plot, never negative sizes
  const n = el.categories.length, k = el.series.length;
  const span = horiz ? right - left : base - top;
  const pos = (v: number) => { const d = ((v - s.min) / (s.max - s.min)) * span; return horiz ? left + d : base - d; };
  const band = (horiz ? base - top : right - left) / n;
  const mid = (i: number) => (horiz ? top : left) + band * (i + 0.5);
  const label = (x: number, y: number, v: number, anchor: "middle" | "start" | "end" = "middle") => (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="central" fill={tone.text}>{fmtValue(v)}</text>
  );
  return (
    <g>
      {ticks.map((t) => horiz ? (
        <g key={t}><line x1={pos(t)} x2={pos(t)} y1={top} y2={base} stroke={tone.muted} strokeOpacity={0.2} /><text x={pos(t)} y={base + CAT_H / 2} textAnchor="middle" dominantBaseline="central" fill={tone.muted}>{fmtValue(t)}</text></g>
      ) : (
        <g key={t}><line x1={left} x2={right} y1={pos(t)} y2={pos(t)} stroke={tone.muted} strokeOpacity={0.2} /><text x={left - PAD} y={pos(t)} textAnchor="end" dominantBaseline="central" fill={tone.muted}>{fmtValue(t)}</text></g>
      ))}
      {el.categories.map((c, i) => horiz
        ? <text key={i} x={left - PAD} y={mid(i)} textAnchor="end" dominantBaseline="central" fill={tone.muted}>{c}</text>
        : <text key={i} x={mid(i)} y={base + CAT_H / 2} textAnchor="middle" dominantBaseline="central" fill={tone.muted}>{c}</text>)}
      {el.kind === "bar"
        ? el.series.map((ser, j) => ser.values.map((v, i) => {
            const w = (band * BAR_FILL) / k, start = (horiz ? top : left) + band * i + (band * (1 - BAR_FILL)) / 2 + w * j;
            const a = pos(0), b = pos(v), lo = Math.min(a, b), size = Math.abs(b - a);
            return (
              <g key={`${j}:${i}`}>
                {horiz ? <rect data-bar="" x={lo} y={start} width={size} height={w} fill={highlighted(el, i) ? colors[j] : tone.off} /> : <rect data-bar="" x={start} y={lo} width={w} height={size} fill={highlighted(el, i) ? colors[j] : tone.off} />}
                {el.labels && (horiz
                  ? label(v < 0 ? lo - 4 : lo + size + 4, start + w / 2, v, v < 0 ? "end" : "start")
                  : label(start + w / 2, v < 0 ? lo + size + LABEL_H / 2 : lo - LABEL_H / 2, v))}
              </g>
            );
          }))
        : el.series.map((ser, j) => (
            <g key={j}>
              <polyline data-line="" points={ser.values.map((v, i) => `${mid(i)},${pos(v)}`).join(" ")} fill="none" stroke={el.highlight?.length ? tone.off : colors[j]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {el.highlight?.length
                ? ser.values.map((v, i) => highlighted(el, i) && <circle key={i} data-point="" cx={mid(i)} cy={pos(v)} r={DOT} fill={colors[j]} />)
                : n === 1 && <circle data-point="" cx={mid(0)} cy={pos(ser.values[0])} r={3} fill={colors[j]} />}
              {/* Above a highlight dot, as PowerPoint places a "t" label clear of the marker. */}
              {el.labels && ser.values.map((v, i) => <g key={i}>{label(mid(i), pos(v) - LABEL_H / 2 - (el.highlight?.length && highlighted(el, i) ? DOT : 0), v)}</g>)}
            </g>
          ))}
    </g>
  );
}

function slicePath(cx: number, cy: number, r: number, hole: number, start: number, end: number) {
  const e = Math.min(end, start + 359.99); // a full circle as an almost-closed arc
  const p = (deg: number, rad: number) => `${cx + rad * Math.sin((deg * Math.PI) / 180)} ${cy - rad * Math.cos((deg * Math.PI) / 180)}`;
  const large = e - start > 180 ? 1 : 0;
  const outer = `M${p(start, r)} A${r} ${r} 0 ${large} 1 ${p(e, r)}`;
  return hole > 0 ? `${outer} L${p(e, hole)} A${hole} ${hole} 0 ${large} 0 ${p(start, hole)} Z` : `${outer} L${cx} ${cy} Z`;
}

function Pie({ el, colors, tone, bottom }: { el: ChartEl; colors: string[]; tone: Tone; bottom: number }) {
  const cx = el.w / 2, cy = (PAD + bottom) / 2;
  const r = Math.max(0, Math.min(el.w - 2 * PAD, bottom - PAD) / 2), hole = el.donut ? r * DONUT_HOLE : 0;
  const values = el.series[0].values;
  return (
    <g>
      {pieSlices(values).map(({ start, end }, i) => {
        if (end <= start) return null;
        const at = ((start + end) / 2) * (Math.PI / 180), lr = hole ? (r + hole) / 2 : r * 0.6;
        return (
          <g key={i}>
            <path data-slice="" d={slicePath(cx, cy, r, hole, start, end)} fill={colors[i]} strokeWidth={2} style={{ stroke: `var(--slide-bg, ${tone.bg})` }} />
            {el.labels && <text x={cx + lr * Math.sin(at)} y={cy - lr * Math.cos(at)} textAnchor="middle" dominantBaseline="central" fill={tone.text}>{fmtValue(values[i])}</text>}
          </g>
        );
      })}
    </g>
  );
}

function Legend({ names, colors, muted, y, w }: { names: string[]; colors: string[]; muted: string; y: number; w: number }) {
  const widths = names.map((n) => 16 + textW(n));
  let x = (w - (widths.reduce((a, b) => a + b, 0) + 16 * (names.length - 1))) / 2;
  return (
    <g>
      {names.map((n, i) => {
        const at = x;
        x += widths[i] + 16;
        return (
          <g key={i} data-legend="">
            <rect x={at} y={y - 5} width={10} height={10} fill={colors[i]} />
            <text x={at + 16} y={y} dominantBaseline="central" fill={muted}>{n}</text>
          </g>
        );
      })}
    </g>
  );
}
