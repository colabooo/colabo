// Pure snapping and distance measurement in slide px. Rotated elements come in as their aabb().
import { handleDir, type Box, type Handle } from "./geometry";

/** Alignment guide (no gap): a line at `axis` = at, spanning from..to on the other axis.
 * Gap marker (gap set): a segment from..to along `axis`, drawn at `at` on the other axis. */
export type Guide = { axis: "x" | "y"; at: number; from: number; to: number; gap?: number };
type Axis = Guide["axis"];
type Cand = { d: number; guides: (m: Box) => Guide[] };
export type Snap = { dx: number; dy: number; guides: Guide[] };

const other = (a: Axis): Axis => (a === "x" ? "y" : "x");
const lo = (b: Box, a: Axis) => b[a];
const len = (b: Box, a: Axis) => (a === "x" ? b.w : b.h);
const hi = (b: Box, a: Axis) => lo(b, a) + len(b, a);
const mid = (b: Box, a: Axis) => lo(b, a) + len(b, a) / 2;

// The box's `lines` meeting any left / centre / right (top / middle / bottom) of `targets`.
function align(lines: number[], targets: Box[], a: Axis): Cand[] {
  const c = other(a);
  return targets.flatMap((t) =>
    [lo(t, a), mid(t, a), hi(t, a)].flatMap((at) =>
      lines.map((l) => ({
        d: at - l,
        guides: (m: Box) => [{ axis: a, at, from: Math.min(lo(m, c), lo(t, c)), to: Math.max(hi(m, c), hi(t, c)) }],
      })),
    ),
  );
}

// Equal spacing with two neighbours in the same row (column): between them, or repeating their gap on either side.
// Repeats go outward only from the end pairs, so a repeated gap never lands on a third box of the row.
function spacing(m: Box, others: Box[], a: Axis): Cand[] {
  const c = other(a);
  const row = others.filter((o) => lo(o, c) < hi(m, c) && hi(o, c) > lo(m, c)).sort((p, q) => lo(p, a) - lo(q, a));
  const seg = (from: number, to: number, gap: number) => (n: Box): Guide => ({ axis: a, at: mid(n, c), from, to, gap });
  const out: Cand[] = [];
  for (let i = 0; i + 1 < row.length; i++) {
    const A = row[i], B = row[i + 1], gap = lo(B, a) - hi(A, a);
    if (gap < 0) continue;
    const s = (gap - len(m, a)) / 2;
    if (s >= 0) out.push({ d: hi(A, a) + s - lo(m, a), guides: (n) => [seg(hi(A, a), lo(n, a), s)(n), seg(hi(n, a), lo(B, a), s)(n)] });
    if (i + 2 === row.length) out.push({ d: hi(B, a) + gap - lo(m, a), guides: (n) => [seg(hi(A, a), lo(B, a), gap)(n), seg(hi(B, a), lo(n, a), gap)(n)] });
    if (i === 0) out.push({ d: lo(A, a) - gap - hi(m, a), guides: (n) => [seg(hi(n, a), lo(A, a), gap)(n), seg(hi(A, a), lo(B, a), gap)(n)] });
  }
  return out;
}

const best = (cands: Cand[], t: number) =>
  cands.reduce<Cand | null>((b, c) => (Math.abs(c.d) <= t && (!b || Math.abs(c.d) < Math.abs(b.d)) ? c : b), null);

/** Offset that snaps `moving` to the nearest line or equal-spacing spot per axis, within `threshold`. */
export function snapMove(moving: Box, others: Box[], slide: Box, threshold: number): Snap {
  const pick = (a: Axis) =>
    best([...align([lo(moving, a), mid(moving, a), hi(moving, a)], [...others, slide], a), ...spacing(moving, others, a)], threshold);
  const cx = pick("x"), cy = pick("y");
  const dx = cx?.d ?? 0, dy = cy?.d ?? 0;
  const m = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return { dx, dy, guides: [...(cx?.guides(m) ?? []), ...(cy?.guides(m) ?? [])] };
}

/** Offset for the edges `handle` moves (others stay put), snapped to element and slide lines. */
export function snapResize(box: Box, handle: Handle, others: Box[], slide: Box, threshold: number): Snap {
  const dir = handleDir(handle);
  const pick = (a: Axis, k: number) => (k ? best(align([k < 0 ? lo(box, a) : hi(box, a)], [...others, slide], a), threshold) : null);
  const cx = pick("x", dir.x), cy = pick("y", dir.y);
  const dx = cx?.d ?? 0, dy = cy?.d ?? 0;
  const m = {
    x: box.x + (dir.x < 0 ? dx : 0),
    y: box.y + (dir.y < 0 ? dy : 0),
    w: box.w + dir.x * dx,
    h: box.h + dir.y * dy,
  };
  return { dx, dy, guides: [...(cx?.guides(m) ?? []), ...(cy?.guides(m) ?? [])] };
}

/** The guides still true for the final `box`: gap markers, and alignment lines on one of its edges or centres
 * (a keep-ratio resize or a Shift square can pull a snapped edge back off its line). */
export const trueGuides = (guides: Guide[], box: Box) =>
  guides.filter((g) => g.gap !== undefined || [lo(box, g.axis), mid(box, g.axis), hi(box, g.axis)].some((v) => Math.abs(v - g.at) < 1e-6));

/** Distance lines from `a` (the selection) to `b` (hovered element or the slide): the gap when they are apart on
 * an axis, otherwise the offsets between matching sides (inner margins when one holds the other). Lines sit at the
 * middle of the boxes' overlap on the other axis, or at a's centre when they do not overlap there. */
export function measure(a: Box, b: Box): Guide[] {
  return (["x", "y"] as const).flatMap((ax) => {
    const c = other(ax), o0 = Math.max(lo(a, c), lo(b, c)), o1 = Math.min(hi(a, c), hi(b, c));
    const at = o0 < o1 ? (o0 + o1) / 2 : mid(a, c);
    const line = (p: number, q: number): Guide[] => (p === q ? [] : [{ axis: ax, at, from: Math.min(p, q), to: Math.max(p, q), gap: Math.abs(q - p) }]);
    if (lo(b, ax) >= hi(a, ax)) return line(hi(a, ax), lo(b, ax));
    if (hi(b, ax) <= lo(a, ax)) return line(hi(b, ax), lo(a, ax));
    return [...line(lo(a, ax), lo(b, ax)), ...line(hi(a, ax), hi(b, ax))];
  });
}
