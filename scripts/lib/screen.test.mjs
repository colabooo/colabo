import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { decodePng, findBox, gridSlidePoints, slidePoint } from "./screen.mjs";

// Encodes rows with every PNG filter in turn, so decoding has to undo each of them.
function encodePng(width, height, channels, pixel) {
  const raw = [], prev = Buffer.alloc(width * channels);
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(width * channels);
    for (let x = 0; x < width; x++) pixel(x, y).slice(0, channels).forEach((v, k) => { row[x * channels + k] = v; });
    const filter = y % 5, out = [filter];
    for (let i = 0; i < row.length; i++) {
      const a = i >= channels ? row[i - channels] : 0, b = y ? prev[i] : 0, c = y && i >= channels ? prev[i - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out.push((row[i] - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255);
    }
    raw.push(Buffer.from(out));
    row.copy(prev);
  }
  const chunk = (kind, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(kind, "latin1"), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = channels === 4 ? 6 : 2;
  const data = deflateSync(Buffer.concat(raw));
  // Two IDAT chunks, as encoders may split the stream.
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", data.subarray(0, 7)), chunk("IDAT", data.subarray(7)), chunk("IEND", Buffer.alloc(0))]);
}

const magenta = [255, 0, 255, 255];
// A 200 × 120 editor: grey canvas, a 128 × 72 slide at (40, 20) with a cursor over one corner,
// and a 32 × 18 thumbnail of it in the slide list.
const editor = (x, y) => {
  if (x >= 44 && x < 50 && y >= 22 && y < 30) return [20, 20, 20, 255];
  if (x >= 40 && x < 168 && y >= 20 && y < 92) return magenta;
  if (x >= 2 && x < 34 && y >= 4 && y < 22) return magenta;
  return [236, 236, 236, 255];
};

test("decodes RGBA and RGB PNGs through every filter", () => {
  for (const channels of [3, 4]) {
    const pixel = (x, y) => [(x * 7 + y) & 255, (y * 13) & 255, (x * y) & 255, 200];
    const { width, height, rgba } = decodePng(encodePng(9, 11, channels, pixel));
    assert.equal(width, 9); assert.equal(height, 11);
    for (let y = 0; y < 11; y++) for (let x = 0; x < 9; x++)
      assert.deepEqual([...rgba.subarray((y * 9 + x) * 4, (y * 9 + x) * 4 + 4)], [...pixel(x, y).slice(0, 3), channels === 4 ? 200 : 255]);
  }
});

test("finds the slide, not its thumbnail or what covers part of it", () => {
  const image = decodePng(encodePng(200, 120, 4, editor));
  assert.deepEqual(findBox(image, [255, 0, 255]), { x: 40, y: 20, w: 128, h: 72 });
  assert.equal(findBox(image, [0, 255, 0]), null);
});

test("maps slide px into the box", () => {
  const point = slidePoint({ x: 40, y: 20, w: 640, h: 360 });
  assert.deepEqual(point(0, 0), { x: 40, y: 20 });
  assert.deepEqual(point(1280, 720), { x: 680, y: 380 });
  assert.deepEqual(point(600, 445), { x: 340, y: 242.5 });
});

test("grid points land inside the first and second slide for wide and tall canvases", () => {
  // The app's fit: centre the rect with 40px around it.
  const fit = (w, h, cw, ch) => Math.min((cw - 80) / w, (ch - 80) / h);
  for (const [cw, ch] of [[1000, 856], [3600, 700], [600, 2000], [1500, 520]]) {
    const zoom = fit(1280, 720, cw, ch), gridZoom = fit(2640, 720, cw, ch);
    const box = { x: (cw - 1280 * zoom) / 2, y: (ch - 720 * zoom) / 2, w: 1280 * zoom, h: 720 * zoom };
    const plane = p => ({ x: (p.x - (cw - 2640 * gridZoom) / 2) / gridZoom, y: (p.y - (ch - 720 * gridZoom) / 2) / gridZoom });
    const [first, second] = gridSlidePoints(box).map(plane);
    assert.ok(first.x > 0 && first.x < 1280 && second.x > 1360 && second.x < 2640, `${cw}×${ch}: ${first.x}, ${second.x}`);
    assert.ok(Math.abs(first.y - 360) < 1e-9 && Math.abs(second.y - 360) < 1e-9);
  }
  // A canvas the slide fills by width puts them on the slide centres, as before.
  const box = { x: 40, y: 0, w: 920, h: 517.5 };
  const [first, second] = gridSlidePoints(box);
  assert.ok(Math.abs(second.x - first.x - 1360 * (920 / 2640)) < 1e-9);
});
