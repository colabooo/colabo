// Pure box geometry in slide px. Boxes rotate about their centre (CSS rotate), angles in degrees.
import { bounds } from "./viewport";

export type Box = { x: number; y: number; w: number; h: number };
export type Pt = { x: number; y: number };
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

const rad = (deg: number) => (deg * Math.PI) / 180;
const turn = (p: Pt, deg: number): Pt => {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
export const centre = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const normalize = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const snap = (deg: number, step: number) => Math.round(deg / step) * step;
// Handle direction: -1 west/north, 1 east/south, 0 along the middle.
export const handleDir = (h: Handle) => ({ x: h.includes("w") ? -1 : h.includes("e") ? 1 : 0, y: h.includes("n") ? -1 : h.includes("s") ? 1 : 0 });

/** A line from p0 to p1 as a zero-height box rotated about its centre (lines have no negative sizes). */
export function lineBox(p0: Pt, p1: Pt): Box & { rotation: number } {
  const w = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
  const cx = (p0.x + p1.x) / 2, cy = (p0.y + p1.y) / 2;
  return { x: cx - w / 2, y: cy, w, h: 0, rotation: (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI };
}

/** `to` moved onto the nearest 45° ray from `from`, keeping its distance. */
export function snap45(from: Pt, to: Pt): Pt {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const a = rad(snap((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI, 45));
  return { x: from.x + len * Math.cos(a), y: from.y + len * Math.sin(a) };
}

/** Resize by dragging `handle` by (dx, dy) screen-aligned slide px. The opposite corner or edge (or the centre
 * with fromCenter) keeps its place on screen. A line's nw / se handles are its two end points; keepRatio
 * (Shift) snaps the moved end to 45° and the result carries the new rotation. */
export function resizeBox(
  box: Box,
  rotation: number,
  handle: Handle,
  dx: number,
  dy: number,
  { keepRatio = false, fromCenter = false, line = false }: { keepRatio?: boolean; fromCenter?: boolean; line?: boolean },
): Box & { rotation?: number } {
  const c = centre(box);
  if (line) {
    const end = (k: number) => {
      const p = turn({ x: (k * box.w) / 2, y: (k * box.h) / 2 }, rotation);
      return { x: c.x + p.x, y: c.y + p.y };
    };
    const [fixed, moving] = handle === "nw" ? [end(1), end(-1)] : [end(-1), end(1)];
    const moved = { x: moving.x + dx, y: moving.y + dy };
    const m = keepRatio ? snap45(fixed, moved) : moved;
    return handle === "nw" ? lineBox(m, fixed) : lineBox(fixed, m);
  }
  const d = handleDir(handle);
  const l = turn({ x: dx, y: dy }, -rotation);
  const k = fromCenter ? 2 : 1;
  let w = Math.max(1, box.w + d.x * l.x * k);
  let h = Math.max(1, box.h + d.y * l.y * k);
  if (keepRatio && box.w > 0 && box.h > 0) {
    const s = !d.x ? h / box.h : !d.y ? w / box.w : Math.max(w / box.w, h / box.h);
    w = Math.max(1, box.w * s);
    h = Math.max(1, box.h * s);
  }
  // New centre in the element frame: the anchor (opposite side, or centre) plus half the new size.
  const off = fromCenter ? { x: 0, y: 0 } : turn({ x: (d.x * (w - box.w)) / 2, y: (d.y * (h - box.h)) / 2 }, rotation);
  return { x: c.x + off.x - w / 2, y: c.y + off.y - h / 2, w, h };
}

/** Angle (deg) of `p` seen from the box centre. */
export const angleAt = (box: Box, p: Pt) => {
  const c = centre(box);
  return (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
};

/** Rotation while dragging: `startAngle` is angleAt(box, start pointer) minus the rotation at the start. */
export function rotateBy(box: Box, startAngle: number, pointer: Pt, shift: boolean): number {
  const a = angleAt(box, pointer) - startAngle;
  return normalize(shift ? snap(a, 15) : a) + 0; // + 0 turns -0 into 0
}

export const unionBox = (boxes: Box[]): Box => bounds(boxes);

/** Each box placed and sized proportionally when its union `from` becomes `to` (multi-select resize). */
export function scaleBoxes(boxes: Box[], from: Box, to: Box): Box[] {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  return boxes.map((b) => ({ x: to.x + (b.x - from.x) * sx, y: to.y + (b.y - from.y) * sy, w: b.w * sx, h: b.h * sy }));
}

/** Does the axis-aligned `rect` touch the box rotated by `rotation`? Separating-axis test on both rectangles. */
export function intersects(rect: Box, box: Box, rotation: number): boolean {
  const c = centre(box);
  const poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([fx, fy]) => {
    const p = turn({ x: (fx * box.w) / 2, y: (fy * box.h) / 2 }, rotation);
    return { x: c.x + p.x, y: c.y + p.y };
  });
  const r = [{ x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y }, { x: rect.x + rect.w, y: rect.y + rect.h }, { x: rect.x, y: rect.y + rect.h }];
  const axes = [{ x: 1, y: 0 }, { x: 0, y: 1 }, turn({ x: 1, y: 0 }, rotation), turn({ x: 0, y: 1 }, rotation)];
  return axes.every((a) => {
    const span = (ps: Pt[]) => {
      const v = ps.map((p) => p.x * a.x + p.y * a.y);
      return [Math.min(...v), Math.max(...v)];
    };
    const [a0, a1] = span(poly), [b0, b1] = span(r);
    return a1 >= b0 && b1 >= a0;
  });
}

/** Axis-aligned bounding box of `box` rotated about its centre; what snapping and measuring use. */
export function aabb(box: Box, rotation = 0): Box {
  const { x, y, w, h } = box;
  if (!rotation) return { x, y, w, h };
  const c = Math.abs(Math.cos(rad(rotation))), s = Math.abs(Math.sin(rad(rotation)));
  const bw = w * c + h * s, bh = w * s + h * c, m = centre(box);
  return { x: m.x - bw / 2, y: m.y - bh / 2, w: bw, h: bh };
}
