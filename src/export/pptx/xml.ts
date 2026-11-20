import { gradientOf, resolveColor, type Color, type Gradient, type Paint, type Theme } from "../../core/model";

// Units (ECMA-376 Part 1, 20.1.10): 1 px = 9525 EMU, font size in 1/100 pt, angles in 1/60000 deg.
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** ST_Coordinate ±27273042316900 EMU: past it (|px| over 2.8 billion) JavaScript would print an exponent, not an integer. */
export const emu = (px: number) => Math.round(clamp(px * 9525, -27273042316900, 27273042316900));
/** ST_TextFontSize 100..400000. */
export const sz = (px: number) => clamp(Math.round(px * 75), 100, 400000);
/** ST_TextSpacingPoint 0..158400 (1/100 pt), from px. */
export const spcPts = (px: number) => clamp(Math.round(px * 75), 0, 158400);
/** ST_LineWidth 0..20116800 EMU, from px. */
export const lnW = (px: number) => clamp(emu(px), 0, 20116800);
/** 1/60000 deg in 0..21599999 (ST_PositiveFixedAngle): a hair under 360° rounds to 0, not 21600000. */
export const rot = (deg: number) => Math.round((((deg % 360) + 360) % 360) * 60000) % 21600000;

// XML 1.0 Char production: no C0 controls but tab/LF/CR, no U+FFFE/FFFF, no lone surrogates.
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const ENTITY: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
export const esc = (s: string) => s.replace(FORBIDDEN, "").replace(/[&<>"']/g, (c) => ENTITY[c]);

type Attrs = Record<string, string | number | undefined>;

/** One XML element. Children are already-built XML (from `el`) or text passed through `esc`. */
export function el(tag: string, attrs: Attrs = {}, children: (string | false | undefined)[] = []): string {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${esc(String(v))}"`)
    .join("");
  const body = children.filter(Boolean).join("");
  return body ? `<${tag}${a}>${body}</${tag}>` : `<${tag}${a}/>`;
}

export const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const NS = {
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  p: "http://schemas.openxmlformats.org/presentationml/2006/main",
};

/** Deck theme token → theme slot (context.md colour mapping). */
export const SCHEME_SLOT: Record<string, string> = {
  bg: "lt1",
  text: "dk1",
  surface: "lt2",
  muted: "dk2",
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`accent${n}`, `accent${n}`])),
};

/** #rgb / #rgba / #rrggbb / #rrggbbaa → [RRGGBB, alpha 0..1]. */
export function parseHex(hex: string): [string, number] | undefined {
  const m = /^#([0-9a-f]{3,8})$/i.exec(hex);
  if (!m || ![3, 4, 6, 8].includes(m[1].length)) return undefined;
  const h = m[1].length <= 4 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [h.slice(0, 6).toUpperCase(), h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
}

/** DrawingML colour for a deck colour; undefined when the token resolves to nothing. */
export function color(theme: Theme, c: Color, opacity = 1): string | undefined {
  const slot = SCHEME_SLOT[c];
  // Slots always resolve (theme part fills them); their alpha still comes from the deck theme hex.
  const hex = parseHex(slot ? (theme.colors[c] ?? "#000") : resolveColor(theme, c));
  if (!slot && !hex) return undefined;
  const alpha = opacity * (hex?.[1] ?? 1);
  const kids = [alpha < 1 && el("a:alpha", { val: Math.round(alpha * 100000) })];
  return slot ? el("a:schemeClr", { val: slot }, kids) : el("a:srgbClr", { val: hex![0] }, kids);
}

export const solidFill = (clr: string | undefined) => (clr ? el("a:solidFill", {}, [clr]) : el("a:noFill"));

/** DrawingML fill for a paint (20.1.8.33 a:gradFill): stops at pos × 100000 with their alpha; linear a:lin at OOXML's
 * clockwise-from-→ angle (360 − angle), radial a:path circle from the centre (a circle to the farthest corner, as
 * cssGradient draws it). In an ellipse (`ellipse`) radial is a:path shape: rings that follow the outline, 1 at the
 * edge, where the app's corner-reaching ellipse is at 1/√2, so the stops move out by √2 and the rest is cut at the
 * edge. A colour is a:solidFill; `fallback` stands in for a colour or stop that resolves to nothing. */
export function paintFill(theme: Theme, p: Paint, opacity = 1, fallback?: Color, ellipse = false): string {
  const clr = (c: Color, a: number) => color(theme, c, a) ?? (fallback === undefined ? undefined : color(theme, fallback, a));
  const g = gradientOf(theme, p);
  if (!g) return solidFill(clr(typeof p === "string" ? p : "text", opacity));
  const shape = ellipse && g.kind === "radial";
  const sorted = [...g.stops].sort((a, b) => a.pos - b.pos);
  const stops = densify(theme, shape ? edgeStops(theme, sorted) : sorted).map((s) => el("a:gs", { pos: Math.round(Math.min(1, s.pos * (shape ? Math.SQRT2 : 1)) * 100000) }, [clr(s.color, opacity * (s.alpha ?? 1)) ?? color(theme, "text", 0)]));
  const shade = g.kind === "radial"
    ? el("a:path", { path: shape ? "shape" : "circle" }, [el("a:fillToRect", { l: 50000, t: 50000, r: 50000, b: 50000 })])
    : el("a:lin", { ang: rot(360 - (g.angle ?? 0)), scaled: 0 });
  return el("a:gradFill", { rotWithShape: 1 }, [el("a:gsLst", {}, stops), shade]);
}

type Stop = Gradient["stops"][number];
const rgb = (theme: Theme, c: string) => { const h = resolveColor(theme, c).replace("#", "").slice(0, 6); return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)); };
const mixStop = (theme: Theme, a: Stop, b: Stop, t: number): Stop => {
  const [ca, cb] = [rgb(theme, a.color), rgb(theme, b.color)];
  const mix = "#" + ca.map((v, k) => Math.round(v + (cb[k] - v) * t).toString(16).padStart(2, "0")).join("");
  return { color: mix, pos: a.pos + (b.pos - a.pos) * t, alpha: (a.alpha ?? 1) + ((b.alpha ?? 1) - (a.alpha ?? 1)) * t };
};
/** Stops between the stops, nine in all: PowerPoint 2016 eases each span (a rising channel goes about 1 − (1 − t)²,
 * a falling one 1 − t², so a red–blue midpoint is #BA00BA where CSS draws #800080); over spans an eighth as wide the
 * app's straight sRGB blend survives to within a few levels. Stops that already match (the same colour and alpha) are
 * not split. */
function densify(theme: Theme, stops: Stop[]): Stop[] {
  const spans = stops.length - 1, k = Math.max(1, Math.floor(8 / spans));
  return stops.flatMap((s, i) => {
    if (i === spans) return [s];
    const next = stops[i + 1], same = rgb(theme, s.color).join() === rgb(theme, next.color).join() && (s.alpha ?? 1) === (next.alpha ?? 1);
    return same ? [s] : [s, ...Array.from({ length: k - 1 }, (_, j) => mixStop(theme, s, next, (j + 1) / k))];
  });
}
/** Stops up to the ellipse's edge (pos 1/√2): those past it give way to the colour there. */
function edgeStops(theme: Theme, stops: Stop[]): Stop[] {
  const edge = Math.SQRT1_2, i = stops.findIndex((s) => s.pos > edge);
  if (i <= 0) return i < 0 ? stops : [{ ...stops[0], pos: edge }];
  return [...stops.slice(0, i), mixStop(theme, stops[i - 1], stops[i], (edge - stops[i - 1].pos) / (stops[i].pos - stops[i - 1].pos))];
}

/** Standard master colour map (bg1→lt1, tx1→dk1, …), as PowerPoint writes it. */
export const CLR_MAP = {
  bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2",
  accent1: "accent1", accent2: "accent2", accent3: "accent3", accent4: "accent4", accent5: "accent5", accent6: "accent6",
  hlink: "hlink", folHlink: "folHlink",
};
