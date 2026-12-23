import type { Run, Theme } from "../core/model";
import { HANGUL } from "../core/text";

// The fonts Colabo ships (plan repo specs/design-system.md 4.1). Everything font-specific comes from here: the @font-face CSS,
// the Inspector's font and weight lists, the PPTX typeface per weight, the export warning and the font hand-off.
// Files live in public/fonts/<id>/ as the foundries publish them (never subset or converted; RFN fonts must stay so),
// each folder with its licence as OFL.txt; registry.test.ts checks every file against its SHA-256.

/** One weight (and style) of a family. `pptx`: the family name PowerPoint knows that face by (name ID 1, as
 * Windows lists installed fonts), with `bold` when it is that family's bold style (written as b="1").
 * `file`: an installable static TTF/OTF, also used for the web unless `web` names another file or the family is
 * variable on the web. A face without either is named in PPTX only (the variable web font draws it). */
type Face = { weight: number; italic?: true; pptx: string; bold?: true; file?: string; web?: string };

type FontFamily = {
  id: string; // t(`font.${id}`), public/fonts/<id>/
  family: string; // the CSS family name and the run / theme `font` value
  /** Hangul syllables it covers (of 11,172); 0: Hangul falls back to Pretendard, in the app and in PPTX (a:ea). */
  hangul: number;
  faces: Face[];
  /** Partial Hangul: the Pretendard weight missing syllables are drawn in, matched to this face's stroke. */
  hangulFallback?: number;
  /** Reserved Font Name: the files must stay byte-for-byte as published. */
  rfn?: string;
  source: string;
  /** Mean advance (em) of each character class, the widest of the faces (scripts/font-advances.py); `hangul` for
   * families with Hangul. Drives the text-width estimate (textAdvance). */
  advances: Omit<Advances, "hangul"> & { hangul?: number };
  /** Regular's own advances (em) of 0–9, "," "." and "%", from the font file (a family whose figures all take the class's
   * advance, a tabular one, has none): a chart's value labels, where the class's width a digit was a seventh over ("1,234,567"). */
  figures?: number[];
  /** Each printable ASCII character's own advance (em, 0x20–0x7E in order) by weight, from the font file
   * (scripts/font-advances.py): the plain theme's faces, whose Latin is laid out exactly; other weights take `advances`. */
  ascii?: Record<number, number[]>;
  /** Ascent, descent and line gap (em) as PowerPoint 2016 sets the family's lines, for the PPTX first-line shift
   * (export/pptx/text.ts); measured against the app per family (probe decks, 40–200px at 0.9–1.5). The font's OS/2 typo
   * values except Geist, which PowerPoint places as it does Pretendard. A family without them is not shifted. */
  vmetrics?: [number, number, number];
};

const FALLBACK = "Pretendard"; // draws Hangul for families without it

export const FONTS: FontFamily[] = [
  {
    // The web uses the variable PretendardVariable.woff2 (app.css, from the npm package); the static OTFs are the hand-off.
    id: "pretendard", vmetrics: [0.9521, 0.2412, 0], family: "Pretendard", hangul: 11172, rfn: "Pretendard", source: "https://github.com/orioncactus/pretendard (npm pretendard 1.3.9)",
    advances: { hangul: 0.864, upper: 0.683, digit: 0.652, space: 0.251, narrow: 0.322, lower: 0.608, pct: 0.992, other: 0.657 },
    figures: [0.596, 0.438, 0.587, 0.617, 0.624, 0.597, 0.613, 0.552, 0.606, 0.613, 0.258, 0.254, 0.862],
    ascii: {
      400: [0.251, 0.2568, 0.3789, 0.5996, 0.6074, 0.8623, 0.6094, 0.2012, 0.3408, 0.3408, 0.4707, 0.627, 0.2578, 0.4326, 0.2539, 0.334, 0.5957, 0.4385, 0.5869, 0.6172, 0.624, 0.5967, 0.6133, 0.5518, 0.6064, 0.6133, 0.2539, 0.2539, 0.627, 0.627, 0.627, 0.4795, 0.8799, 0.6455, 0.6191, 0.6934, 0.6855, 0.5674, 0.5566, 0.709, 0.7061, 0.2441, 0.5156, 0.6211, 0.5332, 0.8525, 0.7178, 0.7266, 0.6045, 0.7266, 0.6084, 0.6074, 0.6113, 0.707, 0.6455, 0.915, 0.6123, 0.6338, 0.5947, 0.3408, 0.334, 0.3408, 0.4424, 0.4248, 0.4688, 0.5352, 0.5908, 0.5293, 0.5908, 0.5527, 0.3369, 0.5791, 0.5625, 0.2178, 0.2178, 0.5166, 0.2178, 0.834, 0.5566, 0.5674, 0.5791, 0.5791, 0.3496, 0.4961, 0.3398, 0.5527, 0.5293, 0.7773, 0.5127, 0.5293, 0.5127, 0.3408, 0.3057, 0.3408, 0.627],
      600: [0.2373, 0.29, 0.377, 0.6162, 0.6221, 0.9277, 0.6348, 0.1992, 0.374, 0.374, 0.5166, 0.6445, 0.2773, 0.4434, 0.2725, 0.3584, 0.6387, 0.459, 0.6025, 0.6318, 0.6455, 0.6172, 0.6328, 0.5674, 0.6309, 0.6328, 0.2725, 0.2725, 0.6445, 0.6445, 0.6445, 0.5186, 0.876, 0.6934, 0.6309, 0.7139, 0.6953, 0.582, 0.5605, 0.7246, 0.7148, 0.2588, 0.5361, 0.6494, 0.541, 0.8721, 0.7119, 0.7441, 0.6172, 0.7451, 0.624, 0.6221, 0.6318, 0.7051, 0.6934, 0.9707, 0.6611, 0.6748, 0.625, 0.374, 0.3584, 0.374, 0.459, 0.4453, 0.4746, 0.5498, 0.6045, 0.5527, 0.6045, 0.5674, 0.3574, 0.5986, 0.5869, 0.2441, 0.2441, 0.5439, 0.2441, 0.8643, 0.584, 0.582, 0.5986, 0.5986, 0.377, 0.5244, 0.3604, 0.582, 0.5518, 0.8057, 0.5381, 0.5518, 0.5361, 0.374, 0.3389, 0.374, 0.6445],
    },
    faces: [
      { weight: 100, pptx: "Pretendard Thin" },
      { weight: 200, pptx: "Pretendard ExtraLight" },
      { weight: 300, pptx: "Pretendard Light" },
      { weight: 400, pptx: "Pretendard", file: "Pretendard-Regular.otf" },
      { weight: 500, pptx: "Pretendard Medium", file: "Pretendard-Medium.otf" },
      { weight: 600, pptx: "Pretendard SemiBold", file: "Pretendard-SemiBold.otf" },
      { weight: 700, pptx: "Pretendard", bold: true, file: "Pretendard-Bold.otf" },
      { weight: 800, pptx: "Pretendard ExtraBold", file: "Pretendard-ExtraBold.otf" },
      { weight: 900, pptx: "Pretendard Black" },
    ],
  },
  {
    id: "inter", vmetrics: [0.9688, 0.2412, 0], family: "Inter", hangul: 0, source: "https://github.com/rsms/inter/releases/tag/v4.1 (extras/ttf)",
    advances: { upper: 0.701, digit: 0.65, space: 0.281, narrow: 0.343, lower: 0.622, pct: 1.016, other: 0.686 },
    figures: [0.631, 0.407, 0.61, 0.618, 0.646, 0.593, 0.62, 0.566, 0.619, 0.62, 0.288, 0.288, 0.982],
    faces: [
      { weight: 300, pptx: "Inter Light", file: "Inter-Light.ttf" },
      { weight: 400, pptx: "Inter", file: "Inter-Regular.ttf" },
      { weight: 500, pptx: "Inter Medium", file: "Inter-Medium.ttf" },
      { weight: 600, pptx: "Inter SemiBold", file: "Inter-SemiBold.ttf" },
      { weight: 700, pptx: "Inter", bold: true, file: "Inter-Bold.ttf" },
    ],
  },
  {
    id: "geist", vmetrics: [0.9521, 0.2412, 0], family: "Geist", hangul: 0, source: "https://github.com/vercel/geist-font/releases/tag/v1.9.2 (Geist/ttf)",
    advances: { upper: 0.692, digit: 0.656, space: 0.25, narrow: 0.307, lower: 0.63, pct: 0.825, other: 0.596 },
    figures: [0.663, 0.384, 0.619, 0.613, 0.615, 0.626, 0.593, 0.524, 0.604, 0.593, 0.201, 0.201, 0.802],
    faces: [
      { weight: 400, pptx: "Geist", file: "Geist-Regular.ttf" },
      { weight: 500, pptx: "Geist Medium", file: "Geist-Medium.ttf" },
      { weight: 600, pptx: "Geist SemiBold", file: "Geist-SemiBold.ttf" },
      { weight: 700, pptx: "Geist", bold: true, file: "Geist-Bold.ttf" },
    ],
  },
  {
    id: "jetbrains-mono", family: "JetBrains Mono", hangul: 0, source: "https://github.com/JetBrains/JetBrainsMono/releases/tag/v2.304 (fonts/ttf)",
    advances: { upper: 0.6, digit: 0.6, space: 0.6, narrow: 0.6, lower: 0.6, pct: 0.6, other: 0.6 },
    faces: [
      { weight: 400, pptx: "JetBrains Mono", file: "JetBrainsMono-Regular.ttf" },
      { weight: 500, pptx: "JetBrains Mono Medium", file: "JetBrainsMono-Medium.ttf" },
      { weight: 700, pptx: "JetBrains Mono", bold: true, file: "JetBrainsMono-Bold.ttf" },
    ],
  },
  {
    // Every Paperlogy weight is its own family in PowerPoint ("Paperlogy 7 Bold", style Regular).
    id: "paperlogy", family: "Paperlogy", hangul: 11172, source: "https://github.com/Freesentation/paperlogy (Paperlogy-1.001.zip)",
    advances: { hangul: 0.88, upper: 0.737, digit: 0.667, space: 0.22, narrow: 0.316, lower: 0.672, pct: 0.999, other: 0.728 },
    faces: [
      { weight: 400, pptx: "Paperlogy 4 Regular", file: "Paperlogy-4Regular.ttf" },
      { weight: 700, pptx: "Paperlogy 7 Bold", file: "Paperlogy-7Bold.ttf" },
    ],
  },
  {
    // NAVER's own web fonts. Its static TTFs are 8 MB a weight, so MaruBuri is not in the hand-off (hangeul.naver.com).
    id: "maruburi", family: "MaruBuri", hangul: 11172, rfn: "MaruBuri", source: "https://hangeul.pstatic.net/hangeul_static/webfont/MaruBuri/",
    advances: { hangul: 0.97, upper: 0.671, digit: 0.596, space: 0.28, narrow: 0.308, lower: 0.593, pct: 0.942, other: 0.617 },
    figures: [0.642, 0.347, 0.572, 0.561, 0.622, 0.565, 0.564, 0.491, 0.586, 0.564, 0.24, 0.24, 0.931],
    faces: [
      { weight: 400, pptx: "MaruBuri Regular", web: "MaruBuri-Regular.woff2" },
      { weight: 700, pptx: "MaruBuri Bold", web: "MaruBuri-Bold.woff2" },
    ],
  },
  {
    id: "instrument-serif", family: "Instrument Serif", hangul: 0, source: "https://github.com/Instrument/instrument-serif (fonts/ttf)",
    advances: { upper: 0.483, digit: 0.41, space: 0.17, narrow: 0.266, lower: 0.448, pct: 0.591, other: 0.5 },
    faces: [
      { weight: 400, pptx: "Instrument Serif", file: "InstrumentSerif-Regular.ttf" },
      { weight: 400, italic: true, pptx: "Instrument Serif", file: "InstrumentSerif-Italic.ttf" },
    ],
  },
  {
    // 2,581 syllables: display use; the rest fall back to Pretendard in the app.
    id: "black-han-sans", vmetrics: [0.79, 0.21, 0.25], family: "Black Han Sans", hangul: 2581, hangulFallback: 800, source: "https://github.com/google/fonts/tree/main/ofl/blackhansans",
    advances: { hangul: 0.831, upper: 0.696, digit: 0.6, space: 0.3, narrow: 0.354, lower: 0.692, pct: 0.862, other: 0.603 },
    faces: [{ weight: 400, pptx: "Black Han Sans", file: "BlackHanSans-Regular.ttf" }],
  },
];

/** SHA-256 of every shipped file, licences included (registry.test.ts). */
export const SHA256: Record<string, string> = {
  "/fonts/black-han-sans/BlackHanSans-Regular.ttf": "31960809284026681774a8e52dc19ebcad26cf69b0ad9d560f288296fbb52739",
  "/fonts/black-han-sans/OFL.txt": "c324192c8b3a988bae45a9a7e4ac1258b684739003bda114e0523423440457c9",
  "/fonts/geist/Geist-Bold.ttf": "1c24df313b8ddc9550e060cfe5321c6374997f2892880af303b5ded45fed2582",
  "/fonts/geist/Geist-Medium.ttf": "e9099e006d4934cae4a8c7d14a1ca2ea724ee2f69f9bdd5b2ffe715baf5524fc",
  "/fonts/geist/Geist-Regular.ttf": "2c460a7a71063e53491f343d44b382267bc0cf496e31db64865f962af3152e68",
  "/fonts/geist/Geist-SemiBold.ttf": "01923aa148e5202ae70a2e11b2ab4dc41b80bcc374aedccc913d47bb2f591c06",
  "/fonts/geist/OFL.txt": "021caa749f89fecd7c2e40a50499de29e84d2bc19251659b47d499c2fbfffc17",
  "/fonts/instrument-serif/InstrumentSerif-Italic.ttf": "08939b8bdf534afec24ae0ef5e03f948940cd9a8fe08e7fecbad040e62327385",
  "/fonts/instrument-serif/InstrumentSerif-Regular.ttf": "498efd461f6ddfcb7a111bf9a565709d2085d48201d501ead960d93e84ffbb88",
  "/fonts/instrument-serif/OFL.txt": "129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521",
  "/fonts/inter/Inter-Bold.ttf": "288316099b1e0a47a4716d159098005eef7c0066921f34e3200393dbdb01947f",
  "/fonts/inter/Inter-Light.ttf": "164414f0aacbe98a7e64addc43f7b3bfd2e32f7b90e101feeab227f14c371bda",
  "/fonts/inter/Inter-Medium.ttf": "97ad806f526e41546d46365bb3a393145f75b7b1568913db74549ad8b8dba872",
  "/fonts/inter/Inter-Regular.ttf": "40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82",
  "/fonts/inter/Inter-SemiBold.ttf": "78a843fade9d4612a5567302fb595b56976eb5fcebf4fea5a5912d638bafcde3",
  "/fonts/inter/OFL.txt": "262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a",
  "/fonts/jetbrains-mono/JetBrainsMono-Bold.ttf": "5590990c82e097397517f275f430af4546e1c45cff408bde4255dad142479dcb",
  "/fonts/jetbrains-mono/JetBrainsMono-Medium.ttf": "31c92d01a8a08528b718a43addf0ad3df0af2ca4b7b3290a452f70f358e14d3d",
  "/fonts/jetbrains-mono/JetBrainsMono-Regular.ttf": "a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f",
  "/fonts/jetbrains-mono/OFL.txt": "30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad",
  "/fonts/maruburi/MaruBuri-Bold.woff2": "2fddd698f58d6e105ae5b4273a72036ec646c7e5ff0b257288ee8ba62650bfac",
  "/fonts/maruburi/MaruBuri-Regular.woff2": "4cf1341cf2f23fb3e263712dfde1d8f25eedcc328b696a2e5a2c8add55e5c17b",
  "/fonts/maruburi/OFL.txt": "e133b6990c60621fd1af74f3759fe70a35086a34e19d4a884d80284fdc3e5f24",
  "/fonts/paperlogy/OFL.txt": "603b2e7ef9effb9037b0b67f0530cacdc05e71a4e569032d7e4d98c2e6763135",
  "/fonts/paperlogy/Paperlogy-4Regular.ttf": "05e1021e3de620dddc97875342e2be1a94c5f8e9b9f792bd16c4c1d0085343b3",
  "/fonts/paperlogy/Paperlogy-7Bold.ttf": "7effb892621474e9c2a9112f482eb87dd25b65a470e5ae5971be5a68d89ad89b",
  "/fonts/pretendard/OFL.txt": "b04538c9abec39a3db75108cf0af0fd9c77032fe8aa2cf38345b4d250e98e38e",
  "/fonts/pretendard/Pretendard-Bold.otf": "2e91915fab54df71cc9598ebf608b2bdb54c6fe3c066ac61dff0bc44fca71cc7",
  "/fonts/pretendard/Pretendard-ExtraBold.otf": "c35fe941b7568d52a96010561540e47f9d3948dfde66ba25bc1908233e0a40cd",
  "/fonts/pretendard/Pretendard-Medium.otf": "d39e50e4bb52b4993b6a4eeb821a171254745bd824446af01e1f616b89fface0",
  "/fonts/pretendard/Pretendard-Regular.otf": "3ffbacde6ab8411f1d2db54bb9b1f0b3ee2a738932033722cf0388c06aed1c93",
  "/fonts/pretendard/Pretendard-SemiBold.otf": "c89bc43027dc7cde5726e96223376f8eec09302b2fc1f8147fd5b57cfc376118",
};

const byName = new Map(FONTS.map((f) => [f.family.toLowerCase(), f]));
/** The bundled family `name` (case-insensitive, as CSS matches families), if it is one. */
export const bundled = (name: string | undefined) => (name === undefined ? undefined : byName.get(name.trim().toLowerCase()));

/** CSS font matching (CSS Fonts 4, 5.2 step 4) of `weight` among `available`. */
export function matchWeight(weight: number, available: number[]): number {
  const ws = [...new Set(available)].sort((a, b) => a - b);
  if (ws.includes(weight)) return weight;
  const below = ws.filter((w) => w < weight).reverse(), above = ws.filter((w) => w > weight);
  if (weight >= 400 && weight <= 500) {
    const upTo500 = above.filter((w) => w <= 500);
    return [...upTo500, ...below, ...above.filter((w) => w > 500)][0];
  }
  return (weight < 400 ? [...below, ...above] : [...above, ...below])[0];
}

/** The face the app draws for `weight` (and italic): CSS matching over the family's faces. */
export function faceFor(f: FontFamily, weight: number, italic = false): Face {
  const styled = f.faces.filter((x) => !!x.italic === italic);
  const faces = styled.length ? styled : f.faces;
  const w = matchWeight(weight, faces.map((x) => x.weight));
  return faces.find((x) => x.weight === w)!;
}

/** Weights the Inspector offers for a family: faces Colabo draws from its own files. */
export const weightsOf = (f: FontFamily | undefined) =>
  f ? [...new Set(f.faces.filter((x) => (x.file || x.web) && !x.italic).map((x) => x.weight))] : [400, 700];

/** What PowerPoint is told for a run in `font` at `weight`: the face's family name, and b="1" when the face is the
 * family's bold style or when the browser fakes bold (weight ≥ 600 drawn from a lighter face, as with Instrument
 * Serif). A font Colabo does not ship keeps its name, bold from 600 up. */
export function pptxFace(font: string, weight: number, italic = false): { typeface: string; bold: boolean } {
  const f = bundled(font);
  if (!f) return { typeface: font, bold: weight >= 600 };
  const face = faceFor(f, weight, italic);
  return { typeface: face.pptx, bold: !!face.bold || (weight >= 600 && face.weight < 600) };
}

/** The East Asian (a:ea) font for `font`: itself, or Pretendard for a bundled family without Hangul (as the app's
 * CSS falls back). */
export const eaFont = (font: string) => (bundled(font)?.hangul === 0 ? FALLBACK : font);

/** Run `font` values that name a theme family instead of a font: "heading" and "mono" (ThemeFontsSchema). */
export const isFontToken = (f: string | undefined) => f === "heading" || f === "mono";

/** Weight of a "heading" run set below the theme's `headingMin` in the body family. */
const SMALL_HEADING_WEIGHT = 800;

/** What a run is drawn in: the Latin family and weight, and the family and weight its Hangul takes (PPTX a:latin /
 * a:ea). A "heading" run without its own weight takes the theme's heading weights; any other run is one weight.
 * Below the theme's `headingMin` (a run without a size counts as small) a heading is the body family at
 * SMALL_HEADING_WEIGHT: a display-only face (Black Han Sans) has one weight and turns crude at text sizes. */
export function runType(r: Run, theme: Theme): { font: string; weight: number; ea: string; eaWeight: number } {
  const f = theme.fonts, own = r.weight ?? (r.bold ? 700 : undefined);
  if (r.font === "heading" && f.headingMin && (r.size ?? 0) < f.headingMin) {
    const weight = own ?? SMALL_HEADING_WEIGHT;
    return { font: f.body, weight, ea: eaFont(f.body), eaWeight: weight };
  }
  if (r.font === "heading") {
    const weight = own ?? f.headingWeight ?? 700;
    return { font: f.heading, weight, ea: f.headingEa ?? eaFont(f.heading), eaWeight: own ?? f.headingEaWeight ?? weight };
  }
  // shortcut: a plain deck saved before plain-code has no mono and sets its code in the body face, upgrade by giving such a
  // theme mono on open once those decks show code.
  const font = r.font === "mono" ? f.mono ?? f.body : r.font ?? f.body, weight = own ?? 400;
  return { font, weight, ea: eaFont(font), eaWeight: weight };
}

// ---- text-width estimate: where text is laid out before any DOM (component variants at insert, chart end labels) ----
/** Mean advances (em) by character class: Hangul and CJK, capitals, digits, space, narrow marks and letters
 * (.,:;'’!|ijlft()·-), other lowercase, %, other symbols. */
/** `rare`: a family with partial Hangul (hangulFallback) draws its own syllables (KS X 1001's 2,350, which each such
 * bundled file covers: registry.test.ts) at `hangul` and any other syllable in the fallback, at `rare`. */
/** `ascii`: a face's own advances of printable ASCII (FontFamily.ascii), the run's tracking in them; those characters take
 * these, not their class's. */
export type Advances = { hangul: number; upper: number; digit: number; space: number; narrow: number; lower: number; pct: number; other: number; rare?: number; ascii?: number[] };
/** For fonts Colabo does not ship (and code that has no theme): the generic Pretendard-like estimate used before. */
export const GENERIC_ADVANCES: Advances = { hangul: 0.96, upper: 0.68, digit: 0.7, space: 0.28, narrow: 0.34, lower: 0.56, pct: 0.56, other: 0.56 };
let KS: Set<string> | undefined;
/** KS X 1001's Hangul syllables, decoded once from EUC-KR (empty where the decoder is missing: every syllable then counts
 * as rare, the estimate before r4). */
export function ksSyllables(): Set<string> {
  if (KS) return KS;
  KS = new Set();
  try { const dec = new TextDecoder("euc-kr"); for (let hi = 0xb0; hi <= 0xc8; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) KS.add(dec.decode(new Uint8Array([hi, lo]))); } catch { /* no EUC-KR decoder */ }
  return KS;
}
const advance = (ch: string, a: Advances) =>
  a.ascii && ch >= " " && ch <= "~" ? a.ascii[ch.charCodeAt(0) - 32] : a.rare !== undefined && ch >= "가" && ch <= "힣" && !ksSyllables().has(ch) ? a.rare : HANGUL.test(ch) || ch > "⺀" ? a.hangul : /[A-Z]/.test(ch) ? a.upper : /\d/.test(ch) ? a.digit : ch === " " ? a.space
    : /[.,:;'’!|ijlft()·\-]/.test(ch) ? a.narrow : /[a-z]/.test(ch) ? a.lower : ch === "%" ? a.pct : a.other;
/** Estimated advance of `s` in em (no kerning, which only narrows it; tracking only as `ascii` carries it). */
export const textAdvance = (s: string, a: Advances) => [...s].reduce((w, ch) => w + advance(ch, a), 0);
/** Estimated advance of `s` in em in `font` at Regular, its figures as the font file has them. */
export const figuresAdvance = (s: string, font: string, a = familyAdvances(font), own = bundled(font)?.figures) =>
  [...s].reduce((w, ch) => w + (own?.["0123456789,.%".indexOf(ch)] ?? advance(ch, a)), 0);
/** A bundled family's advances with Hangul from `ea` (a family without Hangul draws it in Pretendard; one with partial
 * Hangul draws its own syllables itself and the rest in Pretendard, the wider of the two counting for those: r3 C13, the
 * wider for every syllable laid a one-line section title out as two); generic for other fonts. */
export function familyAdvances(font: string, ea = eaFont(font)): Advances {
  const f = bundled(font), h = bundled(ea);
  if (!f) return GENERIC_ADVANCES;
  const own = h?.advances.hangul ?? GENERIC_ADVANCES.hangul;
  return { ...f.advances, hangul: own, ...(h?.hangulFallback && { rare: Math.max(own, bundled(FALLBACK)!.advances.hangul!) }) };
}
/** The advances of what a run is drawn in under `theme` (runType: heading and mono tokens, headingMin): its face's own
 * ASCII where the registry has them, the run's tracking added to each as the renderer spaces every character. */
export const runAdvances = (r: Run, theme: Theme): Advances => {
  const t = runType(r, theme), a = familyAdvances(t.font, t.ea), ascii = bundled(t.font)?.ascii?.[t.weight];
  return ascii ? { ...a, ascii: ascii.map((v) => v + (r.tracking ?? 0) / 1000) } : a;
};

// A Hangul family at a fixed weight (its static file under "<family>@<weight>"), so a heading can set Hangul in
// another weight than its Latin (noir: Geist 600 with Pretendard 800), as PPTX does with two face names.
const pinned = (f: FontFamily, x: Face) => `${f.family}@${x.weight}`;

/** CSS font-family for a run: its Latin family, then the Hangul one (pinned to its own weight when that differs). */
export function runCss(r: Run, theme: Theme): string {
  const t = runType(r, theme);
  const ea = bundled(t.ea), face = ea && t.eaWeight !== t.weight ? faceFor(ea, t.eaWeight) : undefined;
  const hangul = face && (face.file || face.web) ? pinned(ea!, face) : t.ea;
  return hangul === eaFont(t.font) ? cssFamily(t.font) : `"${t.font}", "${hangul}", ${FALLBACK}, sans-serif`;
}

/** CSS font-family for a run or theme font: bundled families without Hangul fall back to Pretendard, as their PPTX
 * a:ea does; other names keep the generic fallback only, as before. */
export const cssFamily = (name: string) => {
  const f = bundled(name);
  if (f?.hangulFallback) return `"${name}", "${FALLBACK}@${f.hangulFallback}", ${FALLBACK}, sans-serif`;
  return f && f.hangul === 0 ? `${name}, ${FALLBACK}, sans-serif` : `${name}, sans-serif`;
};

const url = (f: FontFamily, file: string) => `/fonts/${f.id}/${file}`;
const format = (file: string) => (file.endsWith(".woff2") ? "woff2" : file.endsWith(".otf") ? "opentype" : "truetype");

/** @font-face rules for every bundled face except Pretendard's own (app.css loads its variable font), plus each Hangul
 * face pinned to its weight (runCss). The browser fetches a face only when text uses it, so startup still loads
 * Pretendard alone. */
export function fontFaceCss(): string {
  const rule = (family: string, weight: string, x: Face, src: string, f: FontFamily) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-style:${x.italic ? "italic" : "normal"};font-display:block;src:url("${url(f, src)}") format("${format(src)}")}`;
  return FONTS.flatMap((f) => f.faces.flatMap((x) => {
    const src = x.web ?? x.file;
    if (!src) return [];
    // Pinned Hangul faces answer every weight, so the browser neither picks another face nor fakes bold.
    const pin = f.hangul > 0 && !x.italic ? [rule(pinned(f, x), "100 900", x, src, f)] : [];
    return f.id === "pretendard" ? pin : [rule(f.family, String(x.weight), x, src, f), ...pin];
  })).join("\n");
}

/** Hand-off files (public paths) for the faces a deck uses, and the faces Colabo has no installable file for. */
export function handoffFiles(used: { font: string; weight: number; italic?: boolean }[]) {
  const files = new Set<string>(), missing = new Set<string>();
  for (const u of used) {
    const f = bundled(u.font);
    if (!f) continue;
    const face = faceFor(f, u.weight, !!u.italic);
    if (face.file) files.add(url(f, face.file)).add(url(f, "OFL.txt"));
    else missing.add(face.pptx);
  }
  return { files: [...files].sort(), missing: [...missing].sort() };
}
