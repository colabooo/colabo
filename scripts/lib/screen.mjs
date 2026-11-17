// Pure helpers that let the smoke find the slide in a `screenshot` instead of copying the
// editor layout: decode the PNG, find a solid colour box, turn it into slide → viewport points.
import { inflateSync } from "node:zlib";

/** 8-bit, non-interlaced RGB or RGBA PNG → { width, height, rgba }. */
export function decodePng(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  const [depth, type, , , interlace] = png.subarray(24, 29);
  const channels = { 2: 3, 6: 4 }[type];
  if (depth !== 8 || !channels || interlace) throw Error(`unsupported PNG (depth ${depth}, colour type ${type}, interlace ${interlace})`);
  const idat = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at), kind = png.toString("latin1", at + 4, at + 8);
    if (kind === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels, rows = Buffer.alloc(stride * height), rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? rows[y * stride + i - channels] : 0;
      const b = y ? rows[(y - 1) * stride + i] : 0;
      const c = y && i >= channels ? rows[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      if (predictor === undefined) throw Error(`bad PNG filter ${filter}`);
      rows[y * stride + i] = (line[i] + predictor) & 255;
    }
    for (let x = 0; x < width; x++) {
      rows.copy(rgba, (y * width + x) * 4, y * stride + x * channels, y * stride + x * channels + 3);
      rgba[(y * width + x) * 4 + 3] = channels === 4 ? rows[y * stride + x * channels + 3] : 255;
    }
  }
  return { width, height, rgba };
}

/** Viewport box of the largest run of `color` ([r, g, b]) per row and per column; null when absent.
 * Taking the longest run skips smaller copies (slide thumbnails) and anything drawn over part of the box. */
export function findBox({ width, height, rgba }, color) {
  const hit = (x, y) => color.every((v, k) => Math.abs(rgba[(y * width + x) * 4 + k] - v) <= 8);
  const longest = (count, length, at) => {
    let best = null;
    for (let line = 0; line < count; line++)
      for (let i = 0, start = -1; i <= length; i++) {
        if (i < length && at(line, i)) { if (start < 0) start = i; continue; }
        if (start >= 0 && (!best || i - start > best.end - best.start)) best = { start, end: i };
        start = -1;
      }
    return best;
  };
  const across = longest(height, width, (y, x) => hit(x, y)), down = longest(width, height, (x, y) => hit(x, y));
  return across && down ? { x: across.start, y: down.start, w: across.end - across.start, h: down.end - down.start } : null;
}

/** Slide px → viewport point for the 1280 × 720 slide shown at `box`. */
export const slidePoint = box => (x, y) => ({ x: box.x + (x * box.w) / 1280, y: box.y + (y * box.h) / 720 });

/** Points on the first and second slide once grid view fits its two-slide row (2 × 1280 + 80 gap,
 * so 2640 × 720) into the canvas that fitted one slide at `box`. Both fits centre on the same spot,
 * and the grid zoom lies between box.w / 2640 and the slide zoom, so these land inside each slide. */
export function gridSlidePoints(box) {
  const x = box.x + box.w / 2, y = box.y + box.h / 2, offset = (680 * box.w) / 2640;
  return [{ x: x - offset, y }, { x: x + offset, y }];
}
