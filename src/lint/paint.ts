import { HexColor, gradientOf, resolveColor, type Paint, type Element, type Slide, type Theme } from "../core/model";
import { RUN_SIZE } from "../core/textLayout";
import { runType } from "../fonts/registry";
import { contrastRatio, hue, luminance } from "../core/color";
import { paras, q } from "./common";

// Tokens resolve through the theme; anything else (e.g. "white") is not checkable. Shorthand (#rgb, #rgba) comes out
// long (#rrggbb, #rrggbbaa): the compositing below reads channels at fixed places.
export const hexOf = (theme: Theme, c: string) => {
  const v = resolveColor(theme, c);
  if (!HexColor.safeParse(v).success) return undefined;
  return v.length <= 5 ? `#${[...v.slice(1)].map((ch) => ch + ch).join("")}` : v;
};
/** The colours a paint shows (a gradient's stops, translucent ones over `under`, a hex); undefined when one is not
 * checkable (not a token or #hex, or translucent with nothing known under it). */
export function paintHexes(theme: Theme, p: Paint, under?: string): string[] | undefined {
  const g = gradientOf(theme, p);
  // A plain colour as before: its own alpha is not composited (contrastRatio ignores it).
  if (!g) { const hex = typeof p === "string" ? hexOf(theme, p) : undefined; return hex ? [hex] : undefined; }
  const stops = g.stops.map((s) => ({ c: s.color, a: s.alpha ?? 1 }));
  const out: string[] = [];
  for (const s of stops) {
    const hex = hexOf(theme, s.c);
    if (!hex) return undefined;
    const a = s.a * alphaOf(hex);
    if (a >= 1) { out.push(hex.slice(0, 7)); continue; }
    if (!under) return undefined;
    out.push(over(hex.slice(0, 7), a, under));
  }
  return out;
}
// #rgba / #rrggbbaa below full alpha lets what's behind show through.
export const alphaOf = (hex: string) => (hex.length === 5 ? parseInt(hex[4].repeat(2), 16) : hex.length === 9 ? parseInt(hex.slice(7), 16) : 255) / 255;
/** `hex` at alpha `a` composited over `under` (both #rrggbb). */
export const over = (hex: string, a: number, under: string) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");
const opaque = (hex: string) => (hex.length === 5 ? hex[4].repeat(2) : hex.length === 9 ? hex.slice(7) : "ff").toLowerCase() === "ff";
// What an element shows behind text: its raw fill when solid; null when it shows pixels we can't
// compute (an image, a translucent shape or alpha fill); undefined when it isn't a backdrop
// (lines, unfilled or non-hex-filled shapes, other types).
export const layer = (theme: Theme, el: Element): Paint | null | undefined => {
  if (el.type === "image") return null;
  if (el.type !== "shape" || el.geometry === "line" || el.fill === undefined) return undefined;
  const g = gradientOf(theme, el.fill);
  if (g) return g.stops.every((s) => (s.alpha ?? 1) >= 1 && opaque(hexOf(theme, s.color) ?? "#000")) && (el.opacity ?? 1) >= 1 ? el.fill : null;
  const hex = hexOf(theme, el.fill as string);
  if (!hex) return undefined;
  return opaque(hex) && (el.opacity ?? 1) >= 1 ? el.fill : null;
};

// The raw colour value behind the element: its own fill, else the topmost backdrop under its centre, else the slide
// background. null when that is an image or translucent layer: any ratio we printed would be wrong, so it's not checked.
function backdrop(theme: Theme, slide: Slide, els: Element[], i: number): Paint | null {
  const el = els[i];
  const own = layer(theme, el);
  if (own !== undefined) return own;
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  for (let j = i - 1; j >= 0; j--) {
    const s = els[j];
    const fill = layer(theme, s);
    if (fill !== undefined && cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h) return fill;
  }
  return slide.background;
}

// One warning per element: the run that misses its target by the widest margin.
export function contrast(theme: Theme, slide: Slide, els: Element[], i: number): string | undefined {
  const el = els[i];
  const bgRaw = backdrop(theme, slide, els, i);
  if (bgRaw === null) return undefined;
  // A gradient behind (or in) the text is checked stop by stop (rules.json contrast.text.min), its worst pair counts.
  const shown = (p: Paint) => (typeof p === "string" ? p : "gradient");
  const bgs = paintHexes(theme, bgRaw, paintHexes(theme, slide.background)?.[0]);
  const unchecked = (c: string) => `colour "${c}" on ${q(el)} is not a theme token or #hex; use a theme token or #hex so contrast can be checked`;
  if (!bgs) return unchecked(shown(bgRaw));
  let worst: { score: number; msg: string } | undefined;
  for (const r of paras(el).flatMap((p) => p.runs)) {
    if (!r.text.trim()) continue;
    const size = r.size ?? RUN_SIZE;
    const need = size >= 24 || (runType(r, theme).weight >= 700 && size >= 19) ? 3 : 4.5;
    const fgs = paintHexes(theme, r.color ?? "text", bgs[0]);
    if (!fgs) return unchecked(shown(r.color ?? "text"));
    for (const fg of fgs) for (const bg of bgs) {
    const ratio = contrastRatio(fg, bg);
    if (ratio >= need || (worst && ratio / need >= worst.score)) continue;
    // Floor so a 4.48 never prints as a passing 4.5.
    const shown = Math.floor(ratio * 10) / 10;
    worst = { score: ratio / need, msg: `contrast ${shown}:1 for ${q(el)} (${fg} on ${bg}); needs ${need === 3 ? "3.0" : need}:1 — ${luminance(fg) >= luminance(bg) ? "lighten" : "darken"} the text or change the background` };
    }
  }
  return worst?.msg;
}

export const isPurple = (hex: string | undefined) => {
  if (!hex) return false;
  const { h, s, l } = hue(hex);
  return h >= 235 && h <= 290 && s >= 35 && l >= 25 && l <= 75;
};
export const PURPLE = "purple/indigo reads as the default AI look; pick a hue tied to the subject";

export const isGradient = (theme: Theme, p: Paint | undefined) => !!gradientOf(theme, p);

/** A gradient's colour and alpha at a point of its box, as cssGradient draws it: linear along the angle; radial a circle
 * out to the farthest corner, in an ellipse shape the ellipse through the corners (nothing shows past the shape's edge,
 * 1/√2 of the way). Before the first stop and past the last, that stop's colour. */
export function gradientAt(theme: Theme, g: NonNullable<ReturnType<typeof gradientOf>>, box: { x: number; y: number; w: number; h: number; geometry?: string }, x: number, y: number) {
  const dx = x - (box.x + box.w / 2), dy = y - (box.y + box.h / 2);
  let t: number;
  if (g.kind === "radial") {
    const ellipse = box.geometry === "ellipse";
    t = ellipse ? Math.hypot(dx / (box.w / Math.SQRT2 || 1), dy / (box.h / Math.SQRT2 || 1)) : Math.hypot(dx, dy) / (Math.hypot(box.w, box.h) / 2 || 1);
    if (ellipse && t > Math.SQRT1_2) return { hex: "#000000", alpha: 0 };
  } else {
    const a = ((90 - (g.angle ?? 0)) * Math.PI) / 180, sx = Math.sin(a), sy = -Math.cos(a);
    t = (dx * sx + dy * sy) / (Math.abs(box.w * sx) + Math.abs(box.h * sy) || 1) + 0.5;
  }
  const s = [...g.stops].sort((p, q) => p.pos - q.pos), k = Math.max(0, Math.min(1, t));
  const j = s.findIndex((p) => p.pos >= k), b = s[j < 0 ? s.length - 1 : j], a0 = s[j < 0 ? s.length - 1 : Math.max(0, j - 1)];
  const f = b.pos === a0.pos ? 0 : (k - a0.pos) / (b.pos - a0.pos);
  const ca = hexOf(theme, a0.color) ?? "#000000", cb = hexOf(theme, b.color) ?? "#000000";
  return { hex: over(cb.slice(0, 7), f, ca.slice(0, 7)), alpha: (a0.alpha ?? 1) * alphaOf(ca) * (1 - f) + (b.alpha ?? 1) * alphaOf(cb) * f };
}
