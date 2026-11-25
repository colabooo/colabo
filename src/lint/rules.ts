import { HexColor, gradientOf, resolveColor, slotOf, type Paint, SLIDE_H, SLIDE_W, type ChartEl, type Deck, type Element, type Paragraph, type Slide, type Theme } from "../core/model";
import { axisOf, chartColors, litSlice, pxPerUnit, touchingLabels, valueScale } from "../core/chart";
import { UNIT } from "../core/units";
import { paragraphsToText } from "../core/text";
import { anchors, cellBox, cellFill, cellKey, cellParagraphs } from "../core/table";
import { leaves, walk } from "../core/tree";
import { CELL_RUN_SIZE, RUN_SIZE } from "../core/textLayout";
import { FONTS, bundled, runAdvances, runType, textAdvance } from "../fonts/registry";
import { commonFont } from "../export/fonts";
import { hiddenAt, stepCount } from "../motion/timeline";
import { contrastRatio, hue, luminance } from "./color";
import { cellColours, getAsset } from "../core/assets";
import { imageSourceRect } from "../core/image";
import { BUILTIN_COMPONENTS, LAYOUT_IDS, QUALIFIER_LEAD, arrangementOf, layoutIdOf, roleSizes as layoutRoleSizes, sizeRemedy, isLead, busyShare, calmAdvice, chartLook, designOf, family, inBand, inkOf } from "../core/components";
import { KB_RECIPES, RULES, covers, flag, koBand, num, pair, readingFloor, readingOfRole, rule as kbRule, scaleOf, type Reading, type ScaleId } from "../kb";

export const RULE_IDS = ["off-canvas", "text-overlap", "contrast", "font-count", "near-align", "ai-palette", "emoji-bullet", "text-density", "text-overflow", "chart-series", "pie-slices", "vertical-balance", "weak-hierarchy", "small-text", "font-unknown", "image-slot", "layout-repeat", "deck-rhythm", "furniture-drift", "display-leading", "ko-orphan", "accent-area", "image-upscale", "chart-legend", "missing-source", "label-title", "double-rule", "furniture-mismatch",
  "focal-size", "composition-run", "step-run", "kpi-line", "unit-missing", "chart-axis", "accent-hues", "closing-empty", "blank-slide",
  "gradient-use", "text-on-image", "photo-treatment", "placeholder-text", "sibling-size", "accent-uses", "transition-types", "role-size", "chart-scale",
  "effect-slop", "shouty-copy", "side-margins", "uneven-gap", "motion-duration"] as const;
type RuleId = (typeof RULE_IDS)[number];
type Warning = { slide: string; element?: string; rule: RuleId; message: string };

const paras = (el: Element): Paragraph[] => el.type === "table" ? el.cells.flatMap((row) => row.flatMap((c) => c.paragraphs)) : el.paragraphs ?? [];
const hasText = (el: Element) => paragraphsToText(paras(el)).trim() !== "";
const q = (el: Element) => `"${el.name}"`;
/** "a keynote", "an ir" deck. */
const an = (recipe: string | undefined) => `${/^[aeiou]/.test(recipe ?? "") ? "an" : "a"} ${recipe}`;
const fmt = (n: number) => String(Math.round(n * 100) / 100);
// Tokens resolve through the theme; anything else (e.g. "white") is not checkable. Shorthand (#rgb, #rgba) comes out
// long (#rrggbb, #rrggbbaa): the compositing below reads channels at fixed places.
const hexOf = (theme: Theme, c: string) => {
  const v = resolveColor(theme, c);
  if (!HexColor.safeParse(v).success) return undefined;
  return v.length <= 5 ? `#${[...v.slice(1)].map((ch) => ch + ch).join("")}` : v;
};
/** The colours a paint shows (a gradient's stops, translucent ones over `under`, a hex); undefined when one is not
 * checkable (not a token or #hex, or translucent with nothing known under it). */
function paintHexes(theme: Theme, p: Paint, under?: string): string[] | undefined {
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
const alphaOf = (hex: string) => (hex.length === 5 ? parseInt(hex[4].repeat(2), 16) : hex.length === 9 ? parseInt(hex.slice(7), 16) : 255) / 255;
/** `hex` at alpha `a` composited over `under` (both #rrggbb). */
const over = (hex: string, a: number, under: string) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + parseInt(under.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");
const opaque = (hex: string) => (hex.length === 5 ? hex[4].repeat(2) : hex.length === 9 ? hex.slice(7) : "ff").toLowerCase() === "ff";
// What an element shows behind text: its raw fill when solid; null when it shows pixels we can't
// compute (an image, a translucent shape or alpha fill); undefined when it isn't a backdrop
// (lines, unfilled or non-hex-filled shapes, other types).
const layer = (theme: Theme, el: Element): Paint | null | undefined => {
  if (el.type === "image") return null;
  if (el.type !== "shape" || el.geometry === "line" || el.fill === undefined) return undefined;
  const g = gradientOf(theme, el.fill);
  if (g) return g.stops.every((s) => (s.alpha ?? 1) >= 1 && opaque(hexOf(theme, s.color) ?? "#000")) && (el.opacity ?? 1) >= 1 ? el.fill : null;
  const hex = hexOf(theme, el.fill as string);
  if (!hex) return undefined;
  return opaque(hex) && (el.opacity ?? 1) >= 1 ? el.fill : null;
};

function offCanvas(el: Element): string | undefined {
  const out = [
    ["left", -el.x], ["top", -el.y], ["right", el.x + el.w - SLIDE_W], ["bottom", el.y + el.h - SLIDE_H],
  ].filter(([, d]) => (d as number) >= 1).map(([side, d]) => `${side} ${fmt(d as number)}px`);
  if (out.length) return `${q(el)} extends off the slide (${out.join(", ")}); move or resize it to fit 0..${SLIDE_W}×0..${SLIDE_H}`;
}

// Whether two elements are ever both shown once a click step has finished (always, without animations).
function together(slide: Slide): (a: string, b: string) => boolean {
  if (!slide.animations.length) return () => true;
  const states = Array.from({ length: stepCount(slide) + 1 }, (_, k) => hiddenAt(slide, k));
  return (a, b) => states.some((h) => !h.has(a) && !h.has(b));
}

/** When one of two clashing texts is page furniture, the cause: the other one was put in the furniture's band. */
const FURNITURE_HINT = (a: Element, b: Element) => {
  const f = [a, b].find((e) => FURNITURE.has(e.name)), other = f === a ? b : a;
  return f && !FURNITURE.has(other.name) ? ` (${q(f)} is page furniture, in the ${f.y >= 620 ? "foot band y 664–692: a source there ends short of the page number, e.g. at x 1080, on the furniture's y" : "head band y 28–52"})` : "";
};
/** A text whose lines run over an edge of a chart (r6 B6: a chart grown by 46px ended inside the bullets under it, and lint
 * had no issue): its ink (inkOf) crosses the chart's box by CHART_TOUCH px or more without lying inside it, as a label put
 * on a bar does. */
const CHART_TOUCH = 4;
function chartOverlaps(el: Element, below: Element[], seen: (a: string, b: string) => boolean, theme: Theme): [string, string][] {
  const block = (e: Element) => e.type === "chart" || e.type === "table";
  return below.filter((o) => block(el) !== block(o) && seen(el.id, o.id)).flatMap((o): [string, string][] => {
    const [c, t] = block(el) ? [el, o] : [o, el];
    if (t.type !== "text" || !hasText(t) || t.rotation) return [];
    // Its ink inside its box: words past their box are text-overflow's.
    const i = inkOf(t, theme), k = { x: i.x, w: i.w, y: Math.max(i.y, t.y), h: Math.max(0, Math.min(i.y + i.h, t.y + t.h) - Math.max(i.y, t.y)) }, w = Math.min(k.x + k.w, c.x + c.w) - Math.max(k.x, c.x), h = Math.min(k.y + k.h, c.y + c.h) - Math.max(k.y, c.y);
    // A page's bullets are no label on a chart, wherever they lie in it (W6 re-review n2).
    const inside = !(c.type === "chart" && (slotOf(t) === "body" || t.paragraphs.some((p) => p.list))) && k.x >= c.x - 1 && k.x + k.w <= c.x + c.w + 1 && k.y >= c.y - 1 && k.y + k.h <= c.y + c.h + 1;
    return w >= CHART_TOUCH && h >= CHART_TOUCH && !inside ? [[t.id, `the ${c.type} ${q(c)} (to y ${Math.round(c.y + c.h)}) and the text ${q(t)} (from y ${Math.round(k.y)}) overlap by ${Math.round(w)}×${Math.round(h)}px; make the ${c.type} end 16px or more above it (on a report page insertComponent with "replace" and "h", no "y", shares the area again), or move the text`]] : [];
  });
}
/** A body panel that runs into the furniture's band, over a slide number or a source (round r7 C8: a panel moved down to y 700
 * lay under the number, and lint had no issue). A panel that bleeds off the slide or spans it, from the head band to the foot
 * (a side panel, a page card) or within the head band (a bar behind the label), is a ground, not this (W6 review m9). */
function panelOverFurniture(el: Element, els: Element[], seen: (a: string, b: string) => boolean, theme: Theme): string | undefined {
  if (el.type !== "text" || !hasText(el) || !FURNITURE.has(slotOf(el)) || !inBand(el)) return undefined;
  const i = inkOf(el, theme), over = els.find((o) => o.type === "shape" && o.geometry !== "line" && o.fill !== undefined && (o.opacity ?? 1) > 0.1 && o.w < 1200 && o.h >= 24 && o.y > 4 && o.y + o.h < SLIDE_H - 4 && seen(el.id, o.id)
    && !(o.y <= 64 && o.y + o.h >= 648) && (el.y >= 360 ? o.y < 620 : o.y + o.h > 120) && Math.min(o.x + o.w, i.x + i.w) - Math.max(o.x, i.x) >= 4 && Math.min(o.y + o.h, i.y + i.h) - Math.max(o.y, i.y) >= 4);
  return over && `the panel ${q(over)} (y ${Math.round(over.y)}–${Math.round(over.y + over.h)}) runs over the page furniture ${q(el)} (y ${Math.round(i.y)}–${Math.round(i.y + i.h)}); ${el.y >= 360 ? "end the body at y 632" : `start the body under it, at y ${Math.ceil((i.y + i.h + 16) / 8) * 8} or lower`}`;
}
function overlaps(el: Element, below: Element[], seen: (a: string, b: string) => boolean): string[] {
  if (!hasText(el)) return [];
  return below.filter((o) => hasText(o) && seen(el.id, o.id)).flatMap((o) => {
    const w = Math.min(el.x + el.w, o.x + o.w) - Math.max(el.x, o.x);
    const h = Math.min(el.y + el.h, o.y + o.h) - Math.max(el.y, o.y);
    return w > 0 && h > 0 ? [`${q(el)} overlaps text ${q(o)} by ${fmt(w)}×${fmt(h)}px; move one or resize so they don't touch${FURNITURE_HINT(el, o)}`] : [];
  });
}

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
function contrast(theme: Theme, slide: Slide, els: Element[], i: number): string | undefined {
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

const isPurple = (hex: string | undefined) => {
  if (!hex) return false;
  const { h, s, l } = hue(hex);
  return h >= 235 && h <= 290 && s >= 35 && l >= 25 && l <= 75;
};
const PURPLE = "purple/indigo reads as the default AI look; pick a hue tied to the subject";

// Per pair, at most one hit on x (skipped if any x kind already lines up) and one on y.
function nearAlign(el: Element, below: Element[]): string[] {
  // A turned element's box is not where it shows (a leader line at an angle); a marker dot sits on what it points at.
  const free = (e: Element) => !!e.rotation || (e.type === "shape" && e.w <= 20 && e.h <= 20);
  if (free(el)) return [];
  // Page furniture lines up with furniture, not with the body (r3 C14: a section label in the head band "near" an arrow
  // in the middle of the slide).
  const furniture = (e: Element) => furnitureBand(e) || FURNITURE.has(e.name);
  below = below.filter((o) => !free(o) && furniture(o) === furniture(el));
  const xs = (e: Element): [string, number][] => [["x", e.x], ["center-x", e.x + e.w / 2], ["right", e.x + e.w]];
  return below.flatMap((o) => {
    const axes = [[xs(el), xs(o)], [[["y", el.y]], [["y", o.y]]]] as [string, number][][][];
    return axes.flatMap(([ours, theirs]) => {
      const d = ours.map(([, v], n) => Math.abs(v - theirs[n][1]));
      if (d.some((x) => x < 1)) return [];
      const k = d.findIndex((x) => x <= 6);
      if (k < 0) return [];
      const [name, v] = ours[k];
      return [`${name}=${fmt(v)} vs ${name}=${fmt(theirs[k][1])} (${q(el)} vs ${q(o)}): align or separate clearly${FURNITURE_HINT(el, o)}`];
    });
  });
}

// Largest run size in an element's text (empty runs ignored).
const maxSize = (el: Element) => Math.max(0, ...paras(el).flatMap((p) => p.runs).filter((r) => r.text.trim()).map((r) => r.size ?? RUN_SIZE));
/** Words as the skills define them (numbers.md): what lies between spaces, a Korean 어절 one ("출생아 수(2024)" is two,
 * "승인(투자 11억 원)" three: a bracket counts with the word it touches). Not words: a mark with no letter or digit (a
 * dash, a slash, a bullet typed by hand), a circled numeral ("①": r5 B16) and the item marker that starts a line
 * ("1.", "2)", "(3)"); the same figure inside a line is one ("rose to 12." is four words, "(up from 10)" three). */
const ITEM_MARK = /^(\d{1,2}[.)]|\(\d{1,2}\))$/, CIRCLED = /^[①-⑳]$/u;
export const wordCount = (s: string) => s.split(/\r?\n/).reduce((n, line) => n + line.split(/\s+/).filter(Boolean).filter((t, i) => /[\p{L}\p{N}]/u.test(t) && !CIRCLED.test(t) && !(i === 0 && ITEM_MARK.test(t))).length, 0);
const fullSlide = (el: Element) => el.w * el.h >= 0.9 * SLIDE_W * SLIDE_H;

// Page furniture (spec v2 §2: a head band above y 64, a foot band from y 620): small and repeated by design, so it
// counts toward neither small-text nor text-density.
const furnitureBand = (e: Element) => e.y + e.h <= 64 || e.y >= 620;
/** A step or section numeral ("01", "2.", "③"): a component's own counter, neither a word nor a key figure. */
const seqText = (t: string) => /^\s*(\d{1,2}|[①-⑳])[.)]?\s*$/.test(t);
const isSeq = (e: Element) => seqText(paragraphsToText(paras(e)));
const norm = (t: string) => t.replace(/\s+/g, " ").trim();

// ---- placeholder text: what a built-in draws in a slot nobody filled, taken from the components themselves ----
/** Every built-in's sample text (each scale's design), with the slot families that show it; numbers and marks aside. */
const PLACEHOLDERS = (() => {
  const m = new Map<string, Set<string>>();
  for (const c of BUILTIN_COMPONENTS) for (const sc of ["talk", "show", "read"] as const) for (const el of leaves({ elements: designOf(c, sc).elements })) {
    const t = norm(paragraphsToText(paras(el)));
    if (/[A-Za-z]/.test(t)) (m.get(t) ?? m.set(t, new Set()).get(t)!).add(family(el.name));
  }
  return m;
})();
/** Text still showing a component's sample. A short sample ("Context", "Next steps") may be what someone wrote in an
 * English deck, so it counts only on a slide whose other text is Korean (a single word only in its own slot); three
 * words or more, or an address ("name@company.com"), count anywhere. */
function placeholders(els: Element[]): [string, string][] {
  const texts = els.filter((e) => e.type !== "table" && hasText(e));
  return texts.flatMap((e) => {
    const t = norm(paragraphsToText(paras(e))), slots = PLACEHOLDERS.get(t);
    if (!slots) return [];
    const n = wordCount(t), korean = texts.some((o) => o !== e && HANGUL.test(paragraphsToText(paras(o))));
    const own = slots.has(family(e.name)) || slots.has(family(e.name.replace(/-\d+$/, "")));
    if (!(n >= 3 || /@|\.example\b/.test(t) || (korean && (n >= 2 || own)))) return [];
    return [[e.id, `${q(e)} still shows the component's sample text "${t}"; write the real text or delete the element (a slot you leave unfilled keeps its sample)`]];
  });
}

// ---- reading size in shown and talk decks: every text a viewer has to read reaches its reading floor (kb readingFloor) ----
/** Small by design (down to type.caption.min): furniture, credits, sources, units, axis text. */
const LABEL_NAME = /^(mark|section-label|page-number|deck-name|meta-left|meta-right|exhibit-label|x-label|y-label|(num|number|year)-\d+|source|credit|footnote|unit|attribution|notes?|contact)(-\d+)?$/;
/** Read at the kicker floor (type.kicker.min): a label over a heading, a URL, a small name or spec, a marker's label. */
const KICKER_NAME = /^(label|kicker|url|now|sub-\d+|spec-\d+-label)$/;
/** A credit or source line, whatever it is called ("사진 NASA", "출처: …", "Source: …", "© …"). */
const SOURCE_TEXT = /^(출처|자료|사진|단위|source|sources|data|photo|image|credit|courtesy)(?=[\s:：.,·]|$)|(^|\s)(사진|photo|credit)(?=[\s:：])|©/i;
/** How a text reads (kb Reading): "small" (furniture, credits, sources, units, axis text: down to type.caption.min),
 * "caption" (a picture's caption: small only when the slide has other reading text, else it is what the viewer reads),
 * "kicker", "support" or "read". A built-in slot goes by its role in the deck's scale (kb readingOfRole: the label role
 * is a kicker, the lead role a supporting line); a label that explains a number ("label-2") or names a step is read. */
function readingRole(e: Element, layout: string | undefined, scale: ScaleId): Reading | "caption" {
  // Anything in the head band (y + h ≤ 64) is page furniture: a section tracker's names, a talk cover's label. (The
  // foot band also holds an image-full caption, the slide's words: names and words tell sources there.)
  if (e.y + e.h <= 64) return "small";
  const c = layout ? BUILTIN_COMPONENTS.find((x) => x.id === layout) : undefined, name = slotOf(e);
  const role = c && designOf(c, scale).roles?.[name];
  if (role) return role === "caption" && /^caption/.test(name) ? "caption" : readingOfRole(role);
  if (FURNITURE.has(name) || LABEL_NAME.test(name) || SOURCE_TEXT.test(paragraphsToText(paras(e)).trim())) return "small";
  if (KICKER_NAME.test(name)) return "kicker";
  return /^caption(-\d+)?$/.test(name) ? "caption" : "read";
}
const READING_KEY: Record<Reading, string> = { support: "type.support.min", kicker: "type.kicker.min", read: "type.body.min", small: "type.caption.min" };
const READING_WHAT: Record<Reading, string> = { support: "a supporting line (under a statement or a number)", kicker: "a kicker or label the audience reads", read: "text the audience reads (a label that explains a number included)", small: "small text" };
/** Shown and talk decks: a text under its reading floor (kb readingFloor). A caption that is the slide's only reading
 * text is read, not glanced at, so it takes the body minimum too. */
function readingSize(recipe: string | undefined, els: Element[], layoutOf: (id: string) => string | undefined): [string, string][] {
  if (!recipe || scaleOf(recipe) === "read") return [];
  const min = num("type.body.min", recipe), scale = scaleOf(recipe);
  const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e) && !isSeq(e));
  const roles = texts.map((e) => readingRole(e, layoutOf(e.id), scale));
  return texts.flatMap((e, i) => {
    const r = roles[i], reading: Reading = r === "caption" ? "read" : r, floor = readingFloor(recipe, reading);
    // Small text answers to the caption minimum (the tiny check in composition); a caption beside reading text likewise.
    if (reading === "small" || maxSize(e) >= floor) return [];
    const alone = r === "caption";
    if (alone && texts.some((o, k) => k !== i && roles[k] === "read" && maxSize(o) >= min)) return [];
    return [[e.id, `${q(e)} is ${fmt(maxSize(e))}px${alone ? " and the only words on the slide besides labels and credits, so it is read, not glanced at" : ""}; ${an(recipe)} deck sets ${READING_WHAT[reading]} at ${floor}px or more (${READING_KEY[reading]}): set it larger or move it to notes (furniture, credits, sources and units may stay down to ${num("type.caption.min")}px)`]];
  });
}

// ---- sibling rows: the items of one family (name-1, name-2; value-1…4) in one component are one size ----
function siblingSizes(els: Element[], groupOf: (id: string) => string): [string, string][] {
  const fams = new Map<string, Element[]>();
  for (const e of els) if ((e.type === "text" || e.type === "shape") && hasText(e) && /\d/.test(e.name)) {
    // The item number is the first one; a second names a column ("mark-2-1": row 2 of column 1, a column of its own).
    const k = `${groupOf(e.id)}|${e.name.replace(/\d+/, "#")}`;
    fams.set(k, [...(fams.get(k) ?? []), e]);
  }
  return [...fams.values()].flatMap((row) => {
    const size = (e: Element) => Math.round(maxSize(e) * 2) / 2;
    const counts = new Map<number, number>();
    for (const e of row) counts.set(size(e), (counts.get(size(e)) ?? 0) + 1);
    if (counts.size < 2) return [];
    // The size most of the row has (the smaller on a tie: it is the one that fits).
    const [common] = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const odd = row.filter((e) => size(e) !== common), even = row.filter((e) => size(e) === common);
    return [[odd[0].id, `${odd.map((e) => `${q(e)} (${fmt(maxSize(e))}px)`).join(", ")} ${odd.length === 1 ? "is" : "are"} not the ${fmt(common)}px of ${even.map(q).join(", ")}; the items of one row family are one size: set ${odd.length === 1 ? "it" : "them"} at ${fmt(common)}px`]];
  });
}

/** A table cell set larger or smaller than the rest of its row (round r7 C7: the row set apart was drawn smaller than its
 * neighbours): off the size of the row's cells and of its own column's body cells, so a column of its own size is none. */
function unevenCells(t: Extract<Element, { type: "table" }>): string | undefined {
  const size = (c: { paragraphs: Paragraph[] }) => { const z = c.paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? CELL_RUN_SIZE)); return z.length ? Math.max(...z) : undefined; };
  const list = anchors(t).filter((a) => !(t.header && a.row === 0)).flatMap((a) => { const z = size(a.cell); return z === undefined ? [] : [{ ...a, z }]; });
  const common = (zs: number[]) => { const n = new Map<number, number>(); for (const z of zs) n.set(z, (n.get(z) ?? 0) + 1); const [a, b] = [...n].sort((p, q) => q[1] - p[1]); return a && (!b || a[1] > b[1]) ? a[0] : undefined; };
  const body = common(list.map((c) => c.z));
  const odd = body === undefined ? [] : list.filter((c) => {
    const row = common(list.filter((o) => o.row === c.row).map((o) => o.z)) ?? body, col = common(list.filter((o) => o.col === c.col).map((o) => o.z)) ?? body;
    return Math.abs(c.z - row) >= 1 && Math.abs(c.z - col) >= 1;
  });
  return odd.length ? `${odd.slice(0, 4).map((c) => `cell ${c.row + 1},${c.col + 1} (${fmt(c.z)}px)`).join(", ")} of ${q(t)} ${odd.length === 1 ? "is" : "are"} not the ${fmt(body!)}px of the cells around; a row is one size: set ${odd.length === 1 ? "it" : "them"} at ${fmt(body!)}px (updateCell paragraphs with no size keep the cell's)` : undefined;
}

/** Where a text's ink ends on the right: its longest line (estimated from the font's advances), placed by its
 * alignment; a picture, chart, table or filled shape ends at its box. */
function inkRight(e: Element, theme: Theme): number {
  if (e.type !== "text" && !(e.type === "shape" && e.fill === undefined && hasText(e))) return e.x + e.w;
  return Math.max(-Infinity, ...paras(e).filter((p) => paragraphsToText([p]).trim()).map((p) => {
    const lines = [0];
    for (const r of p.runs) r.text.split("\n").forEach((part, k) => { if (k) lines.push(0); lines[lines.length - 1] += textAdvance(part, runAdvances(r, theme)) * (r.size ?? RUN_SIZE); });
    const w = Math.min(e.w, Math.max(...lines)), a = p.align ?? "left";
    return a === "left" ? e.x + w : a === "center" ? e.x + (e.w + w) / 2 : e.x + e.w;
  }));
}

/** Per-recipe slide checks of spec v3: focal size, the verdict line, the unit line, the chart's axis. */
function slideRules(deck: Deck, slide: Slide, els: Element[], push: (rule: RuleId, message: string | undefined, element?: string) => void) {
  const recipe = deck.recipe;
  if (!recipe) return;
  const content = els.filter((e) => !furnitureBand(e)), t = texts(content);
  const charts = els.filter((e): e is ChartEl => e.type === "chart"), rich = isRich(els);
  // Lists in focus mark their focus by contrast, not size. A step run's dimmed items are still the row (r3 A7: on a
  // step the lit step alone was taken for the focal text).
  const list = LISTS.has(layoutOf(slide) ?? "") || listed(t) || listed(texts(leaves(slide).filter((e) => !furnitureBand(e))));
  if (!rich && !list && t.length && covers("type.focal.min", recipe)) {
    const focal = Math.max(...t.map(maxSize)), min = num("type.focal.min", recipe);
    if (focal < min) push("focal-size", `the largest text is ${fmt(focal)}px; a ${recipe} slide without a chart, table or image needs one focal text of ${min}px or more (a number, a name, one claim)`);
  }
  const evidence = charts.length || els.some((e) => e.type === "table");
  if (evidence && covers("verdict.required", recipe) && flag("verdict.required", recipe)) {
    const verdict = leaves(slide).some((e) => /^(headline|verdict|takeaway)$/.test(e.name) && hasText(e));
    const title = t.length ? t.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a)) : undefined;
    const tt = title ? paragraphsToText(paras(title)).trim() : "", hangul = HANGUL.test(tt);
    const [lo] = kbRule("words.actionTitle", hangul ? "hangul" : "latin") as [number, number];
    const action = !!title && wordCount(tt) >= lo && (/\d/.test(tt) || (hangul ? /(다|요|함|임|음|됨)[.!?]?$/.test(tt) : true));
    if (!verdict && !action) push("kpi-line", `a ${recipe} page with a chart or table states its conclusion: an action title (a sentence of ${lo} words or more with the figure) or a verdict / headline line under a label title`);
  }
  if (charts.length && covers("chart.unitLine", recipe) && flag("chart.unitLine", recipe)) {
    const words = [...t.map((e) => paragraphsToText(paras(e))), ...charts.flatMap((c) => [...c.categories, ...c.series.map((x) => x.name)])].join(" ");
    if (!leaves(slide).some((e) => e.name === "unit" && hasText(e)) && !UNIT.test(words))
      push("unit-missing", `a chart with no unit on the slide; write it under the title or at the chart's top left (e.g. "단위: 억 원", "$ in billions", "% of respondents")`, charts[0].id);
  }
  for (const c of charts) if (c.kind !== "pie" && covers("chart.axis", recipe)) {
    const want = chartLook(c, recipe, c.labels ?? false).axis;
    if (axisOf(c) !== want) push("chart-axis", `(info) ${q(c)} draws a ${axisOf(c)} axis; ${an(recipe)} deck's charts use "${want}" (update axis)`, c.id);
  }
}
const LISTS = new Set(["focus-list", "recap-grid", "agenda-progress", "bar-compare"]);
/** A slide whose content is a list or a row of peers (three items or more of one family: agenda items, steps, spec
 * rows): the items share the focus, so no single text has to out-size the rest (focal-size, weak-hierarchy). */
const peers = (texts: Element[]) => {
  const n = new Map<string, Element[]>();
  for (const e of texts) if (/\d/.test(e.name) && !isSeq(e)) { const k = e.name.replace(/\d+/, "#"); n.set(k, [...(n.get(k) ?? []), e]); }
  return new Set([...n.values()].filter((row) => row.length >= 3).flat());
};
const listed = (texts: Element[]) => peers(texts).size > 0;
/** Words that name a unit (rules.json chart.unitLine). */

// Layouts that centre a block on the slide on purpose (vertical-balance does not apply).
const CENTRED = new Set(["hero-stat", "statement-center", "feature-name", "closing-line", "availability", "focus-list", "recap-grid", "agenda-progress"]);
const texts = (els: Element[]) => els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
/** A number with at most a short unit and no space ("250개", "38%", "$4.2M", "+12.7%"): a key figure, not a year or a
 * step numeral. */
const isFigure = (e: Element) => { const t = paragraphsToText(paras(e)).trim(); return /^[+\-−]?\D{0,2}?[\d.,]*\d[^\s\d]{0,4}$/.test(t) && !/^((19|20)\d\d년?|0?\d)$/.test(t) && !seqText(t); };
// Text slots that hold one statement or name (rules.json words.statement.max).
const STATEMENT_SLOTS = new Set(["claim", "line", "name"]);
// Slide composition: where the content sits, whether type has a middle level, how big the main text is.
// The title is the text with the largest type (topmost on a tie). Boxes, not laid-out text, mark where content ends.
// ponytail: a tall text box with short text counts as reaching its box bottom; measure text height if that misleads.
function composition(els: Element[], recipe: string | undefined, theme: Theme, centred = false, drawn = els, floorOf: (e: Element) => number = () => 0, opener = false): [RuleId, string, string?][] {
  const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
  if (!texts.length) return [];
  const title = texts.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
  // A bar comparison's bars are its chart.
  const rich = els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table" || /^fill-\d+$/.test(e.name));
  const out: [RuleId, string, string?][] = [];

  const words = texts.filter((e) => !isSeq(e)).reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
  const sparse = !rich && words <= 20; // a cover or section slide: little text, the title is the focal element
  const cover = sparse && texts.length <= 3; // and may sit high on purpose
  // Page furniture and a source line in the foot band are on every page: they do not say where the content ends.
  const content = els.filter((e) => e !== title && !fullSlide(e) && !furnitureBand(e) && !FURNITURE.has(e.name));
  // A block centred on purpose (a statement, a name, a list in focus) leaves the bottom empty by design.
  if (!cover && !centred && content.length && !els.some((e) => e.type === "image" && fullSlide(e))) {
    // A read page's text ends where its lines do (r2 B3: three bullets in a box to y 632 passed as a full page).
    const read = scaleOf(recipe) === "read" && !opener;
    // A box that runs a line or more (32px) past its estimated lines ends where they do; else the box (layouts set
    // boxes a few px past their lines).
    const end = (e: Element) => { const box = e.y + e.h; if (!read || e.type !== "text" || (e.verticalAlign ?? "top") !== "top") return box; const ink = (({ y, h }) => y + h)(inkOf(e, theme)); return ink < box - 32 ? ink : box; };
    const bottom = Math.max(...content.map(end));
    // A block set in the middle on purpose (its title inside it, as much room above as below, a little less above) is
    // composed, not stopped short: the top gap at least 0.6 of the bottom one, in the content area y 64–640.
    const top = Math.min(...[title, ...content].filter((e) => !furnitureBand(e)).map((e) => e.y)), mid = top - 64 >= 0.6 * (640 - bottom);
    // A read deck's openers and closings keep the plain 70%: they are not filled pages.
    const min = num("layout.balance.min", read || scaleOf(recipe) !== "read" ? recipe : undefined);
    // A page that has its bullets already is not told to add them (r5 B5): what it lacks is more to say.
    const bullets = els.some((e) => e.name === "body" && e.type === "text" && e.paragraphs.filter((p) => p.runs.some((r) => r.text.trim())).length > 1);
    if (bottom < (min / 100) * SLIDE_H && !mid)
      out.push(["vertical-balance", `content ends at y=${fmt(bottom)} (${Math.round((bottom / SLIDE_H) * 100)}% of the height), leaving the bottom ${fmt(SLIDE_H - bottom)}px empty; ${read && bullets
        ? `a read page carries enough to fill it (to ${min}%, y ${Math.round((min / 100) * SLIDE_H)}) and this one's bullets are drawn as widely spaced as they go: add a bullet with a fact the page has not given yet (what explains a figure, what follows from it), give its figures a second line of context, or merge this page with its neighbour`
        : read
        ? `a read page carries enough to fill it (to ${min}%, y ${Math.round((min / 100) * SLIDE_H)}): put the two or three lines that explain its figures on it as the report page's bullets (insertComponent report-page with "replace" and text.body — a metric grid or chart and the bullets then share the body area, figures on top, bullets under them, nothing to place by hand), give a body layout the whole body area (insertComponent with "y":244,"h":388: the rows open up to fill it), or merge this page with its neighbour`
        : "centre the content in the space under the title, anchor it to the bottom, or give the slide one larger focal element"}`]);
  }
  // A left-aligned block of three texts or more whose lines all end in the left part of the slide leaves the rest empty.
  // Dimmed items of a list in focus take their place too (`drawn`: every leaf but a dimmed copy of the slide before).
  const block = drawn.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e) && !furnitureBand(e) && !FURNITURE.has(e.name) && !isSeq(e));
  if (!rich && block.length >= 3 && !block.every((e) => paras(e).every((p) => p.align === "center"))) {
    const right = Math.max(...drawn.filter((e) => !fullSlide(e) && !furnitureBand(e) && !FURNITURE.has(e.name)).map((e) => inkRight(e, theme))), reach = num("layout.reach.min");
    if (right < (reach / 100) * SLIDE_W)
      out.push(["vertical-balance", `the text ends at about x=${Math.round(right)} (${Math.round((right / SLIDE_W) * 100)}% of the width; the content should reach ${reach}%), leaving the right ${Math.round(SLIDE_W - right)}px empty; set the block larger, give it a figure or a second column, or centre it`]);
  }

  const others = texts.filter((e) => e !== title);
  if (!recipe) {
    // A display-size title (72px+) is itself the focal element, as on a cover.
    if (texts.length >= 4 && !rich && !sparse && maxSize(title) >= 48 && maxSize(title) < 72 && others.every((e) => maxSize(e) <= 24))
      out.push(["weak-hierarchy", `${q(title)} is ${fmt(maxSize(title))}px and every other text is 24px or smaller (${texts.length} text elements, no image, chart or table); add one focal element: a key number or phrase at 36–96px, an image or a chart`, title.id]);
  } else {
    // The focal text should clearly out-size the next one: by the recipe's ratio (shown decks far more than read ones).
    // Peers at the focal size (a row of numbers, a grid of names) share the focus.
    // A section number ("01") is a label however large; when the focal text is not the slide's title (a number, a date
    // row), the title is not what it has to out-size.
    // A section number ("01") or a mark with no letter or figure (a quote's “, a ●) is not the focal text however large.
    const seq = (e: Element) => /^\s*\d{1,2}\s*$/.test(paragraphsToText(paras(e))) || !/[\p{L}\p{N}]/u.test(paragraphsToText(paras(e)));
    const focal = texts.filter((e) => !seq(e)).reduce<Element | undefined>((a, b) => (!a || maxSize(b) > maxSize(a) ? b : a), undefined) ?? title;
    const slideTitle = (e: Element) => e !== focal && e.y < 140 && e.x < 160 && maxSize(e) >= 36 && maxSize(e) <= 64;
    // A list's items (three or more of one family) are its content, not a level under the focal text (round r1 C9, C21);
    // dimmed ones too (a step run's other steps, r3 A7).
    const list = peers([...texts, ...drawn.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e) && !texts.includes(e))]);
    const below = texts.filter((e) => e !== focal && !furnitureBand(e) && !seq(e) && !slideTitle(e) && !list.has(e) && maxSize(e) < maxSize(focal));
    const top = maxSize(focal), next = Math.max(0, ...below.map(maxSize)), ratio = num("type.focalRatio.min", recipe);
    // A next text at its own reading floor (kb readingFloor: a supporting line at type.support.min, body text at
    // type.body.min) cannot step down further: the floor wins over the ratio (type.focal.min keeps the focal text large).
    const atFloor = below.filter((e) => maxSize(e) === next).every((e) => next <= floorOf(e));
    // A row of three or more parallel items (steps, agenda items, numbers) under a content title carries its own
    // hierarchy: the title may be at the recipe's title size, larger or smaller than the items (r3 A26–28, r1 C).
    // The row's items are left out of "the next text" above; when the largest text is one of them, the row is the focus.
    const rowFocal = list.has(focal);
    if (!rich && !rowFocal && next > 0 && top / next < ratio && !atFloor)
      out.push(["weak-hierarchy", `${q(focal)} is ${fmt(top)}px and the next text ${fmt(next)}px (${fmt(top / next)}×); ${an(recipe)} slide needs its focal text ${ratio}× the next: enlarge it, shrink the rest, or move the rest to notes`, focal.id]);
    // A figure on a shown slide is its focal element: one that comes within a quarter of the title's size without
    // out-sizing it competes with the title (bars count: a bar comparison's values are its point).
    const head = texts.find((e) => e.y < 140 && maxSize(e) >= 36 && !isFigure(e));
    const figs = texts.filter((e) => e !== head && isFigure(e) && !furnitureBand(e));
    const big = figs.reduce<Element | undefined>((a, b) => (!a || maxSize(b) > maxSize(a) ? b : a), undefined);
    if (scaleOf(recipe) !== "read" && head && big && maxSize(big) <= maxSize(head) && maxSize(big) >= 0.75 * maxSize(head))
      out.push(["weak-hierarchy", `the figure ${q(big)} is ${fmt(maxSize(big))}px, no larger than the title ${q(head)} (${fmt(maxSize(head))}px), so the two compete; make the number the focal element (at least ${num("type.focal.min", recipe)}px and clearly over the title) or set the title smaller`, big.id]);
  }

  const min = num("type.body.min", recipe);
  const runs = others.filter((e) => !furnitureBand(e)).flatMap((e) => paras(e).flatMap((p) => p.runs));
  const total = runs.reduce((n, r) => n + wordCount(r.text), 0);
  const small = runs.filter((r) => (r.size ?? RUN_SIZE) < min).reduce((n, r) => n + wordCount(r.text), 0);
  // With an image, chart or table as the content, small text up to caption length is a caption or source. Shown decks
  // check each text against the reading size instead (readingSize).
  if (total >= 10 && small * 2 > total && (!rich || small > 20) && !(recipe && scaleOf(recipe) !== "read"))
    out.push(["small-text", recipe ? `${small} of ${total} words outside the title are under ${min}px; set main text at ${min}px or more (${recipe}) and keep smaller sizes for captions and sources`
      : `${small} of ${total} words outside the title are ${min - 1}px or smaller; set main text at 24px or more and keep ${min - 1}px for captions and sources`]);
  const tiny = texts.filter((e) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && (r.size ?? RUN_SIZE) < num("type.caption.min"))));
  for (const e of tiny) out.push(["small-text", `${q(e)} has text under ${num("type.caption.min")}px; nothing on a slide reads smaller than that, sources and furniture included`, e.id]);
  return out;
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The built-in layout a top-level group was inserted as (its name is the id, "-2" when taken), page furniture aside.
const LAYOUTS = new Set([...LAYOUT_IDS].filter((id) => BUILTIN_COMPONENTS.find((c) => c.id === id)?.kind !== "furniture"));
/** The built-in a group was inserted as, from its name ("metric-grid-2": metric-grid-2 or metric-grid taken twice). */
const componentId = (name: string) => [name, name.replace(/-\d+$/, "")].find((n) => LAYOUT_IDS.has(n));
/** A source line: a label ("출처: …", "자료 …", "근거:", "Source:", "Data:", "Based on …") or a line that says how the
 * figure was made ("… 루트온 추정", "2026년 10월 자체 분석", "company filings"). */
const SOURCE_LINE = /(^|\s)(source|sources|data|출처|자료|데이터|근거)\s*[:：]|^(출처|자료|근거|source|sources|data|based on)(?=\s)|조사|분석|추정|집계|통계|결산|공시|보고서|측정|실측|\b(survey|analysis|estimates?|estimated|report|census|filings|measured)\b/i;
/** A figure alone, with at most a short unit ("31만 개", "2.34조", "+12.7%", "$4.2M"). */
/** Number slots of the built-ins (a figure with its unit at half size). */
const NUMBER_SLOT = /^(metric-\d+|price-\d+|number|figure|value-\d+|before|after)$/;
const KEY_NUMBER = /^[+\-−]?\D{0,2}?[\d.,]*\d\s?[^\s\d]{0,4}( [^\s\d]{1,2})?$/;
/** Openers, section and agenda slides and closings: no figure there is an exhibit that needs a source. */
const NOT_EXHIBITS = new Set(["cover", "cover-image", "section", "section-panel", "feature-name", "agenda", "agenda-progress", "agenda-tracker", "closing", "closing-line"]);
/** The places a slide shows accent1: a text with an accent run, an accent shape, a chart that shows the accent (its
 * highlight, an accent series, a pie's first slice), a table with accent cells. The items of one row (value-2 and its
 * bar fill-2) are one place, as are the parts of one mark (now, now-line); a chart's highlight and a text that names it are one, as two charts highlighting the same
 * names are. More than color.accentUsesPerSlide.max is a warning. */
function accentUses(theme: Theme, els: Element[], groupOf: (id: string) => string): string | undefined {
  const accent = resolveColor(theme, "accent1").toLowerCase();
  const is = (c: Paint | undefined) => typeof c === "string" && (c === "accent1" || c.toLowerCase() === accent);
  const charts = els.filter((e): e is ChartEl => e.type === "chart" && chartColors(e, theme).some(is));
  const chartKey = (c: ChartEl) => (c.highlight?.length ? `chart:${[...c.highlight].sort().join("|")}` : `chart:${c.id}`);
  // One mark of one item: the same item number in one group (value-2, fill-2), else the same name stem (now, now-line).
  const row = (e: Element) => `${groupOf(e.id) || e.id}|${/\d/.test(e.name) ? e.name.match(/\d+/g)!.join("-") : e.name.split("-")[0]}`;
  const places = new Map<string, string[]>();
  const add = (k: string, e: Element) => places.set(k, [...(places.get(k) ?? []), q(e)]);
  for (const c of charts) add(chartKey(c), c);
  for (const e of els) {
    const runs = paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim() && is(r.color));
    if (e.type === "table") { if (runs.length || e.cells.some((r) => r.some((c) => is(c.fill)))) add(e.id, e); continue; }
    if (runs.length) {
      const said = runs.map((r) => r.text.trim()).join(" ");
      const named = charts.find((c) => c.highlight?.some((h) => said.includes(h) || h.includes(said)));
      add(named ? chartKey(named) : row(e), e);
    } else if (e.type === "shape" && (is(e.fill) || (e.geometry === "line" && is(e.stroke?.color)))) add(row(e), e);
  }
  const most = num("color.accentUsesPerSlide.max");
  if (places.size > most) return `accent1 marks ${places.size} things on this slide (${[...places.values()].map((v) => v.join(" + ")).join("; ")}); the accent marks the one thing the slide is about (color.accentUsesPerSlide.max ${most}): keep it there and set the rest in text or muted (a chart highlight and the word naming it count as one; a slide with two charts highlights the same thing in both, or in one)`;
}
const layoutOf = (s: Slide) => s.elements.flatMap((e) => (e.type === "group" ? [LAYOUTS.has(e.name) ? e.name : e.name.replace(/-\d+$/, "")] : [])).find((n) => LAYOUTS.has(n));
// Opening, turning and image slides: what breaks a run of content slides (deck-rhythm).
const BREAKS = new Set(["cover", "cover-image", "statement", "section", "section-panel", "split-image", "image-full", "quote-portrait", "screenshot", "closing", "big-number",
  "hero-stat", "statement-center", "feature-name", "agenda-progress", "closing-line", "availability", "spec-callout", "screen-zoom", "recap-grid", "product-stage", "quote-on-image"]);
const FURNITURE = new Set(["section-label", "page-number", "deck-name"]);
// What fills the slide behind everything: a full-slide shape's fill, else the slide background.
const backState = (s: Slide) => {
  const panel = leaves(s).find((e) => e.type === "shape" && e.geometry !== "line" && e.fill && fullSlide(e));
  const p = panel?.type === "shape" && panel.fill ? panel.fill : s.background;
  return typeof p === "string" ? p : "a gradient";
};
/** Words as text-density counts them: what lies between spaces (a Korean 어절 is one), a component's own step numerals
 * ("01", "02") and table cells (data, kept in check by table.rows.max) left out. */
const words = (els: Element[]) => els.filter((e) => e.type !== "table" && !isSeq(e)).reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
/** Where a slide's counted words are, most first ("body 31, title 9"), for a budget that is near or past. */
const wordsBy = (els: Element[]) => els.filter((e) => e.type !== "table" && !isSeq(e)).map((e) => [e.name, wordCount(paragraphsToText(paras(e)))] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
/** A slide's text density as lint text-density judges it, the one rule lint and the apply result use (r5 B16, C10: the
 * budget was seen only after apply; r5 review: the result counted a recap grid lint exempts and never showed the
 * statement budget): the words outside the furniture bands against the recipe's words.max and words.target (none on a
 * recap grid, the one slide that names everything: `exempt` says why), where they are, and each statement slot (a
 * claim, line or name) against words.statement.max. */
export function textDensity(deck: Deck, slide: Slide, els = (() => { const dimmed = dimmedLeaves(slide); return leaves(slide).filter((e) => !dimmed.has(e.id)); })()) {
  const body = els.filter((e) => !furnitureBand(e)), recipe = deck.recipe;
  const statements = els.filter((e) => STATEMENT_SLOTS.has(e.name)).map((e) => { const t = paragraphsToText(paras(e)); return { el: e, words: wordCount(t), max: num("words.statement.max", HANGUL.test(t) ? "hangul" : "latin") }; }).filter((x) => x.words > 0);
  return { words: words(body), max: num("words.max", recipe), target: num("words.target", recipe), by: wordsBy(body), exempt: layoutOf(slide) === "recap-grid" ? "a recap grid names everything: no word budget" : undefined, statements };
}
const isRich = (els: Element[]) => els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table");
/** A cover, section or statement slide: little text and no chart, table or image. */
const sparseSlide = (s: Slide) => { const els = leaves(s); return !isRich(els) && words(els) <= 20; };

/** Leaves shown at the dimmed strength or fainter (rules.json emphasis.dimOpacity max), their groups' opacity included. */
function dimmedLeaves(slide: Slide): Set<string> {
  const out = new Set<string>(), max = num("emphasis.dimOpacity", "max");
  const go = (els: Element[], k: number) => { for (const e of els) { const o = k * (e.opacity ?? 1); if (e.type === "group") go(e.children, o); else if (o <= max + 1e-9) out.add(e.id); } };
  go(slide.elements, 1);
  return out;
}

/** The display slots set at another size than the same role's on another slide (lint role-size), by slide (0-based):
 * the slides above the tightest size, with the size to hold. Two or three numbers in a row are one role (metric-grid,
 * -2: "metric-#"), four another (components roleFamily), one size a slide (its largest); a step run is one slide. */
const ROLE_SIZES = new WeakMap<Deck, { slide: number; group: string; message: string }[]>();
function roleSizes(deck: Deck) {
  const memo = ROLE_SIZES.get(deck);
  if (memo) return memo;
  // Each layout's display sizes as the insert holds them (components roleSizes: one definition for both).
  const sizes = new Map<string, Map<number, { slide: number; group: string }[]>>();
  deck.slides.forEach((s, k) => {
    if (s.stepOf) return;
    for (const g of s.elements) for (const [key, sz] of layoutRoleSizes(g)) { const at = sizes.get(key) ?? sizes.set(key, new Map()).get(key)!; at.set(sz, [...(at.get(sz) ?? []), { slide: k, group: g.id }]); }
  });
  const out: { slide: number; group: string; message: string }[] = [];
  // A difference the eye sees side by side (more than 10%) is a warning, with the remedy: hold the role at the size the
  // tightest slide allows (r3 B12: numbers at 112 and 176px on neighbouring slides, reported as info nobody saw).
  for (const [key, at] of sizes) if (at.size > 1) {
    const least = Math.min(...at.keys()), tight = at.get(least)!.map((x) => x.slide + 1);
    for (const [sz, where] of at) if (sz !== least) for (const w of where) {
      const others = [...at].filter(([z]) => z !== sz).sort((a, b) => a[0] - b[0]).map(([z, ss]) => `${z}px on slide${ss.length > 1 ? "s" : ""} ${ss.map((x) => x.slide + 1).join(", ")}`).join(" and ");
      out.push({ slide: w.slide, group: w.group, message: `${sz / least > 1.1 ? "" : "(info) "}${key} is ${sz}px here and ${others}; one role reads as one size across the deck: hold it at one size (the tightest is ${least}px, slide${tight.length > 1 ? "s" : ""} ${tight.join(", ")}): ${sizeRemedy(key, sz, least)}` });
    }
  }
  // Steps or dates down their area on one slide and side by side on another (W5 review: numerals at 72 and 120px in one deck):
  // the layout's own choice by the room under each title, the same one everywhere once `variant` says so.
  const laid = new Map<string, { slide: number; group: string; as: "columns" | "rows"; z: number; down: boolean }[]>();
  deck.slides.forEach((s, k) => {
    if (s.stepOf) return;
    for (const g of s.elements) {
      const id = layoutIdOf(g), as = id === "process" || id === "timeline-years" ? arrangementOf(g) : undefined;
      if (!id || !as || g.type !== "group" || (g.component?.scale !== undefined && Math.abs(g.component.scale - 1) > 0.01)) continue;
      const z = Math.max(0, ...walk(g.children).filter(({ el }) => /^(num|year)-\d+$/.test(slotOf(el))).map(({ el }) => maxSize(el)));
      // Whether it could go down its area: not with a now marker between two columns, nor with no area (W5 re-review n1).
      const has = (n: string) => walk(g.children).some(({ el }) => slotOf(el) === n), down = !has("now") && (has("title") || g.component?.box?.h !== undefined || s.elements.some((e) => /^report-page(-\d+)?$/.test(e.name)));
      laid.set(id, [...(laid.get(id) ?? []), { slide: k, group: g.id, as, z, down }]);
    }
  });
  const laidAs = (id: string, as: "columns" | "rows") => (as === "columns" ? "side by side" : id === "process" ? "down the area in rows" : 'over and under its axis ("rows")'), of = { process: "numerals", "timeline-years": "dates" } as Record<string, string>;
  for (const [id, all] of laid) {
    const [cols, rows] = (["columns", "rows"] as const).map((v) => all.filter((x) => x.as === v));
    if (!cols.length || !rows.length || Math.max(...all.map((x) => x.z)) <= 1.1 * Math.min(...all.map((x) => x.z))) continue;
    // Said on the fewer (on a tie, the later ones).
    const odd = cols.length < rows.length || (cols.length === rows.length && cols[0].slide > rows[0].slide) ? cols : rows, rest = odd === cols ? rows : cols;
    const where = (xs: typeof all) => `slide${xs.length > 1 ? "s" : ""} ${xs.map((x) => x.slide + 1).join(", ")} (${of[id]} ${[...new Set(xs.map((x) => fmt(x.z)))].join(", ")}px)`;
    for (const x of odd) {
      const can = (ys: typeof all, as: string) => as === "columns" || ys.every((y) => y.down);
      const ways = [can([x], rest[0].as) && `re-run this one with "variant":"${rest[0].as}" in text`, can(rest, x.as) && `re-run the other${rest.length > 1 ? "s" : ""} with "variant":"${x.as}"${can([x], rest[0].as) ? "" : " in text"}`].filter(Boolean).join(", or ").replace(", or re-run the", ", or the");
      if (ways) out.push({ slide: x.slide, group: x.group, message: `${id} is set ${laidAs(id, x.as)} here (${of[id]} ${fmt(x.z)}px) and ${laidAs(id, rest[0].as)} on ${where(rest)}; one layout reads as one across the deck: ${ways} (insertComponent with replace)` });
    }
  }
  ROLE_SIZES.set(deck, out);
  return out;
}

// Whole-deck rhythm and furniture, on the slides being linted; each slide is compared with its neighbours.
function deckRules(deck: Deck, slide: Slide, push: (rule: RuleId, message: string | undefined, element?: string) => void, whole: boolean) {
  const i = deck.slides.indexOf(slide);
  const here = layoutOf(slide), before = i > 0 ? layoutOf(deck.slides[i - 1]) : undefined;
  // Report pages are the report recipe's running page, repeated on purpose; the steps of a step run are one slide.
  const stepped = i > 0 && runOf(slide) === runOf(deck.slides[i - 1]);
  if (here && here === before && !READ_PAGES.has(here) && !stepped) push("layout-repeat", `slide ${i} and this slide both use the "${here}" layout; vary it (another layout for this content, or a statement, number or image slide between)`);
  // Furniture: where most slides put it.
  for (const el of leaves(slide).filter((e) => FURNITURE.has(e.name))) {
    const spots = deck.slides.flatMap((s) => leaves(s).filter((e) => e.name === el.name).map((e) => `${Math.round(e.x)},${Math.round(e.y)}`));
    const [best] = [...spots.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
    const [x, y] = best[0].split(",").map(Number);
    // Furniture is the same on every page: a pixel off shows when pages are flipped (two layouts' heads 2px apart).
    if (best[1] >= 2 && Math.max(Math.abs(el.x - x), Math.abs(el.y - y)) >= 1)
      push("furniture-drift", `${q(el)} is at ${fmt(el.x)},${fmt(el.y)} but at ${x},${y} on ${best[1]} other slides; put page furniture in the same place on every slide`, el.id);
  }
  // A step run: its copies keep the first slide's element names and boxes (only opacity, colour or one element change).
  if (slide.stepOf) {
    const run = deck.slides.filter((s) => runOf(s) === slide.stepOf), most = num("deck.stepRun.max");
    if (run.length > most && run.at(-1) === slide) push("step-run", `the step run from [${slide.stepOf}] is ${run.length} slides; keep it to ${most} (split the diagram, or show the rest at once)`);
    const first = deck.slides.find((s) => s.id === slide.stepOf);
    const shape = (s: Slide) => leaves(s).filter((e) => !FURNITURE.has(e.name)).map((e) => `${e.name}@${Math.round(e.x)},${Math.round(e.y)},${Math.round(e.w)},${Math.round(e.h)}`).sort();
    if (first) {
      // Elements (by name) whose box changed, that came or that went: one is a step (dim, colour or add one).
      const a = new Set(shape(first)), b = shape(slide), name = (k: string) => k.slice(0, k.lastIndexOf("@"));
      const changed = new Set([...b.filter((k) => !a.has(k)), ...[...a].filter((k) => !b.includes(k))].map(name)).size;
      if (changed > 1) push("step-run", `this step of the run from [${slide.stepOf}] moves or renames ${changed} elements; steps keep the first slide's elements in place (dim, colour or add one)`);
    }
  }
  // Shown decks: the same composition (a title-size heading top left over a body block) slide after slide.
  if (covers("deck.compositionRun.max", deck.recipe)) {
    const most = num("deck.compositionRun.max", deck.recipe);
    let n = 0;
    for (let k = i; k >= 0 && titledBody(deck.slides[k]); k--) if (k === i || runOf(deck.slides[k]) !== runOf(deck.slides[k + 1])) n++;
    const next = deck.slides[i + 1];
    if (n > most && !(next && titledBody(next) && runOf(next) !== runOf(slide)))
      push("composition-run", `${n} slides in a row open with a title top left over a body block (whatever the block: steps, a table, numbers); ${an(deck.recipe)} deck changes composition every ${most} at most. Move one that this recipe has and that is not a titled page between them, or say one of these as one: ${others(deck.recipe!, "titled")}`);
    // Claims set as centred text alone on one ground: a run of them, and many of them however spread (r6 A6: ten of a
    // talk's 22 content slides, never four in a row, read as one slide repeated).
    const claims = plainClaims(deck), here = claims.indexOf(slide);
    if (here >= 0) {
      let k = 1;
      const counted = deck.slides.filter((s) => runOf(s) === s.id), at = counted.indexOf(slide);
      while (claims.includes(counted[at - k])) k++;
      if (k > most && !claims.includes(counted[at + 1]))
        push("composition-run", `${k} slides in a row are a claim centred alone on the same ground; ${an(deck.recipe)} deck changes composition every ${most} at most: ${others(deck.recipe!, "claim")}`);
      const content = counted.filter((s, j) => j > 0 && j < counted.length - 1 && !NOT_EXHIBITS.has(layoutOf(s) ?? ""));
      if (here === claims.length - 1 && claims.length > 2 * most && claims.length > PLAIN_SHARE * content.length)
        push("composition-run", `${claims.length} of the deck's ${content.length} content slides are a claim centred alone on the same ground (slides ${claims.map((s) => deck.slides.indexOf(s) + 1).join(", ")}): they read as one slide repeated. Keep the few that turn the talk and give the others another composition: ${others(deck.recipe!, "claim")}`);
    }
  }
  if (i === deck.slides.length - 1 && i > 0 && !(deck.recipe && covers("closing.thanksOnly", deck.recipe) && flag("closing.thanksOnly", deck.recipe))) {
    const said = leaves(slide).filter(hasText).map((e) => paragraphsToText(paras(e)).trim());
    if (said.length && said.every((t) => THANKS.test(t)))
      push("closing-empty", `the last slide only says "${said.join(" / ")}"; end on what to remember and what happens next (closing-line: the line, where to go, a URL; closing: the decision, owner and date)`);
  }
  // A slide with nothing on it but page furniture (round r7 A18: one left behind when two ideas were merged). One with a
  // ground of its own (a dark pause) is meant.
  if (whole && deck.slides.length > 1 && !slide.stepOf && slide.background === "bg" && !leaves(slide).some((e) => !FURNITURE.has(slotOf(e)) && (e.type !== "text" || hasText(e))))
    push("blank-slide", "nothing is on this slide; fill it or delete it (deleteSlide)");
  // One role, one size (r5 B14, C4: the finding was filed under slide 1, the cover): on each slide whose role stands
  // larger than the tightest slide's, on its group.
  if (whole && !slide.stepOf) for (const f of roleSizes(deck).filter((x) => x.slide === i)) push("role-size", f.message, f.group);
  // Filed on the first slide that has the extra hue, which names it (round r7 A16: on slide 1 for a colour on slide 23).
  if (whole && deck.recipe && covers("color.accentHues.max", deck.recipe)) {
    const hues = deckHues(deck), most = num("color.accentHues.max", deck.recipe);
    for (const h of hues.slice(most)) if ([...h.where.keys()][0] === i)
      push("accent-hues", `the deck uses ${hues.length} accent hues (${hues.map((x) => x.hue).join(", ")}); a ${deck.recipe} deck keeps to ${most}: one accent, meaning one thing. ${h.hue} is on ${[...h.where].slice(0, 4).map(([k, e]) => `slide ${k + 1} (${q(e)})`).join(", ")}${h.where.size > 4 ? ` and ${h.where.size - 4} more` : ""}`, h.where.get(i)!.id);
  }
  if (!whole || i !== 0) return;
  // Kinds of transition between slides, a cut included: a third kind reads as decoration (checklist D13).
  const kinds = new Map<string, number>();
  for (const s of deck.slides.slice(1)) kinds.set(s.transition.effect, (kinds.get(s.transition.effect) ?? 0) + 1);
  const kindsMax = num("motion.transitionTypes.max");
  if (kinds.size > kindsMax) push("transition-types", `(info) the deck moves between slides in ${kinds.size} ways (${[...kinds].map(([k, n]) => `${k === "none" ? "cut" : k} on ${n}`).join(", ")}); keep to ${kindsMax} (motion.transitionTypes.max): cut between slides, step runs included, and one transition into sections`);
  const states = new Set(deck.slides.map(backState)), most = num("deck.backgroundStates.max"), every = pair("deck.sectionEvery")[1];
  if (states.size > most)
    push("deck-rhythm", `${states.size} slide backgrounds (${[...states].join(", ")}); keep to ${most}: the page background, one for sections and at most one more`);
  const oneBackground = KB_RECIPES.find((r) => r.id === deck.recipe)?.background.states === 1;
  if (deck.slides.length > every && states.size === 1 && !oneBackground)
    push("deck-rhythm", `all ${deck.slides.length} slides share one background; give sections a different one (a section-panel, or the slide background set to surface, text or accent1)`);
  let run = 0;
  for (const [k, s] of deck.slides.entries()) {
    if (s.stepOf) continue; // a step run is one slide
    const brk = BREAKS.has(layoutOf(s) ?? "") || sparseSlide(s) || leaves(s).some((e) => e.type === "image" && e.w * e.h >= 0.3 * SLIDE_W * SLIDE_H);
    run = brk ? 0 : run + 1;
    if (run === every) push("deck-rhythm", `slides ${k - every + 2}–${k + 1} are ${every} content slides in a row with no section, statement or image slide; break them up`);
  }
}

// Page numbers and section labels where the recipe wants them (recipes.json <id>.furniture): none on shown decks, on
// every content slide of read and pitch decks. Openers, sections and closings are not content slides.
const OPENERS = new Set(["cover", "cover-image", "section", "section-panel", "closing", "statement", "image-full", "quote-portrait", "statement-center", "feature-name", "agenda-progress", "closing-line"]);
function furnitureMismatch(deck: Deck, slide: Slide): string | undefined {
  const f = KB_RECIPES.find((r) => r.id === deck.recipe)?.furniture;
  if (!f) return;
  const all = leaves(slide).flatMap((e) => paras(e).flatMap((p) => p.runs.map((r) => ({ e, r }))));
  const number = all.some(({ r }) => r.field === "slideNumber"), label = leaves(slide).some((e) => e.name === "section-label" && hasText(e));
  if (!f.pageNumber && (number || label))
    return `${an(deck.recipe)} deck shows no ${number ? "page number" : "section label"}${f.deckMark ? " (one small deck-mark at most)" : ""}; delete it`;
  // A photo that runs under the page number's corner (1120,666) makes the slide a picture slide, not a page.
  const bleed = leaves(slide).some((e) => e.type === "image" && e.x + e.w >= 1200 && e.y + e.h >= 690);
  const i = deck.slides.indexOf(slide), content = i > 0 && i < deck.slides.length - 1 && !OPENERS.has(layoutOf(slide) ?? "") && !sparseSlide(slide) && !bleed;
  // One rule (r2 B8): a content page carries the section label and the page number, once; a deck name is optional.
  const twice = (["section-label", "page-number"] as const).find((n) => leaves(slide).filter((e) => e.name === n || (n === "page-number" && paras(e).some((p) => p.runs.some((r) => r.field === "slideNumber")))).length > 1);
  if (twice) return `this page draws its ${twice} twice (a page layout's own and page-furniture's): report-page, kpi-verdict and exhibit carry the section label, the page number and an optional deck name (their deck-name slot); delete the page-furniture group`;
  if (f.pageNumber && content && !number) return `${an(deck.recipe)} deck numbers every content page; insert page-furniture (or a page-number run with field slideNumber) at the same place as on the other pages (a slide whose photo bleeds to the bottom right corner is a picture slide and needs none)`;
  if (f.pageNumber && f.sectionLabel && content && !label) return `${an(deck.recipe)} deck puts the section label on every content page (with the page number; a deck name is optional); fill section-label (report-page, kpi-verdict, exhibit) or insert page-furniture with it`;
}

// A read deck's running pages, repeated on purpose (rules.json deck.layoutRepeat.max note).
const READ_PAGES = new Set(["report-page", "kpi-verdict", "exhibit"]);
/** The step run a slide belongs to: its first slide's id. */
const runOf = (s: Slide) => s.stepOf ?? s.id;
/** A title-top-left-over-body composition: the slide's topmost text sits at x < 160, y < 140 at 36–64px, and text, a chart
 * or a table sits under it below y 180 (spec v3 §4.5, measured without the component's name). The body's figures may be
 * larger than the title (r6 C12: steps, a table, numbers and a before-after, four titled pages in a row, where only the
 * slide's largest text was looked at). Openers, sections and the close are not. */
function titledBody(s: Slide): boolean {
  if (OPENERS.has(layoutOf(s) ?? "")) return false;
  const els = leaves(s).filter((e) => !furnitureBand(e));
  const t = texts(els).filter((e) => !isSeq(e));
  if (!t.length) return false;
  const top = t.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a)), size = maxSize(top);
  return top.x < 160 && top.y < 140 && size >= 36 && size <= 64 && els.some((e) => e !== top && e.y > 180 && (e.type === "chart" || e.type === "table" || ((e.type === "text" || e.type === "shape") && hasText(e))));
}
/** The share of a shown deck's content slides that may be a claim alone on one ground before they read as one slide. */
const PLAIN_SHARE = 1 / 3;
/** A claim centred alone on the slide: the statement layouts, or the like by hand (up to three texts, all centred, the
 * largest no figure), with no picture, chart, table or panel. Sections, covers and closes are not. */
function plainClaim(s: Slide): boolean {
  const els = leaves(s).filter((e) => !furnitureBand(e) && !FURNITURE.has(e.name)), id = layoutOf(s);
  if (els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table" || (e.type === "shape" && e.geometry !== "line" && e.fill !== undefined))) return false;
  if (id !== undefined && id !== "statement" && id !== "statement-center") return false;
  const t = texts(els);
  if (!t.length || t.length > 3 || !t.every((e) => paras(e).every((p) => p.align === "center"))) return false;
  return !isFigure(t.reduce((a, b) => (maxSize(b) > maxSize(a) ? b : a)));
}
/** The deck's plain claims on the ground most of them share (a step run once; not the cover or the last slide). */
const PLAIN = new WeakMap<Deck, Slide[]>();
function plainClaims(deck: Deck): Slide[] {
  const memo = PLAIN.get(deck);
  if (memo) return memo;
  const all = deck.slides.filter((s, i) => i > 0 && i < deck.slides.length - 1 && runOf(s) === s.id && plainClaim(s)), grounds = new Map<string, Slide[]>();
  for (const s of all) grounds.set(backState(s), [...(grounds.get(backState(s)) ?? []), s]);
  const out = [...grounds.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  PLAIN.set(deck, out);
  return out;
}
/** What else the recipe has to set such a slide as: its own beats' layouts of another composition, by what they need. */
function others(recipe: string, of: "titled" | "claim"): string {
  const has = new Set(KB_RECIPES.find((r) => r.id === recipe)?.beats.flatMap((b) => b.layouts) ?? []);
  const pick = (ids: string[]) => ids.filter((id) => has.has(id)).join(", ");
  const photo = pick(["split-image", "image-full", "quote-on-image", "quote-portrait", "screenshot", "screen-zoom", "product-stage"]), number = pick(["hero-stat"]), list = pick(["focus-list", "bar-compare", "process", "before-after", "label-list"]), quote = pick(["quote"]);
  return (of === "titled"
    ? [pick(["statement-center", "statement"]) && `its conclusion alone as a claim (${pick(["statement-center", "statement"])})`, number && `its one figure (${number})`, photo && `a picture or a screen (${photo})`]
    : [`a photo behind the words (the "image" slot of statement-center)`, number && `the claim's figure alone (${number})`, photo && `a picture or a screen beside or under the words (${photo})`, list && `the things it names, shown (${list})`, quote && `someone's words (${quote})`, `another ground for the ones that turn the talk (updateSlide background "text" or "surface", its words in "bg" or "text"; deck.backgroundStates.max ${num("deck.backgroundStates.max")})`]).filter(Boolean).join("; ");
}
const THANKS = /^(감사합니다|고맙습니다|감사드립니다|thank you|thanks|q\s*&\s*a|questions\??|질문|질의응답|질문 있으신가요\??)[.!]?$/i;
const NEUTRALS = ["bg", "surface", "text", "muted"];
/** The non-neutral hues a deck paints with (theme tokens resolved, 30° bins), for accent-hues: the theme accent's first, then
 * by how many slides have them; with the slides (index) and what has each there. */
type Hue = { hue: string; where: Map<number, Element> };
const HUES = new WeakMap<Deck, Hue[]>();
function deckHues(deck: Deck): Hue[] {
  const known = HUES.get(deck);
  if (known) return known;
  const bins = new Map<number, Map<number, Element>>();
  const bin = (hex: string) => { const c = hue(hex); return c.s >= 25 && c.l > 12 && c.l < 92 ? Math.round(c.h / 30) % 12 : undefined; };
  // The theme's neutrals (bg, surface, text, muted) are its paper and ink, however tinted (paper's surface #e9e1d2),
  // and its own gradients (gradient.hero) its palette: neither is an extra accent.
  const neutral = new Set(NEUTRALS.map((t) => resolveColor(deck.theme, t).slice(0, 7).toLowerCase()));
  deck.slides.forEach((s, i) => {
    for (const e of leaves(s)) {
      const add = (c: Paint | undefined) => {
        if (typeof c === "string" && c.startsWith("gradient.")) return;
        for (const h of (c && paintHexes(deck.theme, c, "#ffffff")) || []) {
          const b = neutral.has(h.slice(0, 7).toLowerCase()) ? undefined : bin(h.slice(0, 7).toLowerCase());
          if (b === undefined) continue;
          const at = bins.get(b) ?? new Map<number, Element>();
          if (!at.has(i)) at.set(i, e);
          bins.set(b, at);
        }
      };
      for (const p of paras(e)) for (const r of p.runs) if (r.text.trim()) add(r.color);
      if (e.type === "shape") { add(e.fill); add(e.stroke?.color); }
      if (e.type === "chart") for (const c of chartColors(e, deck.theme)) add(c);
      if (e.type === "table") for (const row of e.cells) for (const c of row) add(c.fill);
    }
  });
  const main = bin(resolveColor(deck.theme, "accent1").slice(0, 7).toLowerCase());
  const out = [...bins].sort((a, b) => Number(b[0] === main) - Number(a[0] === main) || b[1].size - a[1].size).map(([b, where]) => ({ hue: `${b * 30}°`, where }));
  HUES.set(deck, out);
  return out;
}

// Horizontal rules: flat lines, and a table's top, header and bottom rules (ruled) or its top edge (grid).
type Rule = { el: Element; what: string; y: number; x0: number; x1: number; header?: boolean };
function rulesOf(el: Element): Rule[] {
  if (el.type === "shape" && el.geometry === "line" && el.h < 1 && el.stroke) return [{ el, what: q(el), y: el.y, x0: el.x, x1: el.x + el.w }];
  if (el.type !== "table") return [];
  const at = (what: string, y: number, header?: boolean): Rule => ({ el, what: `${q(el)} ${what}`, y, x0: el.x, x1: el.x + el.w, header });
  if (!el.rules) return [at("top edge", el.y)];
  return [el.rules.top && at("top rule", el.y), el.rules.header && el.header && at("header rule", el.y + el.rows[0], true), el.rules.bottom && at("bottom rule", el.y + el.h)].filter((r): r is Rule => !!r);
}
const DOUBLE_HINT = `on a report page fill its "table" slot instead (insertComponent report-page with text.table, tab-separated rows: the page drops its own rule)`;
/** Two rules that read as one doubled line: two horizontal rules (any widths) over the same stretch, at most
 * layout.doubleRule.gap apart with no text between them (a body block under a page's rule that brings its own top rule);
 * or a line just above a ruled table of the same width (32px or less, no top rule of its own) whose header rule repeats
 * it under the header row. */
function doubleRules(els: Element[]): [string, string][] {
  const rules = els.flatMap(rulesOf), out: [string, string][] = [], gap = num("layout.doubleRule.gap");
  const texts = els.filter((e) => e.type !== "table" && hasText(e));
  rules.forEach((a, i) => rules.slice(i + 1).forEach((b) => {
    if (a.el === b.el) return;
    const [hi, lo] = a.y <= b.y ? [a, b] : [b, a];
    // Over the same stretch: they overlap by at least half the shorter one.
    const x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1), shared = x1 - x0 >= 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0);
    const between = texts.some((t) => t.y < lo.y && t.y + t.h > hi.y && t.x < x1 && t.x + t.w > x0);
    // Two strokes a pixel or two apart draw as one line, not two.
    const near = shared && lo.y - hi.y > 2 && lo.y - hi.y <= gap && !between;
    const overTable = Math.abs(a.x0 - b.x0) <= 8 && Math.abs(a.x1 - b.x1) <= 8 && lo.header && lo.el.type === "table" && hi.el.type === "shape" && lo.el.y - hi.y >= 0 && lo.el.y - hi.y <= 32 && !lo.el.rules?.top;
    // The one to delete (r2 B4): the upper line (a page's rule over a block that brings its own), else the line of the two.
    const del = hi.el.type === "shape" ? hi.el : lo.el;
    if (overTable) out.push([del.id, `${hi.what} and ${lo.what} run the same width ${fmt(lo.y - hi.y)}px apart with only the header row between and read as a double line; delete ${q(del)} [${del.id}], or ${DOUBLE_HINT}`]);
    else if (near) out.push([del.id, `${hi.what} and ${lo.what} are two rules ${fmt(lo.y - hi.y)}px apart with nothing between them and read as a double line; delete ${q(del)} [${del.id}] (the block under it brings its own top rule), or ${DOUBLE_HINT}`]);
  }));
  return out;
}

/** A read page's body rows as heavy as its head message (r2 B17: a spec-list's 28px bold values beside a 28px bold head
 * message): a text below the head message, no key figure and no furniture, at its size or more and its weight or more. */
function heavyRows(els: Element[], theme: Theme): [string, string][] {
  const head = els.find((e) => (e.name === "headline" || e.name === "verdict") && hasText(e));
  if (!head) return [];
  const top = (e: Element) => paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim()).reduce<{ size: number; weight: number }>((m, r) => {
    const s = r.size ?? RUN_SIZE, w = (r.text.match(/[가-힯]/) ? runType(r, theme).eaWeight : runType(r, theme).weight);
    return s > m.size || (s === m.size && w > m.weight) ? { size: s, weight: w } : m;
  }, { size: 0, weight: 0 });
  const h = top(head);
  return els.filter((e) => e !== head && (e.type === "text" || e.type === "shape") && hasText(e) && e.y >= head.y + head.h - 1 && !furnitureBand(e) && !FURNITURE.has(e.name) && !/^(year|metric|price)-\d+$/.test(slotOf(e)) && !KEY_NUMBER.test(paragraphsToText(paras(e)).trim()))
    .flatMap((e) => { const r = top(e); return r.size >= h.size && r.weight >= h.weight ? [[e.id, `${q(e)} is ${fmt(r.size)}px at weight ${r.weight}, as heavy as the head message ${q(head)} (${fmt(h.size)}px, ${h.weight}); a read page's rows sit under it: set them in the body role (\`type.body.min\` up, at most the lead role's smallest) or a lighter weight`] as [string, string]] : []; });
}
/** Two bar or line charts on one slide that show one kind of value (the same format prefix and suffix, or neither with
 * overlapping data) on different value axes: equal values draw at different lengths (r2 B7: 46% longer than 61%). */
function chartScales(els: Element[]): [string, string][] {
  const charts = els.filter((e): e is ChartEl => e.type === "chart" && e.kind !== "pie"), out: [string, string][] = [];
  const unit = (c: ChartEl) => `${c.format?.prefix ?? ""}|${c.format?.suffix ?? ""}`;
  const span = (c: ChartEl) => { const v = c.series.flatMap((s) => s.values); return [Math.min(...v), Math.max(...v)]; };
  charts.forEach((a, i) => charts.slice(i + 1).forEach((b) => {
    const [a0, a1] = span(a), [b0, b1] = span(b);
    const same = unit(a) === unit(b) && (unit(a) !== "|" || (a1 >= b0 && b1 >= a0));
    const sa = valueScale(a), sb = valueScale(b);
    if (!same) return;
    const lo = Math.min(sa.min, sb.min), hi = Math.max(sa.max, sb.max), what = unit(a) === "|" ? "values in the same range" : `values in ${unit(a).replace("|", "…")}`;
    if (sa.min !== sb.min || sa.max !== sb.max) {
      out.push([b.id, `${q(a)} runs its value axis ${fmt(sa.min)}–${fmt(sa.max)} and ${q(b)} ${fmt(sb.min)}–${fmt(sb.max)}, both showing ${what}: equal values draw at different lengths; set the same max on both (update {"max":${fmt(hi)}${lo < 0 ? `,"min":${fmt(lo)}` : ""}} on each)`]);
      return;
    }
    // One scale is not one length (r3 B12): each plot starts after its own category labels, so the same max drew 61%
    // and 46% bars differently long. What is drawn is compared: pixels a unit takes, within 3%.
    const pa = pxPerUnit(a), pb = pxPerUnit(b);
    if (Math.abs(pa - pb) > 0.03 * Math.max(pa, pb))
      out.push([b.id, `${q(a)} and ${q(b)} share the value axis ${fmt(sa.min)}–${fmt(sa.max)} but draw a unit at ${fmt(pa)} and ${fmt(pb)}px (their plots start after category labels of different widths, or the charts differ in size): equal values draw at different lengths; draw them as one chart-pair (insertComponent chart-pair: one scale, plots aligned), or give both the same size and the same "labelWidth"`]);
  }));
  return out;
}

// One element's type checks: display line height, last-line orphans are measured (ko-orphan) in measure.ts.
function displayLeading(el: Element, recipe: string | undefined): string | undefined {
  if (el.type === "table") return; // cells are lines of their own
  // A number with its unit is one line: a number slot, or a value or price slot that holds a figure ("250개", "39,000원").
  if (recipe && (/^(metric-\d+|number|figure)$/.test(el.name) || (/^(value|price)-\d+$/.test(el.name) && KEY_NUMBER.test(paragraphsToText(paras(el)).trim().replace(QUALIFIER_LEAD, ""))))) return;
  for (const p of paras(el)) {
    const t = paragraphsToText([p]), size = Math.max(0, ...p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? RUN_SIZE)), lh = p.lineHeight ?? 1.2;
    if (!t.trim()) continue;
    // Only where it shows: several lines (given, or likely to wrap at ~0.55 em a character).
    const lines = paras(el).length > 1 || t.length * size * 0.55 > el.w;
    if (size >= 60 && lines && !HANGUL.test(t) && /[A-Za-z]/.test(t) && lh > 1.1) return `${q(el)} is ${fmt(size)}px Latin at line height ${lh}; set display type at 0.95–1.05`;
  }
  const ps = paras(el).filter((p) => HANGUL.test(paragraphsToText([p])));
  const size = maxSize(el), lh = Math.min(...ps.map((p) => p.lineHeight ?? 1.2));
  if (!recipe) {
    const floor = num("ko.lineHeight.min", "none");
    if (ps.length >= 2 && size >= 36 && lh < floor) return `${q(el)} is a multi-line Korean title at line height ${lh}; Hangul needs 1.2–1.3`;
    return;
  }
  // Several lines: given as paragraphs, or wrapping (about one em a Hangul syllable, half an em anything else).
  const est = (t: string) => [...t].reduce((w, ch) => w + (HANGUL.test(ch) ? 0.95 : 0.55), 0) * size;
  const wraps = ps.length >= 2 || ps.some((p) => est(paragraphsToText([p])) > el.w);
  const band = koBand(size), floor = num("ko.lineHeight.min", band);
  if (ps.length && wraps && lh < floor) return `${q(el)} is multi-line Korean at ${fmt(size)}px with line height ${lh}; Hangul ${band} text needs at least ${floor}`;
}

// ---- depth (spec v3 M1, M5): gradients, text over photos, one photo treatment ----
const isGradient = (theme: Theme, p: Paint | undefined) => !!gradientOf(theme, p);
/** What carries a gradient on a slide: the background, shapes (a radial one is a glow) and text elements with gradient runs. */
function gradientsOn(theme: Theme, slide: Slide, els: Element[]) {
  const shapes = els.filter((e) => e.type === "shape" && isGradient(theme, e.fill));
  const glows = shapes.filter((e) => e.type === "shape" && gradientOf(theme, e.fill)?.kind === "radial");
  const runs = els.filter((e) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && isGradient(theme, r.color))));
  const all = [...(isGradient(theme, slide.background) ? ["the background"] : []), ...[...shapes, ...runs].map(q)];
  const stops = [slide.background, ...shapes.map((e) => (e as Element & { fill?: Paint }).fill), ...runs.flatMap((e) => paras(e).flatMap((p) => p.runs.map((r) => r.color)))]
    .map((p) => gradientOf(theme, p)?.stops.length ?? 0);
  return { all, glows, stops: Math.max(0, ...stops) };
}
const NO_GRADIENT = /^(chart|table)$/;
function gradientUse(theme: Theme, slide: Slide, els: Element[]): string[] {
  const g = gradientsOn(theme, slide, els), out: string[] = [];
  if (!g.all.length) return out;
  const most = num("gradient.perSlide.max"), stops = num("gradient.stops.max"), glows = num("glow.perSlide.max");
  if (g.all.length > most) out.push(`${g.all.length} gradients on one slide (${g.all.join(", ")}); keep to ${most}: one surface or one word`);
  if (g.stops > stops) out.push(`a gradient with ${g.stops} stops; keep to ${stops}`);
  if (g.glows.length > glows) out.push(`${g.glows.length} glows (radial gradients); one light behind one thing`);
  if (g.glows.length && els.some((e) => (e.type === "image" || e.type === "shape") && e.shadow)) out.push(`a glow and a shadow on one slide; a product sits on one of them (a glow, or a shadow under it), not both`);
  const allowed = RULES["gradient.allowedLayouts"].value as Record<string, boolean>, here = layoutOf(slide);
  if (here && !allowed[here]) out.push(`a gradient on a "${here}" slide; gradients belong on covers, sections, statements, feature names, hero numbers, product stages and photos, not on data, cards or report pages`);
  else if (els.some((e) => NO_GRADIENT.test(e.type))) out.push(`a gradient on a slide with a ${els.find((e) => NO_GRADIENT.test(e.type))!.type}; keep data on a plain background`);
  return out;
}

/** Drop shadows past one on a slide, or on a card that carries text: a shadow lifts one thing (unslop: glows and
 * shadowed cards are machine defaults). Pictures under one shadow are one treatment. Gradients and glows are gradient-use's. */
function effectSlop(els: Element[]): [string | undefined, string][] {
  const cast = (e: Element) => ((e.type === "shape" || e.type === "image") && e.shadow && (e.shadow.blur || e.shadow.x || e.shadow.y) && !/^#.{6}00$/.test(e.shadow.color) ? e.shadow : undefined);
  const shadowed = els.filter(cast), most = num("effect.shadows.perSlide.max");
  const out: [string | undefined, string][] = shadowed.filter((e) => e.type === "shape" && hasText(e)).map((e) => [e.id, `${q(e)} is a drop-shadowed card; drop the shadow and separate it by space or a surface colour`]);
  const treatments = new Set(shadowed.map((e) => (e.type === "image" ? JSON.stringify(cast(e)) : e.id)));
  if (treatments.size > most) out.push([undefined, `${shadowed.length} drop shadows on one slide (${shadowed.map(q).join(", ")}); keep to ${most}: a shadow lifts one thing, such as a product on its floor`]);
  return out;
}

// Latin words in capitals ("ROI" is an acronym, "GROW FASTER NOW" is shouting).
const CAPS_WORD = /^[A-Z][A-Z0-9'’&-]+[!?.]*$/;
// Words that make a run of capitals a sentence, however short its words.
const SENTENCE_WORD = /^(THE|A|AN|AND|OR|OF|TO|IN|ON|FOR|WITH|YOUR|OUR|MY|WE|YOU|IT|IS|ARE|BE|NOW|NOT|NO|ALL|THIS|THAT|GET|GO|DO|UP)[!?.]*$/;
/** What somebody said is theirs: its words, capitals and marks are not the slide's. */
const unquoted = (t: string) => t.replace(/[“"«「『〈《][^”"»」』〉》]*[”"»」』〉》]|(?<![\p{L}\p{N}])[‘'][^’']*[’'](?![\p{L}\p{N}])/gu, " ");
/** The longest run of capitals in `t` that reads as a sentence, in words: a list of names or acronyms ("ROI, SLA and NPS",
 * "NASA ESA JAXA ISRO") is none, and a comma, a slash or a word in another case ends a run. */
function shoutedWords(t: string): number {
  let most = 0;
  for (const part of t.split(/[,，/·|&;:()–—•\n]|\s[-+]\s/)) {
    let run: string[] = [];
    for (const w of [...part.trim().split(/\s+/), ""]) {
      if (CAPS_WORD.test(w)) { run.push(w); continue; }
      const letters = run.reduce((n, x) => n + x.replace(/[^A-Z]/g, "").length, 0);
      if (run.some((x) => SENTENCE_WORD.test(x)) || letters > 4 * run.length) most = Math.max(most, run.length);
      run = /^[AI]$/.test(w) ? [...run, w] : [];
    }
  }
  return most;
}
/** Copy that shouts: a long run of capitals above label size, or exclamation marks repeated or on several lines. */
function shoutyCopy(els: Element[]): [string | undefined, string][] {
  const out: [string | undefined, string][] = [], words = num("copy.caps.words.max"), label = num("copy.caps.labelSize.max"), bangs = num("copy.exclaim.perSlide.max");
  let exclaimed = 0;
  for (const el of els) if (slotOf(el) !== "quote") for (const pa of paras(el)) {
    const t = unquoted(paragraphsToText([pa])).trim(), caps = shoutedWords(t), size = Math.max(0, ...pa.runs.map((r) => r.size ?? RUN_SIZE));
    if (caps > words && size > label) out.push([el.id, `${q(el)} sets ${caps} words in capitals at ${size}px; write it in sentence case (capitals only for a short label at ${label}px or less)`]);
    if (/[!！]{2,}/.test(t)) out.push([el.id, `${q(el)} repeats exclamation marks ("${t.match(/\S*[!！]{2,}/)![0]}"); say it once, without them`]);
    exclaimed += (t.match(/[!！](?=\s|$)/g) ?? []).length;
  }
  if (exclaimed > bangs) out.push([undefined, `${exclaimed} exclamation marks on one slide; emphasise by size, colour or dimming instead (keep to ${bangs})`]);
  return out;
}

/** Content running closer to the right edge than it starts from the left (taste-skill: equal side margins), by where its
 * words end. Bleeds (an edge at 0 or the slide's width), rotated pieces and furniture are left alone; a block that stops
 * short is vertical-balance's. */
function sideMargins(els: Element[], theme: Theme): string | undefined {
  const content = els.filter((e) => !furnitureBand(e) && !fullSlide(e) && !e.rotation && !(e.type === "shape" && e.geometry === "line") && !(e.type === "text" && !hasText(e)));
  if (content.length < 2) return;
  const left = Math.min(...content.map((e) => e.x)), right = SLIDE_W - Math.max(...content.map((e) => inkRight(e, theme)));
  // Inside the measured margin band on the left, past it on the right: built-in insets (a list set in from a numeral
  // column) start further in and are not this.
  const [lo, hi] = pair("margin.left"), tol = num("margin.side.tolerance");
  if (right <= 0 || left < lo || left > hi || right >= lo || left - right <= tol) return;
  return `the content starts ${fmt(left)}px from the left edge but reaches ${fmt(right)}px from the right; keep the right margin ${fmt(left)}px too`;
}

/** Animations and the transition into the slide timed outside the motion tokens (entrances, exits, fade and morph).
 * Easing is not checked: it is fixed per effect (element effects linear as the PowerPoint presets they export to,
 * transitions and morph an ease-in-out), and no op sets it. */
function motionDuration(slide: Slide): [string | undefined, string][] {
  const out: [string | undefined, string][] = [];
  const name = (id: string) => slide.elements.find((e) => e.id === id)?.name ?? id; // animations target top-level elements
  for (const a of slide.animations) {
    const key = a.kind === "entrance" ? "motion.entrance.duration" : a.kind === "exit" ? "motion.exit.duration" : undefined;
    if (!key || a.effect === "appear") continue;
    const [lo, hi] = pair(key);
    if (a.duration < lo || a.duration > hi) out.push([a.target, `"${name(a.target)}" ${a.kind} ${a.effect} runs ${a.duration} ms; keep ${a.kind}s to ${lo}–${hi} ms (${key})`]);
  }
  const t = slide.transition, range = (RULES["motion.transition.duration"].value as Record<string, [number, number]>)[t.effect];
  if (range && (t.duration < range[0] || t.duration > range[1])) out.push([undefined, `the ${t.effect} transition into this slide runs ${t.duration} ms; keep ${t.effect} to ${range[0]}–${range[1]} ms (motion.transition.duration)`]);
  return out;
}

/** Three or more items of one size and kind in a row or column with unequal gaps between them (unslop: uneven spacing).
 * Not uneven: marks (dots, ticks, stars, placed by what they stand for), a heading over its items, a row with something in
 * its wider gap, and items set apart on purpose: the same spacing read from either end (pairs, two wings), or groups. */
function unevenGaps(slide: Slide, locked: (id: string) => boolean): [string, string][] {
  const items = slide.elements.filter((e) => !furnitureBand(e)), tol = num("layout.gap.tolerance"), out: [string, string][] = [], shown = together(slide);
  const near = (a: number, b: number, by = 2) => Math.abs(a - b) <= by, MARK = 48;
  const kind = (e: Element) => `${e.type}${e.type === "shape" ? e.geometry : ""}${e.type === "text" ? ` ${maxSize(e)} ${paras(e)[0]?.runs[0]?.bold ?? ""}` : ""}`;
  for (const [pos, size, cross, crossSize] of [["x", "w", "y", "h"], ["y", "h", "x", "w"]] as const) {
    const done = new Set<string>();
    for (const e of items) {
      if (done.has(e.id)) continue;
      const row = items.filter((o) => near(o[cross], e[cross]) && near(o[crossSize], e[crossSize]) && near(o[size], e[size]) && kind(o) === kind(e)).sort((a, b) => a[pos] - b[pos]);
      row.forEach((o) => done.add(o.id));
      if (row.length < 3 || Math.max(e.w, e.h) < MARK || (e.type === "shape" && (e.geometry === "line" || Math.min(e.w, e.h) < 8)) || row.some((o) => locked(o.id)) || row.some((o) => !shown(o.id, row[0].id))) continue;
      const gaps = row.slice(1).map((o, i) => o[pos] - (row[i][pos] + row[i][size])), least = Math.min(...gaps), most = Math.max(...gaps);
      if (least < 0 || most - least <= tol) continue;
      const wide = gaps.map((g) => g - least > tol), grouped = gaps.length > 2 && most >= 2 * least && gaps.every((g) => near(g, least, tol) || near(g, most, tol)) && 2 * wide.filter(Boolean).length < gaps.length;
      if (gaps.length > 2 && (gaps.every((g, i) => near(g, gaps[gaps.length - 1 - i], tol)) || grouped)) continue;
      // Something stands in the wider gap: an arrow, a rule, a "vs".
      const between = (i: number) => items.some((o) => !row.includes(o) && o[pos] < row[i + 1][pos] && o[pos] + o[size] > row[i][pos] + row[i][size] && o[pos] >= row[i][pos] && o[pos] + o[size] <= row[i + 1][pos] + row[i + 1][size] && o[cross] < e[cross] + e[crossSize] && o[cross] + o[crossSize] > e[cross]);
      if (gaps.some((_, i) => wide[i] && between(i))) continue;
      out.push([row[0].id, `${row.map(q).join(", ")} sit in a ${pos === "x" ? "row" : "column"} with gaps of ${gaps.map(fmt).join(", ")}px; space them evenly`]);
    }
  }
  return out;
}

/** A gradient's colour and alpha at a point of its box, as cssGradient draws it: linear along the angle; radial a circle
 * out to the farthest corner, in an ellipse shape the ellipse through the corners (nothing shows past the shape's edge,
 * 1/√2 of the way). Before the first stop and past the last, that stop's colour. */
function gradientAt(theme: Theme, g: NonNullable<ReturnType<typeof gradientOf>>, box: { x: number; y: number; w: number; h: number; geometry?: string }, x: number, y: number) {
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

/** Text over a photo: under it a scrim (gradient or translucent shape) or a solid panel, and the text clears
 * contrast.text.min against what shows through (the photo's cell colours under the text, the scrim over them).
 * `strict`: also name text that has neither (decks with a recipe; older decks keep their lint). */
function textOnImage(theme: Theme, slide: Slide, els: Element[], strict: boolean): [string, string][] {
  const out: [string, string][] = [];
  // What shows of an element is its own opacity times its groups' (a hand-made scrim grouped with its photo).
  const shown = new Map<string, number>();
  const walkOp = (list: Element[], k: number) => { for (const e of list) { const o = k * (e.opacity ?? 1); if (e.type === "group") walkOp(e.children, o); else shown.set(e.id, o); } };
  walkOp(slide.elements, 1);
  const opacity = (e: Element) => shown.get(e.id) ?? e.opacity ?? 1;
  const meets = (a: Element, b: Element) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const floor = paintHexes(theme, slide.background)?.[0]?.slice(0, 7) ?? "#000000";
  els.forEach((el, i) => {
    if (!hasText(el) || el.type === "image") return;
    const img = els.slice(0, i).reverse().find((e) => e.type === "image" && e.assetId && meets(e, el)) as (Element & { type: "image" }) | undefined;
    if (!img) return;
    const between = els.slice(els.indexOf(img) + 1, i).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill && meets(e, el)) as (Element & { type: "shape" })[];
    // A solid panel under the text: the contrast rule checks it.
    if (between.some((s) => layer(theme, { ...s, opacity: opacity(s) }) && !isGradient(theme, s.fill))) return;
    const scrims = between.filter((s) => layer(theme, s) !== undefined);
    // Page furniture (a slide number in a corner) is not the slide's text: with nothing under it, it is checked against
    // the photo itself (a page number put on a full-bleed photo).
    if (!scrims.length && !FURNITURE.has(el.name)) {
      if (strict) out.push([el.id, `${q(el)} sits on the photo ${q(img)} with nothing under it; put a scrim (a gradient from the background colour, as quote-on-image does) or a panel under the text`]);
      return;
    }
    const asset = getAsset(img.assetId!), c = asset && imageSourceRect(img, asset);
    // `busy`: the words read against the photo's cell means but not against its spread (a lit window, a bird).
    let worst: { ratio: number; need: number } | undefined, busy = true;
    for (const r of paras(el).flatMap((p) => p.runs)) {
      if (!r.text.trim()) continue;
      const size = r.size ?? RUN_SIZE, need = size >= 24 || (runType(r, theme).weight >= 700 && size >= 19) ? num("contrast.text.min", "large") : num("contrast.text.min", "normal");
      const fgs = paintHexes(theme, r.color ?? "text", floor);
      if (!fgs) continue;
      for (let sy = 0; sy <= 4; sy++) for (let sx = 0; sx <= 4; sx++) {
        const x = Math.max(img.x, Math.min(img.x + img.w, el.x + (el.w * sx) / 4)), y = Math.max(img.y, Math.min(img.y + img.h, el.y + (el.h * sy) / 4));
        // The photo there (its cell's mean and spread, or mid grey when its colours are unknown), then each scrim over it.
        let cells = ["#808080"];
        if (asset?.grid && c) {
          const u = c.l + ((x - img.x) / (img.w || 1)) * (1 - c.l - c.r), v = c.t + ((y - img.y) / (img.h || 1)) * (1 - c.t - c.b);
          cells = cellColours(asset, Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)))).map((cell) => over(cell.slice(0, 7), alphaOf(cell), floor));
        }
        cells.forEach((cell, k) => {
          let under = cell;
          for (const s of scrims) {
            const g = gradientOf(theme, s.fill), hex = hexOf(theme, typeof s.fill === "string" ? s.fill : "") ?? "#000000";
            const at = g ? gradientAt(theme, g, s, x, y) : { hex: hex.slice(0, 7), alpha: alphaOf(hex) };
            under = over(at.hex, at.alpha * opacity(s), under);
          }
          for (const fg of fgs) {
            const ratio = contrastRatio(fg, under);
            if (ratio >= need) continue;
            if (!k) busy = false;
            if (!worst || ratio / need < worst.ratio / worst.need) worst = { ratio, need };
          }
        });
      }
    }
    // Texture (r3 B17): letters that pass contrast can still cross a tree's crown or lit windows. The share of the words'
    // points over a cell whose edge texture shows through the scrims at photo.busy.edge or more (stars and specks aside).
    // A line on the foot line or in the head band (a source, a photo credit) is read as furniture is: by its contrast
    // against the photo's darkest and lightest spots (above), not its texture (r3 A12: a 14px credit over a ridge).
    const share = asset && !FURNITURE.has(el.name) && !inBand(el) && !(worst && busy) ? busyShare([el.type === "text" ? { ...el, ...inkOf(el, theme) } : el], img, asset, (x, y) => 1 - scrims.reduce((k, s) => {
      const g = gradientOf(theme, s.fill), hex = hexOf(theme, typeof s.fill === "string" ? s.fill : "") ?? "#000000";
      return k * (1 - (g ? gradientAt(theme, g, s, x, y).alpha : alphaOf(hex)) * opacity(s));
    }, 1)) : undefined;
    if (share !== undefined && share >= num("photo.busy.share") && !worst) out.push([el.id, `${q(el)} on the photo ${q(img)} crosses a busy part of it (edges as large as its strokes under ${Math.round(share * 100)}% of the words), though every letter passes contrast; ${calmAdvice(asset!, img)}`]);
    if (worst && busy && scrims.length) out.push([el.id, `${q(el)} on the photo ${q(img)} crosses light and dark spots (lit windows, lights, birds, branches): ${Math.floor(worst.ratio * 10) / 10}:1 at the worst of them through its scrim (needs ${worst.need === 3 ? "3.0" : worst.need}:1); the photo is too busy behind the words — move them to a calm, even area of the photo, or use split-image (the photo beside the words)`]);
    else if (worst) out.push([el.id, scrims.length ? `${q(el)} on the photo ${q(img)} is ${Math.floor(worst.ratio * 10) / 10}:1 through its scrim at its weakest point; needs ${worst.need === 3 ? "3.0" : worst.need}:1 — make the scrim more opaque where the text sits, move the text onto its dense end, or pick a calmer part of the photo`
      : `page furniture ${q(el)} sits on the photo ${q(img)} at ${Math.floor(worst.ratio * 10) / 10}:1 (needs ${worst.need === 3 ? "3.0" : worst.need}:1); a full-bleed photo slide carries no furniture: delete it here, or keep the photo inside the margins`]);
  });
  return out;
}

/** Photos (not screens: images named screen…/screenshot/zoom) in one deck: all colour or all black-and-white. */
function photoTreatment(deck: Deck): string | undefined {
  const photos = deck.slides.flatMap((s) => leaves(s)).filter((e) => e.type === "image" && e.assetId && !/^(screen|screenshot|zoom)/i.test(e.name)) as (Element & { type: "image" })[];
  const grey = photos.filter((e) => e.grayscale).length;
  if (grey && grey < photos.length) return `(info) ${grey} of ${photos.length} photos are black-and-white and the rest in colour; give every photo in the deck one treatment`;
}

export function lintDeck(deck: Deck, opts: { slides?: string[]; overflow?: (slideId: string) => string[]; orphans?: (slideId: string) => string[] } = {}): Warning[] {
  const { theme } = deck;
  const out: Warning[] = [];
  let first = true;
  for (const slide of deck.slides) {
    if (opts.slides && !opts.slides.includes(slide.id)) continue;
    const push = (rule: RuleId, message: string | undefined, element?: string) =>
      message && out.push({ slide: slide.id, ...(element && { element }), rule, message });
    const overflowed = new Set(opts.overflow?.(slide.id) ?? []);
    const orphaned = new Set(opts.orphans?.(slide.id) ?? []);
    // Rules look at leaves (group children too, against everything incl. siblings); a group's own box is not linted.
    // Animations run on top-level elements, so a child is shown when its top-level ancestor is.
    // Context dimmed behind the focus (a step run, a number over the previous diagram) is not content: it may sit under
    // other text, read faint and add no words.
    const dimmed = dimmedLeaves(slide);
    const els = leaves(slide).filter((e) => !dimmed.has(e.id));
    const top = new Map(slide.elements.flatMap((t) => leaves({ elements: [t] }).map((l) => [l.id, t.id] as const)));
    const shown = together(slide);
    const seen = (a: string, b: string) => shown(top.get(a) ?? a, top.get(b) ?? b);

    els.forEach((el, i) => {
      const below = els.slice(0, i);
      push("off-canvas", offCanvas(el), el.id);
      for (const m of overlaps(el, below, seen)) push("text-overlap", m, el.id);
      push("text-overlap", panelOverFurniture(el, els, seen, theme), el.id);
      for (const [id, m] of chartOverlaps(el, below, seen, theme)) push("text-overlap", m, id);
      if (el.type === "table") {
        for (const {row,col,cell} of anchors(el)) {
          const name=`${el.name} cell ${row+1},${col+1}`;
          const box=cellBox(el,row,col);
          const proxy: Element={id:el.id,name,type:"shape",geometry:"rect",x:el.x+box.x,y:el.y+box.y,w:box.w,h:box.h,fill:cellFill(el,cell,col),opacity:el.opacity,paragraphs:cellParagraphs(el,row,col).map((p)=>({...p,runs:p.runs.map((r)=>({...r,size:r.size??CELL_RUN_SIZE}))}))};
          if (hasText(proxy)) push("contrast",contrast(theme,slide,[...below,proxy],below.length),el.id);
          if (overflowed.has(cellKey(el.id,row,col))) push("text-overflow",`"${name}" text overflows its cell; shorten it, lower the font size or enlarge the cell`,el.id);
        }
      } else if (hasText(el)) push("contrast", contrast(theme, slide, els, i), el.id);
      if (el.type === "chart") {
        const series = num("chart.series.max"), slices = num("chart.pie.maxSlices");
        if (el.kind !== "pie" && el.series.length > series) push("chart-series", `${q(el)} has ${el.series.length} series; keep to ${series} or fewer, or split the chart`, el.id);
        const touch = touchingLabels(el, theme);
        if (touch) push("text-overlap", `${q(el)}: ${touch.by === "label" ? `the value labels "${touch.label}" and "${touch.other}" (by "${touch.category}") touch` : `the value label "${touch.label}" (by "${touch.category}") runs into the taller bar beside it`}, with the bars as wide as they go; leave the unit to a unit line (no suffix), fewer decimals, "horizontal":true, or fewer categories`, el.id);
        if (el.kind === "pie" && el.categories.length > slices) push("pie-slices", `${q(el)} has ${el.categories.length} slices; group the small ones into "Other" (5 or fewer reads best)`, el.id);
        // ponytail: checks against the slide background only, not shapes behind the chart.
        const bg = paintHexes(theme, slide.background)?.[0];
        // A series set in the receded grey beside a highlight on the slide is that highlight's context, as the bars a
        // highlight dims are (chart-pair's unlit chart): it may read faint.
        const lit = els.some((e) => e.type === "chart" && !!e.highlight?.length);
        chartColors(el, theme).forEach((c, j) => {
          if (lit && el.kind !== "pie" && el.series[j].color === "receded") return;
          // So may a pie's rest, set back from the slice it is about.
          if (el.kind === "pie" && !litSlice(el, j)) return;
          const hex = hexOf(theme, c);
          const ratio = bg && hex ? contrastRatio(hex, bg) : 3;
          if (ratio < 3) push("contrast", `${q(el)} ${el.kind === "pie" ? `slice "${el.categories[j]}"` : `series "${el.series[j].name}"`} colour ${resolveColor(theme, c)} on ${bg} is ${fmt(ratio)}:1; graphics need 3:1 (WCAG 1.4.11)`, el.id);
        });
      }
      if (el.type === "image" && !el.assetId)
        push("image-slot", `image slot ${q(el)} is empty: it exports as a placeholder panel; fill it with update props {"path":"/absolute/photo.jpg"} or delete it`, el.id);
      for (const m of nearAlign(el, below)) push("near-align", m, el.id);
      for (const hex of el.type === "shape" && el.geometry !== "line" && el.fill ? paintHexes(theme, el.fill, "#ffffff") ?? [] : [])
        if (isPurple(hex)) { push("ai-palette", `${q(el)} fill ${hex}: ${PURPLE}`, el.id); break; }
      for (const r of paras(el).flatMap((p) => p.runs)) if (typeof r.color === "object" || r.color?.startsWith("gradient.")) {
        if ((paintHexes(theme, r.color, "#ffffff") ?? []).some(isPurple)) { push("ai-palette", `${q(el)} gradient text: ${PURPLE}`, el.id); break; }
      }
      const emoji = paras(el).filter((p) => /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)/u.test(paragraphsToText([p]).trimStart())).length;
      if (emoji) push("emoji-bullet", `${q(el)} starts ${emoji} paragraph(s) with an emoji; drop it or use a plain bullet`, el.id);
      if (overflowed.has(el.id)) push("text-overflow", `${q(el)} text overflows its box; shorten it, lower the font size or enlarge the box`, el.id);
      // A figure in a number slot ("약 6배", "1,500만 원") is one unit, set on one line by its slot: not an orphan (r3 C5).
      if (orphaned.has(el.id) && !(NUMBER_SLOT.test(el.name) && KEY_NUMBER.test(paragraphsToText(paras(el)).trim().replace(QUALIFIER_LEAD, "")))) push("ko-orphan", `${q(el)} ends with one word alone on its last line (a short 어절 or figure under a longer line); break the line yourself (${paras(el).some((p) => p.list) ? `"\\u2028" between phrases: a line break inside the bullet, where "\\n" starts another bullet` : `"\\n" between phrases`}), shorten it or change the width`, el.id);
      push("display-leading", displayLeading(el, deck.recipe), el.id);
      if (el.type === "image" && el.assetId) {
        const a = getAsset(el.assetId);
        if (a) {
          const c = imageSourceRect(el, a), k = el.w / (a.width * (1 - c.l - c.r));
          if (k > num("image.upscale.max")) push("image-upscale", `${q(el)} shows a ${a.width}×${a.height} picture enlarged ${fmt(k)}× (it will look soft); use a larger image or show it smaller`, el.id);
        }
      }
      if (el.type === "chart" && el.kind !== "pie") {
        if (el.series.length === 1 && el.legend) push("chart-legend", `${q(el)} has one series and a legend; drop the legend and say what it shows in the title`, el.id);
        if (el.kind === "bar" && el.series.length >= 3 && !el.highlight?.length) push("chart-legend", `${q(el)} has ${el.series.length} coloured series; highlight the one the slide is about (series colour or highlight) and mute the rest`, el.id);
      }
    });

    // Deck-level rules ride on the first linted slide, so linting any slide surfaces them.
    if (first) {
      first = false;
      const used = [...new Set(deck.slides.flatMap((s) => leaves(s).flatMap((e) =>
        paras(e).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => runType(r, theme).font.trim())))))];
      // The theme's fonts (heading, its Hangul face, body, mono) are one system; every other family counts on its own.
      const f = theme.fonts, own = [f.heading, f.headingEa, f.body, f.mono].flatMap((x) => (x ? [x.trim().toLowerCase()] : []));
      const fonts = [...new Set(used.map((x) => x.toLowerCase()))];
      const count = fonts.filter((x) => !own.includes(x)).length + (fonts.some((x) => own.includes(x)) ? 1 : 0);
      if (count >= 2) push("font-count", `${count} font families in use (${fonts.join(", ")}); keep to the theme's fonts: run font "heading" for titles and numbers, "mono" for labels (the theme's heading, body and mono count as one), or set them with setTheme`);
      const unknown = [...new Map(used.filter((f) => !bundled(f) && !commonFont(f)).map((f) => [f.toLowerCase(), f])).values()];
      if (unknown.length) push("font-unknown", `${unknown.map((f) => `"${f}"`).join(", ")} ${unknown.length === 1 ? "is" : "are"} not bundled with Colabo: drawn only where installed (else a fallback font), and PPTX recipients may not have ${unknown.length === 1 ? "it" : "them"}; use a bundled font: ${FONTS.map((f) => f.family).join(", ")}`);
      for (const [name, hex] of Object.entries(theme.colors))
        if (name.startsWith("accent") && isPurple(hex)) push("ai-palette", `theme ${name} ${hex}: ${PURPLE}`);
    }
    deckRules(deck, slide, push, !opts.slides || opts.slides.length === deck.slides.length);
    for (const m of gradientUse(theme, slide, els)) push("gradient-use", m);
    for (const [id, m] of textOnImage(theme, slide, els, !!deck.recipe)) push("text-on-image", m, id);
    if ((!opts.slides || opts.slides.length === deck.slides.length) && slide === deck.slides[0]) push("photo-treatment", photoTreatment(deck));
    const density = textDensity(deck, slide, els), n = density.words, recipe = deck.recipe, report = recipe === "report";
    if (n > density.max && !density.exempt) push("text-density", `${n} words (${density.by}); ${recipe ? `${an(recipe)} slide carries at most ${density.max} (aim ${density.target})` : `aim for ≤ ${density.target} per slide`}, move detail to notes`);
    for (const st of density.statements) if (st.words > st.max) push("text-density", `${q(st.el)} is a ${st.words}-word statement; keep it to ${st.max} (split it over two slides or move the rest to notes)`, st.el.id);
    // kpi-verdict's verdict is its head message (r3 B3: its page was told to add a "headline" it has no slot for).
    if (report && n > 40 && !leaves(slide).some((e) => (e.name === "headline" || e.name === "verdict") && hasText(e)))
      push("text-density", `a ${n}-word report page without a head message; add a "headline" text under the title that states the page's conclusion`);
    const sparse = sparseSlide(slide), si = deck.slides.indexOf(slide);
    const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
    // A key figure on any slide but the cover (a hero number is a sparse slide, and the one that most needs a source).
    // A year or a step number ("2026", "2026년", "01") at display size marks a sequence, not a key figure.
    // A key number is a text that is only a figure ("38%", "31만 개", "$4.2M") at 64px or more, not a sentence with a
    // number in it ("8년 뒤 두 배로", "3분기 실적").
    const numberText = texts.some((e) => maxSize(e) >= 64 && KEY_NUMBER.test(paragraphsToText(paras(e)).trim()) && !/^((19|20)\d\d년?|0?\d)$/.test(paragraphsToText(paras(e)).trim()));
    const sourced = texts.some((e) => /^source/i.test(e.name) || SOURCE_LINE.test(paragraphsToText(paras(e))));
    const required = KB_RECIPES.find((r) => r.id === deck.recipe)?.furniture.source === "required";
    // The cover (a cover layout, or the first of several slides without a chart or table) is not an exhibit.
    const cover = NOT_EXHIBITS.has(layoutOf(slide) ?? "") || (si === 0 && deck.slides.length > 1 && !els.some((e) => e.type === "chart" || e.type === "table"));
    // The slide's own foot-band words, quoted when none reads as a source (r3 A5: the message quoted a test leftover).
    const footText = texts.filter((e) => e.y >= 620 && !FURNITURE.has(e.name)).map((e) => paragraphsToText(paras(e)).trim()).filter(Boolean);
    if (!cover && (els.some((e) => e.type === "chart") || numberText) && !sourced)
      push("missing-source", `${required ? "" : "(info) "}a chart or key number with no source on the slide; add a small source line (who measured it, when)${required ? `; ${an(deck.recipe)} deck sources every figure` : ""}. Lint takes as a source a text named "source…", a line that starts "출처", "자료", "근거", "Source", "Sources", "Data" or "Based on", or one that says how the figure was made (조사, 분석, 추정, 집계, 통계, 결산, 공시, 보고서, 측정, survey, analysis, estimate, report, census, filings, measured); ${footText.length ? `${footText.map((t) => `"${t}"`).join(", ")} on the foot line ${footText.length > 1 ? "are" : "is"} none of these` : "no line on this slide is one"}`);
    if (!sparse) {
      const accent = leaves(slide).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill === "accent1").reduce((a, e) => a + e.w * e.h, slide.background === "accent1" ? SLIDE_W * SLIDE_H : 0);
      if (accent > (num("color.accentArea.max") / 100) * SLIDE_W * SLIDE_H) push("accent-area", `accent1 fills ${Math.round((accent / (SLIDE_W * SLIDE_H)) * 100)}% of a content slide; keep large accent areas for covers and section slides and use the accent for one mark`);
      if (texts.length) {
        const title = texts.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
        const t = paragraphsToText(paras(title)).trim(), w = t.split(/\s+/).length;
        const verb = HANGUL.test(t) ? /(다|요|함|임|음|됨|까|죠|자|라)[.!?]?$/.test(t) : false;
        // A report page's title is its topic; its head message ("headline") carries the conclusion.
        const headline = leaves(slide).some((e) => (e.name === "headline" || e.name === "verdict") && hasText(e));
        if (scaleOf(deck.recipe) !== "show" && !headline && maxSize(title) >= 36 && maxSize(title) < 72 && !/\d/.test(t) && !verb && w <= (HANGUL.test(t) ? 2 : 3))
          push("label-title", `(info) title ${q(title)} "${t}" is a label; write the slide's conclusion as a sentence (e.g. "매출이 두 배가 됐습니다", "Churn fell 18%")`, title.id);
      }
    }
    slideRules(deck, slide, els, push);
    const centred = CENTRED.has(layoutOf(slide) ?? "") || texts.every((e) => paras(e).every((p) => p.align === "center"));
    // The component a leaf came in (its top-level group's built-in id), for slot roles and row families.
    const layoutAt = (id: string) => { const g = slide.elements.find((e) => e.id === top.get(id)); return g?.type === "group" ? componentId(g.name) : undefined; };
    const behind = new Set(slide.elements.filter((e) => e.type === "group" && /^previous(-\d+)?$/.test(e.name)).flatMap((g) => leaves({ elements: [g] }).map((l) => l.id)));
    const floorOf = (e: Element) => { const r = readingRole(e, layoutAt(e.id), scaleOf(deck.recipe)); return readingFloor(deck.recipe, r === "caption" ? "read" : r); };
    for (const [rule, message, element] of composition(els, deck.recipe, theme, centred, leaves(slide).filter((e) => !behind.has(e.id)), floorOf, OPENERS.has(layoutOf(slide) ?? ""))) push(rule, message, element);
    push("furniture-mismatch", furnitureMismatch(deck, slide));
    for (const [element, message] of doubleRules(els)) push("double-rule", message, element);
    for (const [element, message] of chartScales(els)) push("chart-scale", message, element);
    if (scaleOf(deck.recipe) === "read") for (const [element, message] of heavyRows(els, theme)) push("weak-hierarchy", message, element);
    for (const [element, message] of placeholders(els)) push("placeholder-text", message, element);
    for (const [element, message] of readingSize(deck.recipe, els, layoutAt)) push("small-text", message, element);
    // A leading figure is larger than the others on purpose (metric-grid variant "lead").
    const leads = new Set(slide.elements.filter((g) => g.type === "group" && isLead(g.component?.id, g.component?.options.variant)).map((g) => g.id));
    for (const [element, message] of siblingSizes(els.filter((e) => !leads.has(top.get(e.id)!)), (id) => (top.get(id) === id ? "" : top.get(id) ?? ""))) push("sibling-size", message, element);
    for (const t of els) if (t.type === "table") push("sibling-size", unevenCells(t), t.id);
    push("accent-uses", accentUses(theme, els, (id) => (top.get(id) === id ? "" : top.get(id) ?? "")));
    // What the user locked is as they want it; nobody else can change it.
    const locked = new Set(walk(slide.elements).filter((n) => n.el.locked).flatMap((n) => leaves({ elements: [n.el] }).map((l) => l.id).concat(n.el.id))), free = els.filter((e) => !locked.has(e.id));
    for (const [element, message] of effectSlop(free)) push("effect-slop", message, element);
    for (const [element, message] of shoutyCopy(free)) push("shouty-copy", message, element);
    push("side-margins", sideMargins(free, theme));
    for (const [element, message] of unevenGaps(slide, (id) => locked.has(id))) push("uneven-gap", message, element);
    for (const [element, message] of motionDuration(slide)) push("motion-duration", message, element);
  }
  return out;
}
