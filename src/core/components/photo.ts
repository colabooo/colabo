// Words over a photo: the scrim that keeps them readable, how busy the photo is under them, and the calmest crop.
import { cellColours, getAsset, type Asset } from "../assets";
import { imageSourceRect } from "../image";
import { contrastRatio } from "../../lint/color";
import { shade } from "../tint";
import { resolveColor, slotOf, type Element, type Gradient, type ImageEl, type ShapeEl, type TextEl, type Theme } from "../model";
import { RUN_SIZE } from "../textLayout";
import { runType } from "../../fonts/registry";
import { num as kbNum } from "../../kb";

const hex6 = (c: string) => (c.length <= 5 ? `#${[...c.slice(1, 4)].map((h) => h + h).join("")}` : c.slice(0, 7));
/** `top` at alpha `a` over `under` (#rrggbb). */
const overHex = (top: string, a: number, under: string) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");
/** The three stops (y 0, 0.5, 1) of a scrim meeting every point's need (`y` 0–1 down the photo, alpha `a`). */
export function scrimStops(need: { y: number; a: number }[]): number[] {
  // The middle stop sets the other two: each end stop is the least that meets its half's points along a straight line,
  // both raised together while the line bends more than SCRIM_BEND at the middle.
  const ends = (s1: number) => {
    let s0 = 0, s2 = 0;
    for (const { y, a } of need) {
      if (y <= 0.5) { const t = y / 0.5; if (t < 1) s0 = Math.max(s0, (a - s1 * t) / (1 - t)); else if (s1 < a - 1e-9) return null; }
      if (y >= 0.5) { const t = (y - 0.5) / 0.5; if (t > 0) s2 = Math.max(s2, (a - s1 * (1 - t)) / t); else if (s1 < a - 1e-9) return null; }
    }
    [s0, s2] = [Math.max(0, s0), Math.max(0, s2)];
    const low = s1 - SCRIM_BEND - (s0 + s2) / 2;
    if (low > 0) [s0, s2] = [s0 + low, s2 + low];
    if ((s0 + s2) / 2 > s1 + SCRIM_BEND + 1e-9) return null; // a valley: a denser middle stop is tried instead
    return s0 <= SCRIM_MAX && s2 <= SCRIM_MAX ? [s0, s1, s2] : null;
  };
  let best: number[] | null = null;
  for (let k = 0; k <= SCRIM_MAX * 100; k++) { const st = ends(k / 100); if (st && (!best || st[0] + 2 * st[1] + st[2] < best[0] + 2 * best[1] + best[2])) best = st; }
  return (best ?? [SCRIM_MAX, SCRIM_MAX, SCRIM_MAX]).map((a) => Math.max(0, Math.ceil(Math.min(SCRIM_MAX, a) * 100 - 1e-6)) / 100);
}
/** The least contrast with its scrim an accent keeps; one set lighter for a dark photo goes on to ACCENT_LIT: at 5:1 a green or a
 * blue line was readable and still fainter than the white line over it. */
const ACCENT_READ = 5, ACCENT_LIT = 7;
const FLIP_AT = 0.25, FLIP_GAIN = 0.15, FLIP_TIE = 0.1, ACCENT_COST = 0.1, SCRIM_MAX = 0.95;
export const SCRIM_BEND = 0.1, SPREAD_MAX = 0.75;
/** The cell of a photo's 8 × 8 grid (row by row) under slide point (x, y); `crop`: imageSourceRect. */
function cellIndex(photo: ImageEl, crop: ReturnType<typeof imageSourceRect>, x: number, y: number): number {
  const u = crop.l + ((x - photo.x) / (photo.w || 1)) * (1 - crop.l - crop.r), v = crop.t + ((y - photo.y) / (photo.h || 1)) * (1 - crop.t - crop.b);
  return Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)));
}
/** The photo scrim (r1b, r2): a top-to-bottom gradient over the whole photo, its three stops (y 0, 360, 720) as light
 * as the words allow. Every text over the photo is sampled where lint text-on-image samples it (a 5 × 5 grid over its
 * box; under each point the photo's 8 × 8 cell: its mean and its spread's darkest and lightest pixels, so letters over
 * a lit window count; mid grey when the colours are unknown). Each point needs the scrim alpha from which on its runs
 * keep contrast.text.min with 5% to spare against all of them; the stops are the lightest three (by mean alpha) whose
 * straight lines meet every point and bend by at most SCRIM_BEND at the middle stop (a sharper bend reads as a stripe
 * across the photo). A spread needs at most SPREAD_MAX of scrim: past that the photo is too busy behind the words, and
 * lint says so rather than the photo being fogged out.
 * Two polarities are tried: the theme's own (its text colour on a scrim in its background colour) and the opposite
 * (words in the background colour, on a scrim in the text colour; each accent as it is where it reads there, else lighter
 * or darker in its own hue, else the background colour). When the theme's own needs a scrim denser than FLIP_AT and the opposite clearly
 * less (by FLIP_GAIN), or about as much (within FLIP_TIE) on a photo whose overall tone favours the opposite, the words
 * are set the other way, as a designer flips white type onto a dark photo.
 * Null without a theme; `colours`: the colour tokens to swap on the words (and hairlines) for the opposite polarity.
 * `keep`: the polarity the words are set in stays ("text": light words swapped to the background colour on a scrim in
 * the text colour), and only the stops are set again. */
export function scrimFor(theme: Theme | undefined, texts: TextEl[], photo: ImageEl, assetId: string | undefined, keep?: "text"): { fill: ShapeEl["fill"]; colours?: Record<string, string> } | null {
  if (!theme) return null;
  const hexOf = (c: string) => hex6(resolveColor(theme, c)), bg = hexOf("bg"), asset = assetId ? getAsset(assetId) : undefined, crop = asset && imageSourceRect(photo, asset);
  // What lies under a point: the cell's mean, then its spread's ends (each over the slide background where translucent).
  const under = (x: number, y: number): string[] => {
    if (!asset?.grid || !crop) return ["#808080"];
    return cellColours(asset, cellIndex(photo, crop, x, y)).map((c) => overHex(c.slice(0, 7), parseInt(c.slice(7, 9) || "ff", 16) / 255, bg));
  };
  const runs = texts.flatMap((el) => el.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim() && typeof r.color !== "object").map((r) => ({ el, r })));
  // The least alpha of `scrim` from which `fg` keeps `ratio` over `photo`, and every denser scrim too (an accent between
  // the photo's and the scrim's brightness passes on the bare photo, fails part way, passes again).
  const least = (fg: string, scrim: string, photo: string, ratio: number) => {
    let a = 1;
    while (a > 0 && contrastRatio(fg, overHex(scrim, Math.max(0, a - 0.01), photo)) >= ratio) a = Math.round((a - 0.01) * 100) / 100;
    return a;
  };
  // `spread`: false for the polarity choice, which goes by the photo's tone (its cell means), not its specks.
  const needs = (scrim: string, colour: (c: string) => string, spread = true) => runs.flatMap(({ el, r }) => {
    const size = r.size ?? RUN_SIZE, ratio = (size >= 24 || (runType(r, theme).weight >= 700 && size >= 19) ? kbNum("contrast.text.min", "large") : kbNum("contrast.text.min", "normal")) * 1.05;
    const fg = hexOf(colour((r.color as string | undefined) ?? "text"));
    return Array.from({ length: 25 }, (_, k) => {
      const x = Math.max(photo.x, Math.min(photo.x + photo.w, el.x + (el.w * (k % 5)) / 4)), y = Math.max(photo.y, Math.min(photo.y + photo.h, el.y + (el.h * Math.floor(k / 5)) / 4));
      const [mean, ...ends] = under(x, y).slice(0, spread ? 3 : 1).map((c) => least(fg, scrim, c, ratio));
      return { y: (y - photo.y) / (photo.h || 1), a: Math.min(Math.max(mean, SPREAD_MAX), Math.max(mean, ...ends)) };
    });
  });
  const fill = (scrim: string, stops: number[]): ShapeEl["fill"] => ({ kind: "linear", angle: 270, stops: stops.map((alpha, i) => ({ color: scrim, pos: i / 2, alpha })) });
  if (keep) return { fill: fill("text", scrimStops(needs(hexOf("text"), (c) => c))) };
  const own = scrimStops(needs(bg, (c) => c)), ownTone = Math.max(...scrimStops(needs(bg, (c) => c, false)));
  if (Math.max(...own) <= FLIP_AT) return { fill: fill("bg", own) };
  // The opposite: words in the background colour on the text colour; an accent is kept where it needs a scrim at most
  // ACCENT_COST denser than the words in the background colour would.
  const dark = hexOf("text"), peak = (map: Record<string, string>) => Math.max(...scrimStops(needs(dark, (c) => map[c] ?? c, false)));
  const colours: Record<string, string> = { text: "bg", muted: "bg" }, used = [...new Set(runs.flatMap(({ r }) => (typeof r.color === "string" && /^accent/.test(r.color) ? [r.color] : [])))];
  for (const a of used) colours[a] = "bg";
  const plain = peak(colours);
  // An accent marks what it is on only while it stands out from the words beside it: a hue of its own, no dimmer than
  // ACCENT_READ on the scrim (round r7 A14: the payoff in the theme's third accent, a grey at 3:1, was fainter than the line
  // it answers). One that is dimmer is set lighter (on a dark scrim; darker on a light one) in its own hue until it is not;
  // a grey, or one washed out before that, takes the words' colour.
  const up = contrastRatio(bg, "#000000") > contrastRatio(dark, "#000000");
  for (const a of used) {
    const own = hexOf(a), holds = (hex: string, least: number) => contrastRatio(hex, dark) >= least && peak({ ...colours, [a]: hex }) <= plain + ACCENT_COST;
    const hex = holds(own, ACCENT_READ) ? shade(own, up, () => true) : shade(own, up, (h) => holds(h, up ? ACCENT_LIT : ACCENT_READ));
    colours[a] = hex === own ? a : hex ?? "bg";
  }
  // Near a tie (both sides need about as much), the side the whole photo favours: light words on a dark photo.
  const whole = asset?.grid ? `#${[1, 3, 5].map((i) => Math.round(asset.grid!.reduce((t, c) => t + parseInt(c.slice(i, i + 2), 16), 0) / asset.grid!.length).toString(16).padStart(2, "0")).join("")}` : null;
  const favours = whole !== null && contrastRatio(bg, whole) > contrastRatio(dark, whole), other = peak(colours);
  return other <= ownTone - FLIP_GAIN || (favours && other <= ownTone + FLIP_TIE) ? { fill: fill("text", scrimStops(needs(dark, (c) => colours[c] ?? c))), colours } : { fill: fill("bg", own) };
}
/** A photo layout's scrim and word colours set by `scrim` (scrimFor): the opposite polarity is plain data, the words' (and
 * hairlines') colour tokens swapped, the scrim in the text colour. */
export const withScrim = (els: Element[], scrim: NonNullable<ReturnType<typeof scrimFor>>): Element[] => {
  const swap = (c: string) => scrim.colours?.[c] ?? c;
  return els.map((e): Element => slotOf(e) === "scrim" && e.type === "shape" ? { ...e, fill: scrim.fill }
    : !scrim.colours || slotOf(e) === "image" ? e
    : e.type === "text" ? { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => (typeof r.color === "object" ? r : { ...r, color: swap(r.color ?? "text") })) })) }
    : e.type === "shape" && e.geometry === "line" && e.stroke && typeof e.stroke.color === "string" ? { ...e, stroke: { ...e.stroke, color: swap(e.stroke.color) } }
    : e);
};
/** Each text's colours, by paragraph, as [characters, colour (null: none)] in a row: what its words were before a photo
 * set them (muted as text, then the scrim's swap; the record's `was`), so the colours come back with the photo gone, and one set by hand since is told apart. */
export type WordColours = Record<string, [number, string | null][][]>;
export const wordColours = (els: Element[]): WordColours => Object.fromEntries(els.filter((e): e is TextEl => e.type === "text").map((e) => [slotOf(e), e.paragraphs.map((p) => p.runs.map((r): [number, string | null] => [r.text.length, typeof r.color === "string" ? r.color : null]))]));
/** The gradient of a photo layout's scrim, or undefined. */
export const scrimOf = (g: Element): Gradient | undefined => { const f = g.type === "group" ? g.children.find((e): e is ShapeEl => e.type === "shape" && slotOf(e) === "scrim")?.fill : undefined; return typeof f === "object" ? f : undefined; };
export const sameGradient = (a: Gradient, b: Gradient) => { const key = (g: Gradient) => JSON.stringify([g.kind, g.angle ?? 0, g.stops.map((s) => [s.color, s.pos, s.alpha ?? 1])]); return key(a) === key(b); };
// ---- words over a busy photo (r3 B17, r4 A4/A12): texture is a cell's edges, as they show through the scrim ----
const lumOf = (hex: string) => 0.2126 * parseInt(hex.slice(1, 3), 16) + 0.7152 * parseInt(hex.slice(3, 5), 16) + 0.0722 * parseInt(hex.slice(5, 7), 16);
/** Each cell's texture: its edge texture (assets cellTexture) where the photo was read so, else (an asset made without
 * a decoder) the luminance range of its spread's ends (p2 to p98), as before r4. */
const textures = (asset: Asset) => asset.texture ?? asset.spread?.map(([lo, hi]) => lumOf(hi) - lumOf(lo));
/** The texture at which words over a cell read as crossing it: rules.json photo.busy.edge, or photo.busy.range for a
 * spread's range. */
const busyAt = (asset: Asset) => kbNum(asset.texture ? "photo.busy.edge" : "photo.busy.range");
/** The texture of the photo's cell under slide point (x, y). */
function textureAt(asset: Asset, photo: ImageEl, x: number, y: number): number | undefined {
  const t = textures(asset);
  if (!t) return undefined;
  return t[cellIndex(photo, imageSourceRect(photo, asset), x, y)];
}
/** The share of `texts`' sample points (9 × 5 over each box) where the photo's texture shows through the scrim (`alpha`
 * at a point) at the busy level (busyAt) or more; undefined when the photo's texture is unknown. */
export function busyShare(texts: Element[], photo: ImageEl, asset: Asset, alpha: (x: number, y: number) => number = () => 0): number | undefined {
  if (!textures(asset)) return undefined;
  const range = busyAt(asset);
  let n = 0, busy = 0;
  // 9 across × 5 down: a wide line of words crosses a tree's trunk between five samples.
  for (const el of texts) for (let k = 0; k < 45; k++) {
    const x = Math.max(photo.x, Math.min(photo.x + photo.w, el.x + (el.w * (k % 9)) / 8)), y = Math.max(photo.y, Math.min(photo.y + photo.h, el.y + (el.h * Math.floor(k / 9)) / 4));
    n++;
    if ((textureAt(asset, photo, x, y) ?? 0) * (1 - alpha(x, y)) >= range) busy++;
  }
  return n ? busy / n : 0;
}
/** The half of the photo (left, right, top or bottom) whose cells are calmest (least mean texture). */
function calmerSide(asset: Asset): "left" | "right" | "top" | "bottom" | undefined {
  const t = textures(asset);
  if (!t) return undefined;
  const mean = (f: (k: number) => boolean) => { const v = t.filter((_, k) => f(k)); return v.reduce((a, b) => a + b, 0) / v.length; };
  const sides = { left: mean((k) => k % 8 < 4), right: mean((k) => k % 8 >= 4), top: mean((k) => k < 32), bottom: mean((k) => k >= 32) };
  const order = (Object.entries(sides) as [keyof typeof sides, number][]).sort((a, b) => a[1] - b[1]);
  // A photo busy all over has no calmer side (within a sixth of the busy level).
  return order.at(-1)![1] - order[0][1] < busyAt(asset) / 6 ? undefined : order[0][0];
}
/** The advice for words on a busy part of a photo: its calmer side, or that it has none. A crop is offered only toward a
 * side the photo has slack on (r3 A4: a 2.4:1 panorama shown at full height was told to crop to its top). */
export const calmAdvice = (asset: Asset, photo?: ImageEl) => {
  const side = calmerSide(asset), c = photo && imageSourceRect({ ...photo, crop: undefined }, asset);
  const slack = !c || (side === "left" || side === "right" ? c.l + c.r > 0.01 : c.t + c.b > 0.01);
  return !side ? "no part of it is calmer: use a calmer photo, or split-image (the photo beside the words)"
    : slack ? `its calmer side is the ${side}: crop the photo there ("anchor":"${side}" on insert, or update the image's crop), move the words onto a calm area, or use split-image`
    : `its calmer side is the ${side}, which its box already shows in full (no crop moves it there): move the words onto a calm area, use a calmer photo, or split-image`;
};
/** A cover-cropped photo's crop moved along its slack (the overflowing axis, in eighths) to put the calmest region under
 * `texts` (busyShare, then the mean texture); the centred crop unless another is calmer. */
export function calmCrop(texts: Element[], photo: ImageEl, asset: Asset): ImageEl["crop"] | undefined {
  if (photo.fit !== "cover" || photo.crop || !textures(asset)) return undefined;
  const c = imageSourceRect(photo, asset), across = c.l > 0.005 ? "x" : c.t > 0.005 ? "y" : undefined;
  if (!across) return undefined;
  const slack = across === "x" ? c.l + c.r : c.t + c.b;
  const crop = (f: number) => (across === "x" ? { l: slack * f, r: slack * (1 - f), t: 0, b: 0 } : { l: 0, r: 0, t: slack * f, b: slack * (1 - f) });
  const meanTex = (p: ImageEl) => { let s = 0, n = 0; for (const el of texts) for (let k = 0; k < 45; k++) { s += textureAt(asset, p, el.x + (el.w * (k % 9)) / 8, el.y + (el.h * Math.floor(k / 9)) / 4) ?? 0; n++; } return n ? s / n : 0; };
  const score = (f: number) => { const p = { ...photo, crop: crop(f) }; return [busyShare(texts, p, asset) ?? 0, meanTex(p)]; };
  const order = [4, 3, 5, 2, 6, 1, 7, 0, 8].map((i) => i / 8), best = order.reduce((a, f) => { const [s, m] = score(f), [bs, bm] = score(a); return s < bs - 1e-9 || (Math.abs(s - bs) < 1e-9 && m < bm - 4) ? f : a; }, 0.5);
  return best === 0.5 ? undefined : crop(best);
}
/** The crop that keeps one side of a cover-fitted photo (`anchor` top, bottom, left or right; centre: the centred crop):
 * the slack of the overflowing axis all taken from the other side (r3 A5: a skyglow photo lost its orange horizon). */
export function anchorCrop(photo: ImageEl, asset: { width: number; height: number }, anchor: string): ImageEl["crop"] | undefined {
  const side = anchor.trim().toLowerCase();
  if (photo.fit !== "cover" || !/^(top|bottom|left|right|cent(er|re))$/.test(side)) return undefined;
  const c = imageSourceRect({ ...photo, crop: undefined }, asset), v = c.t + c.b, h = c.l + c.r;
  return side === "top" ? { l: c.l, r: c.r, t: 0, b: v } : side === "bottom" ? { l: c.l, r: c.r, t: v, b: 0 }
    : side === "left" ? { l: 0, r: h, t: c.t, b: c.b } : side === "right" ? { l: h, r: 0, t: c.t, b: c.b } : { l: c.l, r: c.r, t: c.t, b: c.b };
}
/** What a cover fit cuts off a photo when it is a meaningful part (15% or more of its height or width), with the way to
 * keep one side; undefined otherwise. */
export function cropNote(photo: ImageEl, asset: { width: number; height: number }, layout: string): string | undefined {
  if (photo.fit !== "cover") return undefined;
  const c = imageSourceRect(photo, asset), v = c.t + c.b, h = c.l + c.r, pct = (x: number) => `${Math.round(x * 100)}%`;
  const from = (a: number, b: number, lo: string, hi: string) => Math.abs(a - b) < 0.01 ? `half from the ${lo} and half from the ${hi}` : a < 0.01 ? `all from the ${hi}` : b < 0.01 ? `all from the ${lo}` : `${pct(a)} from the ${lo}, ${pct(b)} from the ${hi}`;
  const [cut, what, where, keep] = v >= h ? [v, "height", from(c.t, c.b, "top", "bottom"), '"anchor":"top" or "bottom"'] : [h, "width", from(c.l, c.r, "left", "right"), '"anchor":"left" or "right"'];
  return cut >= 0.15 ? `${layout}: the ${photo.w}×${photo.h} box cuts ${pct(cut)} of the photo's ${what} (${asset.width}×${asset.height}), ${where}; to keep a side give ${keep} in text (no crop arithmetic), then render to check` : undefined;
}
/** The alpha of a vertical scrim fill (linear, angle 270: its stops top to bottom) at slide height `y` over `photo`. */
export const scrimAlpha = (fill: ShapeEl["fill"], photo: ImageEl, y: number) => {
  if (!fill || typeof fill !== "object" || fill.kind !== "linear") return 0;
  const t = Math.max(0, Math.min(1, (y - photo.y) / (photo.h || 1))), s = [...fill.stops].sort((a, b) => a.pos - b.pos);
  const j = s.findIndex((p) => p.pos >= t), b = s[j < 0 ? s.length - 1 : j], a = s[j < 0 ? s.length - 1 : Math.max(0, j - 1)];
  const f = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
  return (a.alpha ?? 1) * (1 - f) + (b.alpha ?? 1) * f;
};
