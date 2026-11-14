// The only place that converts between screen px (relative to the canvas) and slide/plane px.
// screen = slide × zoom + (x, y)
import { SLIDE_H, SLIDE_W } from "../core/model";

export type View = { zoom: number; x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 64;
const clamp = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const toSlide = (v: View, sx: number, sy: number) => ({ x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom });
export const toScreen = (v: View, x: number, y: number) => ({ x: x * v.zoom + v.x, y: y * v.zoom + v.y });

// Zoom by `factor` keeping the slide point under screen (sx, sy) fixed.
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const zoom = clamp(v.zoom * factor);
  const p = toSlide(v, sx, sy);
  return { zoom, x: sx - p.x * zoom, y: sy - p.y * zoom };
}

// Centre `rect` in a viewW × viewH canvas with `pad` px around it.
export function fit(rect: Rect, viewW: number, viewH: number, pad = 40): View {
  const zoom = clamp(Math.min((viewW - 2 * pad) / rect.w, (viewH - 2 * pad) / rect.h));
  return { zoom, x: (viewW - rect.w * zoom) / 2 - rect.x * zoom, y: (viewH - rect.h * zoom) / 2 - rect.y * zoom };
}

// Smallest pan that brings `rect` inside the canvas less `margin`; the same view when it already is.
export function ensureVisible(v: View, rect: Rect, viewW: number, viewH: number, margin: number): View {
  const shift = (lo: number, hi: number, size: number) => {
    const min = margin, max = size - margin;
    if (hi - lo > max - min) return lo > min ? min - lo : hi < max ? max - hi : 0;
    return lo < min ? min - lo : hi > max ? max - hi : 0;
  };
  const a = toScreen(v, rect.x, rect.y);
  const dx = shift(a.x, a.x + rect.w * v.zoom, viewW);
  const dy = shift(a.y, a.y + rect.h * v.zoom, viewH);
  return dx || dy ? { zoom: v.zoom, x: v.x + dx, y: v.y + dy } : v;
}

export function bounds(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  const r = Math.max(...rects.map((r) => r.x + r.w)), b = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: r - x, h: b - y };
}

// Grid view: every slide on one plane, 4 columns, 80px apart, from the top left.
const COLS = 4, GAP = 80;
export const gridRect = (i: number): Rect => ({ x: (i % COLS) * (SLIDE_W + GAP), y: Math.floor(i / COLS) * (SLIDE_H + GAP), w: SLIDE_W, h: SLIDE_H });
export const gridBounds = (n: number) => bounds([gridRect(0), gridRect(Math.min(n, COLS) - 1), gridRect(n - 1)]);
// Slot whose cell (gap split evenly) holds plane point (x, y), clamped to 0..n-1.
export function gridIndexAt(x: number, y: number, n: number) {
  const col = Math.min(COLS - 1, Math.max(0, Math.floor((x + GAP / 2) / (SLIDE_W + GAP))));
  const row = Math.max(0, Math.floor((y + GAP / 2) / (SLIDE_H + GAP)));
  return Math.min(n - 1, row * COLS + col);
}
