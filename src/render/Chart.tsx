import { barFill, sliceLabelColor, CHART_FONT, chartFont, axisOf, BASELINE_OPACITY, DONUT_HOLE, DOT_R as DOT, cartesianLayout, chartColors, chartPaint, chartValue, directLabels, labelValue, endLabelColor, labelBox, legendLayout, lineLabels, legendShown, pieLayout, pieSlices, valueLabelShown } from "../core/chart";
import { resolveColor, type ChartEl, type Theme } from "../core/model";

// Fixed sizes like PowerPoint chart text: they don't scale with the box. Geometry comes from core/chart, which the
// PPTX writes as the plot area's manual layout, so PowerPoint draws the same plot.
const LABEL_H = 24;

export function Chart({ el, theme }: { el: ChartEl; theme: Theme }) {
  const tone = { muted: resolveColor(theme, "muted"), text: resolveColor(theme, "text"), bg: resolveColor(theme, "bg") };
  const legend = legendShown(el);
  // Legend keys: pie slices, else each series' key (a short line for line charts, as PowerPoint draws them).
  const keys = el.kind === "pie" ? chartColors(el, theme).map((c) => resolveColor(theme, c)) : chartPaint(el, theme).map((p) => resolveColor(theme, p.key));
  return (
    <svg width={el.w} height={el.h} style={{ position: "absolute", inset: 0, overflow: "visible" }} fontFamily={`${theme.fonts.body}, sans-serif`} fontSize={chartFont(el)}>
      {el.kind === "pie" ? <Pie el={el} theme={theme} tone={tone} /> : <Cartesian el={el} theme={theme} tone={tone} />}
      {legend && <Legend el={el} colors={keys} muted={tone.muted} />}
    </svg>
  );
}

type Tone = { muted: string; text: string; bg: string };

function Cartesian({ el, theme, tone }: { el: ChartEl; theme: Theme; tone: Tone }) {
  const L = cartesianLayout(el, theme), { ticks, horiz, left, top, right, base, origin, band, mid, pos } = L;
  const lit = chartPaint(el, theme), paint = lit.map((p) => ({ line: resolveColor(theme, p.line), fill: (i: number) => resolveColor(theme, p.fill(i)), dot: p.dot, width: p.width }));
  const places = lineLabels(el, L, (j, i) => paint[j].dot(i)), fill = barFill(el, L, theme);
  const k = el.series.length, n = el.categories.length;
  const label = (x: number, y: number, v: number, anchor: "middle" | "start" | "end" = "middle") => (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="central" fill={tone.text}>{labelValue(el, v)}</text>
  );
  const axis = axisOf(el);
  return (
    <g>
      {/* No axis: one baseline at zero, or the axis end nearest it (PPTX: the category axis line). */}
      {axis === "none" && (horiz
        ? <line x1={origin} x2={origin} y1={top} y2={base} stroke={tone.muted} strokeOpacity={BASELINE_OPACITY} />
        : <line x1={left} x2={right} y1={origin} y2={origin} stroke={tone.muted} strokeOpacity={BASELINE_OPACITY} />)}
      {axis !== "none" && ticks.map((t) => horiz ? (
        <g key={t}><line x1={pos(t)} x2={pos(t)} y1={top} y2={base} stroke={tone.muted} strokeOpacity={0.2} />{axis === "full" && <text x={pos(t)} y={base + (14 * chartFont(el)) / CHART_FONT} textAnchor="middle" dominantBaseline="central" fill={tone.muted}>{chartValue(el, t)}</text>}</g>
      ) : (
        <g key={t}><line x1={left} x2={right} y1={pos(t)} y2={pos(t)} stroke={tone.muted} strokeOpacity={0.2} />{axis === "full" && <text x={left - 8} y={pos(t)} textAnchor="end" dominantBaseline="central" fill={tone.muted}>{chartValue(el, t)}</text>}</g>
      ))}
      {el.categories.map((c, i) => horiz
        ? <text key={i} x={left - 8} y={mid(i)} textAnchor="end" dominantBaseline="central" fill={tone.muted}>{c}</text>
        : <text key={i} x={mid(i)} y={base + (14 * chartFont(el)) / CHART_FONT} textAnchor="middle" dominantBaseline="central" fill={tone.muted}>{c}</text>)}
      {el.kind === "bar"
        ? el.series.map((ser, j) => ser.values.map((v, i) => {
            const w = (band * fill) / k, start = (horiz ? top : left) + band * i + (band * (1 - fill)) / 2 + w * j;
            const a = origin, b = pos(v), lo = Math.min(a, b), size = Math.abs(b - a);
            return (
              <g key={`${j}:${i}`}>
                {horiz ? <rect data-bar="" x={lo} y={start} width={size} height={w} fill={paint[j].fill(i)} /> : <rect data-bar="" x={start} y={lo} width={w} height={size} fill={paint[j].fill(i)} />}
                {valueLabelShown(el, j, i) && (horiz
                  ? label(v < 0 ? lo - 4 : lo + size + 4, start + w / 2, v, v < 0 ? "end" : "start")
                  : label(start + w / 2, v < 0 ? lo + size + (LABEL_H * chartFont(el)) / CHART_FONT / 2 : lo - (LABEL_H * chartFont(el)) / CHART_FONT / 2, v))}
              </g>
            );
          }))
        : el.series.map((ser, j) => (
            <g key={j}>
              <polyline data-line="" points={ser.values.map((v, i) => `${mid(i)},${pos(v)}`).join(" ")} fill="none" stroke={paint[j].line} strokeWidth={paint[j].width} strokeLinejoin="round" strokeLinecap="round" />
              {ser.values.map((v, i) => paint[j].dot(i) && <circle key={i} data-point="" cx={mid(i)} cy={pos(v)} r={DOT} fill={paint[j].fill(i)} />)}
              {n === 1 && !paint[j].dot(0) && <circle data-point="" cx={mid(0)} cy={pos(ser.values[0])} r={3} fill={paint[j].line} />}
              {/* Clear of the dot, the strokes and the other labels; dropped where nothing clears (lineLabels). */}
              {ser.values.map((v, i) => {
                const place = places[j][i];
                if (!place) return null;
                const at = labelBox(el, L, j, i, place, paint[j].dot(i));
                return <g key={i}>{label(at.x, at.y, v, at.anchor)}</g>;
              })}
            </g>
          ))}
      {directLabels(el) && L.ends.map((e) => (
        <text key={e.series} data-end-label="" x={L.endX} y={e.y} dominantBaseline="central" fill={resolveColor(theme, endLabelColor(el, lit, e.series))}>{e.text}</text>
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

function Pie({ el, theme, tone }: { el: ChartEl; theme: Theme; tone: Tone }) {
  const { cx, cy, r } = pieLayout(el), hole = el.donut ? r * DONUT_HOLE : 0;
  const colors = chartColors(el, theme).map((c) => resolveColor(theme, c));
  const values = el.series[0].values;
  return (
    <g>
      {pieSlices(values).map(({ start, end }, i) => {
        if (end <= start) return null;
        const at = ((start + end) / 2) * (Math.PI / 180), lr = hole ? (r + hole) / 2 : r * 0.6;
        return (
          <g key={i}>
            <path data-slice="" d={slicePath(cx, cy, r, hole, start, end)} fill={colors[i]} strokeWidth={2} style={{ stroke: `var(--slide-bg, ${tone.bg})` }} />
            {el.labels && <text x={cx + lr * Math.sin(at)} y={cy - lr * Math.cos(at)} textAnchor="middle" dominantBaseline="central" fill={tone[sliceLabelColor(theme, colors[i])]}>{labelValue(el, values[i])}</text>}
          </g>
        );
      })}
    </g>
  );
}

function Legend({ el, colors, muted }: { el: ChartEl; colors: string[]; muted: string }) {
  const names = el.kind === "pie" ? el.categories : el.series.map((s) => s.name);
  const { xs, y } = legendLayout(el);
  return (
    <g>
      {names.map((n, i) => (
        <g key={i} data-legend="">
          {el.kind === "line" ? <line x1={xs[i]} x2={xs[i] + 10} y1={y} y2={y} stroke={colors[i]} strokeWidth={2} /> : <rect x={xs[i]} y={y - 5} width={10} height={10} fill={colors[i]} />}
          <text x={xs[i] + 16} y={y} dominantBaseline="central" fill={muted}>{n}</text>
        </g>
      ))}
    </g>
  );
}
