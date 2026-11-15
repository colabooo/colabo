import type { ImageEl } from "./model";

/** ECMA-376 §20.1.8.55 srcRect: positive values crop, negative values add transparent source area.
 * Cover removes equal source fractions on the overflowing axis; contain extends the other axis.
 * §20.1.8.30 fillRect remains zero: the resulting source rectangle stretches to the element box. */
export function imageSourceRect(e: Pick<ImageEl, "w" | "h" | "fit" | "crop">, asset: { width: number; height: number }) {
  const c = { l:0, t:0, r:0, b:0, ...e.crop };
  if (e.fit === "fill" || !e.w || !e.h) return c;
  const sw = 1-c.l-c.r, sh = 1-c.t-c.b;
  const sx = e.w / (asset.width * sw), sy = e.h / (asset.height * sh);
  const scale = e.fit === "cover" ? Math.max(sx,sy) : Math.min(sx,sy);
  const dx = (sw-e.w/(asset.width*scale))/2, dy = (sh-e.h/(asset.height*scale))/2;
  return {l:c.l+dx,t:c.t+dy,r:c.r+dx,b:c.b+dy};
}
