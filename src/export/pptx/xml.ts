import { resolveColor, type Color, type Theme } from "../../core/model";

// Units (ECMA-376 Part 1, 20.1.10): 1 px = 9525 EMU, font size in 1/100 pt, angles in 1/60000 deg.
export const emu = (px: number) => Math.round(px * 9525);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** ST_TextFontSize 100..400000. */
export const sz = (px: number) => clamp(Math.round(px * 75), 100, 400000);
/** ST_TextSpacingPoint 0..158400 (1/100 pt), from px. */
export const spcPts = (px: number) => clamp(Math.round(px * 75), 0, 158400);
/** ST_LineWidth 0..20116800 EMU, from px. */
export const lnW = (px: number) => clamp(emu(px), 0, 20116800);
export const rot = (deg: number) => Math.round((((deg % 360) + 360) % 360) * 60000);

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

/** Standard master colour map (bg1→lt1, tx1→dk1, …), as PowerPoint writes it. */
export const CLR_MAP = {
  bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2",
  accent1: "accent1", accent2: "accent2", accent3: "accent3", accent4: "accent4", accent5: "accent5", accent6: "accent6",
  hlink: "hlink", folHlink: "folHlink",
};
