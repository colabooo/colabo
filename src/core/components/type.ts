// Type in a layout: a role's style by scale, how wide a text is and how many lines it takes, and an insert's words set
// in a slot's runs.
import { mapPaint, type Element, type Paragraph, type Run, type TextEl, type Theme } from "../model";
import { CELL_RUN_SIZE, RUN_SIZE } from "../textLayout";
import { GENERIC_ADVANCES, runAdvances, textAdvance, type Advances } from "../../fonts/registry";
import { HANGUL, paragraphsToText } from "../text";
import { walk } from "../tree";
import { face, koBand, num as kbNum, roleLadder, type ScaleId } from "../../kb";

export type Role = "hero" | "display" | "statement" | "title" | "lead" | "body" | "label" | "caption" | "data";
/** Steps an insert takes its text down by, per slot family (`family`): each step estimates that family's text 15% wider,
 * so the variant and size chosen are the next denser ones. The app's measuring pass (ai/fit.ts) sets it from real layout. */
export type Squeeze = Record<string, number>;
/** A slot's family: its name with item numbers as "#" ("step-2-body" → "step-#-body"), so a row's items step together. */
export const family = (slot: string) => slot.replace(/\d+/g, "#");
/** Most steps a family takes. */
export const SQUEEZE_MAX = 6;
/** How much wider a family's text is estimated after `steps` steps. */
const widen = (steps = 0) => 1 + 0.15 * steps;
export const wideOf = (sq: Squeeze | undefined, ...fams: string[]) => widen(Math.max(...fams.map((f) => sq?.[f] ?? 0)));

/** A short qualifier before a figure ("약 6배", "최대 3곳", "up to 40%") or the period a price is for ("월 52,000원"): set
 * small like the unit (r3 C5; W5 review: the period at the price's size took it under the title's). */
export const QUALIFIER_LEAD = /^(약|최대|최소|평균|대략|총|매?[월연년주일]간?|인당|about|approx\.?|around|from|up to|nearly|almost|over|under|at least|at most)\s*/i;
const QUALIFIER = new RegExp(`${QUALIFIER_LEAD.source}(?=[+\\-−$€£¥₩]?\\d)`, "iu");
// The type roles' Latin line heights and their Korean ones (plan repo specs/design-system.md 3.2): Hangul needs more
// room between lines.
const KO_LINE: Record<string, number> = { "0.95": 1.2, "1": 1.2, "1.05": 1.3, "1.1": 1.3, "1.2": 1.4, "1.35": 1.45, "1.4": 1.55 };
export type Style = Omit<Run, "text"> & { lh?: number; align?: Paragraph["align"] };

// ---- type roles by scale (src/kb/type-scale.json): shown decks set type large and few words centred, read decks small ----
export const HEADING_ROLES: ReadonlySet<Role> = new Set(["hero", "display", "statement", "title"]);
/** A role's style in a scale at its largest size, for Latin or Hangul text. Heading roles take the theme's heading
 * font and weights; the others the body font at the role's weight. */
export function roleStyle(role: Role, scale: ScaleId, hangul: boolean, more: Style = {}): Style {
  const f = face(role, scale, hangul), heading = HEADING_ROLES.has(role);
  return { size: f.size[1], lh: f.lineHeight, ...(f.tracking && { tracking: f.tracking }), ...(heading ? { font: "heading" } : f.font === "mono" ? { font: "mono" } : {}),
    ...(!heading && f.weight !== 400 && { weight: f.weight }), ...more };
}
/** A filled slot set in its role for its text (a build's slot: everything but the size it chose): the largest run at the role's top size (the others in proportion, so a
 * unit stays half the number), the role's line height and tracking, and a body role's weight (bold runs kept). */
export function setRole(el: Element, role: Role, scale: ScaleId, resize = true): Element {
  if ((el.type !== "text" && el.type !== "shape") || !el.paragraphs?.length) return el;
  const f = face(role, scale, HANGUL.test(paragraphsToText(el.paragraphs ?? []))), heading = HEADING_ROLES.has(role);
  const base = Math.max(...el.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? RUN_SIZE)));
  // A build that sized the slot itself (resize false) keeps its size; the role still sets the rest.
  const sized = (resize ? scaleType(el, f.size[1] / base) : el) as TextEl;
  return { ...sized, paragraphs: sized.paragraphs.map((p) => ({ ...p, lineHeight: f.lineHeight, runs: p.runs.map(({ tracking: _t, ...r }) => ({
    ...r, ...(f.tracking && { tracking: f.tracking }), ...(!heading && !r.bold && r.font !== "heading" && { weight: f.weight }),
  })) })) } as Element;
}
/** The words of a statement as the centring rule counts them (Hangul 어절 alike). */
const wordsOf = (t: string) => t.split(/\s+/).filter(Boolean).length;
/** Whether a shown deck centres this text (rules.json align.centerMaxWords). */
export const centres = (t: string) => wordsOf(t) <= kbNum("align.centerMaxWords", HANGUL.test(t) ? "hangul" : "latin");

// ponytail: advances are per-family class means measured from the bundled fonts (fonts/registry.ts textAdvance; the
// generic estimate without a theme), not a layout, so a variant is only taken with 6% to spare; the real-app lint
// (text-overflow) is the check.
/** A role's advances at a size under the inserting deck's theme (a heading below the theme's headingMin is the body family). */
type Face = (size: number) => Advances;
const generic: Face = () => GENERIC_ADVANCES;
const wider = (a: Advances, k: number): Advances => (k === 1 ? a : Object.fromEntries(Object.entries(a).map(([c, v]) => [c, Array.isArray(v) ? v.map((x) => x * k) : v * k])) as Advances);
export const faceOf = (theme: Theme | undefined, style: Style, k = 1): Face =>
  (theme ? (size) => wider(runAdvances({ ...style, text: "", size }, theme), k) : (size) => wider(generic(size), k));
/** Lines `text` takes at `size` px in `width` px, words kept whole (as keep-all) unless one is wider than the line. */
export function textLines(text: string, size: number, width: number, face: Face = generic): number {
  const a = face(size);
  return text.split(/\n|\u2028/).reduce((n, para) => {
    let lines = 1, x = 0;
    for (const word of para.split(" ")) {
      const w = textAdvance(word, a) * size, sp = x ? a.space * size : 0;
      if (x && x + sp + w > width) { lines++; x = w; } else x += sp + w;
      if (x > width) { lines += Math.ceil(x / width) - 1; x %= width; }
    }
    return n + lines;
  }, 0);
}
/** The words of each line `text` (one paragraph, no breaks) takes at `size` px in `width` px, wrapped as textLines wraps
 * it; undefined when a word is wider than the line (it would be broken inside). */
export function wrapWords(text: string, size: number, width: number, face: Face = generic): string[][] | undefined {
  const a = face(size), lines: string[][] = [[]];
  let x = 0;
  for (const word of text.split(" ")) {
    const w = textAdvance(word, a) * size, sp = x ? a.space * size : 0;
    if (w > width) return undefined;
    if (x && x + sp + w > width) { lines.push([word]); x = w; } else { lines.at(-1)!.push(word); x += sp + w; }
  }
  return lines;
}
export const fits = (text: string, size: number, width: number, lines: number, face?: Face) => textLines(text, size, width * 0.94, face) <= lines;
export const width = (t: string, size: number, face: Face) => textAdvance(t, face(size)) * size;
/** Width of a number slot's value with its unit and a leading qualifier at half size (figureParts). */
export const numberWidth = (t: string, size: number, face: Face = generic) => { const u = figureParts(t); return u ? u.reduce((w, k) => w + width(t.slice(k.from, k.to), k.half ? size / 2 : size, face), 0) : width(t, size, face); };
/** The largest size in `ladder` at which every text fits `lines` lines in `width`, else the smallest. */
export const sizeFor = (texts: string[], ladder: number[], width: number, lines = 1, face?: Face) => ladder.find((s) => texts.every((t) => fits(t, s, width, lines, face))) ?? ladder.at(-1)!;
/** For text set larger when short (the standard size last in `ladder`): the largest size in `ladder` at which every text fits `lines` lines and none takes more lines
 * than its siblings (a larger size that wraps one item alone loses to a smaller one that keeps the row even); when no
 * size evens them out, the largest that fits; undefined when none fits. */
export const evenSize = (texts: string[], ladder: number[], width: number, lines: number, face?: Face) => {
  const ok = ladder.filter((s) => texts.every((t) => fits(t, s, width, lines, face)));
  return ok.find((s) => new Set(texts.map((t) => textLines(t, s, width * 0.94, face))).size === 1) ?? ok[0];
};
/** Lines the longest of `texts` takes at the box's width: what a box is laid out to hold (r3 C13: counted inside the
 * estimate's 6% margin, a one-line title near the width got a two-line box). Sizes keep the margin (fits). */
export const most = (texts: string[], size: number, width: number, face?: Face) => Math.max(1, ...texts.map((t) => textLines(t, size, width, face)));
/** The sizes of the body and lead roles together, ascending: what a text steps up through when its block has room. */
export const bodyToLead = (scale: ScaleId, hangul: boolean) => [...new Set([...roleLadder("body", scale, hangul), ...roleLadder("lead", scale, hangul)])].sort((a, b) => a - b);
export const koLh = (texts: string[], latin: number) => (texts.some((t) => HANGUL.test(t)) ? KO_LINE[String(latin)] ?? latin : latin);
export const hangulIn = (...t: (string | undefined)[]) => t.some((x) => !!x && HANGUL.test(x));
/** A short figure with its unit ("3일", "1,200만 원", "+11%p"): a number line, not a sentence. */
export const isFigure = (t: string) => /\d/.test(t) && [...t.trim()].length <= 10 && !/\s\S+\s/.test(t.trim());
/** A text's width in em by the plain estimate lint uses to call it wrapping (a Hangul syllable 0.95, anything else 0.55). */
export const plainEm = (t: string) => [...t].reduce((w, ch) => w + (HANGUL.test(ch) ? 0.95 : 0.55), 0);

/** Rough ink of a text element: its lines at their size and line height, as wide as its widest line. */
export function inkOf(el: TextEl, theme?: Theme) {
  let h = 0, w = 0;
  for (const p of el.paragraphs) {
    const size = Math.max(...p.runs.map((r) => r.size ?? RUN_SIZE)), r0 = p.runs.find((r) => r.text.trim()) ?? p.runs[0];
    const fc: Face = theme && r0 ? () => runAdvances({ ...r0, size }, theme) : generic;
    const t = p.runs.map((r) => r.text).join(""), n = textLines(t, size, el.w * 0.94, fc);
    w = Math.max(w, n > 1 ? el.w : Math.min(el.w, textAdvance(t, fc(size)) * size));
    h += n * size * (p.lineHeight ?? 1.2);
  }
  const va = el.verticalAlign ?? "top", al = el.paragraphs[0]?.align ?? "left";
  return { x: al === "center" ? el.x + (el.w - w) / 2 : al === "right" ? el.x + el.w - w : el.x, y: va === "middle" ? el.y + (el.h - h) / 2 : va === "bottom" ? el.y + el.h - h : el.y, w, h };
}
/** Runs in the mono face that hold Hangul set in the body face (weight 600 for a label), no tracking. */
export function unmono(e: Element): Element {
  if (e.type === "group") return { ...e, children: e.children.map(unmono) };
  if (e.type !== "text" || !e.paragraphs.some((p) => p.runs.some((r) => r.font === "mono" && HANGUL.test(r.text)))) return e;
  return { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, runs: p.runs.map(({ font, tracking, ...r }) => (font === "mono" && HANGUL.test(r.text) ? { ...r, weight: Math.max(600, r.weight ?? 0) } : { ...r, ...(font && { font }), ...(tracking && { tracking }) })) })) };
}
/** A one-paragraph text whose box is shorter than one line of its own type (a build that sized the box by the Latin line
 * height before the Hangul one was set, r3) grown to that line, about the same middle (top or bottom kept as it aligns):
 * the app's measure calls such a box overflowing whatever the text, and no shorter text mends it. */
export function holdLine(e: Element): Element {
  if (e.type === "group") return { ...e, children: e.children.map(holdLine) };
  if (e.type !== "text" || e.paragraphs.length !== 1) return e;
  const p = e.paragraphs[0], need = Math.ceil(Math.max(...p.runs.map((r) => r.size ?? RUN_SIZE)) * (p.lineHeight ?? 1.2));
  // A box a layout closed up because the text does not fit its room (a quarter of a line short or more) stays: that
  // text is too long, and the measure says so.
  if (need <= e.h + 1 || need - e.h > need / 4) return e;
  const va = e.verticalAlign ?? "top", grow = need - e.h;
  return { ...e, h: need, y: va === "top" ? e.y : va === "bottom" ? e.y - grow : e.y - Math.round(grow / 2) };
}
/** Every member of a numbered family ("value-2", "step-3-body") set at the smallest size any member took, so a row
 * reads as one: the fitter steps slots one by one, and a sibling it stepped less would stand out (r1 A10, B8, B12). */
export function evenFamilies(els: Element[], apart?: RegExp): Element[] {
  const flat = walk(els).map((n) => n.el).filter((e): e is TextEl => e.type === "text" && /\d/.test(e.name) && !apart?.test(e.name) && e.paragraphs.some((p) => p.runs.some((r) => r.text.trim())));
  const top = (e: TextEl) => Math.max(...e.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? RUN_SIZE)));
  const least = new Map<string, number>();
  for (const e of flat) least.set(family(e.name), Math.min(least.get(family(e.name)) ?? Infinity, top(e)));
  const set = (e: Element): Element => {
    if (e.type === "group") return { ...e, children: e.children.map(set) };
    if (e.type !== "text" || !flat.includes(e)) return e;
    const to = least.get(family(e.name))!, from = top(e);
    return from > to ? scaleType(e, to / from) : e;
  };
  return els.map(set);
}

/** `p` set for Hangul: the Korean line height of its role, no letter spacing wider than 0 or tighter than −10. */
export function koreanType(p: Paragraph): Paragraph {
  const lineHeight = p.lineHeight === undefined ? undefined : KO_LINE[String(p.lineHeight)] ?? p.lineHeight;
  const runs = p.runs.map((r) => (r.tracking === undefined ? r : { ...r, tracking: Math.min(0, Math.max(-10, r.tracking)) || undefined }));
  return { ...p, ...(lineHeight !== undefined && { lineHeight }), runs: runs.map(({ tracking, ...r }) => (tracking ? { ...r, tracking } : r)) };
}

/** "38%" → "38" and "%" at half size; "1.2억", "$4.2M", "2,400만 원" alike. Null when there is no unit after the digits. */
export function splitUnit(t: string): [string, string] | null {
  const m = /^(\D{0,2}?[\d.,]*\d)\s*([^\d.,\s].{0,5})$/u.exec(t.trim());
  return m ? [m[1], m[2]] : null;
}
/** A figure's parts as character ranges of `t`: a leading qualifier and a unit after the digits at half size (`half`),
 * the number at full size; spaces between the number and its unit dropped, as splitUnit drops them. Null when the
 * figure has neither (nothing to set small). */
export function figureParts(t: string): { from: number; to: number; half: boolean }[] | null {
  const lead = t.length - t.trimStart().length, s = t.trim(), q = QUALIFIER.exec(s), pre = q ? q[0] : "";
  const rest = s.slice(pre.length), u = splitUnit(rest);
  if (!pre && !u) return null;
  const at = lead + pre.length, parts = pre ? [{ from: lead, to: lead + pre.length, half: true }] : [];
  if (!u) return [...parts, { from: at, to: at + rest.length, half: false }];
  return [...parts, { from: at, to: at + u[0].length, half: false }, { from: lead + s.length - u[1].length, to: lead + s.length, half: true }];
}
/** A number slot's paragraphs given as runs (to recolour "87%", or carried from the group a replace re-runs, r3 B8/C1):
 * runs that set no size keep the slot's figure in its parts as plain text would (figureParts: a unit and a leading
 * qualifier at half size), each piece in the style of the run it came from. */
export const unitRuns = (ps: Paragraph[], size: number | undefined): Paragraph[] => ps.map((p) => {
  const text = p.runs.map((r) => r.text).join(""), parts = size !== undefined && p.runs.every((r) => r.size === undefined) ? figureParts(text) : null;
  if (!parts) return p;
  const starts = p.runs.map((_, i) => p.runs.slice(0, i).reduce((n, r) => n + r.text.length, 0));
  return { ...p, runs: parts.flatMap((k) => p.runs.flatMap((r, i) => {
    const from = Math.max(k.from, starts[i]), to = Math.min(k.to, starts[i] + r.text.length);
    return to > from ? [{ ...r, text: text.slice(from, to), ...(k.half && { size: Math.round(size! * 5) / 10 }) }] : [];
  })) };
});

/** `ps` with its text replaced by `value` (lines are paragraphs, or paragraphs given as such), in the first paragraph's
 * alignment and line height and the first run's style, runs keeping what they set themselves; a slide-number field
 * stays behind (the text is the caller's). Hangul takes the Korean line height and tracking (koreanType); with `unit`
 * (a number slot) a unit after the digits is set at half size. */
export function withText(ps: Paragraph[], value: string | Paragraph[], opts: { unit?: boolean } = {}): Paragraph[] {
  // Line i takes the style of the design's paragraph i (its last for the lines past it): a design can set a payoff line
  // apart from its lead-in (statement-center's second paragraph in the accent).
  const styleOf = (i: number) => {
    const p = ps[Math.min(i, Math.max(0, ps.length - 1))];
    const { text: _t, field: _f, ...style } = p?.runs[0] ?? { text: "" };
    const { align, lineHeight } = p ?? {};
    return { style, base: { ...(align && { align }), ...(lineHeight !== undefined && { lineHeight }) }, half: style.size === undefined ? undefined : Math.round(style.size * 5) / 10 };
  };
  const lines: Paragraph[] = typeof value === "string"
    ? value.split("\n").map((t0, i) => {
      // U+2028 (a line separator) breaks the line inside the paragraph: a bullet keeps one marker over two lines (r3 B4).
      const t = t0.replace(/\u2028/g, "\n");
      const { style, base, half } = styleOf(i), u = opts.unit && half ? figureParts(t) : null;
      return { ...base, runs: u ? u.map((k) => ({ ...style, text: t.slice(k.from, k.to), ...(k.half && { size: half }) })) : [{ ...style, text: t }] };
    })
    : value.map((p, i) => { const { style, base } = styleOf(i); return { ...base, ...p, runs: p.runs.map((r) => ({ ...style, ...r })) }; });
  // A number keeps its Latin line height: one line, and a row of numbers shares one baseline whatever the unit.
  const text = lines.flatMap((p) => p.runs.map((r) => r.text)).join("");
  return HANGUL.test(text) && !opts.unit ? lines.map(koreanType) : lines;
}

/** Sizes a squeezed slot also steps through: to 70% of its size, not below 14px. */
const squeezeSizes = (size: number) => [0.9, 0.8, 0.7].map((k) => Math.round(size * k)).filter((s) => s >= 14);
/** `el` (a filled slot) with its type stepped down through `ladder` (largest first, the slot's own size first) to the
 * largest size at which its text fits its box, by estimate; every run scales alike (a unit stays half the number).
 * Squeezed (`squeeze` steps, from measuring it in real layout), the ladder also holds 90/80/70% of the slot's size and
 * the type goes at least `squeeze` sizes down: the measure, not the estimate, said it does not fit. `follow` (a build's
 * slot): a squeezed slot's box ends where its type's lines end, counted at the box's width with the face's own advances.
 * The build laid it out for the size it chose with the squeeze's wider estimate, which counts lines the text no longer
 * takes once its type is smaller (a blank band under a row of steps). */
export function fitSlot(el: Element, ladder: number[], theme?: Theme, squeeze = 0, koFloor = false, minSize = 0, follow = false): Element {
  if (el.type !== "text" || !(ladder.length || squeeze)) return el;
  const base = Math.max(...el.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? RUN_SIZE)));
  const text = paragraphsToText(el.paragraphs);
  // With koFloor (a deck with a recipe), Hangul set smaller keeps at least its size band's line height (ko.lineHeight.min).
  const own = el.paragraphs[0]?.lineHeight ?? 1.2, floor = koFloor && HANGUL.test(text);
  const lhAt = (s: number) => (floor ? Math.max(own, kbNum("ko.lineHeight.min", koBand(s))) : own);
  // `minSize`: the reading minimum of the slot in its recipe (readingFloor); text set at or above it never steps under it,
  // however hard the measuring pass squeezes (it overflows instead, and lint says so).
  const steps = [...new Set([base, ...ladder, ...(squeeze ? squeezeSizes(base) : [])])].filter((s) => s <= base && (base < minSize || s >= minSize)).sort((a, b) => b - a);
  const first = el.paragraphs[0]?.runs[0], face = theme && first ? (s: number) => runAdvances({ ...first, size: s }, theme) : undefined;
  const i = steps.findIndex((s) => textLines(text, s, el.w * 0.94, face) * s * lhAt(s) <= el.h + 2), fit = i < 0 ? steps.length - 1 : i;
  const size = steps[Math.min(steps.length - 1, Math.max(fit, squeeze))];
  const out = size === base ? el : (scaleType(el, size / base) as TextEl);
  const lh = lhAt(size), set = lh === own ? out : { ...out, paragraphs: (out as TextEl).paragraphs.map((p) => ({ ...p, lineHeight: Math.max(lh, p.lineHeight ?? 1.2) })) };
  if (!follow || !squeeze || (el.verticalAlign ?? "top") !== "top") return set;
  return { ...set, h: Math.min(el.h, Math.ceil(textLines(text, size, el.w, face) * size * (set.paragraphs[0]?.lineHeight ?? lh)) + 4) };
}

/** Every colour field of `el` (and its children) mapped through `f`. */
export function mapColors(el: Element, f: (c: string) => string): Element {
  const runs = (ps: Paragraph[]) => ps.map((p) => ({ ...p, runs: p.runs.map((r) => (r.color ? { ...r, color: mapPaint(r.color, f) } : r)) }));
  switch (el.type) {
    case "group": return { ...el, children: el.children.map((c) => mapColors(c, f)) };
    case "text": return { ...el, paragraphs: runs(el.paragraphs) };
    case "shape": return {
      ...el,
      ...(el.fill && { fill: mapPaint(el.fill, f) }),
      ...(el.stroke && { stroke: { ...el.stroke, color: f(el.stroke.color) } }),
      ...(el.shadow && { shadow: { ...el.shadow, color: f(el.shadow.color) } }),
      ...(el.paragraphs && { paragraphs: runs(el.paragraphs) }),
    };
    case "table": return {
      ...el,
      ...(el.stroke && { stroke: { ...el.stroke, color: f(el.stroke.color) } }),
      ...(el.emphasisColumn && { emphasisColumn: { ...el.emphasisColumn, ...(el.emphasisColumn.rule && { rule: { ...el.emphasisColumn.rule, color: f(el.emphasisColumn.rule.color) } }), ...(el.emphasisColumn.fill && { fill: f(el.emphasisColumn.fill) }) } }),
      cells: el.cells.map((row) => row.map((c) => ({ ...c, ...(c.fill && { fill: f(c.fill) }), paragraphs: runs(c.paragraphs) }))),
    };
    case "chart": return { ...el, series: el.series.map((s) => (s.color ? { ...s, color: f(s.color) } : s)) };
    case "image": return el.stroke ? { ...el, stroke: { ...el.stroke, color: f(el.stroke.color) } } : el;
  }
}

/** `el` with every run's size times `k` (to 0.1 px); a run without one starts from the default size. */
export function scaleType(el: Element, k: number): Element {
  if (k === 1) return el;
  const runs = (ps: Paragraph[], base: number) =>
    ps.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: Math.round((r.size ?? base) * k * 10) / 10 })) }));
  switch (el.type) {
    case "group": return { ...el, children: el.children.map((c) => scaleType(c, k)) };
    case "text": return { ...el, paragraphs: runs(el.paragraphs, RUN_SIZE) };
    case "shape": return el.paragraphs ? { ...el, paragraphs: runs(el.paragraphs, RUN_SIZE) } : el;
    case "table": return { ...el, cells: el.cells.map((row) => row.map((c) => ({ ...c, paragraphs: runs(c.paragraphs, CELL_RUN_SIZE) }))) };
    default: return el;
  }
}
