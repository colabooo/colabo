import type { ImageEl } from "./model";

type ImageBox = Pick<ImageEl, "w" | "h" | "fit" | "crop" | "radius" | "mask" | "stroke">;
type ImageSize = { width: number; height: number };
// Contain drawn as the fitted picture in its own box: with a crop, and with corners, a mask or a stroke, which belong on
// the picture shown, not on the letterbox around it (LibreOffice also ignores negative srcRect on a shaped picture).
const croppedContain = (e: ImageBox) => e.fit === "contain" && (Object.values(e.crop ?? {}).some((v) => v > 0) || !!e.radius || !!e.mask || !!e.stroke);

/** A single srcRect cannot both clip explicit crop and add contain padding without exposing cropped
 * pixels. Keep the crop and place the cropped picture in a smaller, centred box (same rotation centre). */
export function imageContentBox(e: ImageBox, asset: ImageSize) {
  if (!croppedContain(e) || !e.w || !e.h) return { x: 0, y: 0, w: e.w, h: e.h };
  const c = { l: 0, t: 0, r: 0, b: 0, ...e.crop };
  const width = asset.width * (1 - c.l - c.r), height = asset.height * (1 - c.t - c.b);
  const scale = Math.min(e.w / width, e.h / height);
  const w = width * scale, h = height * scale;
  return { x: (e.w - w) / 2, y: (e.h - h) / 2, w, h };
}

/** ECMA-376 §20.1.8.55 srcRect: positive values crop, negative values add transparent source area.
 * Cover removes equal source fractions on the overflowing axis; contain extends the other axis.
 * §20.1.8.30 fillRect remains zero: the source rectangle stretches to imageContentBox.
 * Cropped contain preserves explicit crop here and uses imageContentBox for its padding. */
export function imageSourceRect(e: ImageBox, asset: ImageSize) {
  const c = { l:0, t:0, r:0, b:0, ...e.crop };
  if (e.fit === "fill" || croppedContain(e) || !e.w || !e.h) return c;
  const sw = 1-c.l-c.r, sh = 1-c.t-c.b;
  const sx = e.w / (asset.width * sw), sy = e.h / (asset.height * sh);
  const scale = e.fit === "cover" ? Math.max(sx,sy) : Math.min(sx,sy);
  const dx = (sw-e.w/(asset.width*scale))/2, dy = (sh-e.h/(asset.height*scale))/2;
  return {l:c.l+dx,t:c.t+dy,r:c.r+dx,b:c.b+dy};
}
