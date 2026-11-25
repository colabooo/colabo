import { NoticeError } from "../i18n";
import type { Deck } from "./model";
import { walk } from "./tree";

export const notAnImage = (detail: string) => new NoticeError(`not an image: ${detail}`, "notAnImage", { path: detail });
export const invalidImage = (detail: string) => new NoticeError(`invalid image: ${detail}`, "invalidImage");

export type ImageMime = "image/png" | "image/jpeg" | "image/gif";
/** `grid`: the picture's mean colours in 8 × 8 cells, row by row (#rrggbbaa), where the platform can decode it (lint
 * text-on-image reads what lies under text from it). `spread`: each cell's darkest and lightest few pixels ([p2, p98] by
 * luminance, #rrggbbaa): a lit window or a bird in a calm cell, which its mean averages away. */
export type Asset = { bytes: Uint8Array; mime: ImageMime; width: number; height: number; grid?: string[]; spread?: [string, string][];
  /** Each cell's edge texture (cellTexture): how strongly structure larger than a point (branches, window frames,
   * birds) crosses it, stars and grain aside. */
  texture?: number[] };
const GRID = 8;
/** The colours text over cell `k` of `a` (row by row) is checked against: the mean, and the spread's two ends. */
export const cellColours = (a: Asset, k: number): string[] => [a.grid![k], ...(a.spread?.[k] ?? [])];
const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
/** Each cell's [p2, p98] pixels by luminance, read from `d` (`n` × `n` RGBA, n a multiple of GRID). */
export function cellSpread(d: Uint8ClampedArray, n: number): [string, string][] {
  const m = n / GRID;
  return Array.from({ length: GRID * GRID }, (_, k) => {
    const px: number[] = [], cx = (k % GRID) * m, cy = Math.floor(k / GRID) * m;
    for (let y = cy; y < cy + m; y++) for (let x = cx; x < cx + m; x++) px.push((y * n + x) * 4);
    const lum = (i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    px.sort((a, b) => lum(a) - lum(b));
    const at = (q: number) => { const i = px[Math.min(px.length - 1, Math.floor(q * px.length))]; return `#${hex(d[i])}${hex(d[i + 1])}${hex(d[i + 2])}${hex(d[i + 3])}`; };
    return [at(0.02), at(0.98)];
  });
}
/** Each cell's edge texture (r4 A4, A12: the spread's range took a star field, and a photo credit over a dark ridge,
 * for a busy texture): the luminance drawn at `n` × `n` is median-filtered over 5 × 5 pixels, which removes points
 * (stars, specks) and keeps shapes as wide as a few pixels; the texture is the 90th percentile, over the cell, of the
 * change across 2 pixels (sideways plus down). A single edge (a horizon, a ridge) moves under a tenth of a cell's
 * pixels and stays low; branches, lit windows and a flock move many. */
export function cellTexture(d: Uint8ClampedArray, n: number): number[] {
  const L = new Float32Array(n * n), M = new Float32Array(n * n), w: number[] = [];
  for (let i = 0; i < n * n; i++) L[i] = 0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    w.length = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) w.push(L[Math.min(n - 1, Math.max(0, y + dy)) * n + Math.min(n - 1, Math.max(0, x + dx))]);
    w.sort((a, b) => a - b);
    M[y * n + x] = w[w.length >> 1];
  }
  const m = n / GRID;
  return Array.from({ length: GRID * GRID }, (_, k) => {
    const g: number[] = [], cx = (k % GRID) * m, cy = Math.floor(k / GRID) * m;
    for (let y = cy; y < cy + m; y++) for (let x = cx; x < cx + m; x++) {
      const at = M[y * n + x];
      g.push(Math.abs(M[y * n + Math.min(n - 1, x + 2)] - at) + Math.abs(M[Math.min(n - 1, y + 2) * n + x] - at));
    }
    g.sort((a, b) => a - b);
    return Math.round(g[Math.min(g.length - 1, Math.floor(0.9 * g.length))] * 10) / 10;
  });
}
/** The 8 × 8 cell means of an image, drawn at 64 × 64 first, and their spread (drawn at 512 × 512: a cell's 4096
 * pixels, so a lit window still shows); undefined without a DOM that decodes images. */
async function colourGrid(bytes: Uint8Array, mime: ImageMime): Promise<{ grid: string[]; spread: [string, string][]; texture: number[] } | undefined> {
  if (typeof document === "undefined" || typeof Image !== "function" || typeof URL.createObjectURL !== "function") return undefined;
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const n = GRID * 8, c = document.createElement("canvas");
    c.width = c.height = n;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, n, n);
    const d = ctx.getImageData(0, 0, n, n).data;
    const fine = document.createElement("canvas"), N = GRID * 64;
    fine.width = fine.height = N;
    const fx = fine.getContext("2d", { willReadFrequently: true });
    if (!fx) return undefined;
    fx.imageSmoothingQuality = "high";
    fx.drawImage(img, 0, 0, N, N);
    const fine512 = fx.getImageData(0, 0, N, N).data, spread = cellSpread(fine512, N), texture = cellTexture(fine512, N);
    const grid = Array.from({ length: GRID * GRID }, (_, k) => {
      const sum = [0, 0, 0, 0], cx = (k % GRID) * 8, cy = Math.floor(k / GRID) * 8;
      for (let y = cy; y < cy + 8; y++) for (let x = cx; x < cx + 8; x++) { const i = (y * n + x) * 4, a = d[i + 3]; sum[0] += d[i] * a; sum[1] += d[i + 1] * a; sum[2] += d[i + 2] * a; sum[3] += a; }
      return sum[3] ? `#${hex(sum[0] / sum[3])}${hex(sum[1] / sum[3])}${hex(sum[2] / sum[3])}${hex(sum[3] / 64)}` : "#00000000";
    });
    return { grid, spread, texture };
  } catch { return undefined; } finally { URL.revokeObjectURL(url); }
}
const assets = new Map<string, Asset>();
const urls = new Map<string, string>();
export const imageExt = (mime: ImageMime) => ({ "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif" })[mime];
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

export function imageMime(bytes: Uint8Array): ImageMime | "image/webp" {
  if (bytes.length >= 8 && bytes.subarray(0, 8).every((b, i) => b === [137,80,78,71,13,10,26,10][i])) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6))) return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  throw notAnImage("expected PNG, JPEG, GIF or WebP (SVG is not supported)");
}

const MAX_PIXELS = 100e6;

/** Read dimensions without a DOM, so archive loading and tests use the same validation as imports. */
export function inspectImage(bytes: Uint8Array): Omit<Asset, "bytes"> {
  const mime = imageMime(bytes);
  const bad = (): never => { throw invalidImage("damaged header or dimensions"); };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0;
  if (mime === "image/png") {
    if (bytes.length < 45 || view.getUint32(8) !== 13 || ascii(bytes, 12, 4) !== "IHDR") return bad();
    let at = 8, data = false, end = false;
    while (at + 12 <= bytes.length) {
      const n = view.getUint32(at), kind = ascii(bytes, at + 4, 4);
      if (at + 12 + n > bytes.length) return bad();
      if (crc32(bytes.subarray(at + 4, at + 8 + n)) !== view.getUint32(at + 8 + n)) return bad();
      if (kind === "IDAT") data = true;
      at += 12 + n;
      // Bytes after IEND (an exporter's padding, a CRLF) are not the image's; decoders ignore them (r3).
      if (kind === "IEND") { end = n === 0; break; }
    }
    if (!data || !end) return bad();
    width = view.getUint32(16); height = view.getUint32(20);
  } else if (mime === "image/gif") {
    if (bytes.length < 14 || bytes.at(-1) !== 59) return bad();
    width = view.getUint16(6, true); height = view.getUint16(8, true);
  } else if (mime === "image/jpeg") {
    // The size is the frame's (SOF), never Exif's (a downscaled export keeps the camera's 11462 × 5495 there, r3 A9).
    // The scan must be complete: an end-of-image marker after the start of scan, bytes after it allowed (r3: a valid
    // photo ending in FF D9 0D 0A was refused as damaged). In entropy-coded data FF is always followed by 00 or a
    // restart marker, so an FF D9 after the scan's start is its end.
    let at = 2, sos = 0;
    while (at + 4 <= bytes.length) {
      if (bytes[at++] !== 255) return bad();
      while (bytes[at] === 255) at++;
      const marker = bytes[at++];
      if (marker === 218) { sos = at; break; }
      if (marker === 217) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      if (at + 2 > bytes.length) return bad();
      const n = view.getUint16(at);
      if (n < 2 || at + n > bytes.length) return bad();
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) {
        if (n < 8) return bad();
        height = view.getUint16(at + 3); width = view.getUint16(at + 5);
      }
      at += n;
    }
    let eoi = bytes.length - 2;
    while (eoi > sos && !(bytes[eoi] === 255 && bytes[eoi + 1] === 217)) eoi--;
    if (!sos || eoi <= sos) return bad();
  } else return bad(); // WebP is converted to PNG by the DOM importer.
  if (!width || !height || width > 65535 || height > 65535) return bad();
  // A few KB can declare a huge canvas; decoding it (render, capture, export) would take 4 bytes per pixel.
  if (width * height > MAX_PIXELS) throw new Error(`image too large: ${width} × ${height} px is over ${MAX_PIXELS / 1e6} megapixels`);
  return { mime, width, height };
}

/** Validate and hash the whole batch before publishing any bytes (archive loading is atomic). */
export async function putAssets(inputs: { bytes: Uint8Array; id?: string }[]): Promise<string[]> {
  const prepared = await Promise.all(inputs.map(async ({ bytes, id }) => {
    const copy = new Uint8Array(bytes);
    const meta = inspectImage(copy);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
    const actual = "img_" + Array.from(digest.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
    if (id !== undefined && id !== actual) throw new Error(`invalid deck: asset hash mismatch ${id}`);
    const known = assets.get(actual);
    const colours = known ? (known.grid && { grid: known.grid, ...(known.spread && { spread: known.spread }), ...(known.texture && { texture: known.texture }) }) : await colourGrid(copy, meta.mime);
    return { id: actual, asset: { bytes: copy, ...meta, ...colours } };
  }));
  const pending = new Map<string, Asset>();
  for (const { id, asset } of prepared) {
    const old = assets.get(id) ?? pending.get(id);
    if (old && (old.bytes.length !== asset.bytes.length || !old.bytes.every((v, i) => v === asset.bytes[i]))) throw new Error(`image asset hash collision ${id}`);
    pending.set(id, asset);
  }
  for (const [id, asset] of pending) if (!assets.has(id)) assets.set(id, asset);
  return prepared.map((p) => p.id);
}
export const putAsset = async (bytes: Uint8Array) => (await putAssets([{ bytes }]))[0];
export const getAsset = (id: string) => assets.get(id);
/** Every asset held now (the deck's, its undo history's, the clipboard's, the component library's). */
export const assetIds = () => [...assets.keys()];
export function assetUrl(id: string): string {
  const asset = assets.get(id);
  if (!asset) throw new Error(`no image asset '${id}'`);
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([new Uint8Array(asset.bytes)], { type: asset.mime })));
  return urls.get(id)!;
}
const pins = new Set<ReadonlySet<string>>();
/** Keeps these assets whatever document is opened, until the returned function is called (a long export draws them). */
export function pinAssets(ids: string[]): () => void {
  const pin = new Set(ids);
  pins.add(pin);
  return () => void pins.delete(pin);
}

export function clearAssets(keep: ReadonlySet<string> = new Set()) {
  for (const id of assets.keys()) {
    if (keep.has(id) || [...pins].some((p) => p.has(id))) continue;
    const url = urls.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.delete(id); assets.delete(id);
  }
}

/** Ids of the image assets a deck uses, each once, nested groups included. */
export const referencedAssets = (deck: Deck): string[] => [...new Set(deck.slides.flatMap((s) => walk(s.elements).flatMap(({ el }) => el.type === "image" && el.assetId ? [el.assetId] : [])))];
