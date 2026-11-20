// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered below once read. Inserted copies are ordinary groups.
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { z } from "zod";
import { imageExt, type Asset } from "./assets";
import { MB, readAssets, unzipCapped } from "./file";
import { ElementSchema, HexColor, mapPaint, type Element, type ImageEl, type Paragraph, type Run, type ShapeEl, type TextEl, type Theme } from "./model";
import { CELL_RUN_SIZE, RUN_SIZE } from "./textLayout";
import { GENERIC_ADVANCES, runAdvances, textAdvance, type Advances } from "../fonts/registry";
import { keepGrid } from "./table";
import { normalize, walk } from "./tree";
import { face, koBand, num as kbNum, roleLadder, type ScaleId } from "../kb";

/** Elements in slide coordinates; x·y·w·h is their union: the default place and the design size.
 * `colors` is the saving deck's palette, for tokens the inserting deck lacks. `use` is agent-facing (built-ins). */
export type Component = { id: string; name: string; x: number; y: number; w: number; h: number; elements: Element[]; colors?: Record<string, string>; use?: string;
  /** Older slot names (built-ins): a value's lines go one per listed slot, the rest into the last. */
  aliases?: Record<string, string[]>;
  /** Built-ins: "slide", a whole-slide layout with its own title; "furniture", small text in the head and foot bands
   * of content slides; else a body under a slide title. */
  kind?: "slide" | "furniture";
  /** Built-ins that adapt to what is filled in: the elements for an insert's text (slot → text, lines joined by
   * "\n"); `elements` is build({}), the most items in the standard sizes. Deterministic, chosen once at insert. */
  build?: Build;
  /** Built-ins: type sizes a slot steps down through, largest first, until its filled text fits its box. */
  fit?: Record<string, number[]>;
  /** Built-ins that adapt: text slots of a variant the preview (`elements`) does not draw. */
  slots?: string[];
  /** Built-ins: slots set in a type role of the deck's scale (src/kb/type-scale.json) when filled: size, line height,
   * tracking (and weight, body roles) for Latin or Hangul text, stepping down inside the role's range to fit. */
  roles?: Record<string, Role>;
  /** Built-ins: the most a slot holds before its type would drop under its role's range, as [Hangul syllables and
   * spaces, Latin characters, lines]; "item-1..11" covers a numbered family. kb.test.ts checks layouts.md against it. */
  limits?: Record<string, [number, number] | [number, number, number]>;
  /** Built-ins: the design for a deck whose recipe uses the show or read scale; without one, the default (talk). */
  variants?: Partial<Record<Exclude<ScaleId, "talk">, Variant>> };
export type Build = (fill: Fill, theme?: Theme, squeeze?: Squeeze, scale?: ScaleId) => Element[];
/** A scale's own design of a component: its elements or a build, with its own fit ladders, roles and extra slots. */
export type Variant = { elements?: Element[]; build?: Build; fit?: Record<string, number[]>; roles?: Record<string, Role>; slots?: string[] };
export type Role = "hero" | "display" | "statement" | "title" | "lead" | "body" | "label" | "caption" | "data";
/** An insert's text by slot (paragraph values as their lines). */
export type Fill = Record<string, string>;
/** Steps an insert takes its text down by, per slot family (`family`): each step estimates that family's text 15% wider,
 * so the variant and size chosen are the next denser ones. The app's measuring pass (ai/fit.ts) sets it from real layout. */
export type Squeeze = Record<string, number>;
/** A slot's family: its name with item numbers as "#" ("step-2-body" → "step-#-body"), so a row's items step together. */
export const family = (slot: string) => slot.replace(/\d+/g, "#");
/** Most steps a family takes. */
export const SQUEEZE_MAX = 6;
/** How much wider a family's text is estimated after `steps` steps. */
export const widen = (steps = 0) => 1 + 0.15 * steps;
const wideOf = (sq: Squeeze | undefined, ...fams: string[]) => widen(Math.max(0, ...fams.map((f) => sq?.[f] ?? 0)));

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The type roles' Latin line heights and their Korean ones (spec v2 §2): Hangul needs more room between lines.
const KO_LINE: Record<string, number> = { "0.95": 1.2, "1": 1.2, "1.05": 1.3, "1.1": 1.3, "1.2": 1.4, "1.35": 1.45, "1.4": 1.55 };

const box = (elements: Element[]) => {
  const { x, y, w, h } = normalize([{ id: "", name: "box", type: "group", x: 0, y: 0, w: 0, h: 0, children: elements }])[0];
  return { x, y, w, h };
};

// Built-in parts. Only bg, surface, text, muted and accent1 (every built-in theme and newDeck() set them), one accent at
// most, radius ≤ 8 (images 12). Type goes by role (spec v2 §2): display, title and number runs use the theme's heading
// font ("heading", at its weight), labels the theme's mono ("mono"), the rest the body. Body parts sit under a 56px
// title at y 64 and fill the space below it; `slide` ones are a whole slide with their own title. components.test.ts
// lints each alone on a slide under every theme.
const at = (name: string, x: number, y: number, w: number, h: number) => ({ id: "", name, x, y, w, h });
type Style = Omit<Run, "text"> & { lh?: number; align?: Paragraph["align"] };
const text = (name: string, x: number, y: number, w: number, h: number, value: string, style: Style = {}, extra: Partial<TextEl> = {}): TextEl => {
  const { lh, align, ...run } = style;
  return { ...at(name, x, y, w, h), type: "text", paragraphs: value.split("\n").map((t): Paragraph => ({ ...(align && { align }), ...(lh && { lineHeight: lh }), runs: [{ text: t, ...run }] })), ...extra };
};
const rect = (name: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "rect", fill, ...extra });
const line = (name: string, x: number, y: number, w: number, h: number, color = "muted", width = 1): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color, width } });
const dot = (name: string, x: number, y: number, d: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, d, d), type: "shape", geometry: "ellipse", fill, ...extra });
/** An empty image slot (insertComponent `images` fills it). */
const image = (name: string, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl =>
  ({ ...at(name, x, y, w, h), type: "image", fit: "cover", ...extra });
// A short right-pointing arrow centred on y: a line and a triangle turned 90° as its head.
const arrow = (name: string, x: number, y: number, w: number, color = "muted"): ShapeEl[] => [
  line(name, x, y, w - 10, 0, color, 2),
  // 14 px tall so its box edge is clearly apart from the line's y (lint near-align).
  { ...at(`${name}-head`, x + w - 14, y - 7, 14, 14), type: "shape", geometry: "triangle", fill: color, rotation: 90 },
];

// Type roles (spec v2 §2). Line heights and tracking are the Latin ones; a fill with Hangul takes the Korean ones.
const display = (size: number, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 0.95, ...more });
const title = (size = 56, more: Style = {}): Style => ({ font: "heading", size, tracking: -10, lh: 1.05, ...more });
const number = (size = 96, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 1, ...more });
const lead = (size = 28, more: Style = {}): Style => ({ size, weight: 600, lh: 1.2, ...more });
const body = (size = 24, more: Style = {}): Style => ({ size, lh: 1.4, ...more });
const label = (size = 16, more: Style = {}): Style => ({ font: "mono", size, weight: 500, color: "muted", lh: 1.2, ...more });
const caption = (size = 18, more: Style = {}): Style => ({ size, color: "muted", lh: 1.35, ...more });

// ---- type roles by scale (src/kb/type-scale.json): shown decks set type large and few words centred, read decks small ----
const HEADING_ROLES: ReadonlySet<Role> = new Set(["hero", "display", "statement", "title"]);
/** A role's style in a scale at its largest size, for Latin or Hangul text. Heading roles take the theme's heading
 * font and weights; the others the role's weight (labels in mono for Latin). */
export function roleStyle(role: Role, scale: ScaleId, hangul: boolean, more: Style = {}): Style {
  const f = face(role, scale, hangul), heading = HEADING_ROLES.has(role);
  return { size: f.size[1], lh: f.lineHeight, ...(f.tracking && { tracking: f.tracking }), ...(heading ? { font: "heading" } : f.font === "mono" ? { font: "mono" } : {}),
    ...(!heading && f.weight !== 400 && { weight: f.weight }), ...more };
}
const allText = (el: Element) => (el.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
/** A filled slot set in its role for its text (a build's slot: everything but the size it chose): the largest run at the role's top size (the others in proportion, so a
 * unit stays half the number), the role's line height and tracking, and a body role's weight (bold runs kept). */
export function setRole(el: Element, role: Role, scale: ScaleId, resize = true): Element {
  if ((el.type !== "text" && el.type !== "shape") || !el.paragraphs?.length) return el;
  const f = face(role, scale, HANGUL.test(allText(el))), heading = HEADING_ROLES.has(role);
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
type Line = { name: string; placeholder: string; role: Role; lines: number; style?: Style; gap?: number;
  /** At most the first line's size divided by this (a shown deck's focal ratio, rules.json type.focalRatio.min). */
  under?: number };
/** Lines of text set in their roles, centred as one block on the slide (around y `mid`), each at the largest size of
 * its ladder that keeps it within its lines (a squeezed family steps down further). Empty lines are left out. */
function centredBlock(f: Fill, rows: Line[], scale: ScaleId, theme: Theme | undefined, sq: Squeeze | undefined, opts: { x?: number; w?: number; mid?: number; align?: Paragraph["align"] } = {}): Element[] {
  const x = opts.x ?? 80, w = opts.w ?? 1120, align = opts.align ?? "center";
  let first: number | undefined;
  const set = rows.filter((r) => !filled(f) || f[r.name]?.trim()).map((r) => {
    const value = f[r.name]?.trim() ? f[r.name] : r.placeholder, hangul = HANGUL.test(value);
    const st = roleStyle(r.role, scale, hangul, r.style);
    const fc = faceOf(theme, st, wideOf(sq, family(r.name)));
    const ladder = roleLadder(r.role, scale, hangul).filter((s, _, all) => !r.under || !first || s <= first / r.under || s === all.at(-1));
    const size = sizeFor([value], ladder, w, r.lines, fc);
    first ??= size;
    const n = Math.min(r.lines, most([value], size, w, fc));
    return { r, value, st: { ...st, size }, h: Math.ceil(n * size * (st.lh ?? 1.2)) + 4 };
  });
  const total = set.reduce((t, s, i) => t + s.h + (i ? s.r.gap ?? 24 : 0), 0);
  let y = Math.max(32, snap((opts.mid ?? 352) - total / 2));
  return set.map((s, i) => {
    if (i) y += s.r.gap ?? 24;
    const el = text(s.r.name, x, y, w, s.h, s.r.placeholder, { ...s.st, align });
    y += s.h;
    return el;
  });
}

type DefOpts = Pick<Component, "aliases" | "kind" | "fit" | "slots" | "roles" | "variants" | "limits">;
const def = (id: string, name: string, use: string, elements: Element[], opts: DefOpts = {}): Component =>
  ({ id, name, use, ...box(elements), elements, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) });
/** A built-in drawn from what is filled in (see Component.build). */
const adaptive = (id: string, name: string, use: string, build: Build, opts: DefOpts = {}): Component =>
  ({ ...def(id, name, use, build({}), opts), build });
const cols = (n: number, gap: number) => Array.from({ length: n }, (_, i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap));
const n3 = [0, 1, 2], n4 = [0, 1, 2, 3];

// A number slot's placeholder set as a fill would set it (unit at half size).
const unitText = (el: TextEl): TextEl => ({ ...el, paragraphs: withText(el.paragraphs, el.paragraphs[0].runs[0].text, { unit: true }) });

// ---- layouts that adapt to what is filled in (spec v3 §2): the number of items given, and short or long text ----
// A small set of variants per layout, chosen once at insert from estimated line counts; never a general layout engine.
// ponytail: advances are per-family class means measured from the bundled fonts (fonts/registry.ts textAdvance; the
// generic estimate without a theme), not a layout, so a variant is only taken with 6% to spare; the real-app lint
// (text-overflow) is the check.
/** A role's advances at a size under the inserting deck's theme (a heading below the theme's headingMin is the body family). */
type Face = (size: number) => Advances;
const generic: Face = () => GENERIC_ADVANCES;
const wider = (a: Advances, k: number): Advances => (k === 1 ? a : Object.fromEntries(Object.entries(a).map(([c, v]) => [c, v * k])) as Advances);
const faceOf = (theme: Theme | undefined, style: Style, k = 1): Face =>
  (theme ? (size) => wider(runAdvances({ ...style, text: "", size }, theme), k) : (size) => wider(generic(size), k));
/** Lines `text` takes at `size` px in `width` px, words kept whole (as keep-all) unless one is wider than the line. */
export function textLines(text: string, size: number, width: number, face: Face = generic): number {
  const a = face(size);
  return text.split("\n").reduce((n, para) => {
    let lines = 1, x = 0;
    for (const word of para.split(" ")) {
      const w = textAdvance(word, a) * size, sp = x ? a.space * size : 0;
      if (x && x + sp + w > width) { lines++; x = w; } else x += sp + w;
      if (x > width) { lines += Math.ceil(x / width) - 1; x %= width; }
    }
    return n + lines;
  }, 0);
}
const fits = (text: string, size: number, width: number, lines: number, face?: Face) => textLines(text, size, width * 0.94, face) <= lines;
/** Width of a number slot's value with its unit at half size (splitUnit). */
const width = (t: string, size: number, face: Face) => textAdvance(t, face(size)) * size;
const numberWidth = (t: string, size: number, face: Face = generic) => { const u = splitUnit(t); return u ? width(u[0], size, face) + width(u[1], size / 2, face) : width(t, size, face); };
const filled = (f: Fill) => Object.values(f).some((v) => v.trim() !== "");
/** How many items an insert fills: the highest N among slots matching `re` (N in its first group) that have text,
 * kept within min…max; with no text at all, max (the placeholder preview). */
function count(f: Fill, re: RegExp, min: number, max: number): number {
  if (!filled(f)) return max;
  const n = Math.max(0, ...Object.entries(f).filter(([, v]) => v.trim()).map(([k]) => Number(re.exec(k)?.[1] ?? 0)));
  return Math.min(max, Math.max(min, n));
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const snap = (v: number) => Math.round(v / 8) * 8;
/** Top of a block `h` tall centred in the space under a slide title (y 176–624), on the 8px grid; a short block sits a
 * little lower so it still reaches `reach` (70% of the height: lint vertical-balance), as a deliberate, low-centred row. */
const centred = (h: number, min = 176, reach = 504) => Math.max(min, snap(400 - h / 2), Math.ceil((reach - h) / 8) * 8);
/** A row of steps or dates whose boxes end well short of their text's room reads as a band floating high; short ones
 * sit lower, ending at 78% of the height. */
const LOW_ROW = 560;
/** n columns across the 1120px content width with `gap` between: their x and width. */
const columns = (n: number, gap: number) => ({ xs: range(n).map((i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap)), w: (1120 - (n - 1) * gap) / n });
/** The largest size in `ladder` at which every text fits `lines` lines in `width`, else the smallest. */
const sizeFor = (texts: string[], ladder: number[], width: number, lines = 1, face?: Face) => ladder.find((s) => texts.every((t) => fits(t, s, width, lines, face))) ?? ladder.at(-1)!;
/** For text set larger when short (the standard size last in `ladder`): the largest size in `ladder` at which every text fits `lines` lines and none takes more lines
 * than its siblings (a larger size that wraps one item alone loses to a smaller one that keeps the row even); when no
 * size evens them out, the largest that fits; undefined when none fits. */
const evenSize = (texts: string[], ladder: number[], width: number, lines: number, face?: Face) => {
  const ok = ladder.filter((s) => texts.every((t) => fits(t, s, width, lines, face)));
  return ok.find((s) => new Set(texts.map((t) => textLines(t, s, width * 0.94, face))).size === 1) ?? ok[0];
};
/** Lines the longest of `texts` takes. */
const most = (texts: string[], size: number, width: number, face?: Face) => Math.max(1, ...texts.map((t) => textLines(t, size, width * 0.94, face)));
const koLh = (texts: string[], latin: number) => (texts.some((t) => HANGUL.test(t)) ? KO_LINE[String(latin)] ?? latin : latin);

// Two, three or four numbers. A row of two or three (four when every label is one short line), the numbers as large as
// the widest one allows, the block centred under the title; four with longer labels as 2 × 2.
const EXAMPLES = ["38%", "1.2억", "4.6×", "12곳"];
function metricGrid(f: Fill, fixed?: 2 | 4, theme?: Theme, sq?: Squeeze): Element[] {
  const num = faceOf(theme, number(), wideOf(sq, "metric-#")), lab = faceOf(theme, body(), wideOf(sq, "label-#"));
  const n = fixed ?? count(f, /^(?:metric|label)-(\d+)/, 2, 3);
  const metric = (i: number) => f[`metric-${i + 1}`] ?? EXAMPLES[i], label = (i: number) => f[`label-${i + 1}`] ?? "What this number measures";
  const source = text("source", 80, 636, 1120, 28, "Source: name, date", caption(16));
  const cell = (i: number, x: number, y: number, w: number, size: number, labelSize: number, labelH: number, gap = 16) => [
    line(`rule-${i + 1}`, x, y, w, 0, "text", 2),
    unitText(text(`metric-${i + 1}`, x, y + gap, w, size * 1.25, EXAMPLES[i], number(size, i === 0 ? { color: "accent1" } : {}))),
    text(`label-${i + 1}`, x, y + gap + 20 + size * 1.25, w, labelH, "What this number measures", body(labelSize, { color: "muted" })),
  ];
  const labels = range(n).map(label), metrics = range(n).map(metric);
  if (n === 4) {
    const row = columns(4, 32);
    if (filled(f) && labels.every((t) => fits(t, 22, row.w, 1, lab))) {
      const size = [112, 96, 88, 80, 72].find((s) => metrics.every((m) => numberWidth(m, s, num) <= row.w * 0.94)) ?? 64;
      const top = centred(36 + size * 1.25 + 40);
      return [...row.xs.flatMap((x, i) => cell(i, x, top, row.w, size, 22, 40)), source];
    }
    // 2 × 2: labels up to two lines at 22px, or three at 20px under smaller numbers.
    const long = filled(f) && !labels.every((t) => fits(t, 22, 544, 2, lab));
    const size = long ? 80 : 96, mh = long ? 88 : 104, ls = long ? 20 : 22, lh = long ? 96 : 72;
    return [...([[80, 192], [656, 192], [80, 412], [656, 412]] as const).flatMap(([x, y], i) => [
      line(`rule-${i + 1}`, x, y, 544, 0, "text", 2),
      unitText(text(`metric-${i + 1}`, x, y + 12, 544, mh, EXAMPLES[i], number(size, i === 0 ? { color: "accent1" } : {}))),
      text(`label-${i + 1}`, x, y + 20 + mh, 544, lh, "What this number measures", body(ls, { color: "muted" })),
    ]), source];
  }
  const { xs, w } = columns(n, 48);
  const ladder = n === 3 ? [128, 112, 96, 80] : [160, 144, 120, 96];
  if (!filled(f)) return [...xs.flatMap((x, i) => cell(i, x, n === 2 ? 272 : 288, w, ladder[1], 24, 120)), source]; // the placeholder preview, as before
  const size = ladder.find((s) => metrics.every((m) => numberWidth(m, s, num) <= w * 0.94)) ?? ladder.at(-1)!;
  const short = labels.every((t) => fits(t, 28, w, 1, lab));
  const labelSize = short ? 28 : 24, lines = short ? 1 : Math.min(3, most(labels, 24, w, lab));
  const labelH = Math.ceil(lines * labelSize * koLh(labels, 1.4)) + 4;
  const top = centred(36 + size * 1.25 + labelH, 208);
  return [...xs.flatMap((x, i) => cell(i, x, top, w, size, labelSize, labelH)), source];
}

// Steps in order, two to four. Filled, the type follows the text (titles 48 or 40px when every one fits a line, else
// 32 and smaller past two lines; descriptions 28 or 24px up to two lines, else 22) and the block is centred under the title.
const STEPS = ["Define the problem", "Try two fixes", "Measure both", "Roll out the winner"];
function processLayout(f: Fill, theme?: Theme, sq?: Squeeze): Element[] {
  const head = faceOf(theme, title(), wideOf(sq, "step-#")), copy = faceOf(theme, body(), wideOf(sq, "step-#-body"));
  const n = count(f, /^(?:num|step)-(\d+)/, 2, 4), { xs, w } = columns(n, 32);
  const names = range(n).map((i) => f[`step-${i + 1}`] ?? STEPS[i]), descs = range(n).map((i) => f[`step-${i + 1}-body`] ?? "What this step involves");
  let L = { num: 56, numY: 264, numH: 72, track: 352, title: 32, titleY: 368, titleH: 96, body: 22, bodyY: 476, bodyH: 144, bottom: true };
  if (filled(f)) {
    const one = [48, 40].find((s) => names.every((t) => fits(t, s, w, 1, head)));
    const title = one ?? sizeFor(names, [32, 28, 24], w, 2, head);
    // Descriptions stay at least 8px under the titles.
    const bodySize = evenSize(descs, [28, 24, 22].filter((s) => s <= title - 8 || s === 22), w, 2, copy) ?? 22;
    const tl = Math.min(3, most(names, title, w, head)), bl = Math.min(4, most(descs, bodySize, w, copy));
    const num = title === 48 ? 80 : title === 40 ? 64 : 56, numH = Math.round(num * 1.3), titleH = Math.ceil(tl * title * koLh(names, 1.2)) + 4, bodyH = Math.ceil(bl * bodySize * koLh(descs, 1.4)) + 4;
    const top = centred(numH + 16 + 24 + titleH + 12 + bodyH, 192, LOW_ROW);
    L = { num, numY: top, numH, track: top + numH + 16, title, titleY: top + numH + 40, titleH, body: bodySize, bodyY: top + numH + 52 + titleH, bodyH, bottom: false };
  }
  return xs.flatMap((x, i) => [
    text(`num-${i + 1}`, x, L.numY, w, L.numH, `0${i + 1}`, number(L.num, { tracking: -10, ...(i === 0 ? {} : { color: "muted" }) })),
    line(`track-${i + 1}`, x, L.track, w, 0, i === 0 ? "accent1" : "text", i === 0 ? 4 : 2),
    text(`step-${i + 1}`, x, L.titleY, w, L.titleH, STEPS[i], title(L.title, { lh: 1.2 }), L.bottom ? { verticalAlign: "bottom" } : {}),
    text(`step-${i + 1}-body`, x, L.bodyY, w, L.bodyH, "What this step involves", body(L.body, { color: "muted" })),
  ]);
}

// Years or dates on an axis, two to five; the first span marked. Filled, events take 28 or 26px up to two lines (else 22)
// and the block is centred under the title; a long date ("2026년 1분기") steps down so it stays on one line, keeping
// at least a gap's width clear of the next date (large digits close to the column edge read as one run).
function timelineLayout(f: Fill, theme?: Theme, sq?: Squeeze): Element[] {
  const num = faceOf(theme, number(), wideOf(sq, "year-#")), copy = faceOf(theme, body(), wideOf(sq, "event-#"));
  const n = count(f, /^(?:year|event)-(\d+)/, 2, 5), gap = 20, w = (1120 - gap * (n - 1)) / n, xs = range(n).map((i) => 80 + i * (w + gap));
  const years = range(n).map((i) => f[`year-${i + 1}`] ?? String(2025 + i)), events = range(n).map((i) => f[`event-${i + 1}`] ?? "What happens that year");
  let L = { year: 60, yearY: 332, yearH: 80, axis: 428, ev: 22, evY: 460, evH: 160 };
  if (filled(f)) {
    const year = sizeFor(years, [80, 72, 60, 48, 40, 32], w - gap, 1, num), ev = evenSize(events, [28, 26, 22], w, 2, copy) ?? 22, el = Math.min(5, most(events, ev, w, copy));
    const yearH = Math.round(year * 1.33), evH = Math.ceil(el * ev * koLh(events, 1.4)) + 4, top = centred(yearH + 20 + 32 + evH, 192, LOW_ROW);
    L = { year, yearY: top, yearH, axis: top + yearH + 20, ev, evY: top + yearH + 52, evH };
  }
  return [
    line("axis", 80, L.axis, 1120, 0, "text", 1),
    // Now: a marker between two items ("now-at": after which item) with its label; else the first span in the accent.
    ...(f.now?.trim() ? (() => {
      const after = indexOf(f, "now-at", n - 1), x = xs[after] - gap / 2;
      return [line("now-line", x, L.yearY - 8, 0, L.axis - L.yearY + 24, "accent1", 2), text("now", x - 80, L.yearY - 44, 160, 28, "Now", label(18, { color: "accent1", weight: 700, align: "center" }))];
    })() : [rect("current-span", 80, L.axis - 8, w, 8, "accent1")]),
    ...xs.flatMap((x, i) => [
      text(`year-${i + 1}`, x, L.yearY, w, L.yearH, String(2025 + i), number(L.year, { tracking: -10, ...(i === 0 ? {} : { color: "muted" }) })),
      text(`event-${i + 1}`, x, L.evY, w, L.evH, "What happens that year", body(L.ev, i === 0 ? {} : { color: "muted" })),
    ]),
  ];
}

// A heading left and two to four points right, the list centred under the title; long descriptions open the rows up
// and, when four would not fit, take smaller type.
function labelList(f: Fill, theme?: Theme, sq?: Squeeze): Element[] {
  const head = faceOf(theme, lead(), wideOf(sq, "item-#")), copy = faceOf(theme, body(), wideOf(sq, "item-#-body"));
  const n = count(f, /^item-(\d+)/, 2, 4);
  const points = ["First point", "Second point", "Third point", "Fourth point"];
  if (!filled(f)) return [ // the placeholder preview, as before
    text("heading", 80, 176, 480, 280, "What the points have in common", title(48)),
    ...range(4).flatMap((i) => [
      line(`rule-${i + 1}`, 640, 176 + i * 120, 560, 0, i === 0 ? "text" : "muted", i === 0 ? 2 : 1),
      text(`item-${i + 1}`, 640, 190 + i * 120, 560, 40, points[i], lead(28)),
      text(`item-${i + 1}-body`, 640, 236 + i * 120, 560, 56, "One sentence that explains it", body(20, { color: "muted" })),
    ]),
  ];
  const descs = range(n).map((i) => f[`item-${i + 1}-body`] ?? "One sentence that explains it");
  const titles = range(n).map((i) => f[`item-${i + 1}`] ?? points[i]);
  // Titles up to two lines, descriptions up to three; past that the text overflows its box and lint says so.
  const item = (t: number, b: number) => {
    const tl = Math.min(2, most(titles, t, 560, head)), bl = Math.min(3, most(descs, b, 560, copy));
    const th = Math.ceil(tl * t * koLh(titles, 1.2)) + 2, bh = Math.ceil(bl * b * koLh(descs, 1.4)) + 2;
    return { t, b, th, bh, h: 14 + th + 6 + bh + 20 };
  };
  let L = item(28, 20);
  if (n * L.h - 20 > 448) L = item(24, 18);
  if (n * L.h - 20 > 448) { const h = (448 + 20) / n; L = { ...L, h, bh: Math.max(20, h - 40 - L.th) }; }
  const step = Math.max(L.h, Math.min(150, 448 / n)), total = step * (n - 1) + L.h - 20, blockH = Math.max(total, 248), top = centred(blockH);
  const listTop = blockH - total < 16 ? top : top + snap((blockH - total) / 2);
  return [
    text("heading", 80, top, 480, blockH, "What the points have in common", title(48)),
    ...range(n).flatMap((i) => [
      line(`rule-${i + 1}`, 640, listTop + i * step, 560, 0, i === 0 ? "text" : "muted", i === 0 ? 2 : 1),
      text(`item-${i + 1}`, 640, listTop + i * step + 14, 560, L.th, points[i], lead(L.t)),
      text(`item-${i + 1}-body`, 640, listTop + i * step + 20 + L.th, 560, L.bh, "One sentence that explains it", body(L.b, { color: "muted" })),
    ]),
  ];
}
// The ruled table for figures (table-clean, and a report page's table): header over a 2px rule, hairlines between rows,
// figure columns right, a total row over a 1px rule; no top rule.
const ruledTable = (): Element => ({ ...at("table", 80, 244, 1120, 272), type: "table", columns: [448, 224, 224, 224], rows: [48, 56, 56, 56, 56],
  cells: [["Item", "This year", "Last year", "Change"], ["First", "1,284", "1,180", "+8.8%"], ["Second", "922", "868", "+6.2%"], ["Third", "275", "282", "−2.5%"], ["Total", "2,481", "2,330", "+6.5%"]]
    .map((row) => row.map((t) => ({ verticalAlign: "middle" as const, paragraphs: [{ runs: [{ text: t }] }] }))),
  header: true, total: true, padding: 12, columnAlign: ["left", "right", "right", "right"],
  rules: { header: { color: "text", width: 2 }, rows: { color: "surface", width: 1 }, total: { color: "text", width: 1 }, bottom: { color: "text", width: 1 } } });

const statementTalk = [
  text("label", 80, 112, 1040, 24, "Context", label()),
  text("claim", 80, 152, 1080, 400, "One claim, said plainly, that the room should remember", display(88, { lh: 1 }), { verticalAlign: "middle" }),
  text("support", 80, 584, 880, 64, "One sentence of evidence or what follows from it", body(24, { color: "muted" })),
];
// ---- shown decks (the show scale: keynote, launch): a few words at stage size, centred, nothing else on the slide ----
/** A shown deck's focal ratio (keynote and launch share it). */
const SHOW_RATIO = kbNum("type.focalRatio.min", "keynote");
const showCover: Build = (f, theme, sq) => centredBlock(f, [
  { name: "title", placeholder: "A title that says\nwhat this is about", role: "display", lines: 2 },
  { name: "subtitle", placeholder: "One line on who it is for", role: "lead", lines: 2, style: { color: "muted" }, gap: 32, under: SHOW_RATIO },
], "show", theme, sq).concat(f.label?.trim() || !filled(f) ? [text("label", 80, 72, 1120, 24, "Event or series name", roleStyle("label", "show", HANGUL.test(f.label ?? ""), { color: "muted", align: "center" }))] : []);
const showStatement: Build = (f, theme, sq) => {
  if (filled(f) && !centres(f.claim ?? "")) return structuredClone(statementTalk); // a longer claim keeps the left-aligned page
  return centredBlock(f, [
    { name: "label", placeholder: "Context", role: "label", lines: 1, style: { color: "muted" }, gap: 32 },
    { name: "claim", placeholder: "One claim the room should remember", role: "statement", lines: 2 },
    { name: "support", placeholder: "One line of what follows from it", role: "body", lines: 2, style: { color: "muted" }, gap: 40, under: SHOW_RATIO },
  ], "show", theme, sq, { x: 120, w: 1040 });
};
const showSection: Build = (f, theme, sq) => centredBlock(f, [
  { name: "number", placeholder: "01", role: "body", lines: 1, style: { color: "muted" }, gap: 24 },
  { name: "title", placeholder: "Section title", role: "display", lines: 2 },
], "show", theme, sq);
const HERO_ROLES = (foot: string): Record<string, Role> => ({ number: "hero", caption: "lead", [foot]: "caption" });
/** One number at stage size (number : caption at least 6 : 1), what it measures in a line under it, its source small
 * in the foot band (`foot`: the slot's name). */
const heroStat = (f: Fill, theme: Theme | undefined, sq: Squeeze | undefined, scale: ScaleId, foot: string): Element[] => [
  ...centredBlock(f, [
    { name: "number", placeholder: "15%", role: "hero", lines: 1, style: { color: "accent1" } },
    { name: "caption", placeholder: "What the number measures, in one line", role: "lead", lines: 2, gap: 40, under: 6 },
  ], scale, theme, sq, { mid: 330 }),
  ...(f[foot]?.trim() || !filled(f) ? [text(foot, 80, 664, 1120, 24, "Source: name, date", roleStyle("caption", scale, HANGUL.test(f[foot] ?? ""), { color: "muted", align: "center" }))] : []),
];

/** A shown deck's chart: the takeaway as the title, the chart full width with no axis and its value on the highlight. */
const chartFocusShow: Build = (f, theme, sq) => {
  const t = roleSize("title", "show", [valueOf(f, "takeaway", "What the chart shows")], 1120, 2, theme, wideOf(sq, "takeaway"));
  const th = Math.ceil(Math.min(2, most([valueOf(f, "takeaway", "What the chart shows")], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.1)) + 4;
  const top = 64 + th + 32;
  return [
    text("takeaway", 80, 64, 1120, th, "What the chart shows", { ...t.st, size: t.size }),
    ...(f.unit?.trim() ? [text("unit", 80, top, 1120, 28, "Unit", roleStyle("caption", "show", hangulIn(f.unit), { color: "muted" }))] : []),
    { ...at("chart", 80, top + (f.unit?.trim() ? 36 : 0), 1120, 632 - top - (f.unit?.trim() ? 36 : 0)), type: "chart", kind: "bar", categories: ["A", "B", "C", "D"], labels: "focus", axis: "none", highlight: ["D"],
      series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }] } as Element,
    text("source", 80, 664, 1120, 24, "Source: name, date", roleStyle("caption", "show", hangulIn(f.source), { color: "muted" })),
  ];
};
// ---- spec v3 layouts: one build each, set in the deck's type scale (show, talk or read) ----
/** The focal ratio a scale's recipes keep (rules.json type.focalRatio.min): show 2.5, talk 2, read 1.3. */
const RATIO: Record<ScaleId, number> = { show: kbNum("type.focalRatio.min", "keynote"), talk: kbNum("type.focalRatio.min", "pitch"), read: kbNum("type.focalRatio.min", "report") };
const DIM = kbNum("emphasis.dimOpacity", "default");
const hangulIn = (...t: (string | undefined)[]) => t.some((x) => !!x && HANGUL.test(x));
/** Text in a role at the largest size of its ladder at which every one of `texts` keeps to `lines` lines in `w`. */
const roleSize = (role: Role, scale: ScaleId, texts: string[], w: number, lines: number, theme?: Theme, k = 1, cap = Infinity) => {
  const hangul = hangulIn(...texts), st = roleStyle(role, scale, hangul), fc = faceOf(theme, st, k);
  const ladder = roleLadder(role, scale, hangul).filter((x, _, all) => x <= cap || x === all.at(-1));
  return { size: sizeFor(texts, ladder, w, lines, fc), st, fc };
};
const valueOf = (f: Fill, slot: string, placeholder: string) => (f[slot]?.trim() ? f[slot] : placeholder);
/** The 1-based item an index slot ("focus", "current") names, within 1…n (default `d`). */
const indexOf = (f: Fill, slot: string, n: number, d = 1) => Math.min(n, Math.max(1, Math.round(Number(f[slot]) || d)));

/** A short claim centred on the slide; two paragraphs read as a lead-in (text) and its payoff (accent1). */
const statementCenter: Build = (f, theme, sq, scale = "talk") => centredBlock(f, [
  { name: "claim", placeholder: "One claim the room\nshould remember", role: "statement", lines: 2 },
  { name: "support", placeholder: "One line of what follows from it", role: scale === "show" ? "body" : "lead", lines: 1, style: { color: "muted" }, gap: 40, under: RATIO[scale] },
], scale, theme, sq, { x: 120, w: 1040 });

/** A section or feature named alone: a small kicker over the name at display size, centred; `gradient` (a theme
 * gradient's name, e.g. hero) paints the name with it. */
const featureName: Build = (f, theme, sq, scale = "talk") => {
  const g = f.gradient?.trim(), paint = g && theme?.gradients?.[g] ? `gradient.${g}` : undefined;
  return centredBlock(f, [
    // On stage the kicker reads from the back of the room: body size, muted.
    { name: "kicker", placeholder: "SECTION", role: scale === "show" ? "body" : "label", lines: 1, style: { color: "muted" }, gap: 20 },
    { name: "name", placeholder: "Feature name", role: "display", lines: 2, ...(paint && { style: { color: paint } }) },
  ], scale, theme, sq);
};

/** A list with one item in focus and the rest dimmed, as a block centred on the slide; an optional large figure left. */
const FOCUS_ITEMS = ["Faster loading", "Smarter search", "Shared folders", "Offline edits", "Cleaner exports"];
const focusList: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 2, 11), at = indexOf(f, "focus", n);
  const figure = !!f.figure?.trim(), x = figure ? 400 : 160, w = figure ? 800 : 960;
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, FOCUS_ITEMS[i % 5]));
  const gap = n > 7 ? 8 : scale === "show" ? 16 : 12;
  const { st } = roleSize("lead", scale, items, w, 1, theme);
  // As large as fits one line each and the whole block in 560px.
  const fc = faceOf(theme, st, wideOf(sq, "item-#"));
  const ladder = roleLadder("lead", scale, hangulIn(...items)).concat([28, 24, 20]).filter((v, i, a) => a.indexOf(v) === i);
  const size = ladder.find((s) => items.every((t) => fits(t, s, w, 1, fc)) && n * (s * (st.lh ?? 1.2) + gap) <= 560) ?? ladder.at(-1)!;
  const rowH = Math.ceil(size * (st.lh ?? 1.2)) + 4, pitch = rowH + gap, top = Math.max(80, snap(352 - (n * pitch - gap) / 2));
  return [
    ...(figure ? [text("figure", 80, top, 280, Math.min(n * pitch, 320), "70%", roleStyle("hero", scale, hangulIn(f.figure), { color: "muted", size: Math.min(160, roleStyle("hero", scale, false).size!) }))] : []),
    ...items.map((_, i) => text(`item-${i + 1}`, x, top + i * pitch, w, rowH, FOCUS_ITEMS[i % 5], { ...st, size }, i + 1 === at ? {} : { opacity: DIM })),
  ];
};

/** Up to four generations or options on one measure: a name, a thin bar to scale and its value; no axis, no grid. */
const barCompare: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^(?:name|value|bar|sub)-(\d+)$/, 2, 4), at = indexOf(f, "focus", n);
  const amounts = range(n).map((i) => Math.max(0, Number(f[`bar-${i + 1}`]) || (n - i) / n));
  const longest = Math.max(...amounts) || 1;
  const t = roleSize("title", scale, [valueOf(f, "title", "The newest runs 40% longer")], 1120, 2, theme, wideOf(sq, "title"));
  const names = range(n).map((i) => valueOf(f, `name-${i + 1}`, `Version ${n - i}`));
  const nm = roleSize(scale === "show" ? "body" : "lead", scale, names, 780, 1, theme, wideOf(sq, "name-#"));
  const titleText = valueOf(f, "title", "The newest runs 40% longer");
  const th = Math.ceil(Math.min(2, most([titleText], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.1)) + 4;
  if (n <= 3 && filled(f)) return [text("title", 80, 64, 1120, th, "The newest runs 40% longer", { ...t.st, size: t.size }), ...fewBars(f, n, at, names, amounts, longest, 64 + th, scale, theme, sq)];
  const rowH = Math.ceil(nm.size * 1.3), pitch = Math.max(112, rowH + 64);
  // The rows centred under the title, reaching 70% of the height (lint vertical-balance) when there are few.
  const top = centred((n - 1) * pitch + rowH + 16, snap(64 + th + 40));
  return [
    text("title", 80, 64, 1120, th, "The newest runs 40% longer", { ...t.st, size: t.size }),
    ...range(n).flatMap((i) => {
      const y = top + i * pitch, lit = i + 1 === at, color = lit ? "text" : "muted";
      const nameW = Math.min(780, Math.ceil(numberWidth(names[i], nm.size, nm.fc) * 1.06) + 8), subX = 80 + nameW + 12;
      return [
        text(`name-${i + 1}`, 80, y, nameW, rowH, `Version ${n - i}`, { ...nm.st, size: nm.size, color }),
        ...((f[`sub-${i + 1}`]?.trim() || !filled(f)) && subX < 760 ? [text(`sub-${i + 1}`, subX, y + Math.round(nm.size * 0.35), 860 - subX, Math.ceil(nm.size * 0.6) + 8, "Model name", roleStyle("caption", scale, hangulIn(f[`sub-${i + 1}`]), { color: "muted" }))] : []),
        text(`value-${i + 1}`, 880, y, 320, rowH, i ? `${i + 1}× more` : "", { ...nm.st, size: nm.size, align: "right", color }),
        rect(`track-${i + 1}`, 80, y + rowH + 12, 1120, 4, "muted", { opacity: 0.25 }),
        rect(`fill-${i + 1}`, 80, y + rowH + 12, Math.max(4, Math.round((1120 * amounts[i]) / longest)), 4, lit ? "text" : "muted"),
      ];
    }),
  ];
};

/** Two or three rows fill the stage: names in the lead role, values 1.6 times as large (to the statement size), bars 16
 * or 12px with round ends, the block centred in the room under the title. */
function fewBars(f: Fill, n: number, at: number, names: string[], amounts: number[], longest: number, titleEnd: number, scale: ScaleId, theme?: Theme, sq?: Squeeze): Element[] {
  const values = range(n).map((i) => f[`value-${i + 1}`] ?? "");
  const nm = roleSize("lead", scale, names, 700, 1, theme, wideOf(sq, "name-#"));
  const vSize = Math.min(roleStyle("statement", scale, hangulIn(...values)).size!, Math.round((nm.size * 1.6) / 4) * 4);
  const vf = faceOf(theme, { ...nm.st, size: vSize }, wideOf(sq, "value-#"));
  const vw = Math.min(420, Math.ceil(Math.max(0, ...values.map((v) => numberWidth(v, vSize, vf))) * 1.08) + 16);
  const rowH = Math.ceil(vSize * 1.2), bar = n === 2 ? 16 : 12, gap = n === 2 ? 88 : 64, pitch = rowH + 16 + bar + gap;
  const block = (n - 1) * pitch + rowH + 16 + bar, room = 640 - titleEnd;
  const top = snap(titleEnd + Math.max(40, (room - block) / 2));
  return range(n).flatMap((i) => {
    const y = top + i * pitch, lit = i + 1 === at, color = lit ? "text" : "muted";
    const nameW = Math.min(1120 - vw - 24, Math.ceil(numberWidth(names[i], nm.size, nm.fc) * 1.06) + 8), subX = 80 + nameW + 12;
    const sub = f[`sub-${i + 1}`]?.trim();
    return [
      text(`name-${i + 1}`, 80, y, nameW, rowH, names[i], { ...nm.st, size: nm.size, color }, { verticalAlign: "bottom" }),
      ...(sub && subX < 1200 - vw - 120 ? [text(`sub-${i + 1}`, subX, y + rowH - Math.ceil(nm.size * 0.9), 1200 - vw - 24 - subX, Math.ceil(nm.size * 0.75), "Model name", roleStyle("caption", scale, hangulIn(sub), { color: "muted" }), { verticalAlign: "bottom" })] : []),
      text(`value-${i + 1}`, 1200 - vw, y, vw, rowH, values[i], { ...nm.st, size: vSize, align: "right", color }, { verticalAlign: "bottom" }),
      rect(`track-${i + 1}`, 80, y + rowH + 16, 1120, bar, "muted", { geometry: "roundRect", radius: bar / 2, opacity: 0.25 }),
      rect(`fill-${i + 1}`, 80, y + rowH + 16, Math.max(bar, Math.round((1120 * amounts[i]) / longest)), bar, lit ? "text" : "muted", { geometry: "roundRect", radius: bar / 2 }),
    ];
  });
}

/** Everything announced, as names only in three columns; an optional title above. */
const RECAP = ["Shared libraries", "Live cursors", "Step builds", "Hero numbers", "Axis-free charts", "Recipes"];
const recapGrid: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 3, 18), rows = Math.ceil(n / 3);
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, RECAP[i % 6]));
  const hasTitle = !!f.title?.trim();
  const { size, st } = roleSize("lead", scale, items, 373 - 24, 1, theme, wideOf(sq, "item-#"));
  const pitch = Math.min(84, Math.floor(((hasTitle ? 520 : 560)) / rows)), top = Math.max(hasTitle ? 136 : 96, snap(372 - (rows * pitch) / 2));
  // Columns as wide as the longest name (to 373), the three of them centred as one block.
  const fc = faceOf(theme, { ...st, size }, wideOf(sq, "item-#"));
  const colW = Math.min(373, Math.ceil(Math.max(...items.map((t) => numberWidth(t, size, fc))) * 1.08) + 16), gapX = Math.min(64, (1120 - 3 * colW) / 2);
  const x0 = snap(640 - (3 * colW + 2 * gapX) / 2), xs = [0, 1, 2].map((k) => x0 + k * (colW + gapX));
  return [
    // The names are the focus: a title, if any, is a small label over them.
    ...(hasTitle ? [text("title", x0, top - 56, 1120 - (x0 - 80), 28, "Everything new", roleStyle("label", scale, hangulIn(f.title), { color: "muted" }))] : []),
    ...items.map((_, i) => text(`item-${i + 1}`, xs[i % 3], top + Math.floor(i / 3) * pitch, colW, Math.ceil(size * (st.lh ?? 1.2)) + 4, RECAP[i % 6], { ...st, size, weight: 600 })),
  ];
};

/** The agenda again before a section, the current item lit: shown decks centre it at statement size, others list it left. */
const AGENDA = ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"];
const agendaProgress: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 2, 7), cur = indexOf(f, "current", n);
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, AGENDA[i % 5]));
  const show = scale === "show", w = show ? 1040 : 1120, x = show ? 120 : 80;
  if (!show && filled(f)) return ruledAgenda(f, n, cur, items, scale, theme, sq);
  const role: Role = show ? "statement" : "lead";
  const st = roleStyle(role, scale, hangulIn(...items)), fc = faceOf(theme, st, wideOf(sq, "item-#"));
  const ladder = (show ? [...roleLadder("statement", scale, hangulIn(...items)), 56, 48, 44, 40] : roleLadder("lead", scale, hangulIn(...items)).concat([24, 22])).filter((v, i, a) => a.indexOf(v) === i);
  const gap = show ? 8 : 24;
  const size = ladder.find((s) => items.every((t) => fits(t, s, w, 1, fc)) && n * (s * (st.lh ?? 1.2) + gap) <= 560) ?? ladder.at(-1)!;
  const rowH = Math.ceil(size * (show ? 1.25 : st.lh ?? 1.2)) + 4, pitch = rowH + gap, top = Math.max(80, snap(352 - (n * pitch - gap) / 2));
  return items.map((_, i) => text(`item-${i + 1}`, x, top + i * pitch, w, rowH, AGENDA[i % 5],
    { ...st, size, lh: show ? 1.25 : st.lh, ...(show && { align: "center" }), ...(i + 1 !== cur && { color: "muted" }) }, i + 1 > cur ? { opacity: 0.35 } : {}));
};

/** A talk or read deck's agenda: a ruled list across the page, each row its section number, its name in the title
 * role and (page-N) its page; the current row in the text colour with its number in the accent, the rest muted (upcoming
 * rows fainter in a talk). An optional small `title` label over it. */
function ruledAgenda(f: Fill, n: number, cur: number, items: string[], scale: ScaleId, theme?: Theme, sq?: Squeeze): Element[] {
  const pages = range(n).map((i) => f[`page-${i + 1}`]?.trim() ?? ""), paged = pages.some(Boolean);
  const w = paged ? 880 : 1000, nameX = 200;
  const t = roleSize("title", scale, items, w, 1, theme, wideOf(sq, "item-#"));
  // Under a slide title's band (y 176–640, as the other body layouts), centred there.
  const rowH = Math.ceil(t.size * (t.st.lh ?? 1.15)) + 4;
  const pitch = Math.max(rowH + 24, Math.min(104, Math.floor(464 / n))), block = n * pitch;
  const top = snap(Math.max(176, 408 - block / 2));
  const lab = roleStyle("lead", scale, false, { font: "mono", weight: 500 });
  return [
    ...(f.title?.trim() ? [text("title", 80, top - 64, 1120, 28, "Contents", roleStyle("label", scale, hangulIn(f.title), { color: "muted" }))] : []),
    line("rule-0", 80, top, 1120, 0, "text", 2),
    ...range(n).flatMap((i) => {
      const y = top + i * pitch, lit = i + 1 === cur, faint = !lit && i + 1 > cur && scale === "talk" ? { opacity: 0.35 } : {};
      const mid = y + Math.round((pitch - rowH) / 2);
      return [
        text(`num-${i + 1}`, 80, mid + Math.round((rowH - lab.size! * 1.2) / 2), 96, Math.ceil(lab.size! * 1.2) + 2, String(i + 1).padStart(2, "0"), { ...lab, color: lit ? "accent1" : "muted" }, faint),
        text(`item-${i + 1}`, nameX, mid, w, rowH, items[i], { ...t.st, size: t.size, ...(lit ? {} : { color: "muted" }) }, faint),
        ...(paged ? [text(`page-${i + 1}`, 1080, mid + Math.round((rowH - lab.size! * 1.2) / 2), 120, Math.ceil(lab.size! * 1.2) + 2, pages[i], { ...lab, align: "right", color: "muted" }, faint)] : []),
        line(`rule-${i + 1}`, 80, y + pitch, 1120, 0, "muted", 1),
      ];
    }),
  ];
}

/** The end of a shown deck: the line to remember, what is available where, a URL. */
const closingLine: Build = (f, theme, sq, scale = "talk") => centredBlock(f, [
  { name: "line", placeholder: "The one line\nto remember", role: "statement", lines: 2 },
  { name: "availability", placeholder: "Available today, free for teams of five", role: scale === "show" ? "body" : "lead", lines: 1, style: { color: "muted" }, gap: 40, under: RATIO[scale] },
  { name: "url", placeholder: "colabo.example/start", role: "label", lines: 1, style: { color: "muted" }, gap: 48 },
], scale, theme, sq, { x: 120, w: 1040 });

/** Placeholder quarters for the read-deck charts (replace the data: update the chart's categories and series). */
const quarterChart = (x: number, y: number, w: number, h: number, extra: object): Element =>
  ({ ...at("chart", x, y, w, h), type: "chart", kind: "bar", categories: ["3Q25", "4Q25", "1Q26", "2Q26", "3Q26"], highlight: ["3Q26"],
    series: [{ name: "Placeholder", values: [79, 81, 80, 86, 93], color: "accent1" }], ...extra } as Element);

/** A read deck's page furniture (as report-page has): the section label and a live page number; other decks none. */
const readFurniture = (scale: ScaleId): Element[] => scale !== "read" ? [] : [
  text("section-label", 80, 28, 760, 24, "1. Section", label(14, { color: "text", weight: 700 })),
  text("page-number", 1120, 666, 80, 24, "", label(14, { align: "right", field: "slideNumber" })),
];
/** An IR figure: the metric's label, the verdict in figures under it, the chart with its ends labelled and its unit, a note. */
const kpiVerdict: Build = (f, theme, sq, scale = "read") => {
  const v = roleSize("title", scale, [valueOf(f, "verdict", "Up 18% YoY")], 1120, 2, theme, wideOf(sq, "verdict"));
  const lines = Math.min(2, most([valueOf(f, "verdict", "Up 18% YoY")], v.size, 1120, v.fc)), vh = Math.ceil(lines * v.size * (v.st.lh ?? 1.2)) + 4;
  const top = 92 + vh + 24;
  return [
    ...readFurniture(scale),
    text("metric-label", 80, 56, 1120, 32, "Total revenue", roleStyle("lead", scale, hangulIn(f["metric-label"]), { color: "accent1" })),
    text("verdict", 80, 92, 1120, vh, "Up 18% YoY", { ...v.st, size: v.size }),
    text("unit", 80, top, 760, 24, "$ in billions", roleStyle("caption", scale, hangulIn(f.unit), { color: "muted" })),
    quarterChart(80, top + 32, 760, 620 - top - 32, { axis: "none", labels: "ends" }),
    text("note", 880, top + 32, 320, 620 - top - 32, "What moved the number, in two or three short lines", roleStyle("body", scale, hangulIn(f.note))),
    text("source", 80, 666, 960, 24, "Source: company filings", roleStyle("caption", scale, hangulIn(f.source), { color: "muted" })),
  ];
};

/** A consulting exhibit: a small figure label, the action title, the metric and unit, the evidence, notes and source. */
const exhibit: Build = (f, theme, sq, scale = "read") => {
  const t = roleSize("title", scale, [valueOf(f, "title", "Teams that review drafts together ship decks in half the time")], 1120, 2, theme, wideOf(sq, "title"));
  const th = Math.ceil(Math.min(2, most([valueOf(f, "title", "Teams that review drafts together ship decks in half the time")], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.15)) + 4;
  const ct = 64 + th + 16, metric = valueOf(f, "chart-title", "Time to a finished deck");
  const cs = roleStyle("lead", scale, hangulIn(metric)), cw = numberWidth(metric, cs.size!, faceOf(theme, cs));
  return [
    ...readFurniture(scale).filter((e) => e.name !== "section-label"),
    text("exhibit-label", 80, 30, 400, 24, hangulIn(f.title) ? "그림 1" : "Figure 1", roleStyle("label", scale, hangulIn(f.title, f["exhibit-label"]), { color: "muted" })),
    text("title", 80, 64, 1120, th, "Teams that review drafts together ship decks in half the time", { ...t.st, size: t.size }),
    text("chart-title", 80, ct, Math.min(900, Math.ceil(cw) + 8), 36, "Time to a finished deck", cs, { verticalAlign: "bottom" }),
    text("unit", 80 + Math.min(900, Math.ceil(cw) + 16), ct, 1120 - Math.min(900, Math.ceil(cw) + 16), 36, "hours, median", roleStyle("caption", scale, hangulIn(f.unit), { color: "muted" }), { verticalAlign: "bottom" }),
    quarterChart(80, ct + 44, 1120, 616 - ct - 44, { axis: "minimal", labels: true, categories: ["Alone", "Pairs", "Team review"], highlight: ["Team review"], series: [{ name: "Hours", values: [9.5, 6.8, 4.6], color: "accent1" }] }),
    text("notes", 80, 624, 1120, 32, "Note: 310 decks, 2026", roleStyle("caption", scale, hangulIn(f.notes), { color: "muted" })),
    text("source", 80, 666, 960, 24, "Source: name, date", roleStyle("caption", scale, hangulIn(f.source), { color: "muted" })),
  ];
};

/** A screen on a stage panel with the part being discussed framed and shown again, enlarged (fill image and zoom with
 * the same picture; crop the zoom to the framed part). */
const screenZoom: Build = (f, _theme, _sq, scale = "talk") => [
  ...(f.title?.trim() ? [text("title", 80, 40, 1120, 64, "What to look at", roleStyle("title", scale, hangulIn(f.title)))] : []),
  rect("stage", 40, 120, 1200, 560, "surface", { geometry: "roundRect", radius: kbNum("radius.max", "stage") }),
  image("image", 80, 160, 720, 450, { fit: "contain", radius: 12, stroke: { color: "muted", width: 1 } }),
  { ...at("focus", 80 + 720 * 0.3, 160 + 450 * 0.3, 720 * 0.4, 450 * 0.4), type: "shape", geometry: "roundRect", radius: 4, stroke: { color: "accent1", width: 3 } } as ShapeEl,
  image("zoom", 840, 160, 360, 450, { fit: "cover", radius: 12, crop: { l: 0.3, t: 0.3, r: 0.3, b: 0.3 } }),
  text("label", 840, 626, 360, 36, "The part that matters", roleStyle("lead", scale, hangulIn(f.label), { size: roleStyle("body", scale, hangulIn(f.label)).size })),
];

/** A product detail on the right with up to three specs whose leader lines run to the point each names on the
 * picture (spec-N-at: "x,y" as fractions of the image box, 0–1), ending in a small ring. */
const SPEC_AT: [number, number][] = [[0.34, 0.3], [0.56, 0.52], [0.4, 0.76]];
const IMG = { x: 560, y: 40, w: 640, h: 640 };
const specAt = (f: Fill, i: number): [number, number] => {
  const m = /^\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*$/.exec(f[`spec-${i + 1}-at`] ?? "");
  const v = m ? [Number(m[1]), Number(m[2])] : SPEC_AT[i];
  return v.map((x, k) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : SPEC_AT[i][k])) as [number, number];
};
/** A 1px leader from (x1, y1) to (x2, y2): a flat line its length long, turned about its middle (PPTX rot). */
const leader = (name: string, x1: number, y1: number, x2: number, y2: number): ShapeEl => {
  const len = Math.hypot(x2 - x1, y2 - y1), deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return { ...line(name, Math.round(((x1 + x2) / 2 - len / 2) * 10) / 10, Math.round(((y1 + y2) / 2) * 10) / 10, Math.round(len * 10) / 10, 0, "muted", 1), ...(Math.abs(deg) > 0.05 && { rotation: Math.round(deg * 100) / 100 }) };
};
const specCallout: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^spec-(\d+)/, 1, 3), names = range(n).map((i) => valueOf(f, `spec-${i + 1}`, ["Fusion camera", "Telephoto", "Night mode"][i]));
  const nm = roleSize("lead", scale, names, 360, 2, theme, wideOf(sq, "spec-#"), 36);
  const pitch = Math.max(110, Math.ceil(nm.size * 1.3 * 2) + 40), top = snap(360 - (n * pitch) / 2);
  return [
    image("image", IMG.x, IMG.y, IMG.w, IMG.h, { radius: 12 }),
    ...range(n).flatMap((i) => {
      const y = top + i * pitch, nh = Math.ceil(Math.min(2, most([names[i]], nm.size, 360, nm.fc)) * nm.size * (nm.st.lh ?? 1.2)) + 4;
      // The leader starts just past the name's longest line.
      const nameEnd = 80 + Math.min(360, Math.ceil(Math.max(...names[i].split("\n").map((l) => numberWidth(l, nm.size, nm.fc))))), x0 = snap(nameEnd + 24);
      const [u, v] = specAt(f, i), px = IMG.x + u * IMG.w, py = IMG.y + v * IMG.h, ly = y + 28 + Math.round(nh / 2);
      return [
        text(`spec-${i + 1}-label`, 80, y, 360, 26, ["48MP", "12MP", "f/1.8"][i], roleStyle("caption", scale, hangulIn(f[`spec-${i + 1}-label`]), { color: "muted" })),
        text(`spec-${i + 1}`, 80, y + 28, 360, nh, ["Fusion camera", "Telephoto", "Night mode"][i], { ...nm.st, size: nm.size }),
        // The line meets the ring's edge, not its centre.
        leader(`leader-${i + 1}`, x0, ly, px - (10 * (px - x0)) / (Math.hypot(px - x0, py - ly) || 1), py - (10 * (py - ly)) / (Math.hypot(px - x0, py - ly) || 1)),
        // A ring, not a dot: shapes under 20px draw wider than their box (their text insets), so a small dot would be an oval.
        { ...at(`target-${i + 1}`, Math.round(px - 10), Math.round(py - 10), 20, 20), type: "shape", geometry: "ellipse", stroke: { color: "muted", width: 2 } } as ShapeEl,
      ];
    }),
  ];
};

/** A product alone on the stage: the picture (a cut-out PNG) with one light behind it (the theme's bloom gradient,
 * when it has one), a small kicker and a two-line label right. No shadow with the light. */
const productStage: Build = (f, theme, sq, scale = "talk") => [
  ...(theme?.gradients?.bloom ? [{ ...at("bloom", 40, 100, 720, 520), type: "shape", geometry: "ellipse", fill: "gradient.bloom" } as ShapeEl] : []),
  image("image", 80, 60, 640, 600, { fit: "contain", radius: 12 }),
  ...centredBlock(f, [
    { name: "kicker", placeholder: "New", role: "label", lines: 1, style: { color: "muted" }, gap: 16 },
    { name: "label", placeholder: "The product,\nnamed in two lines", role: "lead", lines: 2 },
  ], scale, theme, sq, { x: 760, w: 440, align: "left", mid: 360 }),
];

/** A quotation over a photo: the picture full bleed, a scrim rising from the bottom in the background colour (dense
 * under the text, clear by the top third), the quote at the statement role's lower sizes and who said it. */
const quoteOnImage: Build = (f, theme, sq, scale = "talk") => {
  const quote = valueOf(f, "quote-text", "Words said in this place, kept short");
  const q = roleSize("statement", scale, [quote], 900, 3, theme, wideOf(sq, "quote-text"), 48);
  // Without an attribution the quote sits where it would have ended.
  const qh = Math.ceil(Math.min(3, most([quote], q.size, 900, q.fc)) * q.size * (q.st.lh ?? 1.3)) + 4, attribution = 640, top = (f.attribution?.trim() || !filled(f) ? attribution - 24 : 664) - qh;
  return [
    image("image", 0, 0, 1280, 720),
    { ...at("scrim", 0, 160, 1280, 560), type: "shape", geometry: "rect",
      fill: { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.92 }, { color: "bg", pos: 0.55, alpha: 0.82 }, { color: "bg", pos: 1, alpha: 0 }] } } as ShapeEl,
    text("quote-text", 80, top, 900, qh, "Words said in this place, kept short", { ...q.st, size: q.size }),
    ...(f.attribution?.trim() || !filled(f) ? [text("attribution", 80, attribution, 900, 40, "Name, place", roleStyle(scale === "show" ? "body" : "caption", scale, hangulIn(f.attribution)))] : []),
  ];
};

/** When and where: a small kicker, the date large, the line-up or screens under it. */
const availability: Build = (f, theme, sq, scale = "talk") => [
  ...centredBlock(f, [
    { name: "kicker", placeholder: "Available", role: "label", lines: 1, style: { color: "muted" }, gap: 16 },
    { name: "when", placeholder: "Today", role: "display", lines: 1 },
  ], scale, theme, sq, { mid: 196 }),
  image("image", 160, 312, 960, 360, { fit: "contain" }),
];

export const BUILTIN_COMPONENTS: Component[] = [
  // ---- whole-slide layouts: the deck's skeleton (open, turn, prove, close) ----
  def("cover", "Cover", "title set large and low, subtitle, hairline, meta lines", [
    text("label", 80, 30, 1120, 24, "Event or series name", label()),
    text("title", 80, 184, 1080, 320, "A title that says\nwhat this is about", display(112), { verticalAlign: "bottom" }),
    text("subtitle", 80, 532, 960, 84, "One line on who it is for and why now", lead(28, { weight: 500, color: "muted" })), // room for a second line
    line("rule", 80, 624, 1120, 0, "text", 1),
    text("meta-left", 80, 644, 560, 24, "Presenter, team", label(16, { color: "text" })),
    text("meta-right", 640, 644, 560, 24, "Month 2027", label(16, { color: "text", align: "right" })),
  ], { kind: "slide", fit: { title: [112, 96, 80, 64], subtitle: [28, 24] }, variants: { show: { build: showCover, slots: ["label"], roles: { title: "display", subtitle: "lead", label: "label" } } } }),
  def("cover-image", "Cover with image", "cover with an image filling the right half", [
    image("image", 720, 0, 560, 720),
    text("label", 80, 30, 560, 24, "Event or series name", label()),
    text("title", 80, 176, 576, 336, "A title that says what this is about", display(80), { verticalAlign: "bottom" }),
    text("subtitle", 80, 536, 576, 64, "One line on who it is for", lead(24, { weight: 500, color: "muted" })),
    line("rule", 80, 624, 576, 0, "text", 1),
    text("meta-left", 80, 644, 576, 24, "Presenter · Month 2027", label(16, { color: "text" })),
  ], { kind: "slide", fit: { title: [80, 64, 56, 48], subtitle: [24, 20] } }),
  def("statement", "Statement", "one claim at display size; label above, one supporting line (shown decks: centred when short)", statementTalk,
    { kind: "slide", fit: { claim: [88, 72, 64, 56], support: [24, 20] }, variants: { show: { build: showStatement, slots: ["label", "support"], roles: { label: "label", claim: "statement", support: "body" } } } }),
  def("split-image", "Image half", "image fills the right half; title and short text left", [
    image("image", 640, 0, 640, 720),
    text("label", 80, 136, 496, 24, "Context", label()),
    text("title", 80, 176, 496, 176, "A short title for what the picture shows", title(48)),
    text("body", 80, 384, 496, 208, "Two or three sentences that say what to notice in the picture and why it matters", body(24)),
  ], { kind: "slide", fit: { title: [48, 40, 36], body: [24, 22, 20] } }),
  adaptive("section", "Section", "section opener on the slide background; big number in the accent; up to three next items (those left out go)", (f) => [
    text("number", 80, 96, 400, 136, "01", number(128, { color: "accent1" })),
    text("title", 80, 304, 1080, 200, "Section title", display(96), { verticalAlign: "bottom" }),
    line("rule", 80, 536, 1120, 0, "text", 1),
    // What the section covers, on the grid's three columns under the rule (the first at the title's left edge).
    ...cols(3, 48).slice(0, count(f, /^next-(\d+)/, 0, 3)).map((x, i) => text(`next-${i + 1}`, x, 560, 341, 72, ["What comes first", "What comes next", "Where it ends"][i], body(22, { color: "muted" }))),
  ], { kind: "slide", fit: { title: [96, 80, 64, 56] }, variants: { show: { build: showSection, slots: ["number"], roles: { number: "body", title: "display" } } } }),
  def("section-panel", "Section divider", "louder section opener on a full-bleed text-colour panel (or accent1)", [
    rect("panel", 0, 0, 1280, 720, "text"),
    text("number", 80, 96, 400, 136, "01", number(128, { color: "bg" })),
    text("title", 80, 304, 1080, 240, "Section title", display(96, { color: "bg" }), { verticalAlign: "bottom" }),
    text("subtitle", 80, 576, 1080, 64, "What this section covers", body(24, { color: "bg" })),
  ], { kind: "slide", fit: { title: [96, 80, 64, 56], subtitle: [24, 20] } }),
  adaptive("closing", "Closing", "last slide: the sentence to remember, then one to three who / what / when rows", (f) => [
    text("message", 80, 112, 1080, 232, "The one sentence the audience should leave with", title(56), { verticalAlign: "bottom" }),
    line("rule", 80, 392, 1120, 0, "text", 2),
    ...range(count(f, /^(?:who|step|when)-(\d+)/, 1, 3)).flatMap((i) => [
      text(`who-${i + 1}`, 80, 412 + i * 64, 208, 44, ["Team", "Owner", "Everyone"][i], label(16, { color: "text", weight: 700 }), { verticalAlign: "middle" }),
      text(`step-${i + 1}`, 320, 412 + i * 64, 640, 44, ["What they do next", "The decision we need", "When we meet again"][i], body(28, { lh: 1.2 }), { verticalAlign: "middle" }),
      text(`when-${i + 1}`, 1000, 412 + i * 64, 200, 44, "Date", body(24, { color: "muted", align: "right", lh: 1.2 }), { verticalAlign: "middle" }),
      line(`rule-${i + 1}`, 80, 464 + i * 64, 1120, 0, "muted", 1),
    ]),
    text("contact", 80, 644, 1120, 32, "name@company.com", caption(18)),
  ], { kind: "slide", fit: { message: [56, 48, 40], ...Object.fromEntries(n3.map((i) => [`step-${i + 1}`, [28, 24, 20]])) } }),
  // The body area starts at y 244 (table-clean's default place); a few short findings take larger type. Filled with a
  // table (tab-separated), the ruled table takes the body's place and the rule under the head message goes: the table's
  // own 2px header rule would sit just below it and read as a double line.
  adaptive("report-page", "Report page", "Korean report/IR page: section label, topic title, head message, body (or fill \"table\" with tab-separated rows for a ruled table there; or delete body and put a chart or metric-grid at y 244), source, page number", (f, theme, sq) => {
    const lines = (f.body ?? "").split("\n").filter((l) => l.trim());
    const roomy = lines.length > 0 && lines.length <= 5 && lines.every((l) => fits(l, 28, 1120, 1, faceOf(theme, body(), wideOf(sq, "body"))));
    const table = !!f.table?.trim();
    return [
      text("section-label", 80, 30, 760, 24, "1. Section", label(14, { color: "text", weight: 700 })),
      text("page-number", 1120, 666, 80, 24, "", label(14, { align: "right", field: "slideNumber" })),
      text("title", 80, 60, 1120, 60, "Topic of this page", title(40)),
      text("headline", 80, 132, 1120, 72, "The conclusion of this page in one sentence, with the number that proves it", lead(26, { weight: 700, color: "accent1", lh: 1.3 })),
      ...(table ? [ruledTable()] : [
        line("rule", 80, 220, 1120, 0, "text", 2),
        text("body", 80, 244, 1120, 368, "First finding, in a line\nSecond finding, with its figure\nThird finding", body(roomy ? 30 : 24, { lh: roomy ? 1.8 : 1.6 })),
      ]),
      text("source", 80, 666, 960, 24, "Source: name, date", caption(14)),
    ];
  }, { kind: "slide", fit: { title: [40, 36, 32], headline: [26, 24, 22] }, slots: ["table"] }),
  def("screenshot", "Screenshot", "a real product screen large on a surface band, cropped at the foot", [
    text("title", 80, 56, 760, 120, "What this screen lets you do", title(44, { lh: 1.1 })),
    text("caption", 880, 64, 320, 96, "One line on what to look at", caption(18)),
    rect("band", 0, 192, 1280, 528, "surface"),
    image("image", 160, 224, 960, 496, { radius: 12, stroke: { color: "muted", width: 1 } }),
  ], { kind: "slide", fit: { title: [44, 36, 32], caption: [18, 16] } }),
  // ---- body layouts, under a slide title ----
  adaptive("metric-grid", "Numbers", "two or three key numbers over hairlines, each with what it measures; source (numbers as large as the widest allows)", (f, theme, sq) => metricGrid(f, undefined, theme, sq)),
  adaptive("metric-grid-2", "Two numbers", "two key numbers", (f, theme, sq) => metricGrid(f, 2, theme, sq)),
  adaptive("metric-grid-4", "Four numbers", "four key numbers: one row when every label is one short line, else 2 × 2", (f, theme, sq) => metricGrid(f, 4, theme, sq)),
  // A ruled table for figures: header over a 2px rule, hairlines between rows, figure columns right; filled from
  // tab-separated text, it takes the rows and columns given. At y 244, under a report-page's head message too.
  def("table-clean", "Table", "a ruled table for figures: fill \"table\" with tab-separated rows (first row the header; a last row starting 합계/Total is set as a total); source; on a report page use its own table slot instead", [
    ruledTable(), text("source", 80, 636, 1120, 28, "Source: name, date", caption(16)),
  ]),
  def("chart-focus", "Chart with takeaway", "bar chart with one highlighted category beside its takeaway; replace the placeholder data", [
    { ...at("chart", 80, 176, 760, 440), type: "chart", kind: "bar", categories: ["A", "B", "C", "D"], labels: true, highlight: ["D"],
      series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }] },
    text("takeaway", 880, 192, 320, 216, "What the chart shows, as a sentence", lead(32, { weight: 700, lh: 1.2 })),
    text("note", 880, 424, 320, 168, "One line on why it matters", body(22)),
    text("source", 880, 604, 320, 28, "Source: name, date", caption(16)),
  ], { fit: { takeaway: [32, 28, 24], note: [22, 20] }, variants: { show: { build: chartFocusShow, slots: ["unit"], roles: { takeaway: "title", unit: "caption", source: "caption" } } } }),
  def("bento", "Bento", "feature or results summary: a hero tile and four tiles, one in the accent", [
    rect("hero", 80, 168, 552, 308, "surface", { radius: 8 }),
    text("hero-title", 112, 200, 488, 152, "The main thing, in a few words", title(40)),
    text("hero-body", 112, 368, 488, 84, "One or two sentences about it", body(22)),
    // 2 × 1, two 1 × 1 and a 4 × 1 band: every tile 146 high, so short lines fill them evenly.
    ...([[648, 168, 552, 146, "accent1"], [648, 330, 268, 146, "surface"], [932, 330, 268, 146, "surface"], [80, 492, 1120, 148, "surface"]] as const).flatMap(([x, y, w, h, fill], i) => [
      rect(`tile-${i + 1}`, x, y, w, h, fill, { radius: 8 }),
      text(`tile-${i + 1}-title`, x + 24, y + 20, w - 48, 36, ["Second point", "Third", "Fourth", "Fifth point"][i], lead(24, fill === "accent1" ? { color: "bg" } : {})),
      // two lines of Korean body (20px × 1.55) fit
      text(`tile-${i + 1}-body`, x + 24, y + 62, w - 48, h - 78, "A short line", body(20, fill === "accent1" ? { color: "bg" } : {})),
    ]),
  ], { fit: { "hero-title": [40, 36, 32], "hero-body": [22, 20], ...Object.fromEntries(n4.map((i) => [`tile-${i + 1}-title`, [24, 20]])), ...Object.fromEntries(n4.map((i) => [`tile-${i + 1}-body`, [20, 18]])) } }),
  adaptive("label-list", "Label and list", "heading left, two to four parallel points right", labelList, { fit: { heading: [48, 40, 36] } }),
  // Step and year numbers at display size above the track (64px only in the tighter short-text variant), the row a
  // little below the middle of the space under the title.
  adaptive("process", "Steps", "two to four steps in order, the current one in the accent", processLayout,
    { fit: Object.fromEntries(n4.flatMap((i) => [[`step-${i + 1}`, [32, 28, 24]], [`step-${i + 1}-body`, [22, 20, 18]]])) }),
  adaptive("timeline-years", "Timeline", "two to five years, dates or quarters (\"26 Q3\") on an axis, the current span marked, or with now (its label, e.g. 지금) and now-at (the item it follows) a now marker between two", timelineLayout,
    { slots: ["now", "now-at"], aliases: Object.fromEntries(n4.map((i) => [`date-${i + 1}`, [`year-${i + 1}`]])), fit: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`event-${i + 1}`, [22, 20, 18]])) }),
  // Two to four people: a column each; with fewer, taller photos.
  adaptive("team", "Team", "two to four people: photo, name, role", (f) => {
    const n = count(f, /^(?:photo|name|role)-(\d+)/, 2, 4), { xs, w } = columns(n, 32), ph = n === 4 ? 256 : 288, y = n === 4 ? 200 : 192;
    return xs.flatMap((x, i) => [
      image(`photo-${i + 1}`, x, y, w, ph, { radius: 8 }),
      text(`name-${i + 1}`, x, y + ph + 20, w, 36, "Name Surname", lead(24)),
      text(`role-${i + 1}`, x, y + ph + 60, w, 64, "Role, one line", body(20, { color: "muted" })),
    ]);
  }, { fit: Object.fromEntries(n4.flatMap((i) => [[`name-${i + 1}`, [24, 20]], [`role-${i + 1}`, [20, 18]]])) }),
  def("quote-portrait", "Quote with portrait", "quotation beside the speaker's photo", [
    image("photo", 0, 0, 448, 720),
    text("quote-text", 528, 112, 672, 416, "The exact words, as the person said them, short enough to read aloud", title(44, { lh: 1.2 }), { verticalAlign: "bottom" }),
    line("mark", 528, 564, 48, 0, "accent1", 4),
    text("attribution", 528, 584, 672, 72, "Name\nRole, organisation", body(20, { color: "muted" })),
  ], { kind: "slide", fit: { "quote-text": [44, 40, 36, 32] } }),
  def("image-full", "Full image", "image across the slide above a caption band", [
    image("image", 0, 0, 1280, 640),
    text("caption", 80, 660, 840, 40, "What and where this is", caption(18, { color: "text" }), { verticalAlign: "middle" }),
    text("label", 920, 660, 280, 40, "Credit or date", label(14, { align: "right" }), { verticalAlign: "middle" }),
  ], { kind: "slide" }),
  adaptive("image-grid", "Image grid", "two or three examples, an image and caption each", (f, theme, sq) => {
    const n = count(f, /^(?:image|caption|sub)-(\d+)/, 2, 3), { xs, w } = columns(n, 48);
    const caps = range(n).map((i) => f[`caption-${i + 1}`] ?? "Name of the example"), cl = Math.min(2, most(caps, 24, w, faceOf(theme, lead(), wideOf(sq, "caption-#"))));
    const ch = Math.ceil(cl * 24 * koLh(caps, 1.2)) + 2;
    // One-line captions leave the foot of the slide empty: the pictures take that room.
    const ih = (n === 3 ? 256 : 300) + (filled(f) && cl === 1 ? 64 : 0);
    return xs.flatMap((x, i) => [
      image(`image-${i + 1}`, x, 176, w, ih),
      text(`caption-${i + 1}`, x, 194 + ih, w, Math.max(36, ch), "Name of the example", lead(24)),
      text(`sub-${i + 1}`, x, 200 + ih + Math.max(36, ch), w, 52, "What it shows, one line", caption(18)),
    ]);
  }, { fit: Object.fromEntries(n3.flatMap((i) => [[`caption-${i + 1}`, [24, 20]], [`sub-${i + 1}`, [18, 16]]])) }),
  adaptive("matrix-2x2", "2 × 2 matrix", "positioning on two axes; ours a larger accent dot; up to three others (those left out go)", (f, theme, sq) => [
    line("x-axis", 160, 404, 960, 0, "muted", 1),
    line("y-axis", 640, 168, 0, 472, "muted", 1),
    text("x-label", 880, 412, 240, 24, "Axis label →", label(16, { align: "right" })),
    text("y-label", 656, 168, 200, 24, "↑ Axis label", label(16)),
    // A label that needs two lines gets room for them (Korean at 1.4), the top two ending where the "us" label starts.
    ...([[160, 184, "left"], [880, 184, "right"], [160, 604, "left"], [880, 604, "right"]] as const).map(([x, y, align], i) => {
      const two = !!f[`q${i + 1}`] && !fits(f[`q${i + 1}`], 20, 240, 1, faceOf(theme, body(), wideOf(sq, "q#")));
      return text(`q${i + 1}`, x, y, 240, two ? 56 : 32, ["Quadrant one", "Quadrant two", "Quadrant three", "Quadrant four"][i], body(20, { align, color: "muted", ...(two && { lh: 1.2 }) }));
    }),
    dot("us", 840, 248, 28, "accent1"),
    text("us-label", 888, 240, 180, 44, "Us", lead(28, { weight: 700 }), { verticalAlign: "middle" }),
    ...([[320, 300], [440, 520], [760, 520]] as const).slice(0, count(f, /^item-(\d+)/, 0, 3)).flatMap(([x, y], i) => [
      dot(`item-${i + 1}`, x, y, 16, "text"),
      text(`item-${i + 1}-label`, x + 32, y - 12, 176, 40, `Option ${["A", "B", "C"][i]}`, body(22), { verticalAlign: "middle" }),
    ]),
  ]),
  // Two to four features against one to three options, the rows centred under the title (taller with fewer).
  adaptive("feature-matrix", "Feature comparison", "two to four features against us and up to two alternatives (● / –)", (f) => {
    const n = count(f, /^(?:feature|mark)-(\d+)/, 2, 4), m = count(f, /^(?:head-|mark-\d+-)(\d+)$/, 1, 3);
    const row = n === 4 ? 80 : 96, top = filled(f) ? centred(60 + n * row, 184) : 184, colW = 680 / m;
    const cx = (j: number) => 520 + j * colW + (colW - 200) / 2;
    return [
      text("head-feature", 80, top, 400, 24, "Feature", label(16)),
      ...range(m).map((j) => text(`head-${j + 1}`, cx(j), top, 200, 24, ["Us", "Option A", "Option B"][j], label(16, { align: "center", ...(j === 0 && { color: "accent1", weight: 700 }) }))),
      line("head-rule", 80, top + 40, 1120, 0, "text", 2),
      ...range(n).flatMap((i) => {
        const y = top + 40 + i * row + (row - 40) / 2;
        return [
          text(`feature-${i + 1}`, 80, top + 48 + i * row, 400, row - 16, ["First capability", "Second capability", "Third capability", "Fourth capability"][i], body(24), { verticalAlign: "middle" }),
          ...range(m).map((j) => text(`mark-${i + 1}-${j + 1}`, cx(j), y, 200, 40, j === 0 || (i + j) % 2 ? "●" : "–", j === 0 ? title(28, { align: "center", lh: 1.2 }) : body(24, { align: "center", color: "muted", lh: 1.2 }), { verticalAlign: "middle" })),
          line(`rule-${i + 1}`, 80, top + 40 + (i + 1) * row, 1120, 0, "muted", 1),
        ];
      }),
    ];
  }, { fit: Object.fromEntries(n4.map((i) => [`feature-${i + 1}`, [24, 20]])) }),
  // ---- kept from v1, set in the type roles ----
  def("quote", "Quote", "a short quotation large under an accent quotation mark", [
    text("mark", 56, 240, 112, 264, "“", display(200, { color: "accent1", tracking: 0, lh: 0.8 })),
    text("quote-text", 176, 296, 1024, 176, "The exact words, as the person said them, kept short enough to read aloud", title(48, { lh: 1.2 })),
    line("rule", 176, 520, 40, 0, "text", 2),
    text("attribution", 232, 504, 968, 64, "Name, role", body(24, { color: "muted", lh: 1.2 })),
  ], { fit: { "quote-text": [48, 40, 36, 32] } }),
  // Two or three rows a side, the block centred under the title.
  adaptive("comparison", "Two columns", "two options side by side, the second on a panel; two or three rows each", (f) => {
    const n = count(f, /^(?:left|right)-(\d+)$/, 2, 3), dy = filled(f) ? ((3 - n) * 88) / 2 : 0;
    return [
      rect("right-panel", 640, 192 + dy, 560, 216 + (n - 1) * 88, "surface", { radius: 4 }),
      ...["left", "right"].flatMap((side, i) => {
        const x = i ? 680 : 80, w = i ? 480 : 512;
        return [
          text(`${side}-title`, x, 220 + dy, w, 72, ["Option A", "Option B"][i], title(36, { lh: 1.2 })), // two lines at its smallest
          line(`${side}-rule`, x, 296 + dy, w, 0, "text", 2),
          ...range(n).flatMap((r) => [
            text(`${side}-${r + 1}`, x, 310 + dy + r * 88, w, 60, ["First difference", "Second difference", "Third difference"][r], body(24, { lh: 1.2 }), { verticalAlign: "middle" }),
            ...(r < n - 1 ? [line(`${side}-rule-${r + 1}`, x, 384 + dy + r * 88, w, 0)] : []),
          ]),
        ];
      }),
    ];
  }, { aliases: { "left-body": ["left-1", "left-2", "left-3"], "right-body": ["right-1", "right-2", "right-3"] },
    fit: Object.fromEntries(["left", "right"].flatMap((side) => [[`${side}-title`, [36, 32, 28]], ...n3.map((r) => [`${side}-${r + 1}`, [24, 20]])])) }),
  def("callout", "Callout", "one point not to miss, large on a text-colour panel", [
    rect("panel", 80, 216, 1120, 320, "text", { radius: 4 }),
    text("heading", 128, 248, 1024, 168, "The one thing to remember, said in a sentence", title(56, { color: "bg", lh: 1.2 }), { verticalAlign: "bottom" }),
    text("body", 128, 440, 1024, 64, "One sentence on why it matters", body(24, { color: "bg", lh: 1.2 })),
  ], { fit: { heading: [56, 48, 40, 36], body: [24, 20] } }),
  adaptive("spec-list", "Key–value list", "three or four label–value rows", (f) => {
    const n = count(f, /^(?:key|value)-(\d+)/, 3, 4), dy = filled(f) ? ((4 - n) * 88) / 2 : 0;
    return [
      line("top-rule", 80, 216 + dy, 1120, 0, "text", 2),
      ...range(n).flatMap((i) => [
        text(`key-${i + 1}`, 80, 250 + dy + i * 88, 336, 32, "Label", body(24, { color: "muted", lh: 1.2 })),
        text(`value-${i + 1}`, 448, 236 + dy + i * 88, 752, 64, "Value", title(36, { lh: 1.2 })), // two lines at its smallest
        line(`rule-${i + 1}`, 80, 304 + dy + i * 88, 1120, 0),
      ]),
    ];
  }, { fit: Object.fromEntries(n4.map((i) => [`value-${i + 1}`, [36, 32, 28, 24]])) }),
  def("before-after", "Before and after", "two states; the after side larger, on a panel, in the accent", [
    line("before-rule", 80, 248, 416, 0),
    text("before-label", 80, 288, 416, 32, "Before", body(24, { color: "muted", lh: 1.2 })),
    text("before", 80, 336, 416, 144, "How it was, in a short sentence", body(36, { color: "muted", lh: 1.2 })),
    ...arrow("arrow", 520, 384, 56, "text"),
    rect("after-panel", 600, 248, 600, 272, "surface", { radius: 4 }),
    text("after-label", 640, 288, 520, 32, "After", body(24, { weight: 700, color: "accent1", lh: 1.2 })),
    text("after", 640, 336, 520, 144, "How it is now, in a short sentence", title(36, { lh: 1.2 })),
  ], { fit: { before: [36, 32, 28, 24], after: [36, 32, 28, 24] } }),
  adaptive("agenda", "Agenda", "contents list of three to five numbered sections", (f) => {
    const n = count(f, /^(?:number|item)-(\d+)/, 3, 5), top = n === 5 || !filled(f) ? 208 : snap(400 - n * 40);
    return range(n).flatMap((i) => [
      text(`number-${i + 1}`, 80, top + i * 80, 64, 52, String(i + 1), number(36, { tracking: 0, lh: 1.2, color: i === 0 ? "accent1" : "muted" })),
      text(`item-${i + 1}`, 176, top + i * 80, 1024, 52, ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i], title(36, { lh: 1.2 })),
      line(`rule-${i + 1}`, 176, top + 64 + i * 80, 1024, 0),
    ]);
  }, { fit: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`item-${i + 1}`, [36, 32, 28]])) }),
  // ---- spec v3: shown and read deck layouts (set in the deck's type scale) ----
  adaptive("hero-stat", "Hero number", "one number at stage size, centred, what it measures in one line, its source small at the foot", (f, theme, sq, scale = "talk") => heroStat(f, theme, sq, scale, "footnote"),
    { kind: "slide", limits: { number: [6, 7], caption: [28, 48, 1], footnote: [60, 100] }, aliases: { source: ["footnote"] }, roles: HERO_ROLES("footnote") }),
  adaptive("statement-center", "Centred statement", "a short claim centred; a lead-in and its payoff: give claim as two paragraphs and set the payoff run's color accent1 yourself (it is not coloured for you); one supporting line", statementCenter,
    { kind: "slide", limits: { claim: [24, 40, 2], support: [40, 80, 1] }, roles: { claim: "statement", support: "lead" } }),
  adaptive("feature-name", "Feature name", "a section or feature named alone at display size: a small kicker over 1–4 words, centred; gradient: a theme gradient's name (hero) paints the name", featureName,
    { kind: "slide", limits: { kicker: [12, 24], name: [14, 28, 1] }, roles: { name: "display" }, slots: ["gradient"] }),
  adaptive("focus-list", "Focus list", "a list with the item being discussed lit and the rest dimmed (focus: its number, 1 = first); optional large figure left; step it with stepRun", focusList,
    { kind: "slide", limits: { "item-1..11": [24, 48, 1] }, slots: ["focus", "figure"] }),
  adaptive("bar-compare", "Bar comparison", "two to four options on one measure: name (and a small sub-name), value at the end, a thin bar to scale (bar-N: its relative length), no axis; focus: the row lit", barCompare,
    { kind: "slide", limits: { title: [20, 40], "name-1..4": [16, 32], "sub-1..4": [12, 20], "value-1..4": [10, 16] }, slots: ["focus", ...n4.map((i) => `bar-${i + 1}`)], roles: { title: "title" } }),
  adaptive("recap-grid", "Recap grid", "everything announced: up to 18 names in three columns, no descriptions; optional title", recapGrid,
    { kind: "slide", limits: { "item-1..18": [14, 28, 1] }, slots: ["title"] }),
  adaptive("agenda-progress", "Agenda with progress", "the agenda again before each section (current: the item now, 1 = first): done items muted, the current one lit, the rest faint; talk and read decks set it as a ruled list with section numbers and, given page-N, page numbers; optional title label", agendaProgress,
    { kind: "slide", limits: { "item-1..7": [18, 36, 1] }, slots: ["current", "title", ...range(7).map((i) => `page-${i + 1}`)] }),
  adaptive("closing-line", "Closing line", "the end of a shown deck: the line to remember, what is available where, a URL; no thank-you", closingLine,
    { kind: "slide", limits: { line: [28, 56, 2], availability: [20, 40] }, roles: { line: "statement", availability: "lead", url: "label" } }),
  adaptive("kpi-verdict", "KPI and verdict", "IR figure: metric label, the verdict in figures, unit line, a chart with its ends labelled (replace the data), a note, source", kpiVerdict,
    { kind: "slide", limits: { "metric-label": [16, 32], verdict: [30, 50, 2] }, roles: { "metric-label": "lead", verdict: "title", unit: "caption", note: "body", source: "caption" } }),
  adaptive("exhibit", "Exhibit", "consulting exhibit: figure label, action title (the conclusion as a sentence), metric and unit, the chart or table (replace the data), notes, source", exhibit,
    { kind: "slide", limits: { "exhibit-label": [10, 16], "chart-title": [30, 60] }, roles: { "exhibit-label": "label", title: "title", "chart-title": "lead", unit: "caption", notes: "caption", source: "caption" } }),
  adaptive("screen-zoom", "Screen and zoom", "a real screen on a stage panel, the part being discussed framed and shown enlarged (fill image and zoom with the same picture, crop the zoom to the frame); optional title", screenZoom,
    { kind: "slide", limits: { label: [16, 32] }, slots: ["title"], roles: { label: "body" } }),
  adaptive("spec-callout", "Spec callouts", "a product detail on the right, up to three specs (spec-N-label small, spec-N the name) on thin leader lines to the point each names (spec-N-at: \"x,y\", fractions of the image, e.g. \"0.4,0.3\")", specCallout,
    { kind: "slide", limits: { "spec-1..3-label": [10, 16], "spec-1..3": [14, 28, 2] }, slots: n3.map((i) => `spec-${i + 1}-at`) }),
  adaptive("product-stage", "Product stage", "a product alone (a cut-out PNG in image) with one light behind it from the theme (bloom), a small kicker and a two-line label right; no shadow with the light", productStage,
    { kind: "slide", limits: { kicker: [12, 24], label: [16, 32, 2] }, roles: { kicker: "label", label: "lead" } }),
  adaptive("quote-on-image", "Quote on image", "a quotation over a full-bleed photo of the place or scene, on a scrim rising from the bottom in the background colour; who said it under it", quoteOnImage,
    { kind: "slide", limits: { "quote-text": [40, 80, 3], attribution: [20, 40] }, roles: { "quote-text": "statement", attribution: "caption" } }),
  adaptive("availability", "Availability", "when and where: a small kicker, the date or 'Today' large, the line-up or screens under it", availability,
    { kind: "slide", limits: { kicker: [10, 20], when: [12, 20, 1] }, roles: { kicker: "label", when: "display" } }),
  // ---- page furniture: the same small text in the same place on every content slide ----
  def("page-furniture", "Page furniture", "section name, deck name, slide number", [
    text("section-label", 80, 30, 520, 24, "Section name", label(14)),
    text("deck-name", 700, 30, 500, 24, "Deck name", label(14, { align: "right" })),
    text("page-number", 1120, 666, 80, 24, "", label(14, { align: "right", field: "slideNumber" })),
  ], { kind: "furniture" }),
  def("deck-mark", "Deck mark", "one small mark (the event or deck name) in the same corner of every slide of a shown deck", [
    text("mark", 80, 30, 400, 24, "Deck name", label(14)),
  ], { kind: "furniture", limits: { mark: [12, 24] } }),
  adaptive("agenda-tracker", "Section tracker", "the deck's two to five sections across the top, the current one in the text colour", (f) =>
    range(count(f, /^item-(\d+)/, 2, 5)).map((i) => text(`item-${i + 1}`, 80 + i * 224, 30, 208, 24, ["Context", "Findings", "Proposal", "Cost", "Next steps"][i], label(14, i === 0 ? { color: "text", weight: 700 } : {}))),
  { kind: "furniture" }),
];

// v1 ids that were redrawn under a new one: an insert by the old id gets the new design.
const RENAMED: Record<string, string> = { "section-title": "section-panel", "chart-takeaway": "chart-focus", steps: "process", timeline: "timeline-years", "big-number": "hero-stat" };
/** Every id an insert accepts: the built-ins and the older ids they replaced. */
export const LAYOUT_IDS = new Set([...BUILTIN_COMPONENTS.map((c) => c.id), ...Object.keys(RENAMED)]);

// ---- the user's library, registered by src/editor/library.ts once read from disk ----
const mine = new Map<string, Component>();
export const userComponents = () => [...mine.values()].sort((a, b) => a.name.localeCompare(b.name));
export const putUserComponent = (c: Component) => void mine.set(c.id, c);
export const dropUserComponent = (id: string) => void mine.delete(id);
export const getComponent = (id: string) => BUILTIN_COMPONENTS.find((c) => c.id === (RENAMED[id] ?? id)) ?? mine.get(id);
export const componentIds = () => [...BUILTIN_COMPONENTS.map((c) => c.id), ...mine.keys()];
// Ids of library files that could not be read: a new component must not take (and overwrite) them.
const reserved = new Set<string>();
export const reserveComponentId = (id: string) => void reserved.add(id);
export const takenComponentIds = () => [...componentIds(), ...reserved];
/** Image assets the library holds, kept when a deck is replaced. */
export const componentAssets = () => [...mine.values()].flatMap((c) => walk(c.elements).flatMap(({ el }) => (el.type === "image" && el.assetId ? [el.assetId] : [])));

/** The design an insert into a deck of `scale` takes: the component's variant for it, else the component itself. */
export function designOf(c: Component, scale: ScaleId = "talk"): Variant & { elements: Element[] } {
  const v = scale === "talk" ? undefined : c.variants?.[scale];
  if (!v) return { elements: c.elements, build: c.build, fit: c.fit, roles: c.roles, slots: c.slots };
  return { ...v, elements: v.elements ?? v.build!({}, undefined, undefined, scale) };
}
/** Names of the parts whose text an insert can fill: text elements, shapes with text and tables (tab-separated). */
export const slotsOf = (c: Component, scale?: ScaleId) => {
  const d = designOf(c, scale);
  return [...new Set([...walk(d.elements).flatMap(({ el }) => (el.type === "text" || el.type === "table" || (el.type === "shape" && el.paragraphs?.length) ? [el.name] : [])), ...(d.slots ?? [])])];
};

/** Names of the image children an insert can fill (`images`): empty slots and images alike. */
export const imageSlotsOf = (c: Component, scale?: ScaleId) => walk(designOf(c, scale).elements).flatMap(({ el }) => (el.type === "image" ? [el.name] : []));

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

/** `ps` with its text replaced by `value` (lines are paragraphs, or paragraphs given as such), in the first paragraph's
 * alignment and line height and the first run's style, runs keeping what they set themselves; a slide-number field
 * stays behind (the text is the caller's). Hangul takes the Korean line height and tracking (koreanType); with `unit`
 * (a number slot) a unit after the digits is set at half size. */
export function withText(ps: Paragraph[], value: string | Paragraph[], opts: { unit?: boolean } = {}): Paragraph[] {
  const { text: _t, field: _f, ...style } = ps[0]?.runs[0] ?? { text: "" };
  const { align, lineHeight } = ps[0] ?? {};
  const base = { ...(align && { align }), ...(lineHeight !== undefined && { lineHeight }) };
  const half = style.size === undefined ? undefined : Math.round(style.size * 5) / 10;
  const lines: Paragraph[] = typeof value === "string"
    ? value.split("\n").map((t) => {
      const u = opts.unit && half ? splitUnit(t) : null;
      return { ...base, runs: u ? [{ ...style, text: u[0] }, { ...style, text: u[1], size: half }] : [{ ...style, text: t }] };
    })
    : value.map((p) => ({ ...base, ...p, runs: p.runs.map((r) => ({ ...style, ...r })) }));
  // A number keeps its Latin line height: one line, and a row of numbers shares one baseline whatever the unit.
  const text = lines.flatMap((p) => p.runs.map((r) => r.text)).join("");
  return HANGUL.test(text) && !opts.unit ? lines.map(koreanType) : lines;
}

/** Sizes a squeezed slot also steps through: to 70% of its size, not below 14px. */
const squeezeSizes = (size: number) => [0.9, 0.8, 0.7].map((k) => Math.round(size * k)).filter((s) => s >= 14);
/** `el` (a filled slot) with its type stepped down through `ladder` (largest first, the slot's own size first) to the
 * largest size at which its text fits its box, by estimate; every run scales alike (a unit stays half the number).
 * Squeezed (`squeeze` steps, from measuring it in real layout), the ladder also holds 90/80/70% of the slot's size and
 * the type goes at least `squeeze` sizes down: the measure, not the estimate, said it does not fit. */
export function fitSlot(el: Element, ladder: number[], theme?: Theme, squeeze = 0, koFloor = false): Element {
  if (el.type !== "text" || !(ladder.length || squeeze)) return el;
  const base = Math.max(...el.paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? RUN_SIZE)));
  const text = el.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
  // With koFloor (a deck with a recipe), Hangul set smaller keeps at least its size band's line height (ko.lineHeight.min).
  const own = el.paragraphs[0]?.lineHeight ?? 1.2, floor = koFloor && HANGUL.test(text);
  const lhAt = (s: number) => (floor ? Math.max(own, kbNum("ko.lineHeight.min", koBand(s))) : own);
  const steps = [...new Set([base, ...ladder, ...(squeeze ? squeezeSizes(base) : [])])].filter((s) => s <= base).sort((a, b) => b - a);
  const first = el.paragraphs[0]?.runs[0], face = theme && first ? (s: number) => runAdvances({ ...first, size: s }, theme) : undefined;
  const i = steps.findIndex((s) => textLines(text, s, el.w * 0.94, face) * s * lhAt(s) <= el.h + 2), fit = i < 0 ? steps.length - 1 : i;
  const size = steps[Math.min(steps.length - 1, Math.max(fit, squeeze))];
  const out = size === base ? el : (scaleType(el, size / base) as TextEl);
  const lh = lhAt(size);
  return lh === own ? out : { ...out, paragraphs: (out as TextEl).paragraphs.map((p) => ({ ...p, lineHeight: Math.max(lh, p.lineHeight ?? 1.2) })) };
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

const NAME_MAX = 60;
/** The trimmed name, or null when it is empty, too long or holds control characters. */
export function componentName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name && [...name].length <= NAME_MAX && !/\p{Cc}/u.test(name) ? name : null;
}
export const NAME_RULE = `name must be 1–${NAME_MAX} characters without control characters`;

/** A new user component id from `name`: my-<ascii slug>, else my-component, then -2, -3… past `taken`.
 * The app data folder's file names come from these ids (Rust checks them again). */
export function componentId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  const base = `my-${slug || "component"}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** A user component from `els` (one group is unwrapped unless it has opacity). Copies are unlocked, colour tokens stay,
 * and run fonts equal to the theme's body font are dropped so the copy follows the inserting deck's font. */
export function snapshot(theme: Theme, els: Element[], name: string, id: string): Component {
  const strip = (el: Element): Element => {
    const { locked: _l, ...e } = el;
    const fonts = (ps: Paragraph[]) => ps.map((p) => ({ ...p, runs: p.runs.map(({ font, ...r }) => (font === undefined || font === theme.fonts.body ? r : { ...r, font })) }));
    if (e.type === "group") return { ...e, children: e.children.map(strip) };
    if (e.type === "table") return keepGrid({ ...e, cells: e.cells.map((row) => row.map((c) => ({ ...c, paragraphs: fonts(c.paragraphs) }))) });
    return e.paragraphs ? ({ ...e, paragraphs: fonts(e.paragraphs) } as Element) : (e as Element);
  };
  const only = els.length === 1 && els[0].type === "group" && els[0].opacity === undefined ? els[0].children : els;
  const elements = structuredClone(only).map(strip);
  return { id, name, ...box(elements), elements, colors: { ...theme.colors } };
}

// ---- one file per component: zip of component.json + assets/, like a .colabo ----
const ID = /^my-[a-z0-9-]{1,60}$/;
export const isUserComponentId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
export const MAX_COMPONENT = 64 * MB;
const ENTRY = /^(?:component\.json|assets\/img_[0-9a-f]{16}\.(?:png|jpeg|gif))$/;
const FileSchema = z.strictObject({
  version: z.literal(1),
  id: z.string().regex(ID),
  name: z.string().refine((n) => componentName(n) === n, NAME_RULE),
  x: z.number(), y: z.number(), w: z.number().nonnegative(), h: z.number().nonnegative(),
  elements: z.array(ElementSchema).min(1),
  colors: z.record(z.string(), HexColor).optional(),
});

export function encodeComponent(c: Component, lookup: (id: string) => Asset | undefined): Uint8Array {
  const { use: _u, ...data } = c;
  const files: Zippable = { "component.json": strToU8(JSON.stringify({ version: 1, ...data })) };
  for (const { el } of walk(c.elements)) {
    if (el.type !== "image" || el.assetId === undefined) continue; // an empty slot has no file
    const a = lookup(el.assetId);
    if (!a) throw new Error(`missing asset ${el.assetId}`);
    files[`assets/${el.assetId}.${imageExt(a.mime)}`] = [a.bytes, { level: 0 }];
  }
  const bytes = zipSync(files);
  if (bytes.length > MAX_COMPONENT) throw new Error(`component too large: ${Math.round(bytes.length / MB)} MB, over the ${MAX_COMPONENT / MB} MB limit`);
  return bytes;
}

/** Parse and check a component file; its images come back unregistered (the caller publishes them with putAssets). */
export function decodeComponent(bytes: Uint8Array): { component: Component; assets: { id: string; bytes: Uint8Array }[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipCapped(bytes, ENTRY, MAX_COMPONENT, MAX_COMPONENT);
  } catch (e) {
    throw new Error(`not a component file: ${(e as Error).message}`);
  }
  if (!files["component.json"]) throw new Error("not a component file: component.json missing");
  let raw: unknown;
  try { raw = JSON.parse(strFromU8(files["component.json"])); } catch { throw new Error("invalid component: component.json is not JSON"); }
  const r = FileSchema.safeParse(raw);
  if (!r.success) throw new Error(`invalid component: ${r.error.issues[0].path.join(".")}: ${r.error.issues[0].message}`);
  const { version: _v, ...component } = r.data;
  const ids = [...new Set(walk(component.elements).flatMap(({ el }) => (el.type === "image" && el.assetId ? [el.assetId] : [])))];
  return { component, assets: readAssets(files, ids, "invalid component") };
}

/** The agent's listing (outline with components: true). */
export function listComponents(unreadable: { id: string; error: string }[] = []): string {
  const row = (kind: string, c: Component) => {
    const slots = slotsOf(c), images = walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [`${el.name}${el.assetId ? "" : " (empty)"}`] : []));
    const r = Math.round;
    const scales = (["show", "read"] as const).filter((sc) => c.variants?.[sc]).map((sc) => `; in ${sc} decks: ${slotsOf(c, sc).join(", ")}`).join("");
    const limits = c.limits ? `; limits (Hangul / Latin characters, lines) ${Object.entries(c.limits).map(([k, [a, b, n]]) => `${k} ${a}/${b}${n ? `×${n}` : ""}`).join(", ")}` : "";
    return `${kind} ${c.id} "${c.name}" at ${r(c.x)},${r(c.y)} ${r(c.w)}×${r(c.h)}; text slots: ${slots.join(", ") || "none"}${images.length ? `; image slots: ${images.join(", ")}` : ""}${scales}${limits}${c.use ? ` — ${c.use}` : ""}`;
  };
  const own = userComponents();
  return [
    `Components. Insert: {"op":"insertComponent","slide":0,"component":"<id>","x":80,"y":200,"w":600,"text":{"<slot>":"…"},"images":{"<image slot>":"/absolute/photo.jpg"}} (x, y default to the listed place; w scales it, keeping the aspect, type included; an image slot left out stays as it is, an empty one a placeholder). Save: {"op":"saveComponent","target":"<group>","name":"…"}.`,
    ...BUILTIN_COMPONENTS.map((c) => row("built-in", c)),
    ...(own.length ? own.map((c) => row("mine", c)) : ["mine: none yet"]),
    ...unreadable.map((u) => `unreadable: ${u.id}.component (${u.error}); left in place`),
  ].join("\n");
}
