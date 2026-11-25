// A colour at another lightness in its own hue (OKLCH, B. Ottosson): what a photo's scrim needs of a theme's accent.
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
type Lch = { l: number; c: number; h: number };

/** `hex` (#rrggbb) as lightness 0–1, chroma and hue (radians). */
export function oklch(hex: string): Lch {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z, B = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return { l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}
/** The #rrggbb nearest `l`, `c` and `h`: the chroma is lowered as far as the screen needs. */
export function fromOklch({ l, c, h }: Lch): string {
  const rgb = (k: number) => {
    const A = k * Math.cos(h), B = k * Math.sin(h), x = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3, y = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3, z = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  };
  let lo = 0, hi = c;
  if (!rgb(c).every((v) => v >= -0.0005 && v <= 1.0005)) for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (rgb(m).every((v) => v >= -0.0005 && v <= 1.0005)) lo = m; else hi = m; } else lo = c;
  return `#${rgb(lo).map((v) => Math.round(gam(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("")}`;
}
/** Where a colour no longer reads as an accent: too little chroma (a grey, or a hue as dull as marigold's green, which looked
 * like a fainter word beside its yellow ones), or a lightness near the words' white or black (a neon mint for a deep green). */
const CHROMA = { up: 0.075, down: 0.055 }, LIGHTEST = 0.86, DARKEST = 0.3;
/** `hex` moved toward white (`up`) or black in its own hue, no further than `ok` needs (which the further is the truer);
 * undefined where it is a grey, or no longer looks itself before it is ok. */
export function shade(hex: string, up: boolean, ok: (hex: string) => boolean): string | undefined {
  const at = oklch(hex), all: string[] = [];
  for (let l = at.l; l === at.l || (up ? l <= LIGHTEST : l >= DARKEST); l += up ? 0.01 : -0.01) {
    const next = l === at.l ? hex : fromOklch({ ...at, l });
    if (oklch(next).c < CHROMA[up ? "up" : "down"]) break;
    all.push(next);
  }
  if (!all.length || !ok(all.at(-1)!)) return undefined;
  let lo = 0, hi = all.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ok(all[m])) hi = m; else lo = m + 1; }
  return all[lo];
}
