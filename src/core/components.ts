// Components: named, reusable groups of elements. Built-ins are data here; the user's library lives in the app data
// folder (src/editor/library.ts) and is registered below once read. Inserted copies are ordinary groups.
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { z } from "zod";
import { cellColours, getAsset, imageExt, type Asset } from "./assets";
import { imageSourceRect } from "./image";
import { contrastRatio } from "../lint/color";
import { CHART_PAD, chartTextW, niceScale } from "./chart";
import { headerUnit } from "./units";
import { shade } from "./tint";
import { MB, readAssets, unzipCapped } from "./file";
import { ElementSchema, HexColor, mapPaint, parsed, resolveColor, slotOf, type Element, type Gradient, type ImageEl, type Paragraph, type Run, type ShapeEl, type TableEl, type TextEl, type Theme } from "./model";
import { CELL_PAD, CELL_RUN_SIZE, LINE_HEIGHT, linePx, listIndent, RUN_SIZE } from "./textLayout";
import { GENERIC_ADVANCES, runAdvances, runType, textAdvance, type Advances } from "../fonts/registry";
import { keepGrid } from "./table";
import { flatLine, paragraphsToText } from "./text";
import { normalize, walk } from "./tree";
import { LADDER, covers, face, koBand, mode as kbMode, num as kbNum, roleLadder, type ScaleId } from "../kb";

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
  variants?: Partial<Record<Exclude<ScaleId, "talk">, Variant>>;
  /** Built-ins, an insert with text (r1): slots it cannot do without (missing, the insert fails); slots drawn from the
   * design rather than the agent's words, kept when not filled (step numbers, the slide number); every other text
   * slot left unfilled is not drawn. */
  required?: string[]; keep?: RegExp;
  /** Built-ins: the content block is centred in the slide's content area (y 64–656) or a body's (under a title, y
   * 176–624), below `heads` (slots that head the page and stay where they are). */
  centre?: "slide" | "body"; heads?: string[];
  /** Built-ins: image slots an insert may add that the design does not draw empty (a photo behind the text). */
  imageSlots?: string[];
  /** Built-ins: a `source` slot that, filled, sets a source line in the foot band (r1 C16: data layouts without one). */
  foot?: boolean;
  /** Slots whose build sets their own (Korean) line height: filled with Hangul they keep it. (A role's Hangul 1.4 read as a
   * Latin one became 1.55: round r7 C13, A24, 137px from line to line at 88px.) */
  leading?: RegExp;
  /** Built-ins: shapes that belong to text slots (a hairline over the meta row): drawn only when one of them is. */
  ties?: Record<string, string[]>;
  /** Built-ins: slots whose first line names the thing (text colour, weight 600) and whose later lines are context (muted). */
  twoTone?: RegExp };
/** `recipe`: the deck's; without one (an old deck) long text may step under the body minimum rather than overflow.
 * `room`: the height an insert gives the block (insertComponent h); builds that lay rows out spread them over it. */
export type Build = (fill: Fill, theme?: Theme, squeeze?: Squeeze, scale?: ScaleId, recipe?: string, room?: number) => Element[];
/** A scale's own design of a component: its elements or a build, with its own fit ladders, roles and extra slots. */
export type Variant = { elements?: Element[]; build?: Build; fit?: Record<string, number[]>; roles?: Record<string, Role>; slots?: string[] };
export type Role = "hero" | "display" | "statement" | "title" | "lead" | "body" | "label" | "caption" | "data";
/** An insert's text by slot (paragraph values as their lines). */
type Fill = Record<string, string>;
/** Steps an insert takes its text down by, per slot family (`family`): each step estimates that family's text 15% wider,
 * so the variant and size chosen are the next denser ones. The app's measuring pass (ai/fit.ts) sets it from real layout. */
export type Squeeze = Record<string, number>;
/** A slot's family: its name with item numbers as "#" ("step-2-body" → "step-#-body"), so a row's items step together. */
export const family = (slot: string) => slot.replace(/\d+/g, "#");
/** Most steps a family takes. */
export const SQUEEZE_MAX = 6;
/** How much wider a family's text is estimated after `steps` steps. */
const widen = (steps = 0) => 1 + 0.15 * steps;
const wideOf = (sq: Squeeze | undefined, ...fams: string[]) => widen(Math.max(...fams.map((f) => sq?.[f] ?? 0)));

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
/** A short qualifier before a figure ("약 6배", "최대 3곳", "up to 40%") or the period a price is for ("월 52,000원"): set
 * small like the unit (r3 C5; W5 review: the period at the price's size took it under the title's). */
export const QUALIFIER_LEAD = /^(약|최대|최소|평균|대략|총|매?[월연년주일]간?|인당|about|approx\.?|around|from|up to|nearly|almost|over|under|at least|at most)\s*/i;
const QUALIFIER = new RegExp(`${QUALIFIER_LEAD.source}(?=[+\\-−$€£¥₩]?\\d)`, "iu");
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
const centres = (t: string) => wordsOf(t) <= kbNum("align.centerMaxWords", HANGUL.test(t) ? "hangul" : "latin");
type Line = { name: string; placeholder: string; role: Role; lines: number; style?: Style; gap?: number; fixed?: boolean; tight?: boolean;
  /** At most the first line's size divided by this (a shown deck's focal ratio, rules.json type.focalRatio.min). */
  under?: number };
/** Lines of text set in their roles, centred as one block on the slide (around y `mid`), each at the largest size of
 * its ladder that keeps it within its lines (a squeezed family steps down further). Empty lines are left out. */
function centredBlock(f: Fill, rows: Line[], scale: ScaleId, theme: Theme | undefined, sq: Squeeze | undefined, opts: { x?: number; w?: number; mid?: number; align?: Paragraph["align"] } = {}): Element[] {
  const x = opts.x ?? 80, w = opts.w ?? 1120, align = opts.align ?? "center";
  // `size` caps the main line (the first in a heading role): one role held at one size across slides (r3 B12).
  const cap0 = capOf(f), main = rows.find((r) => HEADING_ROLES.has(r.role))?.name;
  const plan = (cap: number | undefined, step?: { name: string; size: number }) => {
    let first: number | undefined;
    return rows.filter((r) => !filled(f) || f[r.name]?.trim()).map((r) => {
      const value = f[r.name]?.trim() ? f[r.name] : r.placeholder, hangul = HANGUL.test(value);
      const st = roleStyle(r.role, scale, hangul, r.style);
      const fc = faceOf(theme, st, wideOf(sq, family(r.name)));
      // Under its row's focal ratio a role steps down its ladder; never under the role's smallest (rules.json
      // type.support.min for a supporting line: the reading floor wins over the ratio, as lint weak-hierarchy takes it).
      const under = (s: number) => !r.under || !first || s <= first / r.under;
      const own = roleLadder(r.role, scale, hangul);
      const ladder0 = r.fixed && st.size ? [st.size] : own.some(under) ? own.filter(under) : [own.at(-1)!];
      const at = (l: number[], c: number) => (l.some((z) => z <= c) ? l.filter((z) => z <= c) : [c]);
      const ladder = step?.name === r.name ? at(ladder0, step.size) : r.name === main && cap ? at(ladder0, cap) : ladder0;
      const size = sizeFor([value], ladder, w, r.lines, fc);
      first ??= size;
      // The size keeps the estimate's 6% margin; the box holds the lines the text takes at the box's width (r3 C13: at
      // the margin a one-line title was given a two-line box). Text the renderer wraps wider overflows, and the measuring
      // pass steps it down.
      const n = Math.min(r.lines, Math.max(1, textLines(value, size, w, fc)));
      return { r, value, st: { ...st, size }, h: Math.ceil(n * size * (r.tight ? st.lh ?? 1.2 : koLh([value], st.lh ?? 1.2))) + 4 };
    });
  };
  const height = (set: ReturnType<typeof plan>) => set.reduce((t, s, i) => t + s.h + (i ? s.r.gap ?? 24 : 0), 0);
  // A block taller than the content area (y 32–648) steps its main line down its ladder until it fits (r4: a long
  // section title laid on three lines at the role's top size ran its subtitle off the slide).
  // The row stepped is the tallest in a heading role.
  let set = plan(cap0, undefined);
  const tall = set.filter((s) => HEADING_ROLES.has(s.r.role)).sort((a, b) => b.h - a.h)[0];
  if (tall && height(set) > 616) {
    const hangul = HANGUL.test(tall.value), down = roleLadder(tall.r.role, scale, hangul).filter((z) => z < tall.st.size!);
    for (const z of [...down, ...[0.9, 0.8, 0.7].map((k) => Math.round(tall.st.size! * k))]) { set = plan(cap0, { name: tall.r.name, size: z }); if (height(set) <= 616) break; }
  }
  const total = height(set);
  // Centred on `mid`, but never into the foot band (a source at y 666): a tall block rises to end by y 648.
  let y = Math.max(32, Math.min(snap((opts.mid ?? 352) - total / 2), Math.floor((648 - total) / 8) * 8));
  return set.map((s, i) => {
    if (i) y += s.r.gap ?? 24;
    const el = text(s.r.name, x, y, w, s.h, s.r.placeholder, { ...s.st, align });
    y += s.h;
    return el;
  });
}

type DefOpts = Pick<Component, "aliases" | "kind" | "fit" | "slots" | "roles" | "variants" | "limits" | "required" | "keep" | "centre" | "heads" | "imageSlots" | "twoTone" | "ties" | "foot" | "leading">;
const def = (id: string, name: string, use: string, elements: Element[], opts: DefOpts = {}): Component =>
  ({ id, name, use, ...box(elements), elements, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) });
/** A built-in drawn from what is filled in (see Component.build). */
const adaptive = (id: string, name: string, use: string, build: Build, opts: DefOpts = {}): Component =>
  ({ ...def(id, name, use, build({}), opts), build });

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
const fits = (text: string, size: number, width: number, lines: number, face?: Face) => textLines(text, size, width * 0.94, face) <= lines;
const width = (t: string, size: number, face: Face) => textAdvance(t, face(size)) * size;
/** Width of a number slot's value with its unit and a leading qualifier at half size (figureParts). */
const numberWidth = (t: string, size: number, face: Face = generic) => { const u = figureParts(t); return u ? u.reduce((w, k) => w + width(t.slice(k.from, k.to), k.half ? size / 2 : size, face), 0) : width(t, size, face); };
const filled = (f: Fill) => Object.values(f).some((v) => v.trim() !== "");
/** How many items an insert fills: the highest N among slots matching `re` (N in its first group) that have text,
 * kept within min…max; with no text at all, max (the placeholder preview). */
function count(f: Fill, re: RegExp, min: number, max: number): number {
  if (!filled(f)) return max;
  const n = Math.max(0, ...Object.entries(f).filter(([, v]) => v.trim()).map(([k]) => Number(re.exec(k)?.[1] ?? 0)));
  // Filled, a layout draws the items given, however few (r1: a row padded with sample items left holes when they went).
  return Math.min(max, Math.max(Math.min(min, 1), n));
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** The `size` value slot: the most px a layout's main text (its numbers, its claim) may take, so one role keeps one size
 * across slides when the agent holds it at the tightest slide's (r3 B12); undefined when not a size.
 * Whole px: a cap of 96.5 was drawn at 96.5px and said to be 97 (W5 re-review n3). */
const capOf = (f: Fill) => { const n = Math.floor(Number(f.size?.trim())); return Number.isFinite(n) && n >= 12 ? n : undefined; };
/** Air a row of text may take above and below its lines, as a multiple of the text size: past its own size on each side
 * a ruled row reads as an empty form field, not a row (r2: 1.5 × looked like one in the app's renders of tester B's
 * spec-list and comparison; 1 × still reads as a list). */
const ROW_AIR = 1;
/** The pitch of n rows spread over `room` (insertComponent h, r2): their own pitch `min` at least, at most the text
 * (`textH`, at `size` px) with ROW_AIR of air above and below; without a room, `min`. */
const rowPitch = (n: number, room: number | undefined, min: number, textH: number, size: number) => {
  if (!room) return min;
  const p = Math.max(min, Math.min(Math.floor(room / n), Math.ceil(textH + 2 * ROW_AIR * size)));
  // Rows that stop short of the balance line at that air open a little further toward it (half as much again at most)
  // rather than the block sinking to it under an empty band (r5: a read page's three rows); in a body area, not a whole
  // slide's height.
  return room > ROOM + 16 ? p : Math.max(p, Math.min(Math.floor((ROW_REACH * room) / n), Math.ceil(textH + 3 * ROW_AIR * size)));
};
/** The share of its room a block of rows opens to when its air allows: a read page's balance line (77% of the height) is
 * 0.8 of its body area (y 244–632). */
const ROW_REACH = 0.8;
const snap = (v: number) => Math.round(v / 8) * 8;
/** Top of a block `h` tall centred in the space under a slide title (y 176–624), on the 8px grid; a short block sits a
 * little lower so it still reaches `reach` (70% of the height: lint vertical-balance), as a deliberate, low-centred row. */
const centred = (h: number, min = 176, reach = 504) => Math.max(min, snap(400 - h / 2), Math.ceil((reach - h) / 8) * 8);
/** The room under a slide title (y 176–624) and the share of it a body block's boxes should fill: a short row of
 * numbers, steps or dates whose ink covers less than about half reads as a thin strip with empty bands above and below
 * it (r1b). Boxes run past the ink by the line height (a 128px number's box is 144px, its figures about 92px), so half
 * the room in ink is about 0.6 of it in boxes. */
const ROOM = 448, FILL = 0.6;
/** The share of a box (insertComponent h) a row layout's block fills before the insert says it falls short (FILL). */
export const FILL_SHARE = FILL;
/** Shown and talk decks: of `plans` (the standard sizes first, then each one step larger along the scale), the first
 * whose block `h` fills FILL of the room, else the largest. One step adds well under the 0.4 of the room between FILL
 * and the room's end, so the block never reaches the foot band. */
function grow<T extends { h: number }>(plans: T[], room = ROOM): T {
  return plans.find((q) => q.h >= FILL * room) ?? plans.at(-1)!;
}
/** In a box (a body area under a title, insertComponent h): the largest plan that still fits it, so the block grows
 * into the room it is given rather than stopping at FILL and being centred low (r5 C1, C8, A6: nine titled slides read
 * "title, an empty band, a row low on the slide"); the smallest when none fits. */
function fitPlan<T extends { h: number }>(plans: T[], room: number): T {
  return [...plans].reverse().find((q) => q.h <= room) ?? plans[0];
}
/** The gap from a title's box (its end plus the 32px every layout keeps) to the block under it: one rhythm on every
 * titled slide, the block hung from it. */
const RHYTHM = 24;
/** Where a block under a title starts: a fixed rhythm under the title's box (r5: not centred low in the room). */
export const rhythmTop = (headEnd: number) => Math.ceil((headEnd + RHYTHM) / 8) * 8;

/** The bottom of the body area a titled block fills when it is given no box: the content's end over the foot line
 * (y 632, a report page's body area's end). */
export const BODY_END = 632;
/** Sizes on the fitter's ladder (kb LADDER) above `from`, up to and including `max` (a role's largest), ascending. */
const above = (from: number, max: number, ok: (z: number) => boolean) => [...new Set([...LADDER, max])].filter((z) => z > from && z <= max && ok(z)).sort((a, b) => a - b);
/** The share of its room a row of items side by side fills before it is set down the area instead, and the least room that
 * is done in (a page's share beside its bullets keeps the row). */
const STACK_UNDER = 0.75, STACK_ROOM = 320;
/** A row layout given a room (the body area under its title, or a page's) whose items side by side fill less than
 * STACK_UNDER of it, their type bound by the column's width: the items are set down the area instead (r6 A21–24, C8, C10, C15, C18: a thin
 * band under the title and the bottom of the slide empty, with no words left in the recipe's budget to fill it with).
 * So are items too tall for their room side by side. `variant` chooses: "columns" keeps them side by side, "rows" sets them
 * down. */
const stacks = (f: Fill, room: number | undefined, h: number): boolean => {
  const v = f.variant?.trim().toLowerCase();
  return room !== undefined && filled(f) && v !== "columns" && (v === "rows" || (room >= STACK_ROOM && (h < STACK_UNDER * room || h > room)));
};
/** The values the `variant` option takes, by layout ("none": the layout's own choice). */
export const VARIANTS: Record<string, string[]> = { ...Object.fromEntries(["process", "timeline-years", "metric-grid", "metric-grid-2", "metric-grid-4"].map((id) => [id, id.startsWith("metric") ? ["columns", "rows", "lead"] : ["columns", "rows"]])), "split-image": ["inset", "bleed"] };
/** How a placed row layout's items lie: side by side, or over its area (one a row, two by two, or over and under an axis);
 * undefined with fewer than two. */
export function arrangementOf(g: Element): "columns" | "rows" | undefined {
  const ys = walk([g]).map((n) => n.el).filter((e) => e.type !== "group" && /^(metric|step|year)-\d+$/.test(slotOf(e))).map((e) => e.y);
  return ys.length < 2 ? undefined : Math.max(...ys) - Math.min(...ys) > 8 ? "rows" : "columns";
}
/** How far into its row a row's text boxes start: centred in it, clear of its rule (lint near-align) or on it. */
const rowInset = (P: number, h: number) => { const d = Math.round((P - h) / 2); return d >= 8 ? d : P - h >= 8 ? 8 : 0; };
/** Plans that step two families up alternately (a first, then b), each through its own ascending sizes. */
function steps(a0: number, b0: number, as: number[], bs: number[]): { a: number; b: number }[] {
  const out = [{ a: a0, b: b0 }];
  for (let i = 0, j = 0; i < as.length || j < bs.length;) {
    const last = out.at(-1)!;
    if (i < as.length) out.push({ ...last, a: as[i++] });
    if (j < bs.length) out.push({ ...out.at(-1)!, b: bs[j++] });
  }
  return out;
}
/** A row of steps or dates whose boxes end well short of their text's room reads as a band floating high; short ones
 * sit lower, ending at 78% of the height. */
const LOW_ROW = 560;
/** The single-row layouts that sit low (LOW_ROW) in shown and talk decks. */
const ROW_LOW = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2"]);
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
/** Lines the longest of `texts` takes at the box's width: what a box is laid out to hold (r3 C13: counted inside the
 * estimate's 6% margin, a one-line title near the width got a two-line box). Sizes keep the margin (fits). */
const most = (texts: string[], size: number, width: number, face?: Face) => Math.max(1, ...texts.map((t) => textLines(t, size, width, face)));
const koLh = (texts: string[], latin: number) => (texts.some((t) => HANGUL.test(t)) ? KO_LINE[String(latin)] ?? latin : latin);

// Two, three or four numbers. A row of two or three (four when every label is one short line), the numbers as large as
// the widest one allows, the block centred under the title; four with longer labels as 2 × 2. A label's first line names
// the number (text colour), the lines after it are its context (muted); `focus` lights one number (0: none).
const EXAMPLES = ["38%", "1.2억", "4.6×", "12곳"];
/** The foot line (colabo-design: y 664–692): every foot text (a source, a footnote, a contact, the slide number) in one
 * box at the scale's caption size and one line height, so one line fits its box at every scale (18px × 1.45 = 26.1px
 * in 28px; r3: 24px boxes overflowed with any Hangul source) and every foot line on a slide shares one baseline. */
const FOOT_LINE = { y: 664, h: 28, lh: 1.45 } as const;
const footLine = (name: string, x: number, w: number, placeholder: string, scale: ScaleId, value = "", more: Style = {}) =>
  text(name, x, FOOT_LINE.y, w, FOOT_LINE.h, placeholder, { ...roleStyle("caption", scale, hangulIn(value), { color: "muted" }), lh: FOOT_LINE.lh, ...more });
/** A source line in the foot band, flush left (the slide number keeps the right). */
const footSource = (scale: ScaleId, value = "") => footLine("source", 80, 960, "Source: name, date", scale, value);
/** The live slide number, right on the foot line in the source's size and face (one baseline with it). */
const pageNumber = (scale: ScaleId) => footLine("page-number", 1120, 80, "", scale, "", { align: "right", field: "slideNumber" });
function metricGrid(f: Fill, fixed?: 2 | 4, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", room?: number): Element[] {
  const head = ownTitle(f, scale, theme, sq);
  return [...head, ...metricRow(f, fixed, theme, sq, scale, roomUnder(head, room))];
}
function metricRow(f: Fill, fixed?: 2 | 4, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", room?: number): Element[] {
  // A read deck's numbers stay in its scale (r2 B10: 160px figures on a report page): the hero role's largest at most.
  const heroMax = Math.min(scale === "read" ? face("hero", scale, false).size[1] : Infinity, capOf(f) ?? Infinity), inScale = (zs: number[]) => (zs.some((z) => z <= heroMax) ? zs.filter((z) => z <= heroMax) : [heroMax]);
  const num = faceOf(theme, number(), wideOf(sq, "metric-#"));
  const given = count(f, /^(?:metric|label)-(\d+)/, 2, fixed ?? 3);
  // A fixed count is the most it draws: fewer numbers given take the row of that many.
  const n = fixed && (!filled(f) || given === fixed) ? fixed : given, on = lit(f, "focus", n);
  const metric = (i: number) => f[`metric-${i + 1}`] ?? EXAMPLES[i], label = (i: number) => f[`label-${i + 1}`] ?? "What this number measures";
  const labels = range(n).map(label), metrics = range(n).map(metric), hangul = hangulIn(...labels);
  const body = roleStyle("body", scale, hangul), lead = roleStyle("lead", scale, hangul, { weight: undefined });
  // Measured at the weight of a label's first line, the one that names the number.
  const lab = (size: number) => faceOf(theme, { ...body, size, weight: 600 }, wideOf(sq, "label-#"));
  // The glyphs fill their box (line height 1, a little room for the descender), the label 12px under them.
  const cell = (i: number, x: number, y: number, w: number, size: number, labelSize: number, labelH: number, gap = 16) => {
    const mh = Math.ceil(size * 1.12);
    return [
      line(`rule-${i + 1}`, x, y, w, 0, "text", 2),
      unitText(text(`metric-${i + 1}`, x, y + gap, w, mh, EXAMPLES[i], number(size, i + 1 === on ? { color: "accent1" } : {}))),
      text(`label-${i + 1}`, x, y + gap + mh + 12, w, labelH, "What this number measures", { ...body, size: labelSize, color: "muted" }),
    ];
  };
  const labelBox = (size: number, w: number, max: number) => {
    const lines = Math.min(max, most(labels, size, w, lab(size)));
    return { lines, h: Math.ceil(lines * size * koLh(labels, body.lh ?? 1.4)) + 4 };
  };
  const bodyLadder = roleLadder("body", scale, hangul), leadSize = lead.size!;
  // The numbers down the area, one a row under its hairline: the figure left, what it measures beside it on one axis, as
  // large as the row's share of the room and the widest figure allow.
  const metricDown = (): Element[] | undefined => {
    const P0 = Math.floor(room! / n), heroTop = Math.min(heroMax, face("hero", scale, hangulIn(...metrics)).size[1]);
    const size = range(Math.ceil((heroTop - 56) / 8) + 1).map((k) => heroTop - 8 * k).find((z) => Math.ceil(z * 1.12) + 24 <= P0 && metrics.every((m) => numberWidth(m, z, num) <= 620 * 0.94));
    if (!size) return undefined;
    const numW = Math.ceil(Math.max(...metrics.map((m) => numberWidth(m, size, num))) / 0.94) + 8, x = numW + 48 <= 560 ? 640 : snap(80 + numW + 48), w = 1200 - x;
    const mh = Math.ceil(size * 1.12), read = scale === "read", labs = [...new Set([...(read ? [roleLadder("lead", scale, hangul).at(-1)!] : roleLadder("lead", scale, hangul)), ...bodyLadder])];
    // A label of one short line reads as a name beside its figure: the title role's smallest, at most the figure's size over
    // the recipe's focal ratio.
    const ones = !read && labels.every((t) => !t.includes("\n")) ? roleLadder("title", scale, hangul).slice(-1) : [], under = size / RATIO[scale];
    const ls = ones.find((z) => z <= under && labels.every((t) => fits(t, z, w, 1, lab(z)))) ?? labs.filter((z) => read || z <= under || z === bodyLadder.at(-1)).find((z) => most(labels, z, w, lab(z)) <= 3 && labelBox(z, w, 3).h <= Math.max(mh, P0 - 24)) ?? bodyLadder.at(-1)!, lb = labelBox(ls, w, 3);
    const h = Math.max(mh, lb.h), P = Math.min(P0, Math.ceil(h + 2 * ROW_AIR * size)), top = centred(n * P, 176);
    return [...range(n).flatMap((i) => {
      const y = top + i * P, ty = y + rowInset(P, h);
      return [
        line(`rule-${i + 1}`, 80, y, 1120, 0, i ? "muted" : "text", i ? 1 : 2),
        unitText(text(`metric-${i + 1}`, 80, ty, x - 80 - 24, h, EXAMPLES[i], number(size, i + 1 === on ? { color: "accent1" } : {}), { verticalAlign: "middle" })),
        text(`label-${i + 1}`, x, ty, w, h, "What this number measures", { ...body, size: ls, color: "muted" }, { verticalAlign: "middle" }),
      ];
    }), footSource(scale, f.source)];
  };
  // A short row (r1b): numbers up the hero role and labels up the body then lead role, together, until the row fills
  // half the room under the title or reaches the roles' largest; labels at most three lines. Read decks stay dense.
  // Given a room (insertComponent h), the row grows toward it as a short row does; a read deck's numbers only, up to the
  // hero role (its labels stay at the body size, under the page's head message).
  const growRow = (size: number, ls: number, w: number) => {
    if (scale === "read" && !room) return { a: size, b: ls };
    const hero = Math.min(face("hero", scale, hangulIn(...metrics)).size[1], heroMax), leadMax = scale === "read" ? ls : roleLadder("lead", scale, hangul)[0];
    // Numbers in 16px steps (the fitter's ladder jumps 128 → 160 → 200, too coarse for a width-bound row).
    const nums = range(Math.max(0, Math.floor((hero - size) / 16))).map((k) => size + 16 * (k + 1)).filter((z) => metrics.every((m) => numberWidth(m, z, num) <= w * 0.94));
    const labs = [...new Set([...roleLadder("body", scale, hangul), ...roleLadder("lead", scale, hangul)])].filter((z) => z > ls && z <= leadMax && most(labels, z, w, lab(z)) <= 3).sort((a, b) => a - b);
    const plans = steps(ls, size, labs, nums).map(({ a, b }) => ({ a: b, b: a, h: 16 + Math.ceil(b * 1.12) + 12 + labelBox(a, w, 3).h }));
    return room ? fitPlan(plans, room) : grow(plans);
  };
  // One figure large on the left, the others down the right half on hairlines (round r7 C2: a deck's third page of figures
  // looked like the two before it): the lit one leads, the first with none lit.
  if (filled(f) && n > 1 && f.variant?.trim().toLowerCase() === "lead") {
    const H = Math.max(240, room ?? 448), li = on ? on - 1 : 0, rest = range(n).filter((i) => i !== li), P = Math.floor(H / rest.length), top = centred(H, 176);
    const heroTop = Math.min(heroMax, face("hero", scale, hangulIn(...metrics)).size[1]), big = range(Math.ceil((heroTop - 56) / 8) + 1).map((k) => heroTop - 8 * k).find((z) => numberWidth(metric(li), z, num) <= 512 * 0.94 && 24 + Math.ceil(z * 1.12) + 16 + 2 * leadSize * 1.5 <= H) ?? Math.min(56, heroMax);
    const under = Math.floor(big / RATIO[scale]), names = rest.map(label), ls = sizeFor(names, bodyLadder, 480, 2, lab(bodyLadder[0])), lh0 = Math.ceil(Math.min(2, most(names, ls, 480, lab(ls))) * ls * koLh(labels, body.lh ?? 1.4)) + 4;
    const small = [...roleLadder("display", scale, false), 64, 56, 48, 44, 40, 36, 32].find((z) => z <= Math.min(under, big * 0.75) && rest.every((i) => numberWidth(metric(i), z, num) <= 480 * 0.94) && 16 + Math.ceil(z * 1.12) + 8 + lh0 + 8 <= P) ?? 32;
    const ll = scale === "read" ? ls : roleLadder("lead", scale, hangul).find((z) => most([label(li)], z, 512, lab(z)) <= 3) ?? ls, lh = Math.ceil(Math.min(3, most([label(li)], ll, 512, lab(ll))) * ll * koLh(labels, body.lh ?? 1.4)) + 4, bh = Math.ceil(big * 1.12);
    // The leading label at a height of the right half's or clear of them all (W6 review m7: 5px off one, lint near-align).
    const lines = rest.flatMap((_, k) => [top + k * P, top + k * P + 16, top + k * P + 16 + Math.ceil(small * 1.12) + 8]), near = (y: number) => lines.some((v) => Math.abs(v - y) >= 1 && Math.abs(v - y) <= 6);
    const ly = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, 8, 9, 10, 11, 12].map((d) => top + 24 + bh + 16 + d).find((y) => !near(y)) ?? top + 24 + bh + 16;
    return [
      line(`rule-${li + 1}`, 80, top, 512, 0, "text", 2),
      unitText(text(`metric-${li + 1}`, 80, top + 24, 512, bh, EXAMPLES[li], number(big, li + 1 === on ? { color: "accent1" } : {}))),
      text(`label-${li + 1}`, 80, ly, 512, lh, "What this number measures", { ...body, size: ll, color: "muted" }),
      ...rest.flatMap((i, k) => [
        line(`rule-${i + 1}`, 688, top + k * P, 512, 0, k ? "muted" : "text", k ? 1 : 2),
        unitText(text(`metric-${i + 1}`, 688, top + k * P + 16, 512, Math.ceil(small * 1.12), EXAMPLES[i], number(small))),
        text(`label-${i + 1}`, 688, top + k * P + 16 + Math.ceil(small * 1.12) + 8, 512, lh0, "What this number measures", { ...body, size: ls, color: "muted" }),
      ]),
      footSource(scale, f.source),
    ];
  }
  if (n === 4) {
    const row = columns(4, 32);
    if (filled(f) && labels.every((t) => t.split("\n").length <= 2 && fits(t.split("\n")[0], bodyLadder.at(-1)!, row.w, 1, lab(bodyLadder.at(-1)!)))) {
      const size0 = inScale([112, 96, 88, 80, 72]).find((s) => metrics.every((m) => numberWidth(m, s, num) <= row.w * 0.94)) ?? Math.min(64, heroMax);
      const ls0 = sizeFor(labels, bodyLadder, row.w, 3, lab(bodyLadder[0]));
      const { a: size, b: ls } = growRow(size0, ls0, row.w);
      const lb = labelBox(ls, row.w, 3), rh = 16 + Math.ceil(size * 1.12) + 12 + lb.h, top = centred(rh);
      // One row that fills little of its room goes to the 2 × 2 below.
      if (!stacks(f, room, rh)) return [...row.xs.flatMap((x, i) => cell(i, x, top, row.w, size, ls, lb.h)), footSource(scale, f.source)];
    }
    // 2 × 2: labels up to three lines under the numbers, the two rows centred under the title.
    // Given a room, short labels take the lead role (two lines at most, numbers of 80px or more left their place).
    const leads = room && filled(f) && scale !== "read" ? roleLadder("lead", scale, hangul).find((z) => most(labels, z, 544 * 0.94, lab(z)) <= 2 && 2 * (16 + Math.ceil(80 * 1.12) + 12 + labelBox(z, 544, 2).h) + 40 <= room) : undefined;
    const ls = leads ?? (filled(f) ? sizeFor(labels, bodyLadder, 544, 3, lab(bodyLadder[0])) : bodyLadder[0]), lb = labelBox(ls, 544, 3);
    // As large as the widest number allows and both rows fit above the foot band (y 176–648).
    const cellOf = (sz: number) => 16 + Math.ceil(sz * 1.12) + 12 + lb.h;
    // In a read deck the grid also fits a report page's body area (y 244–656, 412px), where its use puts it.
    const area = room ?? (scale === "read" ? 412 : 472);
    const size = filled(f) ? inScale([112, 96, 88, 80, 72, 64]).find((s) => metrics.every((m) => numberWidth(m, s, num) <= 544 * 0.94) && 2 * cellOf(s) + 40 <= area) ?? Math.min(56, heroMax) : 96;
    // Given a room the two rows move apart to fill it, the gap at most a row's height.
    const cellH = cellOf(size), gapY = room ? Math.max(40, Math.min(cellH, room - 2 * cellH)) : 40, top = Math.min(centred(2 * cellH + gapY), 648 - 2 * cellH - gapY);
    return [...([[80, top], [656, top], [80, top + cellH + gapY], [656, top + cellH + gapY]] as const).flatMap(([x, y], i) => cell(i, x, y, 544, size, ls, lb.h)), footSource(scale, f.source)];
  }
  const { xs, w } = columns(n, 48);
  const ladder = inScale(n === 3 ? [128, 112, 96, 80] : [160, 144, 120, 96]);
  if (!filled(f)) return [...xs.flatMap((x, i) => cell(i, x, n === 2 ? 272 : 288, w, ladder[1] ?? ladder[0], 24, 120)), footSource(scale)]; // the placeholder preview
  const size0 = ladder.find((s) => metrics.every((m) => numberWidth(m, s, num) <= w * 0.94)) ?? ladder.at(-1)!;
  // One short line each: the lead size; else body sizes, up to three lines.
  const short = labels.every((t) => !t.includes("\n") && fits(t, leadSize, w, 1, lab(leadSize)));
  const { a: size, b: labelSize } = growRow(size0, short ? leadSize : sizeFor(labels, bodyLadder, w, 3, lab(bodyLadder[0])), w), lb = labelBox(labelSize, w, 3);
  const rh = 16 + Math.ceil(size * 1.12) + 12 + lb.h, top = centred(rh, 208);
  if (n > 1 && stacks(f, room, rh)) {
    const down = metricDown();
    if (down) return down;
  }
  return [...xs.flatMap((x, i) => cell(i, x, top, w, size, labelSize, lb.h)), footSource(scale, f.source)];
}

// Steps in order, two to four. Filled, the type follows the text and the deck's scale (names in the title role when every
// one fits a line, else the lead role over two; descriptions in the body role) and the block is centred under the title;
// descriptions left out leave no room. `focus` lights one step (number and track in the accent; 0: none).
const NUM_OVER = 1.6;
const STEPS = ["Define the problem", "Try two fixes", "Measure both", "Roll out the winner"];
function processLayout(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", _recipe?: string, box?: number): Element[] {
  const head = ownTitle(f, scale, theme, sq), room = roomUnder(head, box);
  const n = count(f, /^(?:num|step)-(\d+)/, 2, 4), { xs, w } = columns(n, 32), on = lit(f, "focus", n);
  const names = range(n).map((i) => f[`step-${i + 1}`] ?? STEPS[i]), descs = range(n).map((i) => f[`step-${i + 1}-body`] ?? "What this step involves");
  const bodies = !filled(f) || descs.some((_, i) => f[`step-${i + 1}-body`]?.trim());
  let L = { num: 56, numY: 264, numH: 72, track: 352, title: 32, titleY: 368, titleH: 96, body: 22, bodyY: 476, bodyH: 144, bottom: true, st: title(32, { lh: 1.2 }), bs: body(22, { color: "muted" }) };
  if (filled(f)) {
    const hg = hangulIn(...names), tl = roleStyle("title", scale, hg), ld = roleStyle("lead", scale, hg);
    const nameFaceOf = (st: Style) => faceOf(theme, st, wideOf(sq, "step-#"));
    // The steps down the area, one a row under its track: the numeral, the name beside it and what the step involves on the
    // same axis, as large as a row's share of the room allows (r6: in columns the column's width bound the names at 44px and
    // left a word of a description alone on its line).
    const processDown = (columnsH: number): Element[] | undefined => {
      const P0 = Math.floor(room! / n), read = scale === "read", hb = hangulIn(...descs), bs = roleStyle("body", scale, hb, { color: "muted" });
      const ld0 = roleLadder("lead", scale, hg), names0 = read ? [{ st: { ...ld, weight: 600 }, z: ld0.at(-1)! }]
        : [...roleLadder("statement", scale, hg).map((z) => ({ st: roleStyle("statement", scale, hg), z })), ...roleLadder("title", scale, hg).map((z) => ({ st: tl, z }))];
      const bodyLadder = read ? roleLadder("body", scale, hb) : [...new Set([...roleLadder("lead", scale, hb), ...roleLadder("body", scale, hb)])];
      for (const { st, z } of names0) {
        // The numeral beside a name is set at its size; on a read page's small names larger, the row's visual.
        const num = read ? Math.round((z * 1.5) / 8) * 8 : z, nf = faceOf(theme, number()), numW = Math.ceil(Math.max(...range(n).map((i) => numberWidth(`0${i + 1}`, num, nf))) / 0.94) + 4;
        const x = snap(80 + numW + Math.max(28, 0.5 * num)), nameFace = nameFaceOf(st), nameNeed = Math.ceil(Math.max(...names.map((t) => numberWidth(t, z, nameFace))) / 0.94) + 8;
        // Descriptions in a column of their own, from the slide's middle or past the longest name.
        const bx = bodies ? Math.max(read ? 480 : 640, snap(x + nameNeed + 40)) : 1200, nameW = (bodies ? bx - 40 : 1200) - x, bw = 1200 - bx;
        if (nameNeed > nameW || (bodies && bw < 300)) continue;
        const cap = read ? Infinity : z / RATIO[scale], copy = faceOf(theme, bs, wideOf(sq, "step-#-body"));
        const fitsIn = (b: number) => most(descs, b, bw, copy) <= 2, b = bodies ? bodyLadder.find((v) => v <= cap && fitsIn(v)) ?? bodyLadder.filter(fitsIn).at(-1) : 0;
        if (b === undefined) continue;
        const bh = bodies ? Math.ceil(most(descs, b, bw, copy) * b * koLh(descs, bs.lh ?? 1.4)) + 4 : 0, nlh = hg ? (z < 32 ? 1.45 : 1.3) : st.lh ?? 1.2, nh = Math.ceil(z * nlh) + 4, h = Math.max(nh, Math.ceil(num * 1.2), bh);
        if (h + 0.15 * z > P0) continue;
        const P = Math.min(P0, Math.ceil(h + 2 * ROW_AIR * num)), top = centred(n * P, 176);
        if (n * P <= columnsH && columnsH <= room! && f.variant?.trim().toLowerCase() !== "rows") return undefined;
        return range(n).flatMap((i) => {
          const y = top + i * P, ty = y + rowInset(P, h), mid = { verticalAlign: "middle" as const };
          return [
            // The lit step by its numeral (round r7 C16: a coloured rule over its row read as the end of the one before).
            line(`track-${i + 1}`, 80, y, 1120, 0, i ? "muted" : "text", i ? 1 : 2),
            text(`num-${i + 1}`, 80, ty, x - 80 - 8, h, `0${i + 1}`, number(num, { tracking: -10, lh: 1.2, color: i + 1 === on ? "accent1" : "muted" }), mid),
            text(`step-${i + 1}`, x, ty, nameW, h, STEPS[i], { ...st, size: z, lh: nlh }, mid),
            ...(bodies && descs[i]?.trim() ? [text(`step-${i + 1}-body`, bx, ty, bw, h, "What this step involves", { ...bs, size: b }, mid)] : []),
          ];
        });
      }
      return undefined;
    };
    // One line in the title role, else up to two in the lead role, else three at its smallest. A read page's steps sit
    // under its head message (r2 B17): the lead role's smallest at weight 600.
    const read = scale === "read", one = read ? undefined : roleLadder("title", scale, hg).find((s) => names.every((t) => fits(t, s, w, 1, nameFaceOf(tl))));
    const st = one ? { ...tl, size: one } : { ...ld, ...(read && { weight: 600 }), size: read ? roleLadder("lead", scale, hg).at(-1)! : sizeFor(names, roleLadder("lead", scale, hg), w, 2, nameFaceOf(ld)) };
    // Descriptions read from across a room on a stage or a TV (r3 C9: 24px lines under 64px names on a meeting-room TV):
    // in shown and talk decks at the supporting line's floor (rules.json type.support.min: the lead role's sizes) when
    // they fit three lines there, else down the body role; in the body face. A read deck keeps the body role.
    const hb = hangulIn(...descs), bs = roleStyle("body", scale, hb, { color: "muted" }), copy = faceOf(theme, bs, wideOf(sq, "step-#-body"));
    const bodyLadder = scale === "read" ? roleLadder("body", scale, hb) : [...new Set([...roleLadder("lead", scale, hb), ...roleLadder("body", scale, hb)])];
    const body0 = evenSize(descs, bodyLadder, w, 3, copy) ?? bodyLadder.at(-1)!;
    const plan = ({ a: nz, b: z }: { a: number; b: number }) => {
      const ns = { ...st, size: nz }, tlines = Math.min(3, most(names, nz, w, nameFaceOf(ns)));
      const num = Math.round(nz * 1.5 / 8) * 8, numH = Math.round(num * 1.2), titleH = Math.ceil(tlines * nz * koLh(names, st.lh ?? 1.2)) + 4;
      const blines = bodies ? Math.min(4, most(descs, z, w, copy)) : 0, bodyH = blines ? Math.ceil(blines * z * koLh(descs, bs.lh ?? 1.4)) + 4 : 0;
      return { nz, z, num, numH, titleH, bodyH, h: numH + 16 + 24 + titleH + (bodyH ? 12 + bodyH : 0) };
    };
    // A short row (r1b): the names step up into the statement role while each keeps to one line, and the descriptions up
    // the body then lead role (three lines at most), together, until the row fills half the room under the title.
    const nameUps = scale === "read" || !one ? [] : roleLadder("statement", scale, hg).filter((z) => z > one && names.every((t) => fits(t, z, w, 1, nameFaceOf(tl)))).sort((a, b) => a - b);
    const ups = scale === "read" || !bodies ? [] : [...new Set([...roleLadder("body", scale, hb), ...roleLadder("lead", scale, hb)])].filter((z) => z > body0 && most(descs, z, w, copy) <= 3).sort((a, b) => a - b);
    const plans = steps(st.size!, body0, nameUps, ups).map(plan);
    let P = room ? fitPlan(plans, room) : grow(plans);
    // Still short of the room (names held to a line by the column's width): the numerals grow on their own, in 8px
    // steps up to the display role's largest (r3 B11: three steps floated as a thin band on a stage slide).
    if (scale !== "read") for (let z = P.num + 8, max = face("display", scale, false).size[1]; z <= max && P.h < (room ? room : FILL * ROOM); z += 8) {
      const numH = Math.round(z * 1.2);
      // Under a title the numerals stay counters beside the step names (r5 A26: grey numerals as large as the room let them
      // outweighed the three actions): at most NUM_OVER the names' size.
      if (room && (numH + 16 + 24 + P.titleH + (P.bodyH ? 12 + P.bodyH : 0) > room || z > NUM_OVER * P.nz)) break;
      P = { ...P, num: z, numH, h: numH + 16 + 24 + P.titleH + (P.bodyH ? 12 + P.bodyH : 0) };
    }
    if (n > 1 && stacks(f, room, P.h)) {
      const down = processDown(P.h);
      if (down) return [...head, ...down];
    }
    const { nz, z: bodySize, num, numH, titleH, bodyH, h: block } = P, top = centred(block, 192);
    L = { num, numY: top, numH, track: top + numH + 16, title: nz, titleY: top + numH + 40, titleH, body: bodySize, bodyY: top + numH + 52 + titleH, bodyH, bottom: false, st, bs: { ...bs, size: bodySize } };
  }
  return [...head, ...xs.flatMap((x, i) => [
    text(`num-${i + 1}`, x, L.numY, w, L.numH, `0${i + 1}`, number(L.num, { tracking: -10, color: i + 1 === on ? "accent1" : "muted" })),
    line(`track-${i + 1}`, x, L.track, w, 0, i + 1 === on ? "accent1" : "text", i + 1 === on ? 4 : 2),
    text(`step-${i + 1}`, x, L.titleY, w, L.titleH, STEPS[i], { ...L.st, size: L.title }, L.bottom ? { verticalAlign: "bottom" } : {}),
    ...(bodies ? [text(`step-${i + 1}-body`, x, L.bodyY, w, L.bodyH, "What this step involves", { ...L.bs, size: L.body })] : []),
  ])];
}

// Years or dates on an axis, two to five; the current span marked (`current`: its item, 1 = first; 0: none), or a now
// marker between two items. Filled, events take the body role up to two lines (more when long), dates as large as the
// widest allows on one line (keeping a gap's width clear of the next), and the block is centred under the title.
function timelineLayout(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", _recipe?: string, box?: number): Element[] {
  const head = ownTitle(f, scale, theme, sq), room = roomUnder(head, box);
  const num = faceOf(theme, number(), wideOf(sq, "year-#"));
  const n = count(f, /^(?:year|event)-(\d+)/, 2, 5), gap = 20, w = (1120 - gap * (n - 1)) / n, xs = range(n).map((i) => 80 + i * (w + gap));
  const years = range(n).map((i) => f[`year-${i + 1}`] ?? String(2025 + i)), events = range(n).map((i) => f[`event-${i + 1}`] ?? "What happens that year");
  // A now marker sits between two items: with one item there is no between.
  const now = !!f.now?.trim() && n > 1, cur = now ? 0 : lit(f, "current", n);
  // The now marker's label sits over the dates: read text in shown and talk decks (the reading floor), small in read ones.
  const ns: Style = scale === "read" ? label(18, { color: "accent1", weight: 700, align: "center" }) : { ...smallRead(scale, hangulIn(f.now)), color: "accent1", weight: 700, align: "center" }, nh = Math.ceil(ns.size! * 1.4) + 4;
  let L = { year: 60, yearY: 332, yearH: 80, axis: 428, ev: 22, evY: 460, evH: 160 };
  const hb = hangulIn(...events), es = roleStyle("body", scale, hb);
  if (filled(f)) {
    const copy = faceOf(theme, es, wideOf(sq, "event-#")), ladder = roleLadder("body", scale, hb);
    const year0 = sizeFor(years, [80, 72, 64, 56, 48, 40, 32], w - gap, 1, num), ev0 = evenSize(events, ladder, w, 3, copy) ?? ladder.at(-1)!;
    const plan = ({ a: year, b: ev }: { a: number; b: number }) => {
      const el = Math.min(5, most(events, ev, w, copy)), yearH = Math.round(year * 1.25), evH = Math.ceil(el * ev * koLh(events, es.lh ?? 1.4)) + 4;
      return { year, ev, yearH, evH, h: yearH + 20 + 32 + evH };
    };
    // A short row (r1b): dates up the display role (one line, a gap's width clear) and events up the body then lead role
    // (three lines at most), together, until the row fills half the room under the title.
    const years_ = scale === "read" ? [] : above(year0, face("display", scale, hangulIn(...years)).size[1], (z) => years.every((t) => fits(t, z, w - gap, 1, num)));
    const evs = scale === "read" ? [] : [...new Set([...ladder, ...roleLadder("lead", scale, hb)])].filter((z) => z > ev0 && most(events, z, w, copy) <= 3).sort((a, b) => a - b);
    const plans = steps(year0, ev0, years_, evs).map(plan);
    const flat = room ? fitPlan(plans, room) : grow(plans);
    // Items too small for their room in one row of columns go alternately over and under the axis, each as wide as two of
    // them (r6 C15: dates held to a column's width, the bottom of the slide empty).
    const across = !now && n > 1 && stacks(f, room, flat.h) ? (() => {
      const u = 1120 / (n + 1), iw = 2 * u - gap, half = Math.floor(room! / 2), xs2 = range(n).map((i) => Math.round(80 + i * u));
      const dates = scale === "read" ? roleLadder("title", scale, hangulIn(...years)) : [...new Set([...roleLadder("display", scale, hangulIn(...years)), 80, 72, 64, 56, 48])].sort((a, b) => b - a);
      const texts = scale === "read" ? [roleLadder("lead", scale, hb).at(-1)!, ...ladder] : [...new Set([...roleLadder("lead", scale, hb), ...ladder])];
      // The dates and the events as large together as the half on their side of the axis holds.
      const pairs = dates.flatMap((year) => texts.map((ev) => ({ year, ev }))).sort((a, b) => b.year / dates[0] + b.ev / texts[0] - (a.year / dates[0] + a.ev / texts[0]));
      for (const { year, ev } of pairs) {
        const lines = most(events, ev, iw, copy), yh = Math.round(year * 1.25), eh = Math.ceil(lines * ev * koLh(events, es.lh ?? 1.4)) + 4, bh = yh + 4 + eh;
        if (lines > 3 || (scale !== "read" && ev > year / RATIO[scale]) || !years.every((t) => fits(t, year, iw, 1, num)) || bh + 32 > half) continue;
        const tick = Math.min(half - bh - 8, Math.round(0.18 * room!)), axis = 400;
        return xs2.flatMap((x, i) => {
          const over = i % 2 === 0, y0 = over ? axis - tick - 8 - bh : axis + tick + 8, at = i + 1 === cur;
          return [
            line(`tick-${i + 1}`, x, over ? axis - tick : axis, 0, tick, "text", 1),
            text(`year-${i + 1}`, x, y0, Math.round(iw), yh, String(2025 + i), number(year, { tracking: -10, ...(at || !cur ? {} : { color: "muted" }) })),
            text(`event-${i + 1}`, x, y0 + yh + 4, Math.round(iw), eh, "What happens that year", { ...es, size: ev, ...(at || !cur ? {} : { color: "muted" }) }),
          ];
        }).concat([line("axis", 80, axis, 1120, 0, "text", 1), ...(cur ? [rect("current-span", xs2[cur - 1], axis - 8, Math.round(u), 8, "accent1")] : [])]);
      }
      return undefined;
    })() : undefined;
    if (across) return [...head, ...across];
    const { year, ev, yearH, evH, h } = flat, top = centred(h, 192 + (now ? Math.max(0, nh - 28) : 0));
    L = { year, yearY: top, yearH, axis: top + yearH + 20, ev, evY: top + yearH + 52, evH };
  }
  return [
    ...head,
    line("axis", 80, L.axis, 1120, 0, "text", 1),
    // Now: a marker between two items ("now-at": after which item) with its label; else the current span in the accent.
    ...(now ? (() => {
      const after = indexOf(f, "now-at", n - 1), x = xs[after] - gap / 2;
      return [line("now-line", x, L.yearY - 8, 0, L.axis - L.yearY + 24, "accent1", 2), text("now", x - 80, L.yearY - 16 - nh, 160, nh, "Now", ns)];
    })() : cur ? [rect("current-span", xs[cur - 1], L.axis - 8, w, 8, "accent1")] : []),
    ...xs.flatMap((x, i) => [
      text(`year-${i + 1}`, x, L.yearY, w, L.yearH, String(2025 + i), number(L.year, { tracking: -10, ...(i + 1 === cur || (!cur && !filled(f) && i === 0) ? {} : { color: "muted" }) })),
      text(`event-${i + 1}`, x, L.evY, w, L.evH, "What happens that year", { ...es, size: L.ev, ...(i + 1 === cur || !cur ? {} : { color: "muted" }) }),
    ]),
  ];
}

// A heading left and two to four points right, the list centred under the title; long descriptions open the rows up
// and, when four would not fit, take smaller type.
function labelList(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk"): Element[] {
  const head = faceOf(theme, lead(), wideOf(sq, "item-#")), copy = faceOf(theme, body(), wideOf(sq, "item-#-body"));
  const ld = roleLadder("lead", scale, true), bd = roleLadder("body", scale, true), hd = roleLadder("title", scale, true);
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
    const tl = Math.min(2, most(titles, t, 560, head)), bl = Math.min(4, most(descs, b, 560, copy));
    const th = Math.ceil(tl * t * koLh(titles, 1.2)) + 2, bh = Math.ceil(bl * b * koLh(descs, 1.4)) + 2;
    return { t, b, th, bh, h: 14 + th + 6 + bh + 20 };
  };
  // The titles in the lead role and the descriptions in the body role, each at the largest size every item fits in 448px.
  // A read deck's list also fits a report page's body area (y 244–656).
  const room = scale === "read" ? 404 : 448;
  let L = item(ld[0], bd[0]);
  for (const t of ld) for (const b of bd) if (n * L.h - 20 > room) L = item(t, b);
  if (n * L.h - 20 > room) { const h = (room + 20) / n; L = { ...L, h, bh: Math.max(20, h - 40 - L.th) }; }
  const step = Math.max(L.h, Math.min(150, room / n)), total = step * (n - 1) + L.h - 20, blockH = Math.max(total, 248), top = centred(blockH);
  const listTop = blockH - total < 16 ? top : top + snap((blockH - total) / 2);
  return [
    text("heading", 80, top, 480, blockH, "What the points have in common", title(hd[0], { lh: 1.2 }), { verticalAlign: "middle" }),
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
], "show", theme, sq).concat(f.label?.trim() || !filled(f) ? [((st: Style) => text("label", 80, 64, 1120, Math.ceil(st.size! * (st.lh ?? 1.2)) + 4, "Event or series name", st))(roleStyle("label", "show", HANGUL.test(f.label ?? ""), { color: "muted", align: "center", ...(HANGUL.test(f.label ?? "") && { lh: 1.4 }) }))] : []);
const showStatement: Build = (f, theme, sq, scale = "show") => {
  // A short claim centred on the slide, a longer one on the left-aligned page, in every recipe (r3 B14: left-aligned, a
  // short claim ends a third of the way across); in the deck's scale.
  const long = filled(f) && !centres(f.claim ?? "");
  return centredBlock(f, [
    { name: "label", placeholder: "Context", role: "label", lines: 1, style: { color: "muted" }, gap: 32 },
    { name: "claim", placeholder: "One claim the room should remember", role: "statement", lines: long ? 3 : 2 },
    { name: "support", placeholder: "One line of what follows from it", role: scale === "read" ? "body" : "lead", lines: 2, style: { color: "muted" }, gap: 40, under: RATIO[scale] },
  ], scale, theme, sq, long ? { x: 80, w: 1080, align: "left", mid: 360 } : { x: 120, w: 1040, mid: 360 });
};
const statementBuild: Build = (f, theme, sq, scale = "talk") => (filled(f) ? showStatement(f, theme, sq, scale) : structuredClone(statementTalk));
const showSection: Build = (f, theme, sq) => centredBlock(f, [
  { name: "number", placeholder: "01", role: "lead", lines: 1, style: { color: "muted" }, gap: 24 },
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
  // On the foot line, flush left as every other source in the deck (r3: a centred one jumped between slides).
  ...(f[foot]?.trim() || !filled(f) ? [footLine(foot, 80, 960, "Source: name, date", scale, f[foot])] : []),
];

/** A chart with no value axis and few bars ends its scale at its longest bar: an axis's round end over it is only headroom
 * (round r7 C10: two bars stood under an empty third of the chart). */
const FEW_BARS = 5;
export function barsEnd(d: { categories: string[]; series: { values: number[] }[] }, recipe?: string): number | undefined {
  const vs = d.series.flatMap((s) => s.values), hi = Math.max(...vs);
  return recipe && d.categories.length <= FEW_BARS && Math.min(...vs) >= 0 && hi > 0 && chartLook({ categories: d.categories, series: d.series, kind: "bar" }, recipe).axis === "none" ? hi : undefined;
}
const tightScale = <T extends { categories: string[]; series: { values: number[] }[] }>(d: T, f: Fill, recipe?: string): T & { max?: number } => {
  const max = f.chart?.trim() ? barsEnd(d, recipe) : undefined;
  return max === undefined ? d : { ...d, max };
};
/** A shown deck's chart: the takeaway as the title, the chart full width with no axis and its value on the highlight. */
const chartFocusShow: Build = (f, theme, sq, _scale, recipe) => {
  const t = roleSize("title", "show", [valueOf(f, "takeaway", "What the chart shows")], 1120, 2, theme, wideOf(sq, "takeaway"));
  const th = Math.ceil(Math.min(2, most([valueOf(f, "takeaway", "What the chart shows")], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.1)) + 4;
  const top = 64 + th + 32;
  return [
    text("takeaway", 80, 64, 1120, th, "What the chart shows", { ...t.st, size: t.size }),
    ...(f.unit?.trim() ? [text("unit", 80, top, 1120, 28, "Unit", roleStyle("caption", "show", hangulIn(f.unit), { color: "muted" }))] : []),
    { ...at("chart", 80, top + (f.unit?.trim() ? 36 : 0), 1120, BODY_END - top - (f.unit?.trim() ? 36 : 0)), type: "chart", kind: "bar", labels: "focus", axis: "none", ...tightScale(chartData(f, { categories: ["A", "B", "C", "D"], series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }], highlight: ["D"] }), f, recipe) } as Element,
    ...(f.source?.trim() || !filled(f) ? [footSource("show", f.source)] : []),
  ];
};
// ---- spec v3 layouts: one build each, set in the deck's type scale (show, talk or read) ----
/** The focal ratio a scale's recipes keep (rules.json type.focalRatio.min): show 2.5, talk 2, read 1.3. */
const RATIO: Record<ScaleId, number> = { show: kbNum("type.focalRatio.min", "keynote"), talk: kbNum("type.focalRatio.min", "pitch"), read: kbNum("type.focalRatio.min", "report") };
const DIM = kbNum("emphasis.dimOpacity", "default");
const hangulIn = (...t: (string | undefined)[]) => t.some((x) => !!x && HANGUL.test(x));
/** A small line the audience still reads (a sub-name under a bar, an example's line, a marker's label): in shown and talk
 * decks the body role at its smallest (rules.json type.kicker.min, the reading floor), muted; in read decks a caption. */
const smallRead = (scale: ScaleId, hangul: boolean): Style => scale === "read" ? roleStyle("caption", scale, hangul, { color: "muted" })
  : roleStyle("body", scale, hangul, { color: "muted", size: roleLadder("body", scale, hangul).at(-1) });
/** Text in a role at the largest size of its ladder at which every one of `texts` keeps to `lines` lines in `w`. */
const roleSize = (role: Role, scale: ScaleId, texts: string[], w: number, lines: number, theme?: Theme, k = 1, cap = Infinity) => {
  const hangul = hangulIn(...texts), st = roleStyle(role, scale, hangul), fc = faceOf(theme, st, k);
  const ladder = roleLadder(role, scale, hangul).filter((x, _, all) => x <= cap || x === all.at(-1));
  return { size: sizeFor(texts, ladder, w, lines, fc), st, fc };
};
const valueOf = (f: Fill, slot: string, placeholder: string) => (f[slot]?.trim() ? f[slot] : placeholder);
/** A row layout's own content title (r3 B11: a title over a row of steps, dates or numbers is the slide's structure,
 * not a competitor): drawn when `title` is filled, at y 64 in the title role, up to two lines; the layout lays its row
 * out in the room under it (heads: title). */
export function ownTitle(f: Fill, scale: ScaleId, theme?: Theme, sq?: Squeeze): TextEl[] {
  if (!f.title?.trim()) return [];
  const t = roleSize("title", scale, [f.title], 1120, 2, theme, wideOf(sq, "title"));
  const th = Math.ceil(Math.min(2, most([f.title], t.size, 1120, t.fc)) * t.size * koLh([f.title], t.st.lh ?? 1.3)) + 4;
  // A read deck's content title sits where its report page's topic does (pageHead, y 60): one place in the deck.
  return [text("title", 80, scale === "read" ? 60 : 64, 1120, th, "Title of the slide", { ...t.st, size: t.size })];
}
/** Body layouts whose own design draws no `title`: an insert's `title` adds the recipe's content title over them
 * (ownTitle), as every titled slide of the recipe has it (r3 C3: before-after and table-clean took a hand-built title). */
export const takesTitle = (c: Component, scale?: ScaleId) => !c.kind && !isUserComponentId(c.id) && !TITLED.has(c.id) && !walk(designOf(c, scale).elements).some(({ el }) => el.name === "title") && !(c.id === "chart-focus" && scale === "show");
/** Where the room under an own title starts (its end and a 32px gap), else under a slide title (y 176). */
const underTitle = (head: TextEl[]) => (head.length ? head[0].y + head[0].h - 4 + 32 : 176);
/** The room a row has under its own title (from the rhythm under it to the body area's end), when it has one and no
 * box was given (the insert gives one: the same). */
const roomUnder = (head: TextEl[], room?: number) => room ?? (head.length ? BODY_END - rhythmTop(underTitle(head)) : undefined);
/** The display slots of the row layouts that take an own title. */
export const TITLED = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2", "metric-grid-4", "focus-list", "matrix-2x2", "chart-pair"]);
/** The 1-based item an index slot ("focus", "current") names, within 1…n (default `d`). */
const indexOf = (f: Fill, slot: string, n: number, d = 1) => Math.min(n, Math.max(1, Math.round(Number(f[slot]) || d)));
/** The item an author lights (an index slot, 1-based); "0" or "none" lights none (0); default `d`. */
const lit = (f: Fill, slot: string, n: number, d = 1) => (/^(0|none)$/i.test(f[slot]?.trim() ?? "") ? 0 : indexOf(f, slot, n, d));

/** A short claim centred on the slide; two paragraphs read as a lead-in (text) and its payoff (accent1). */
const statementCenter: Build = (f, theme, sq, scale = "talk") => payoff(centredBlock(f, [
  { name: "claim", placeholder: "One claim the room\nshould remember", role: "statement", lines: 2 },
  { name: "support", placeholder: "One line of what follows from it", role: "lead", lines: 2, style: { color: "muted" }, gap: 40, under: RATIO[scale] },
], scale, theme, sq, { x: 120, w: 1040 }), "claim");
/** `name`'s second paragraph in the accent: a filled second line (its payoff) takes it (withText). */
const payoff = (els: Element[], name: string) => els.map((e) => (e.name === name && e.type === "text" && e.paragraphs.length > 1
  ? { ...e, paragraphs: e.paragraphs.map((p, i) => (i ? { ...p, runs: p.runs.map((r) => ({ ...r, color: "accent1" })) } : p)) } : e));
/** `accent` on a statement (r3 B14): which line of the claim is the payoff in the accent ("1", "2"), or "0" / "none" for
 * none (a set-up line, a lead-in); left out, a two-line claim's second line. The other lines take the text colour. */
function accentLine(els: Element[], given: Fill, name = "claim"): Element[] {
  const v = given.accent?.trim();
  if (v === undefined || v === "") return els;
  const k = /^(0|none)$/i.test(v) ? 0 : Math.round(Number(v));
  if (!Number.isFinite(k)) return els;
  return els.map((e) => (e.name === name && e.type === "text" ? { ...e, paragraphs: e.paragraphs.map((p, i) => ({ ...p, runs: p.runs.map((r) => ({ ...r, color: i + 1 === k ? "accent1" : r.color === "accent1" ? "text" : r.color })) })) } : e));
}

/** A section or feature named alone: a small kicker over the name at display size, centred; `gradient` (a theme
 * gradient's name, e.g. hero) paints the name with it. */
const featureName: Build = (f, theme, sq, scale = "talk") => {
  const g = f.gradient?.trim(), paint = g && theme?.gradients?.[g] ? `gradient.${g}` : undefined;
  // The kicker reads from the back of the room and on a TV: the lead role, muted (r1: at 30px under 104 it was lost),
  // at most the name's size over the recipe's focal ratio.
  const nm = roleSize("display", scale, [valueOf(f, "name", "Feature name")], 1120, 2, theme, wideOf(sq, "name"));
  const cap = Math.floor(nm.size / RATIO[scale]), kl = roleLadder("lead", scale, hangulIn(f.kicker)).filter((z) => z <= cap);
  const bl = roleLadder("body", scale, hangulIn(f.kicker)), ks = kl[0] ?? bl.find((z) => z <= cap) ?? bl.at(-1)!;
  return centredBlock(f, [
    { name: "kicker", placeholder: "SECTION", role: kl.length ? "lead" : "body", lines: 1, style: { color: "muted", size: ks }, gap: 20, fixed: true },
    { name: "name", placeholder: "Feature name", role: "display", lines: 2, ...(paint && { style: { color: paint } }) },
  ], scale, theme, sq);
};

/** A list with one item in focus and the rest dimmed, as a block centred on the slide; an optional large figure left. */
const FOCUS_ITEMS = ["Faster loading", "Smarter search", "Shared folders", "Offline edits", "Cleaner exports"];
const focusList: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 2, 11), at = lit(f, "focus", n);
  const figure = !!f.figure?.trim();
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, FOCUS_ITEMS[i % 5]));
  const gap = n > 7 ? 8 : scale === "show" ? 16 : 12, room = figure ? 760 : 1120, hg = hangulIn(...items);
  // The items are the slide's focal text: the statement role while every one keeps to a line and the list to the
  // content area (y 72–648), else the title role, else the lead role.
  const options = (["statement", "title", "lead"] as Role[]).flatMap((role) => { const st = roleStyle(role, scale, hg); return roleLadder(role, scale, hg).map((size) => ({ st, size })); })
    .concat([28, 24, 20].map((size) => ({ st: roleStyle("lead", scale, hg), size })));
  const rowOf = (o: { st: Style; size: number }) => Math.ceil(o.size * koLh(items, o.st.lh ?? 1.2)) + 4;
  const tall = f.title?.trim() ? 648 - underTitle(ownTitle(f, scale, theme, sq)) : 592;
  const pick = options.find((o) => items.every((t) => fits(t, o.size, room, 1, faceOf(theme, o.st, wideOf(sq, "item-#")))) && n * (rowOf(o) + gap) - gap <= tall) ?? options.at(-1)!;
  // With a figure the figure is the focal text: the items at most its size over the recipe's focal ratio.
  const hs0 = roleStyle("hero", scale, hangulIn(f.figure)), fs0 = [160, 128, 112, 96, 88, 80, 72, 64, 56, 48].find((z) => numberWidth(f.figure ?? "70%", z, faceOf(theme, hs0)) <= 280 * 0.94) ?? 48;
  const minBody = roleLadder("body", scale, hg).at(-1)!;
  const capped = figure ? options.find((o) => o.size <= fs0 / RATIO[scale] && o.size >= minBody && items.every((t) => fits(t, o.size, room, 1, faceOf(theme, o.st)))) ?? pick : pick;
  // With its own title the list takes the room under it (y title end + 32 to 648), centred there.
  const head = ownTitle(f, scale, theme, sq), a0 = head.length ? underTitle(head) : 64, a1 = head.length ? 648 : 656;
  const { st, size } = capped, rowH = rowOf(capped), figSize = fs0 >= size * RATIO[scale] ? fs0 : Math.min(fs0, Math.max(minBody, Math.floor(size / RATIO[scale]))), pitch = rowH + gap, block = n * pitch - gap, top = Math.max(a0, Math.min(a1 - block, snap((head.length ? (a0 + a1) / 2 : 360) - block / 2)));
  // Without a figure the list starts at the deck's margin (x 80) as every other slide's text does (r3 A11: optically
  // centred at x 216 it left the deck's left edge) when from there it reaches across the slide (rules.json
  // layout.reach.min); a narrower list sits optically centred (its longest item centred, the items left-aligned).
  const fc = faceOf(theme, st), inkW = Math.max(...items.map((t) => numberWidth(t, size, fc)));
  // A figure, as large as fits its 280px column, and the list beside it are centred as a pair.
  const hs = roleStyle("hero", scale, hangulIn(f.figure)), hfc = faceOf(theme, hs);
  const fs = figSize;
  const figW = figure ? Math.min(280, Math.ceil(numberWidth(f.figure!, fs, hfc) / 0.94) + 8) : 0;
  let figX = Math.max(80, snap(640 - (figW + 48 + inkW) / 2));
  while (Math.abs(figX + figW / 2 - 560) <= 6 || Math.abs(figX + figW / 2 - 640) <= 6) figX += 8; // clear of the source's and the slide's centre
  // The list box keeps 6% over its longest item (as the estimate does), so real layout never wraps it: a wrap would make
  // the measuring pass squeeze the items far down.
  const roomFor = Math.min(Math.ceil(inkW / 0.94) + 8, 1120 - (figure ? figW + 48 : 0));
  if (figure && figX + figW + 48 + roomFor > 1200) figX = Math.max(80, 1200 - roomFor - 48 - figW);
  const wide = 80 + inkW >= (kbNum("layout.reach.min") / 100) * 1280, mid = !figure && (head.length ? !wide : inkW < 480);
  // With its own title the two share an axis (round r7 A8: a left title over a centred list): the list starts under it where
  // it reaches across the slide, else both are centred.
  const x = figure ? Math.min(figX + figW + 48, 1200 - roomFor) : filled(f) ? (wide ? 80 : Math.max(80, Math.min(snap(640 - inkW / 2), 1200 - roomFor))) : 160, w = 1200 - x;
  return [
    ...head.map((t) => (mid ? { ...t, paragraphs: t.paragraphs.map((p) => ({ ...p, align: "center" as const })) } : t)),
    ...(figure ? [text("figure", figX, top + Math.max(0, Math.round((block - fs * 1.2) / 2)), Math.min(280, figW), Math.ceil(fs * 1.2), "70%", { ...hs, color: "muted", size: fs, lh: 1 })] : []),
    // Short items (the longest under 480px) centred on the slide: a few words left-aligned in the middle look stranded.
    ...items.map((_, i) => text(`item-${i + 1}`, ...((mid ? [80, top + i * pitch, 1120] : [x, top + i * pitch, w]) as [number, number, number]), rowH, FOCUS_ITEMS[i % 5], { ...st, size, ...(mid && { align: "center" as const }) }, !at || i + 1 === at ? {} : { opacity: DIM })),
  ];
};

/** Up to four generations or options on one measure: a name, a thin bar to scale and its value; no axis, no grid. */
const barCompare: Build = (f, theme, sq, scale = "talk", recipe) => {
  const n = count(f, /^(?:name|value|bar|sub)-(\d+)$/, 2, 4), at = lit(f, "focus", n);
  const amounts = range(n).map((i) => Math.max(0, Number(f[`bar-${i + 1}`]) || (n - i) / n));
  const longest = Math.max(...amounts) || 1;
  const titleText = valueOf(f, "title", "The newest runs 40% longer");
  const names = range(n).map((i) => valueOf(f, `name-${i + 1}`, `Version ${n - i}`));
  // The title steps down until the values can be at least as large as it.
  const hg = hangulIn(titleText), ladder = roleLadder("title", scale, hg);
  for (const [k, cap] of ladder.entries()) {
    const t = roleSize("title", scale, [titleText], 1120, 2, theme, wideOf(sq, "title"), cap);
    const th = Math.ceil(Math.min(2, most([titleText], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.1)) + 4;
    const b = bars(f, n, at, names, amounts, longest, 64 + th, t.size, scale, theme, sq, reachOf(recipe));
    if (b.v >= t.size || k === ladder.length - 1) return [text("title", 80, 64, 1120, th, "The newest runs 40% longer", { ...t.st, size: t.size }), ...b.els];
  }
  return [];
};

/** The rows fill the stage: values as large as the statement role allows with every row in the room under the title
 * (never smaller than the title: the values are the point, r1 A10), names in the lead role beside them, bars 16, 12 or
 * 8px with square ends (2px corners); the lit row's value and bar in the accent, the others muted. */
function bars(f: Fill, n: number, at: number, names: string[], amounts: number[], longest: number, titleEnd: number, titleSize: number, scale: ScaleId, theme?: Theme, sq?: Squeeze, reach = 504): { els: Element[]; v: number } {
  const values = range(n).map((i) => f[`value-${i + 1}`] ?? (filled(f) ? "" : i ? `${i + 1}× more` : ""));
  const hv = hangulIn(...values), bar = n === 2 ? 16 : n === 3 ? 12 : 8, gap = n === 2 ? 88 : n === 3 ? 48 : 24, room = 656 - titleEnd - 24;
  const vLadder = [...new Set([...roleLadder("statement", scale, hv), ...roleLadder("title", scale, hv)])].filter((v) => v >= Math.min(titleSize, roleLadder("title", scale, hv).at(-1)!));
  const nm0 = roleStyle("lead", scale, hangulIn(...names));
  const layout = (v: number) => {
    const rowH = Math.ceil(v * 1.2), pitch = rowH + 12 + bar + gap;
    return { v, rowH, pitch, block: (n - 1) * pitch + rowH + 12 + bar };
  };
  const L = vLadder.map(layout).find((l) => l.block <= room) ?? layout(vLadder.at(-1)!);
  const vf = faceOf(theme, { ...nm0, size: L.v }, wideOf(sq, "value-#"));
  // Wide enough that the value reads as one line by a plain estimate too (0.55 em a character: lint display-leading).
  const vw = Math.min(520, Math.max(Math.ceil(Math.max(0, ...values.map((v) => numberWidth(v, L.v, vf))) / 0.94) + 24, ...values.map((v) => Math.ceil(plainEm(v) * L.v) + 8)));
  const nm = roleSize("lead", scale, names, 1120 - vw - 24, 1, theme, wideOf(sq, "name-#"), Math.round(L.v * 0.75));
  // The block from 64px under the title (r3 C7: centred low, two rows left a band under the title as tall as a row) to
  // where a centred block would end, at least the recipe's balance line (lint vertical-balance): the rows spread over it.
  const end0 = Math.max(Math.floor((titleEnd + 24 + Math.max(0, (room - L.block) / 2)) / 8) * 8, Math.min(Math.ceil((reach - L.block) / 8) * 8, 656 - L.block)) + L.block;
  const top = n > 1 ? Math.min(end0 - L.block, snap(titleEnd + 64)) : end0 - L.block, last = L.rowH + 12 + bar;
  const pitch = n > 1 ? Math.max(L.pitch, Math.min(Math.round(L.pitch * 1.6), Math.floor((end0 - top - last) / (n - 1)))) : L.pitch;
  const fillW = (i: number) => Math.max(bar, Math.round((1120 * amounts[i]) / longest));
  // Each value's right edge at its bar's end, clear of its name; ends within 16px of each other share the farther one.
  const nameWs = range(n).map((i) => Math.min(1120 - vw - 24, Math.ceil(numberWidth(names[i], nm.size, nm.fc) * 1.06) + 8));
  const subX = 80 + Math.min(1120 - vw - 24, Math.max(...names.map((t) => Math.ceil(numberWidth(t, nm.size, nm.fc) * 1.06) + 8))) + 16;
  const subOf = (i: number) => f[`sub-${i + 1}`]?.trim() || (!filled(f) ? "Model name" : "");
  const subbed = (i: number) => !!subOf(i) && subX < 1200 - vw - 120;
  // The sub-name column's right edge, its centre and edge clear of the title's centre, the source line's and every fill's
  // centre and end (r7 review: a sub-name 3px off a fill's centre, lint near-align).
  const near6 = (a: number, b: number) => Math.abs(a - b) <= 6;
  const subEnd = (e: number) => {
    const bad = (e: number) => near6((subX + e) / 2, 640) || near6((subX + e) / 2, 560) || near6(e, 1040) || range(n).some((j) => near6((subX + e) / 2, 80 + fillW(j) / 2) || near6(e, 80 + fillW(j)));
    while (bad(e) && e - 8 > subX + 48) e -= 8;
    return e;
  };
  const ends = range(n).map((i) => (subbed(i) ? 1200 : Math.min(1200, Math.max(80 + fillW(i), 80 + nameWs[i] + 24 + vw))));
  for (const i of range(n)) for (const j of range(n)) if (!subbed(i) && !subbed(j) && Math.abs(ends[i] - ends[j]) < 16) ends[i] = ends[j] = Math.max(ends[i], ends[j]);
  // Then each value is checked against every edge lint near-align compares it with (r6 review: an end shared 4px off its
  // own bar's, a value's centre 3px off a name's): the title, tracks, fills, names, sub-names, the source line (x 80,
  // w 960) and the values placed before it. A pair is clear when one of its x, centre or right edges matches exactly
  // or all three are over 6px apart; the end moves right (then left, still clear of its name) to the nearest clear one.
  const spans: [number, number][] = [[80, 1120], [80, 960], ...range(n).flatMap((j): [number, number][] => [[80, fillW(j)], [80, nameWs[j]], ...(subbed(j) ? [[subX, subEnd(1200 - vw - 24) - subX] as [number, number]] : [])])];
  const clear = (e: number, others: [number, number][]) => others.every(([x, w]) => { const d = [Math.abs(e - vw - x), Math.abs(e - vw / 2 - (x + w / 2)), Math.abs(e - (x + w))]; return d.some((v) => v < 1) || d.every((v) => v > 6); });
  const placed: [number, number][] = range(n).filter(subbed).map(() => [1200 - vw, vw]);
  for (const i of range(n)) {
    if (subbed(i)) continue;
    const lo = Math.min(1200, 80 + nameWs[i] + 24 + vw), others = [...spans, ...placed];
    const tries = [...range(1201 - ends[i]).map((k) => ends[i] + k), ...range(Math.max(0, ends[i] - lo)).map((k) => ends[i] - 1 - k)];
    ends[i] = tries.find((e) => clear(e, others)) ?? ends[i];
    placed.push([ends[i] - vw, vw]);
  }
  return { v: L.v, els: range(n).flatMap((i) => {
    const y = top + i * pitch, on = i + 1 === at, color = on || !at ? "text" : "muted";
    // Every sub-name starts after the longest name and ends at one edge, so the column reads as one; that edge and its
    // centre kept clear of the title's centre and the source line's edges (lint near-align).
    const sub = subOf(i);
    return [
      text(`name-${i + 1}`, 80, y, nameWs[i], L.rowH, names[i], { ...nm.st, size: nm.size, color }, { verticalAlign: "bottom" }),
      ...(subbed(i) ? [((st: Style) => { const h = Math.max(Math.ceil(nm.size * 1.1), Math.ceil(st.size! * koLh([sub], st.lh ?? 1.35)) + 4);
        return text(`sub-${i + 1}`, subX, y + L.rowH - h, subEnd(1200 - vw - 24) - subX, h, "Model name", st, { verticalAlign: "bottom" }); })(smallRead(scale, hangulIn(sub)))] : []),
      // The value ends where its bar does (r5 A13: a 40% bar's value at the row's far end read as a full-length value),
      // clear of its name; with a sub-name between them, at the row's end.
      text(`value-${i + 1}`, ends[i] - vw, y, vw, L.rowH, values[i], { ...nm0, font: "heading", size: L.v, lh: 1.2, tracking: -10, align: "right", color: on ? "accent1" : color }, { verticalAlign: "bottom" }),
      // Square ends, slightly rounded (colabo-design: no pill shapes); the lit bar in the accent as its value (r3 C7).
      rect(`track-${i + 1}`, 80, y + L.rowH + 12, 1120, bar, "muted", { geometry: "roundRect", radius: 2, opacity: 0.25 }),
      rect(`fill-${i + 1}`, 80, y + L.rowH + 12, fillW(i), bar, on ? "accent1" : !at ? "text" : "muted", { geometry: "roundRect", radius: 2 }),
    ];
  }) };
}

/** Everything announced, as names only in three columns; an optional title above. */
const RECAP = ["Shared libraries", "Live cursors", "Step builds", "Hero numbers", "Axis-free charts", "Recipes"];
const recapGrid: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 3, 18), rows = Math.ceil(n / 3);
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, RECAP[i % 6]));
  const hasTitle = !!f.title?.trim(), big = hasTitle && scale !== "read";
  // The names are the focus; a title, if any, heads them: a label in a read deck, else the statement role (the names then
  // step down to the body role, keeping the focal ratio).
  const { size, st, fc: f0 } = roleSize(big ? "body" : "lead", scale, items, 373 - 24, 1, theme, wideOf(sq, "item-#"));
  // A name that still needs two lines at the smallest size gets the room for them.
  const lines = Math.min(2, most(items, size, 373 - 24, f0)), lineH = Math.ceil(lines * size * koLh(items, st.lh ?? 1.2)) + 4;
  // Columns as wide as the longest name (to 373), the three of them centred as one block.
  const fc = faceOf(theme, { ...st, size }, wideOf(sq, "item-#"));
  const colW = Math.min(373, Math.ceil(Math.max(...items.map((t) => numberWidth(t, size, fc))) * 1.08) + 16), gapX = Math.min(64, (1120 - 3 * colW) / 2);
  const x0 = snap(640 - (3 * colW + 2 * gapX) / 2), xs = [0, 1, 2].map((k) => x0 + k * (colW + gapX)), tw = 1200 - x0;
  const t = big ? roleSize("statement", scale, [f.title!], tw, 2, theme, wideOf(sq, "title"), roleLadder("statement", scale, hangulIn(f.title)).at(-1)) : undefined;
  const th = t ? Math.ceil(Math.min(2, most([f.title!], t.size, tw, t.fc)) * t.size * koLh([f.title!], t.st.lh ?? 1.2)) + 4 : hasTitle ? 28 : 0, gap = hasTitle ? (big ? 32 : 28) : 0;
  const pitch = Math.max(lineH + 12, Math.min(84, Math.floor((560 - th - gap) / rows))), total = th + gap + (rows - 1) * pitch + lineH;
  const top0 = Math.max(64, snap(360 - total / 2)), top = top0 + th + gap;
  return [
    ...(hasTitle ? [big ? text("title", x0, top0, tw, th, "Everything new", { ...t!.st, size: t!.size }) : text("title", x0, top0, tw, 28, "Everything new", roleStyle("label", scale, hangulIn(f.title), { color: "muted" }))] : []),
    ...items.map((_, i) => text(`item-${i + 1}`, xs[i % 3], top + Math.floor(i / 3) * pitch, colW, lineH, RECAP[i % 6], { ...st, size, weight: 600 })),
  ];
};

/** The agenda again before a section, the current item lit: shown decks centre it at statement size, others list it left. */
const AGENDA = ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"];
const agendaProgress: Build = (f, theme, sq, scale = "talk") => {
  const n = count(f, /^item-(\d+)$/, 2, 7), cur = indexOf(f, "current", n);
  const items = range(n).map((i) => valueOf(f, `item-${i + 1}`, AGENDA[i % 5]));
  const show = scale === "show", w = 1120, x = 80;
  if (!show && filled(f)) return ruledAgenda(f, n, cur, items, scale, theme, sq);
  const role: Role = show ? "statement" : "lead";
  const st = roleStyle(role, scale, hangulIn(...items)), fc = faceOf(theme, st, wideOf(sq, "item-#"));
  const ladder = (show ? [...roleLadder("statement", scale, hangulIn(...items)), 56, 48, 44, 40] : roleLadder("lead", scale, hangulIn(...items)).concat([24, 22])).filter((v, i, a) => a.indexOf(v) === i);
  const gap = show ? 8 : 24;
  const rowOf = (s: number) => Math.ceil(s * (show ? 1.25 : st.lh ?? 1.2)) + 4;
  const size = ladder.find((s) => items.every((t) => fits(t, s, w, 1, fc)) && n * (rowOf(s) + gap) - gap <= 576) ?? ladder.at(-1)!;
  const rowH = rowOf(size), pitch = rowH + gap, top = Math.max(72, snap(360 - (n * pitch - gap) / 2));
  return items.map((_, i) => text(`item-${i + 1}`, x, top + i * pitch, w, rowH, AGENDA[i % 5],
    { ...st, size, lh: show ? 1.25 : st.lh, align: "center", ...(i + 1 !== cur && { color: "muted" }) }, i + 1 > cur ? { opacity: 0.35 } : {}));
};

/** A talk or read deck's agenda: a ruled list across the page, each row its section number, its name in the title
 * role and (page-N) its page; the current row in the text colour with its number in the accent, the rest muted (upcoming
 * rows fainter in a talk). An optional small `title` label over it. */
function ruledAgenda(f: Fill, n: number, cur: number, items: string[], scale: ScaleId, theme?: Theme, sq?: Squeeze): Element[] {
  const pages = range(n).map((i) => f[`page-${i + 1}`]?.trim() ?? ""), paged = pages.some(Boolean);
  const w = paged ? 880 : 1000, nameX = 200;
  // The names in the title role, else the lead role, as large as keeps each to a line and every row in y 176–640.
  const hg = hangulIn(...items), tl = roleStyle("title", scale, hg), ld = roleStyle("lead", scale, hg);
  const options = [...roleLadder("title", scale, hg).map((s) => ({ st: tl, s })), ...roleLadder("lead", scale, hg).map((s) => ({ st: ld, s }))];
  const pick = options.find(({ st, s }) => items.every((x) => fits(x, s, w, 1, faceOf(theme, st, wideOf(sq, "item-#")))) && n * (Math.ceil(s * (st.lh ?? 1.15)) + 4 + 16) <= 464) ?? options.at(-1)!;
  const t = { size: pick.s, st: pick.st };
  const rowH = Math.ceil(t.size * (t.st.lh ?? 1.15)) + 4;
  const pitch = Math.max(rowH + 16, Math.min(104, Math.floor(464 / n))), block = n * pitch;
  const top = snap(Math.max(80, 360 - block / 2));
  const lab0 = roleStyle("lead", scale, false, { font: "mono", weight: 500 }), lab = { ...lab0, size: Math.max(14, Math.min(lab0.size!, Math.floor(t.size / RATIO[scale]))) };
  return [
    // The title is the page's section label: in the head band (y 30), as report-page's.
    ...(f.title?.trim() ? [text("title", 80, 30, 760, 24, "Contents", label(14, { color: "text", weight: 700 }))] : []),
    line("rule-0", 80, top, 1120, 0, "text", 2),
    ...range(n).flatMap((i) => {
      const y = top + i * pitch, lit = i + 1 === cur, faint = !lit && i + 1 > cur && scale === "talk" ? { opacity: 0.35 } : {};
      const mid = y + Math.round((pitch - rowH) / 2);
      return [
        text(`num-${i + 1}`, 80, mid, 96, rowH, String(i + 1).padStart(2, "0"), { ...lab, color: lit ? "accent1" : "muted" }, { ...faint, verticalAlign: "middle" }),
        text(`item-${i + 1}`, nameX, mid, w, rowH, items[i], { ...t.st, size: t.size, ...(lit ? {} : { color: "muted" }) }, faint),
        ...(paged ? [text(`page-${i + 1}`, 1080, mid, 120, rowH, pages[i], { ...lab, align: "right", color: "muted" }, { ...faint, verticalAlign: "middle" })] : []),
        line(`rule-${i + 1}`, 80, y + pitch, 1120, 0, "muted", 1),
      ];
    }),
  ];
}

/** The end of a shown deck: the line to remember, what is available where, a URL. */
const closingLine: Build = (f, theme, sq, scale = "talk") => centredBlock(f, [
  { name: "line", placeholder: "The one line\nto remember", role: "statement", lines: 2 },
  { name: "availability", placeholder: "Available today, free for teams of five", role: "lead", lines: 2, style: { color: "muted" }, gap: 40, under: RATIO[scale] },
  { name: "url", placeholder: "colabo.example/start", role: "label", lines: 1, style: { color: "muted" }, gap: 48 },
], scale, theme, sq, { x: 120, w: 1040 });

/** Placeholder quarters for the read-deck charts (replace the data: update the chart's categories and series). */
const quarterChart = (x: number, y: number, w: number, h: number, extra: object): Element =>
  ({ ...at("chart", x, y, w, h), type: "chart", kind: "bar", categories: ["3Q25", "4Q25", "1Q26", "2Q26", "3Q26"], highlight: ["3Q26"],
    series: [{ name: "Placeholder", values: [79, 81, 80, 86, 93], color: "accent1" }], ...extra } as Element);

/** The head band every page of a deck shares (r5 B5: page-furniture and report-page drew two, at other places and
 * weights): the section name left in the text colour at weight 700, the deck name right, muted; the live page number on
 * the foot line. One definition for page-furniture, report-page, kpi-verdict and exhibit. */
const headBand = (scale: ScaleId, section = "1. Section"): Element[] => [
  text("section-label", 80, 30, 760, 24, section, label(14, { color: "text", weight: 700 })),
  text("deck-name", 860, 30, 340, 24, "Deck name", label(14, { align: "right" })),
  pageNumber(scale),
];
/** A read deck's page furniture (as report-page has): the section label and a live page number, the deck name (right
 * of the head band) when it is given; other decks none. page-furniture on such a page would draw them twice. */
const readFurniture = (scale: ScaleId): Element[] => scale !== "read" ? [] : headBand(scale);
/** A read page's head, shared by report-page and kpi-verdict (r1 B13: two heads 2px apart in one deck): the topic in
 * the title role (y 60, a line, two when it must) and the head message in the lead role at weight 700 (y 132 or under a
 * two-line title, up to two lines), both in the text colour. Returns the elements and where the head ends. */
function pageHead(f: Fill, topic: string, message: string, scale: ScaleId, theme?: Theme, sq?: Squeeze, placeholders = ["Topic of this page", "The conclusion of this page in one sentence, with the number that proves it"]) {
  const tv = valueOf(f, topic, placeholders[0]), mv = valueOf(f, message, placeholders[1]);
  const t = roleSize("title", scale, [tv], 1120, 1, theme, wideOf(sq, topic)), tl = Math.min(2, most([tv], t.size, 1120, t.fc));
  const th = Math.ceil(tl * t.size * koLh([tv], t.st.lh ?? 1.3)) + 4;
  const ms = roleStyle("lead", scale, hangulIn(mv), { weight: 700 }), mfc = faceOf(theme, ms, wideOf(sq, message));
  const mz = sizeFor([mv], roleLadder("lead", scale, hangulIn(mv)), 1120, 2, mfc), mh = Math.ceil(Math.min(3, most([mv], mz, 1120, mfc)) * mz * koLh([mv], ms.lh ?? 1.3)) + 4;
  const my = Math.max(132, 60 + th + 12);
  return { end: my + mh, els: [
    text(topic, 80, 60, 1120, th, placeholders[0], { ...t.st, size: t.size }),
    text(message, 80, my, 1120, mh, placeholders[1], { ...ms, size: mz }),
  ] };
}
/** kpi-verdict's note column (x 832–1200) and the most its lines open to. */
const NOTE_W = 368, NOTE_LH = 2;
/** An IR figure on a read page: the metric as the page's topic, the verdict as its head message (report-page's head),
 * the unit line, the chart (fill "chart"; the recipe's value labels and axis), a note beside it, the source. */
const kpiVerdict: Build = (f, theme, sq, scale = "read") => {
  const head = pageHead(f, "metric-label", "verdict", scale, theme, sq, ["Total revenue", "Up 18% YoY"]);
  const unit = f.unit?.trim() || !filled(f), note = f.note?.trim() || !filled(f);
  // r3 B4, B7, B15: the note column was 320px (Korean lines left a word alone) and two thirds of it stayed empty. The
  // chart takes 704px, the note 368px beside it; its lines are bullets (finishInsert), their spacing opened (to a line
  // height of NOTE_LH at most) toward half the column, the block centred on the chart's height.
  // From under the head, however tall (r6 B5: a fixed y 244 left a 70px band under a one-line verdict on every page).
  const top = Math.ceil((head.end + 32) / 8) * 8, ct = top + (unit ? 32 : 0), cw = note ? 704 : 1120;
  const nv = valueOf(f, "note", "What moved the number, in two or three short lines"), ns = roleStyle("body", scale, hangulIn(nv)), nfc = faceOf(theme, ns, wideOf(sq, "note"));
  // Its lines counted at the width they lay out in: the column, less a bullet's hanging indent when there are several
  // (r3: 94% of it less 24px wrapped three one-line bullets into six lines and left the box half empty).
  const nls = nv.split("\n"), nw = NOTE_W - (nls.length > 1 ? listIndent({ runs: [] }, ns.size!) : 0);
  const nlines = nls.reduce((n, l) => n + textLines(l, ns.size!, nw, nfc), 0), lh0 = koLh([nv], ns.lh ?? 1.4);
  const nlh = Math.min(NOTE_LH, Math.max(lh0, (0.5 * (640 - ct)) / (nlines * ns.size!))), nh = Math.min(640 - ct, Math.ceil(nlines * ns.size! * nlh) + 4);
  return [
    ...readFurniture(scale),
    ...head.els,
    ...(unit ? [text("unit", 80, top, 760, 24, "$ in billions", roleStyle("caption", scale, hangulIn(f.unit), { color: "muted" }))] : []),
    quarterChart(80, ct, cw, 640 - ct, { axis: "minimal", labels: "ends", ...chartData(f, { categories: ["3Q25", "4Q25", "1Q26", "2Q26", "3Q26"], highlight: ["3Q26"], series: [{ name: "Placeholder", values: [79, 81, 80, 86, 93], color: "accent1" }] }) }),
    ...(note ? [text("note", 832, ct + snap((640 - ct - nh) / 2), NOTE_W, nh, "What moved the number, in two or three short lines", { ...ns, lh: Math.round(nlh * 100) / 100 })] : []),
    ...(f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []),
  ];
};

/** A consulting exhibit: a small figure label, the action title, the metric and unit, the evidence, notes and source. */
const exhibit: Build = (f, theme, sq, scale = "read") => {
  const t = roleSize("title", scale, [valueOf(f, "title", "Teams that review drafts together ship decks in half the time")], 1120, 2, theme, wideOf(sq, "title"));
  const th = Math.ceil(Math.min(2, most([valueOf(f, "title", "Teams that review drafts together ship decks in half the time")], t.size, 1120, t.fc)) * t.size * (t.st.lh ?? 1.15)) + 4;
  // The head band's parts side by side, up to the deck name (W5 review: the figure label's 400px box ran into it): the
  // figure label as wide as its words need, the section label the room that leaves it.
  const figs = roleStyle("label", scale, hangulIn(f.title, f["exhibit-label"]), { color: "muted" }), bandEnd = scale === "read" && f["deck-name"]?.trim() ? 836 : 1200;
  // Hangul is drawn in the body face, Latin in the label's own (unmono): measured in it, the figure label keeps its 24px.
  // Plain words: as a figure, "02 이용 현황" would be a number with a unit at half size (numberWidth).
  const bandW = (t: string, st: Style) => Math.ceil(width(t, st.size!, faceOf(theme, hangulIn(t) ? { size: st.size, weight: Math.max(600, st.weight ?? 0) } : st)) / 0.94) + 12;
  const figW = Math.min(400, bandW(f["exhibit-label"]?.trim() || "Figure 1", figs));
  const sec = scale === "read" ? f["section-label"]?.trim() : undefined, secW = sec ? Math.min(Math.max(360, bandEnd - 80 - 24 - figW), bandW(sec, label(14, { weight: 700 }))) : 0;
  const ct = 64 + th + 16, metric = valueOf(f, "chart-title", "Time to a finished deck");
  const cs = roleStyle("lead", scale, hangulIn(metric)), cw = numberWidth(metric, cs.size!, faceOf(theme, cs)), ctH = Math.ceil(cs.size! * koLh([metric], cs.lh ?? 1.25)) + 4;
  return [
    // A read deck's section label and deck name, when given, where its other pages draw them (r6 B10: exhibit drew its page
    // number and no section label, and page-furniture on top drew the number twice); the figure label then follows the
    // section name in the head band.
    ...readFurniture(scale).filter((e) => e.name === "page-number" || !!f[e.name]?.trim()).map((e) => (e.name === "section-label" ? { ...e, w: secW } : e)),
    (() => { const h = scale === "read" ? 24 : Math.ceil(figs.size! * 1.4) + 4, x = secW ? 80 + secW + 24 : 80; return text("exhibit-label", x, Math.min(30, 64 - h), Math.min(400, bandEnd - x), h, hangulIn(f.title) ? "그림 1" : "Figure 1", figs); })(),
    text("title", 80, 64, 1120, th, "Teams that review drafts together ship decks in half the time", { ...t.st, size: t.size }),
    text("chart-title", 80, ct, Math.min(900, Math.ceil(cw / 0.94) + 8), ctH, "Time to a finished deck", cs, { verticalAlign: "bottom" }),
    text("unit", 80 + Math.min(900, Math.ceil(cw / 0.94) + 16), ct, 1120 - Math.min(900, Math.ceil(cw / 0.94) + 16), ctH, "hours, median", roleStyle("caption", scale, hangulIn(f.unit), { color: "muted" }), { verticalAlign: "bottom" }),
    quarterChart(80, ct + ctH + 8, 1120, 616 - ct - ctH - 8, { axis: "minimal", labels: true, ...chartData(f, { categories: ["Alone", "Pairs", "Team review"], highlight: ["Team review"], series: [{ name: "Hours", values: [9.5, 6.8, 4.6], color: "accent1" }] }) }),
    ...(f.notes?.trim() || !filled(f) ? [text("notes", 80, 624, 1120, 32, "Note: 310 decks, 2026", roleStyle("caption", scale, hangulIn(f.notes), { color: "muted" }))] : []),
    ...(f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []),
  ];
};

/** A screen on a stage panel with the part being discussed framed and shown again, enlarged (fill image and zoom with
 * the same picture; crop the zoom to the framed part). */
const screenZoom: Build = (f, _theme, _sq, scale = "talk") => [
  ...(f.title?.trim() ? (() => {
    const t = [...roleLadder("title", scale, hangulIn(f.title)), ...roleLadder("lead", scale, hangulIn(f.title))].find((z) => fits(f.title!, z, 1120, 1, faceOf(_theme, roleStyle("title", scale, hangulIn(f.title))))) ?? roleLadder("lead", scale, true).at(-1)!;
    return [text("title", 80, 32, 1120, 80, "What to look at", roleStyle("title", scale, hangulIn(f.title), { size: t }), { verticalAlign: "middle" })];
  })() : []),
  rect("stage", 40, 120, 1200, 560, "surface", { geometry: "roundRect", radius: kbNum("radius.max", "stage") }),
  image("image", 80, 160, 720, 450, { fit: "contain", radius: 12, stroke: { color: "muted", width: 1 } }),
  { ...at("focus", 80 + 720 * 0.3, 160 + 450 * 0.3, 720 * 0.4, 450 * 0.4), type: "shape", geometry: "roundRect", radius: 4, stroke: { color: "accent1", width: 3 } } as ShapeEl,
  image("zoom", 840, 160, 360, 450, { fit: "cover", radius: 12, crop: { l: 0.3, t: 0.3, r: 0.3, b: 0.3 } }),
  text("label", 840, 620, 360, 92, "The part that matters", roleStyle("lead", scale, hangulIn(f.label), { size: roleStyle("body", scale, hangulIn(f.label)).size })),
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
  const nameH = (t: string) => Math.ceil(Math.min(2, most([t], nm.size, 360, nm.fc)) * nm.size * koLh([t], nm.st.lh ?? 1.2)) + 4;
  // The small spec over each name ("48MP") is read: the reading floor in shown and talk decks (smallRead).
  const ls = smallRead(scale, hangulIn(...range(n).map((i) => f[`spec-${i + 1}-label`]))), lh = Math.max(26, Math.ceil(ls.size! * 1.4) + 2);
  const pitch = Math.max(110, Math.max(...names.map(nameH)) + lh + 26), top = snap(360 - (n * pitch) / 2);
  return [
    image("image", IMG.x, IMG.y, IMG.w, IMG.h, { radius: 12 }),
    ...range(n).flatMap((i) => {
      const y = top + i * pitch, nh = nameH(names[i]);
      // The leader starts just past the name's longest line.
      const nameEnd = 80 + Math.min(360, Math.ceil(Math.max(...names[i].split("\n").map((l) => numberWidth(l, nm.size, nm.fc))))), x0 = snap(nameEnd + 24);
      const [u, v] = specAt(f, i), px = IMG.x + u * IMG.w, py = IMG.y + v * IMG.h, ly = y + lh + 2 + Math.round(nh / 2);
      return [
        text(`spec-${i + 1}-label`, 80, y, 360, lh, ["48MP", "12MP", "f/1.8"][i], ls),
        text(`spec-${i + 1}`, 80, y + lh + 2, 360, nh, ["Fusion camera", "Telephoto", "Night mode"][i], { ...nm.st, size: nm.size }),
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
    { name: "kicker", placeholder: "New", role: "lead", lines: 1, style: { color: "muted" }, gap: 16 },
    { name: "label", placeholder: "The product,\nnamed in two lines", role: "lead", lines: 2 },
  ], scale, theme, sq, { x: 760, w: 440, align: "left", mid: 360 }),
];

/** A quotation over a photo: the picture full bleed, a scrim rising from the bottom in the background colour (dense
 * under the text, clear by the top third), the quote at the statement role's lower sizes and who said it. */
const quoteOnImage: Build = (f, theme, sq, scale = "talk") => {
  const quote = valueOf(f, "quote-text", "Words said in this place, kept short");
  const q = roleSize("statement", scale, [quote], 900, 3, theme, wideOf(sq, "quote-text"), 48);
  // Without an attribution the quote sits where it would have ended.
  const att = f.attribution ?? "Name, place", as = roleStyle("body", scale, hangulIn(att)), ah = Math.ceil(Math.min(2, most([att], as.size!, 900, faceOf(theme, as))) * as.size! * koLh([att], as.lh ?? 1.4)) + 4;
  const qh = Math.ceil(Math.min(3, most([quote], q.size, 900, q.fc)) * q.size * koLh([quote], q.st.lh ?? 1.3)) + 4, attribution = 656 - ah, top = (f.attribution?.trim() || !filled(f) ? attribution - 24 : 664) - qh;
  return [
    image("image", 0, 0, 1280, 720),
    { ...at("scrim", 0, 160, 1280, 560), type: "shape", geometry: "rect",
      fill: { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.92 }, { color: "bg", pos: 0.55, alpha: 0.82 }, { color: "bg", pos: 1, alpha: 0 }] } } as ShapeEl,
    text("quote-text", 80, top, 900, qh, "Words said in this place, kept short", { ...q.st, size: q.size }),
    ...(f.attribution?.trim() || !filled(f) ? [text("attribution", 80, attribution, 900, ah, "Name, place", as)] : []),
  ];
};

/** When and where: a small kicker, the date large, the line-up or screens under it. */
const availability: Build = (f, theme, sq, scale = "talk") => [
  ...centredBlock(f, [
    { name: "kicker", placeholder: "Available", role: "lead", lines: 1, style: { color: "muted" }, gap: 16 },
    { name: "when", placeholder: "Today", role: "display", lines: 1 },
  ], scale, theme, sq, { mid: 196 }),
  image("image", 160, 312, 960, 360, { fit: "contain" }),
];

/** Two options side by side: titles in the lead role over a rule, rows in the body role, one size for every row. Given
 * a `room` (insertComponent h) the rows open up to fill it, each title kept on its rule (r2 B11: stretching the group
 * opened a gap there). */
function comparisonLayout(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", recipe?: string, room?: number): Element[] {
  const n = count(f, /^(?:left|right)-(\d+)$/, 2, 3), rec = /^[12]$/.test(f.recommend?.trim() ?? "") ? Number(f.recommend) : 0;
  const rows = ["left", "right"].flatMap((side) => range(n).map((r) => f[`${side}-${r + 1}`] ?? "")).filter(Boolean);
  const hb = hangulIn(...rows), bs = roleStyle("body", scale, hb), w = 512, fc = faceOf(theme, bs, wideOf(sq, "left-#"));
  const titles = [f["left-title"] ?? "Option A", f["right-title"] ?? "Option B"], hs = { ...bs, weight: 700 };
  const size0 = filled(f) ? sizeFor(rows, roleLadder("body", scale, hb), w - 16, 2, fc) : 24;
  // Given a room (insertComponent h, a report page's body area), short rows step their type up the body then lead role
  // while each keeps to two lines and the block still fits (r5 B11: three one-line rows a side, held to their row air,
  // filled two thirds of the body area and sat centred in it).
  const blockOf = (z: number) => {
    const ln = Math.min(3, most(rows, z, w - 16, fc)), th0 = Math.ceil(Math.min(2, most(titles, z, w - 16, faceOf(theme, hs))) * z * (hs.lh ?? 1.2)) + 4;
    const textH = Math.ceil(ln * z * koLh(rows, bs.lh ?? 1.4));
    return { ln, h: th0 + 28 + n * Math.max(textH + 32, Math.ceil(textH + 2 * ROW_AIR * z)) };
  };
  // Under the slide's title, a step under it by the recipe's focal ratio at most (a lesson's 1.8: 32px rows under a 56px
  // title read as one level).
  // The title as drawn: its own (stepped down to fit its words, r6 review: a long title at 44px over rows stepped up to
  // 28 read 1.57×), else the slide's at the role's largest.
  const drawnTitle = ownTitle(f, scale, theme, sq)[0]?.paragraphs[0]?.runs[0]?.size ?? Math.max(...roleLadder("title", scale, hb));
  // On a read page under the head message (lead role, 700) too: its bold column titles at that size read as a second one.
  const under = Math.min(scale === "read" ? roleLadder("lead", scale, hb).at(-1)! : Infinity, Math.floor(drawnTitle / (recipe ? kbNum("type.focalRatio.min", recipe) : RATIO[scale])));
  const ups = room && filled(f) ? [...new Set([...roleLadder("body", scale, hb), ...roleLadder("lead", scale, hb)])].filter((z) => z > size0 && z <= under && blockOf(z).ln <= 2 && blockOf(z).h <= room).sort((a, b) => a - b) : [];
  const size = blockOf(size0).h < room! && ups.length ? ups.at(-1)! : size0;
  const lines = filled(f) ? Math.min(3, most(rows, size, w - 16, fc)) : 1, rowH = Math.ceil(lines * size * koLh(rows, bs.lh ?? 1.4)) + 16;
  // Column titles at the rows' size, set apart by weight and the rule (one text level under the slide title).
  const ts = filled(f) ? size : 36, th = Math.ceil(Math.min(2, most(titles, ts, w - 16, faceOf(theme, hs))) * ts * (hs.lh ?? 1.2)) + 4;
  const P = rowPitch(n, room && filled(f) ? room - th - 28 : undefined, rowH + 16, rowH - 16, size), rowH2 = P - 16;
  const top = centred(th + 12 + 16 + n * P, 184), ruleY = top + th + 12;
  return [
    ...(rec || !filled(f) ? [rect(`${rec === 1 ? "left" : "right"}-panel`, rec === 1 ? 56 : 664, top - 24, 560, th + 12 + 16 + n * P + 16, "surface", { radius: 4 })] : []),
    ...["left", "right"].flatMap((side, i) => {
      const x = i ? 688 : 80;
      return [
        text(`${side}-title`, x, top, w, th, titles[i], { ...hs, size: ts, ...(filled(f) && rec === i + 1 && { color: "accent1" }) }),
        line(`${side}-rule`, x, ruleY, w, 0, "text", 2),
        ...range(n).flatMap((r) => [
          text(`${side}-${r + 1}`, x, ruleY + 16 + r * P, w, rowH2, ["First difference", "Second difference", "Third difference"][r], { ...bs, size, ...(filled(f) ? {} : { lh: 1.2 }) }, { verticalAlign: "middle" }),
          ...(r < n - 1 ? [line(`${side}-rule-${r + 1}`, x, ruleY + 16 + (r + 1) * P - 8, w, 0)] : []),
        ]),
      ];
    }),
  ];
}
/** Label–value rows: keys in the body role at weight 600 (muted), values in the lead role, or the body role when one
 * runs past a line; key and value share each row's box, middle-aligned, so their lines sit on one axis. In a read deck
 * the values stay under the page's head message (r2 B17: 28px bold values as heavy as it): the lead role's smallest at
 * weight 500. Given a `room` (insertComponent h), the rows open up to fill it (rowPitch). */
function specList(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", recipe?: string, room?: number): Element[] {
  const n = count(f, /^(?:key|value)-(\d+)/, 3, 4), on = f.focus?.trim() ? lit(f, "focus", n) : 0;
  const keys = range(n).map((i) => f[`key-${i + 1}`] ?? "Label"), vals = range(n).map((i) => f[`value-${i + 1}`] ?? "Value");
  const kb = roleStyle("body", scale, hangulIn(...keys), { weight: 600, color: "muted" }), kfc = faceOf(theme, kb);
  const keyW = filled(f) ? Math.min(336, Math.max(160, Math.ceil(Math.max(...keys.map((k) => numberWidth(k, kb.size!, kfc))) * 1.1) + 24)) : 336;
  const read = scale === "read", vw = 1120 - keyW - 32, hv = hangulIn(...vals), ld = roleStyle("lead", scale, hv, read ? { weight: 500 } : {}), bd = roleStyle("body", scale, hv);
  const oneLine = roleLadder("lead", scale, hv).filter((s, _, all) => !read || s === all.at(-1)).find((s) => vals.every((v) => fits(v, s, vw, 1, faceOf(theme, ld, wideOf(sq, "value-#")))));
  // Values on one line in the lead role, else in the body role at the largest size whose rows fit the room (448px).
  const rowOf = (st: Style, z: number) => Math.max(Math.ceil(Math.min(4, most(vals, z, vw, faceOf(theme, st, wideOf(sq, "value-#")))) * z * koLh(vals, st.lh ?? 1.2)), Math.ceil(kb.size! * 1.4)) + 28;
  const bl = [...roleLadder("body", scale, hv), ...(recipe ? [] : [18, 16])];
  const most_ = room ?? 448;
  const vs = !filled(f) ? title(36, { lh: 1.2 }) : oneLine && n * rowOf(ld, oneLine) <= most_ ? { ...ld, size: oneLine } : { ...bd, size: bl.find((z) => n * rowOf(bd, z) <= most_) ?? bl.at(-1)! };
  const rowH = filled(f) ? rowPitch(n, room, rowOf(vs, vs.size!), rowOf(vs, vs.size!) - 28, vs.size!) : Math.ceil(36 * 1.2) + 28;
  const top = filled(f) ? centred(n * rowH, 184) : 216;
  return [
    line("top-rule", 80, top, 1120, 0, "text", 2),
    ...range(n).flatMap((i) => [
      text(`key-${i + 1}`, 80, top + i * rowH, keyW, rowH, "Label", filled(f) ? (i + 1 === on ? { ...kb, weight: 700, color: "accent1" } : kb) : body(24, { color: "muted", lh: 1.2 }), { verticalAlign: "middle" }),
      text(`value-${i + 1}`, 80 + keyW + 32, top + i * rowH, vw, rowH, "Value", filled(f) && i + 1 === on ? { ...vs, weight: 700 } : vs, { verticalAlign: "middle" }),
      line(`rule-${i + 1}`, 80, top + (i + 1) * rowH, 1120, 0),
    ]),
  ];
}
/** Before and after: each a number (a figure and its unit, at display size; the after one in the accent) with a line
 * on it under it in the body role (`before-note`; a second line given in `before` goes there), or, when either is not a
 * short figure, a sentence in the lead role; labels over them; the after side on a surface panel. Given a room (the body
 * area under its title, an h) the panel opens to it, its air up to BA_AIR more, the figures as large as both let them be. */
const BA_AIR = 0.7;
function beforeAfter(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", _recipe?: string, room?: number): Element[] {
  const heads = [f.before ?? "How it was, in a short sentence", f.after ?? "How it is now, in a short sentence"];
  const notes = [f["before-note"] ?? "", f["after-note"] ?? ""], w = 440;
  const numeric = filled(f) && heads.every(isFigure);
  const ds = roleStyle("display", scale, hangulIn(...heads)), dfc = faceOf(theme, ds, wideOf(sq, "before"));
  // `size` caps the figures (r5 C11: 128px on one slide, 112px on the next, with no way to hold them at one size).
  const cap = capOf(f) ?? Infinity, nsizes = [...roleLadder("display", scale, hangulIn(...heads)), 64, 56].filter((z) => z <= cap);
  const bs = roleStyle("body", scale, hangulIn(...notes), { color: "muted" }), ls = roleStyle("lead", scale, hangulIn(...heads));
  const noteSize = sizeFor(notes.filter(Boolean).concat(notes.every((x) => !x) ? ["x"] : []), roleLadder("body", scale, hangulIn(...notes)), w, 2, faceOf(theme, bs, wideOf(sq, "before-note")));
  const noteH = notes.some(Boolean) ? Math.ceil(Math.min(3, most(notes, noteSize, w, faceOf(theme, bs))) * noteSize * koLh(notes, bs.lh ?? 1.5)) + 4 : 0;
  const leadSize = sizeFor(heads, roleLadder("lead", scale, hangulIn(...heads)), w, 3, faceOf(theme, ls, wideOf(sq, "before")));
  const lab = roleStyle("body", scale, hangulIn(f["before-label"], f["after-label"]), { weight: 600 }), labH = Math.ceil(lab.size! * 1.4) + 4;
  // A room too small for the figures at that size takes a smaller one, then tighter air.
  const rest = labH + 16 + (noteH ? 12 + noteH : 0) + 48, nfits = nsizes.filter((z) => heads.every((x) => numberWidth(x, z, dfc) <= w * 0.94));
  const nsize = nfits.find((z) => room === undefined || rest + Math.ceil(z * 1.1) <= room) ?? nfits.at(-1) ?? (nsizes.length ? 56 : Math.max(24, Math.floor(cap)));
  const headH = numeric ? Math.ceil(nsize * 1.1) : Math.ceil(Math.min(3, most(heads, leadSize, w, faceOf(theme, ls))) * leadSize * (ls.lh ?? 1.3)) + 4;
  const inner = labH + 16 + headH + (noteH ? 12 + noteH : 0), plain = inner + 80;
  const panelH = room === undefined ? plain : Math.max(inner + 48, Math.min(room, Math.round(plain * (1 + BA_AIR)))), top = centred(panelH, 176);
  // The panel's extra height goes round its words: most over and under them, some between the label and the figure.
  const extra = panelH - plain, gap = 16 + Math.max(0, Math.round(extra * 0.2)), noteGap = 12 + Math.max(0, Math.round(extra * 0.06)), pad = Math.round((panelH - (labH + gap + headH + (noteH ? noteGap + noteH : 0))) / 2);
  const side = (k: "before" | "after", x: number) => {
    const after = k === "after", y = top + pad;
    return [
      text(`${k}-label`, x, y, w, labH, after ? "After" : "Before", { ...lab, color: after ? "text" : "muted" }),
      numeric
        ? text(k, x, y + labH + gap, w, headH, after ? "40분" : "3일", { ...ds, size: nsize, lh: 1.1, tracking: -10, color: after ? "accent1" : "muted" })
        : text(k, x, y + labH + gap, w, headH, after ? "How it is now, in a short sentence" : "How it was, in a short sentence", { ...ls, size: leadSize, color: after ? "text" : "muted" }),
      ...(noteH ? [text(`${k}-note`, x, y + labH + gap + headH + noteGap, w, noteH, "", { ...bs, size: noteSize })] : []),
    ];
  };
  // The arrow at the panel's middle, or on the heads' top when that is a few px off it (lint near-align: a sentence pair's
  // middle fell 1–2px from its heads' top).
  const mid = top + Math.round(panelH / 2), headY = top + pad + labH + gap;
  return [
    ...side("before", 80),
    ...arrow("arrow", 556, Math.abs(mid - headY) <= 6 ? headY : mid, 56, "text"),
    rect("after-panel", 640, top, 560, panelH, "surface", { radius: 4 }),
    ...side("after", 700),
  ];
}
/** A short figure with its unit ("3일", "1,200만 원", "+11%p"): a number line, not a sentence. */
export const isFigure = (t: string) => /\d/.test(t) && [...t.trim()].length <= 10 && !/\s\S+\s/.test(t.trim());
/** A chart's data from an insert's `chart` slot: tab-separated rows, the first the header (the category label, then each
 * series' name), then a category and its values per row ("1,284", "38%", "−2.5" read as numbers); `focus` names the
 * category lit (its name or 1-based number; default the last) or, with several series, the series lit (default the
 * last). Without it, `placeholder` (the preview's data). */
export function chartData(f: Fill, placeholder: { categories: string[]; series: { name: string; values: number[]; color?: string }[]; highlight: string[] }): { categories: string[]; series: { name: string; values: number[]; color?: string }[]; highlight: string[]; format?: { decimals?: number; suffix?: string } } {
  const rows = (f.chart ?? "").split("\n").map((r) => r.split("\t").map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (rows.length < 2) return placeholder;
  const [head, ...body] = rows, categories = body.map((r) => r[0] ?? "");
  const value = (c: string | undefined) => { const v = Number((c ?? "").replace(/[,\s%]/g, "").replace(/[−–]/g, "-").replace(/[^\d.+-]/g, "")); return Number.isFinite(v) ? v : 0; };
  // Several series are periods or groups set side by side: the one lit is a series (r3 B6: the last category was lit and
  // the earlier period drawn darker than the current) — the series `focus` names, else the last (the current period),
  // in the accent; the others recede. `focus` naming a category (or its number) lights that category instead.
  const names = head.slice(1).map((name, j) => name || `Series ${j + 1}`), k = f.focus?.trim();
  const off = /^(0|none)$/i.test(k ?? ""), bySeries = names.length > 1 && !off && (k ? names.includes(k) : true), lit = bySeries ? (k && names.includes(k) ? k : names.at(-1)!) : undefined;
  const series = names.map((name, j) => ({ name, values: body.map((r) => value(r[j + 1])), ...((lit ? name === lit : j === 0) && { color: "accent1" }) }));
  // Its name first: a year is a name, not a row's number ("2025" lit nothing, and a re-run of the layout lost its lit bar).
  const named = k ? categories.indexOf(k) : -1, i = named >= 0 || !k ? (k ? named : categories.length - 1) : /^\d+$/.test(k) ? Number(k) - 1 : -1;
  // Labels written as the figures were typed: their most decimals ("118.0" beside "104.5"), "%" when every figure has it.
  const cells = body.flatMap((r) => r.slice(1, head.length)).filter(Boolean), decimals = Math.max(0, ...cells.map((c) => /\.(\d+)/.exec(c.replace(/[^\d.]/g, ""))?.[1].length ?? 0));
  const pct = cells.length > 0 && cells.every((c) => /%\s*$/.test(c)), format = { ...(decimals && { decimals: Math.min(6, decimals) }), ...(pct && { suffix: "%" }) };
  return { categories, series: series.length ? series : [{ name: "", values: body.map(() => 0) }], highlight: lit ? [lit] : i >= 0 && i < categories.length && !off ? [categories[i]] : [], ...(Object.keys(format).length && { format }) };
}
/** Two small charts side by side on one measure (r3 B12: each plot started after its own category labels, so one max
 * drew equal shares at different lengths): each chart its title (`chart-N-title`, the lead role), horizontal bars, one
 * value scale for both (their min and max) and one label room (labelWidth), so their plots start and end alike; an
 * optional `unit` line; given a room (insertComponent h, or a report page's body area) the charts take its height. */
const chartPair: Build = (f, theme, sq, scale = "talk", _recipe, room) => {
  const titles = [valueOf(f, "chart-1-title", "First breakdown"), valueOf(f, "chart-2-title", "Second breakdown")], hg = hangulIn(...titles);
  const ts = roleStyle("lead", scale, hg, { weight: 700 }), ladder = scale === "read" ? [roleLadder("lead", scale, hg).at(-1)!] : roleLadder("lead", scale, hg);
  const tz = sizeFor(titles, ladder, 544, 2, faceOf(theme, ts, wideOf(sq, "chart-#-title")));
  // Charts given no titles take the room the titles would (a page whose head says what they show).
  const th = !filled(f) || f["chart-1-title"]?.trim() || f["chart-2-title"]?.trim() ? Math.ceil(most(titles, tz, 544, faceOf(theme, ts)) * tz * koLh(titles, ts.lh ?? 1.2)) + 4 : -8;
  // Its own content title (as the row layouts), the pair in the room under it.
  const head = ownTitle(f, scale, theme, sq), top = head.length ? underTitle(head) : 176;
  const unit = f.unit?.trim(), uh = unit ? 32 : 0, h = room ?? 624 - top, cy = top + th + 8 + uh, ch = Math.max(160, top + h - cy);
  const place = { categories: ["A", "B", "C"], series: [{ name: "Placeholder", values: [3, 2, 1], color: "accent1" }], highlight: ["A"] };
  // The accent on one thing (colabo-design): the first chart lights its focus (default its last bar), the second stays
  // grey unless focus-2 names one (the same category as the first's, or the one the slide is about). Beside a lit chart
  // the grey is the one its other bars recede to (receded), not the darker muted text colour, so the pair reads as one
  // system; with neither lit both stay muted (receded is the context of a highlight, too faint to stand alone).
  const data0 = [1, 2].map((k) => chartData({ chart: f[`chart-${k}`] ?? "", ...(f[`focus-${k}`] !== undefined ? { focus: f[`focus-${k}`] } : k === 2 && filled(f) ? { focus: "none" } : {}) }, place));
  const grey = data0.some((d) => d.highlight.length) ? "receded" : "muted";
  const data = data0.map((d) => (d.highlight.length ? d : { ...d, series: d.series.map((x) => ({ ...x, color: grey })) }));
  // One scale: the ends that hold both charts' values (a zero base for bars).
  const vs = data.flatMap((d) => d.series.flatMap((x) => x.values)), lo = Math.min(0, ...vs), hi = Math.max(0, ...vs);
  const F = face("data", scale, false).size[1], labelWidth = Math.ceil(Math.max(...data.flatMap((d) => d.categories.map((c) => chartTextW(c, F))))) + 2 * CHART_PAD;
  const sc = niceScale([lo, hi]);
  return [
    ...head,
    ...[0, 1].flatMap((k) => [
      text(`chart-${k + 1}-title`, 80 + k * 576, top, 544, Math.max(0, th), k ? "Second breakdown" : "First breakdown", { ...ts, size: tz }, { verticalAlign: "bottom" }),
      { ...at(`chart-${k + 1}`, 80 + k * 576, cy, 544, ch), type: "chart", kind: "bar", horizontal: true, labels: true, axis: "none", ...data[k], min: sc.min, max: sc.max, labelWidth } as Element,
    ]),
    ...(unit ? [text("unit", 80, top + th + 8, 1120, 24, "Unit", roleStyle("caption", scale, hangulIn(f.unit), { color: "muted" }))] : []),
    ...(f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []),
  ];
};
/** A talk or read deck's chart beside its takeaway: the chart left, the takeaway (lead role, bold) and a note (body) right,
 * the pair centred under the slide title; the source in the foot band. */
const chartFocus: Build = (f, theme, sq, scale = "talk", recipe) => {
  const take = valueOf(f, "takeaway", "What the chart shows, as a sentence"), note = f.note ?? (filled(f) ? "" : "One line on why it matters");
  const ts = roleStyle("lead", scale, hangulIn(take), { weight: 700 }), tz = sizeFor([take], roleLadder("lead", scale, hangulIn(take)), 320, 5, faceOf(theme, ts, wideOf(sq, "takeaway")));
  const th = Math.ceil(Math.min(6, most([take], tz, 320, faceOf(theme, ts))) * tz * koLh([take], ts.lh ?? 1.2)) + 4;
  // The note keeps above the foot band: as large as it fits the room left under the takeaway (y 176–640).
  const ns = roleStyle("body", scale, hangulIn(note)), nl = [...roleLadder("body", scale, hangulIn(note)), ...(recipe ? [] : [18, 16])];
  const nz = nl.find((z) => Math.ceil(most([note || "x"], z, 320, faceOf(theme, ns, wideOf(sq, "note"))) * z * koLh([note], ns.lh ?? 1.4)) + 4 + th + 24 <= 464) ?? nl.at(-1)!;
  const nh = note ? Math.ceil(most([note], nz, 320, faceOf(theme, ns)) * nz * koLh([note], ns.lh ?? 1.4)) + 4 : 0;
  // The unit over the chart: the slot's words, else the one the series' headers give in brackets (headerUnit).
  const unit = f.unit?.trim() ?? headerUnit(f.chart) ?? "", uh = unit ? 32 : 0;
  const chartH = 400, top = filled(f) ? centred(chartH, 176) : 176, textTop = top + Math.max(0, Math.round((chartH - th - (nh ? 24 + nh : 0)) / 2));
  return [
    ...(unit ? [text("unit", 80, top, 760, 24, unit, roleStyle("caption", scale, hangulIn(unit), { color: "muted" }))] : []),
    { ...at("chart", 80, top + uh, 760, chartH - uh), type: "chart", kind: "bar", labels: true, ...tightScale(chartData(f, { categories: ["A", "B", "C", "D"], series: [{ name: "Placeholder", values: [1, 2, 3, 4], color: "accent1" }], highlight: ["D"] }), f, recipe) } as Element,
    text("takeaway", 880, textTop, 320, th, "What the chart shows, as a sentence", { ...ts, size: tz }),
    ...(note ? [text("note", 880, textTop + th + 24, 320, nh, "One line on why it matters", { ...ns, size: nz })] : []),
    ...(f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []),
  ];
};
/** The photo half: the picture bleeds to the right edge (furniture inserted later keeps off it), or `variant: inset`
 * sits inside the margins (y 72–648, x 680–1200); title (title role) and text (body role) left, centred as a block. */
const splitImage: Build = (f, theme, sq, scale = "talk") => {
  const inset = /^inset$/i.test(f.variant?.trim() ?? ""), w = inset ? 552 : 496, show = scale === "show";
  // A shown deck sets the title at stage size, the statement role (r3 A16: the title role left a 48px title in a 640px
  // column, most of it empty); `size` caps it, as on the deck's other statements. The block is centred on the photo's
  // middle by its ink (finishInsert), not its boxes.
  return [
    inset ? image("image", 680, 72, 520, 576, { radius: 8 }) : image("image", 640, 0, 640, 720),
    ...centredBlock(f, [
      { name: "label", placeholder: "Context", role: "label", lines: 1, style: { color: "muted" }, gap: show ? 24 : 16 },
      { name: "title", placeholder: "A short title for what the picture shows", role: show ? "statement" : "title", lines: show ? 3 : 4, tight: true },
      { name: "body", placeholder: "Two or three sentences that say what to notice in the picture and why it matters", role: "body", lines: 5, style: {}, gap: show ? 32 : 24, ...(show && { under: RATIO.show }) },
    ], scale, theme, sq, { x: 80, w, align: "left", mid: 360 }),
  ];
};
/** A section opener on a full-bleed panel: the number and the title as one block low on the slide (no gap between
 * them, r1 C30), one line under it; all in the background colour. */
const sectionPanel: Build = (f, theme, sq, scale = "talk") => {
  const block = centredBlock(f, [
    { name: "number", placeholder: "01", role: "display", lines: 1, style: { color: "bg" }, gap: 0 },
    { name: "title", placeholder: "Section title", role: "display", lines: 3, style: { color: "bg" }, gap: 16 },
    // On stage the line stays a step under the name by the recipe's focal ratio (the lead role starts at 44 over 104).
    { name: "subtitle", placeholder: "What this section covers", role: scale === "show" ? "body" : "lead", lines: 2, style: { color: "bg", weight: 500 }, gap: 32, under: RATIO[scale] },
  ], scale, theme, sq, { x: 80, w: 1080, align: "left", mid: 360 });
  return [rect("panel", 0, 0, 1280, 720, "text"), ...block];
};
/** The last slide of a talk or read deck: the sentence to remember (statement role), a rule, then the who / what / when
 * rows (who in the body role at weight 600, what in the body role, when muted right); the contact, if any, in the
 * foot band. */
const closingPage: Build = (f, theme, sq, scale = "talk", recipe, room) => {
  // A closing with no rows draws no rules: its message and its contact.
  const rows = !filled(f) || Object.entries(f).some(([k, v]) => /^(?:who|step|when)-\d/.test(k) && v.trim()), n = rows ? count(f, /^(?:who|step|when)-(\d+)/, 1, 3) : 0;
  const msg = valueOf(f, "message", "The one sentence the audience should leave with");
  // The message in the statement role on two lines, else the title role on three, else smaller (not in a shown deck).
  const opts = [...roleLadder("statement", scale, hangulIn(msg)).map((z) => ({ st: roleStyle("statement", scale, hangulIn(msg)), z, l: 2 })), ...[...roleLadder("title", scale, hangulIn(msg)), ...(scale === "show" ? [] : [40, 36, 32])].map((z) => ({ st: roleStyle("title", scale, hangulIn(msg)), z, l: 4 }))];
  const steps = range(n).map((i) => f[`step-${i + 1}`] ?? ["What they do next", "The decision we need", "When we meet again"][i]);
  const whens = range(n).map((i) => f[`when-${i + 1}`] ?? "");
  const bs = roleStyle("body", scale, hangulIn(...steps)), ls = roleStyle("lead", scale, hangulIn(...steps));
  // The rows in the lead role when every step keeps to a line, else the body role; all of it above the foot band.
  // A row as tall as its tallest part: the step, its who or its when (each up to two lines).
  const whos = range(n).map((i) => f[`who-${i + 1}`] ?? "");
  const rowAt = (z: number, st: Style) => !n ? 0 : Math.max(...([[steps, 640], [whens, 240], [whos, 208]] as [string[], number][]).map(([ts, w]) => Math.ceil(Math.min(2, most(ts.map((t) => t || "x"), z, w, faceOf(theme, st))) * z * koLh(ts, st.lh ?? 1.2)))) + 24;
  // Everything inside the room: a box given (insertComponent h, r3: the closing ran 45px past y 620), else y 72–632.
  const avail = room && filled(f) ? room : 560;
  const mhOf = (o: { st: Style; z: number; l: number }) => Math.ceil(Math.min(o.l, most([msg], o.z, 1080, faceOf(theme, o.st))) * o.z * (o.st.lh ?? 1.2)) + 4;
  const least = n * rowAt(roleLadder("body", scale, hangulIn(...steps)).at(-1)!, bs);
  const fitting = opts.filter((o) => most([msg], o.z, 1080, faceOf(theme, o.st, wideOf(sq, "message"))) <= o.l);
  const mo = fitting.find((o) => mhOf(o) + 48 + least <= avail) ?? fitting.at(-1) ?? opts.at(-1)!;
  const m = { st: mo.st, size: mo.z };
  const mh = mhOf(mo);
  const fitsRows = (z: number, st: Style) => mh + 48 + n * rowAt(z, st) <= avail;
  const stepSize = filled(f) ? (roleLadder("lead", scale, hangulIn(...steps)).find((z) => steps.every((t) => fits(t, z, 640, 1, faceOf(theme, ls))) && fitsRows(z, ls))
    ?? [...roleLadder("body", scale, hangulIn(...steps)), ...(recipe ? [] : [20, 18, 16])].find((z) => fitsRows(z, bs)) ?? 16) : 28;
  const sst = stepSize >= ls.size! - 8 && stepSize >= roleLadder("lead", scale, true).at(-1)! ? ls : bs;
  // Given a room (insertComponent h), the rows open up to fill it under the message.
  const whenW = 240, rowH = rowPitch(n, room && filled(f) ? room - mh - 40 : undefined, rowAt(stepSize, sst), rowAt(stepSize, sst) - 24, stepSize);
  const wst = roleStyle("body", scale, hangulIn(...whens), { color: "muted", align: "right" });
  const whenSize = Math.min(stepSize, sizeFor(whens.map((w) => w || "x"), roleLadder("body", scale, hangulIn(...whens)), whenW, 1, faceOf(theme, wst)));
  const who = roleStyle("body", scale, true, { weight: 600 });
  const block = mh + (n ? 40 + n * rowH : 0), top = Math.max(72, snap(360 - block / 2)), ruleY = top + mh + 40;
  return [
    text("message", 80, top, 1080, mh, "The one sentence the audience should leave with", { ...m.st, size: m.size }),
    ...(n ? [line("rule", 80, ruleY, 1120, 0, "text", 2)] : []),
    ...range(n).flatMap((i) => [
      text(`who-${i + 1}`, 80, ruleY + 8 + i * rowH, 208, rowH - 16, ["Team", "Owner", "Everyone"][i], { ...who, size: Math.min(who.size!, stepSize) }, { verticalAlign: "middle" }),
      text(`step-${i + 1}`, 320, ruleY + 8 + i * rowH, 640, rowH - 16, ["What they do next", "The decision we need", "When we meet again"][i], { ...sst, size: stepSize }, { verticalAlign: "middle" }),
      text(`when-${i + 1}`, 1200 - whenW, ruleY + 8 + i * rowH, whenW, rowH - 16, "Date", { ...wst, size: whenSize }, { verticalAlign: "middle" }),
      line(`rule-${i + 1}`, 80, ruleY + (i + 1) * rowH, 1120, 0, "muted", 1),
    ]),
    ...(f.contact?.trim() || !filled(f) ? [footLine("contact", 80, 960, "name@company.com", scale, f.contact)] : []),
  ];
};
/** Most a report page's bullets open their line spacing to (r3 B1: a bullets-only body stopped at 58% of the page). */
export const BULLET_LH_MAX = 1.8;
/** A report page's body line height: 1.6, opened toward its room up to BULLET_LH_MAX (bullets at a 32px indent). */
const bodyLh = (value: string | undefined, room: number, st: Style, theme?: Theme) => {
  if (!value?.trim()) return 1.6;
  const lines = value.split("\n").reduce((n, l) => n + textLines(l, st.size!, (1120 - 32) * 0.94, faceOf(theme, st)), 0);
  return Math.min(BULLET_LH_MAX, Math.max(1.6, Math.floor(((room - 4) / (lines * st.size!)) * 100) / 100));
};
/** A Korean report page: the page head (section label, topic title, head message in the text colour), a rule and the
 * body (larger when a few short findings), or a ruled table in the body's place, or nothing there (a body layout
 * inserted at y 244 brings its own top rule: the page's would double it, r1 B8); the source in the foot band. */
const reportPage: Build = (f, theme, sq, scale = "read") => {
  // The body in the body role (r2 B3: a few short findings in the lead role read as loud as the head message); several
  // lines become 개조식 bullets when the insert is finished (finishInsert).
  const bs = roleStyle("body", scale, hangulIn(f.body));
  const table = !!f.table?.trim(), body = !filled(f) || !!f.body?.trim();
  const head = pageHead(f, "title", "headline", scale, theme, sq), ruleY = Math.max(220, head.end + 12);
  return [
    ...readFurniture("read"),
    ...head.els,
    ...(table ? [{ ...ruledTable(), y: ruleY + 24 }] : body ? [
      line("rule", 80, ruleY, 1120, 0, "text", 2),
      text("body", 80, ruleY + 24, 1120, BODY_END - ruleY - 24, "First finding, in a line\nSecond finding, with its figure\nThird finding", { ...bs, lh: bodyLh(f.body, BODY_END - ruleY - 24, bs, theme) }),
    ] : []),
    footSource("read", f.source),
  ];
};
/** Names and credentials without photos: up to three columns a row (two rows from four people), each a rule, the name
 * in the lead role at weight 700 and its credentials in the body role, muted. */
function teamList(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk"): Element[] {
  const n = filled(f) ? count(f, /^(?:name|credential)-(\d+)/, 2, 6) : 3, per = n <= 3 ? n : Math.ceil(n / 2), rows = Math.ceil(n / per), { xs, w } = columns(per, 48);
  const names = range(n).map((i) => f[`name-${i + 1}`] ?? ["Name Surname", "Name Surname", "Name Surname"][i % 3]);
  const creds = range(n).map((i) => f[`credential-${i + 1}`] ?? (filled(f) ? "" : "Role · past work in one or two lines"));
  const ns = roleStyle("lead", scale, hangulIn(...names), { weight: 700 }), cs = roleStyle("body", scale, hangulIn(...creds), { color: "muted" });
  const nz = sizeFor(names, roleLadder("lead", scale, hangulIn(...names)), w, 1, faceOf(theme, ns, wideOf(sq, "name-#")));
  const cz = sizeFor(creds.map((c) => c || "x"), roleLadder("body", scale, hangulIn(...creds)), w, 3, faceOf(theme, cs, wideOf(sq, "credential-#")));
  const nh = Math.ceil(Math.min(2, most(names, nz, w, faceOf(theme, ns))) * nz * koLh(names, ns.lh ?? 1.2)) + 4, ch = creds.some(Boolean) ? Math.ceil(Math.min(4, most(creds, cz, w, faceOf(theme, cs))) * cz * koLh(creds, cs.lh ?? 1.4)) + 4 : 0;
  const cell = 16 + nh + (ch ? 8 + ch : 0), gapY = 40, top = centred(rows * cell + (rows - 1) * gapY, 184);
  return range(n).flatMap((i) => {
    const x = xs[i % per], y = top + Math.floor(i / per) * (cell + gapY);
    return [
      line(`rule-${i + 1}`, x, y, w, 0, "text", 2),
      text(`name-${i + 1}`, x, y + 16, w, nh, "Name Surname", { ...ns, size: nz }),
      ...(creds[i] ? [text(`credential-${i + 1}`, x, y + 16 + nh + 8, w, ch, "Role · past work in one or two lines", { ...cs, size: cz })] : []),
    ];
  });
}
/** Two or three tiers side by side (layouts.md: tier-1..3, price, includes-n, recommended): the tier's name (lead role,
 * weight 700), its price as the focal figure (unit at half size), what it includes (body role, muted, one line each); the
 * recommended tier framed by a rule with its price in the accent (never an accent fill). */
function pricing(f: Fill, theme?: Theme, sq?: Squeeze, scale: ScaleId = "talk", _recipe?: string, room?: number): Element[] {
  const n = count(f, /^(?:tier|price|includes)-(\d+)/, 2, 3), { xs, w } = columns(n, 32), on = lit(f, "recommended", n, 0);
  const plans = range(n).map((i) => f[`tier-${i + 1}`] ?? ["Starter", "Team", "Business"][i]);
  const prices = range(n).map((i) => f[`price-${i + 1}`] ?? ["$0", "$12", "$24"][i]);
  const bodies = range(n).map((i) => f[`includes-${i + 1}`] ?? (filled(f) ? "" : "What it includes\nOne line each"));
  const ps = roleStyle("lead", scale, hangulIn(...plans), { weight: 700 }), pz = sizeFor(plans, [...roleLadder("lead", scale, hangulIn(...plans)).slice(scale === "read" ? -1 : 0), ...roleLadder("body", scale, hangulIn(...plans))], w - 48, 1, faceOf(theme, ps, wideOf(sq, "tier-#")));
  const num = faceOf(theme, number(), wideOf(sq, "price-#"));
  // The prices are the slide's figures: the display role, as large as the widest fits with its unit at half size (r6 C8:
  // counted with the unit at full size they stopped at the title's 56px and tied with it); `size` caps them. A price in
  // words ("문의") is one line at a plain estimate.
  // A read page's prices stay under its scale's largest figures (its head message is 28px): 64px, the hero role's smallest, at most.
  const cap = Math.min(scale === "read" ? 64 : Infinity, capOf(f) ?? Infinity), vl = [...new Set([...roleLadder("display", scale, false), 80, 72, 64, 56, 48, 44, 40])].filter((z) => z <= cap).sort((a, b) => b - a);
  const wide = vl.filter((z) => prices.every((p) => numberWidth(p, z, num) <= (w - 48) * 0.94 && (figureParts(p) || plainEm(p) * z <= w - 48)));
  const bs = roleStyle("body", scale, hangulIn(...bodies), { color: "muted" }), bfc = faceOf(theme, bs, wideOf(sq, "includes-#")), bz0 = sizeFor(bodies.map((b) => b || "x"), roleLadder("body", scale, hangulIn(...bodies)), w - 48, 6, bfc);
  const ph = Math.ceil(Math.min(3, most(plans, pz, w - 48, faceOf(theme, ps))) * pz * koLh(plans, ps.lh ?? 1.2)) + 4, pad0 = on ? 24 : 16;
  const linesAt = (z: number) => Math.min(6, Math.max(...bodies.map((b) => b.split("\n").reduce((t, l) => t + textLines(l, z, w - 48, bfc), 0))));
  const plan = (bz: number, vz: number) => { const vh = Math.ceil(vz * 1.2) + 4, bh = bodies.some(Boolean) ? Math.ceil(linesAt(bz) * bz * koLh(bodies, bs.lh ?? 1.4)) + 4 : 0; return { bz, bh, vz, vh, h: pad0 + ph + 12 + vh + (bh ? 16 + bh : 0) + pad0 }; };
  // Long lists under the prices take the room first from the prices' size, then from their own.
  const last = roleLadder("body", scale, hangulIn(...bodies)).at(-1)!, tall = room ?? (filled(f) ? 448 : Infinity), widest = wide.length ? wide : [vl.at(-1) ?? Math.max(24, Math.floor(cap))];
  const P0 = [bz0, last].flatMap((b) => widest.map((v) => plan(b, v))).find((p) => p.h <= tall) ?? plan(last, widest.at(-1)!);
  // Given a room (under its title, insertComponent h): what each tier includes steps up toward the tier's name while it
  // takes no more lines, then the tiers open up.
  const ups = room && filled(f) && bodies.some(Boolean) ? [...new Set([...roleLadder("body", scale, hangulIn(...bodies)), ...roleLadder("lead", scale, hangulIn(...bodies))])].filter((z) => z > P0.bz && z <= pz && linesAt(z) <= linesAt(P0.bz)).sort((a, b) => a - b) : [];
  const P = room ? fitPlan([P0, ...ups.map((z) => plan(z, P0.vz))], room) : P0, { bz, bh, vz, vh } = P;
  const air = room && filled(f) && on ? Math.max(0, Math.min(32, Math.floor((room - P.h) / 4))) : 0, pad = pad0 + air, gap = room && filled(f) ? Math.max(0, Math.min(16, Math.floor((room - P.h - 2 * air) / 4))) : 0;
  const inner = P.h + 2 * air + gap * (bh ? 2 : 1), top = centred(inner, 184), py = top + pad + ph + 12 + gap;
  return xs.flatMap((x, i) => [
    ...(i + 1 === on ? [{ ...at(`frame-${i + 1}`, x, top, w, inner), type: "shape", geometry: "roundRect", radius: 8, stroke: { color: "text", width: 2 } } as ShapeEl] : [line(`rule-${i + 1}`, x, top, w, 0, "text", 2)]),
    text(`tier-${i + 1}`, x + 24, top + pad, w - 48, ph, plans[i], { ...ps, size: pz }),
    unitText(text(`price-${i + 1}`, x + 24, py, w - 48, vh, ["$0", "$12", "$24"][i], number(vz, { lh: 1.2, ...(i + 1 === on ? { color: "accent1" } : {}) }))),
    ...(bodies[i] ? [text(`includes-${i + 1}`, x + 24, py + vh + 16 + gap, w - 48, bh, "What it includes", { ...bs, size: bz })] : []),
  ]).concat(filled(f) ? [] : [footSource(scale)]);
}
/** A hero tile and four tiles (2 × 1, two 1 × 1, a 4 × 1 band), each title in the lead role over its line in the body
 * role (the hero's in the title role), the rows as tall as their text needs and the whole in y 168–640: the sizes step
 * down together until it fits. The first small tile is in the accent. */
function bento(f: Fill, theme?: Theme, _sq?: Squeeze, scale: ScaleId = "talk", recipe?: string): Element[] {
  const t = (k: string, d: string) => f[k] ?? (filled(f) ? "" : d);
  const tiles = range(4).map((i) => ({ title: t(`tile-${i + 1}-title`, ["Second point", "Third", "Fourth", "Fifth point"][i]), body: t(`tile-${i + 1}-body`, "A short line") }));
  const hero = { title: t("hero-title", "The main thing, in a few words"), body: t("hero-body", "One or two sentences about it") };
  // Past the roles' smallest, long text steps on to 20 and 18 in a deck without a recipe (a recipe's minimum is the floor).
  const more = recipe ? [] : [20, 18];
  const ht = roleLadder("title", scale, true), lt = [...roleLadder("lead", scale, true), ...more], bt = [...roleLadder("body", scale, true), ...more];
  // Each text by its own face (the hero's title in the heading face: r4, measured in the body face it was given a line too
  // few once boxes stopped counting the 6% margin).
  const H = (texts: string[], size: number, w: number, lh: number, max: number, st: Style = body(size)) => texts.some(Boolean) ? Math.ceil(Math.min(max, most(texts.filter(Boolean), size, w, faceOf(theme, { ...st, size }))) * size * koLh(texts, lh)) + 4 : 0;
  const plan = (k: number) => {
    const hs = ht[Math.min(k, ht.length - 1)], ls = lt[Math.min(k, lt.length - 1)], bs = bt[Math.min(k, bt.length - 1)];
    const tileH = (ids: number[], w: number) => 40 + Math.max(...ids.map((i) => H([tiles[i].title], ls, w - 48, 1.2, 2, lead(ls)) + (tiles[i].body ? 8 + H([tiles[i].body], bs, w - 48, 1.55, 3) : 0)));
    const r1 = Math.max(120, tileH([0], 504)), r2 = Math.max(120, tileH([1, 2], 220)), r3 = Math.max(104, tileH([3], 1072));
    const heroH = 48 + H([hero.title], hs, 488, 1.2, 5, title(hs)) + (hero.body ? 12 + H([hero.body], bs, 488, 1.55, 4) : 0);
    return { hs, ls, bs, r1: Math.max(r1, heroH - r2 - 16), r2, r3 };
  };
  let k = 0, P = plan(0);
  while (P.r1 + P.r2 + P.r3 + 32 > 472 && k < 8) P = plan(++k);
  const y1 = 168, y2 = y1 + P.r1 + 16, y3 = y2 + P.r2 + 16, heroBottom = y2 + P.r2;
  const cell = (i: number, x: number, y: number, w: number, h: number, fill: string) => {
    const on = fill === "accent1" ? { color: "bg" } : {}, th = H([tiles[i].title], P.ls, w - 48, 1.2, 2, lead(P.ls));
    return [
      rect(`tile-${i + 1}`, x, y, w, h, fill, { radius: 8 }),
      ...(tiles[i].title ? [text(`tile-${i + 1}-title`, x + 24, y + 24, w - 48, th, tiles[i].title, lead(P.ls, { lh: 1.2, ...on }))] : []),
      ...(tiles[i].body ? [text(`tile-${i + 1}-body`, x + 24, y + 24 + th + 8, w - 48, h - 40 - th - 8, tiles[i].body, body(P.bs, on))] : []),
    ];
  };
  const hth = H([hero.title], P.hs, 488, 1.2, 5, title(P.hs));
  return [
    rect("hero", 80, y1, 552, heroBottom - y1, "surface", { radius: 8 }),
    text("hero-title", 112, y1 + 24, 488, hth, hero.title, title(P.hs, { lh: 1.2 })),
    // The hero's body on any tile text's top it would sit a few px from (lint near-align), else where it falls.
    ...(hero.body ? (() => {
      const tops = [y2, y2 + 24, ...[[1, y2], [2, y2]].map(([i, y]) => y + 24 + H([tiles[i].title], P.ls, 220, 1.2, 2, lead(P.ls)) + 8)];
      let hy = y1 + 24 + hth + 12;
      const near = tops.find((t) => Math.abs(hy - t) <= 6);
      if (near !== undefined) hy = near;
      return [text("hero-body", 112, hy, 488, heroBottom - 24 - hy, hero.body, body(P.bs))];
    })() : []),
    ...cell(0, 648, y1, 552, P.r1, "accent1"), ...cell(1, 648, y2, 268, P.r2, "surface"), ...cell(2, 932, y2, 268, P.r2, "surface"), ...cell(3, 80, y3, 1120, P.r3, "surface"),
  ];
}
/** A longer quote's size: the title role's, then 40, 36 and 32 (not in a shown deck), the largest that keeps it to four lines. */
function quoteSize(q: string, scale: ScaleId, theme?: Theme) {
  const st = roleStyle("title", scale, hangulIn(q)), l = [...roleLadder("title", scale, hangulIn(q)), ...(scale === "show" ? [] : [40, 36, 32])];
  return l.find((z) => most([q], z, 1024, faceOf(theme, st)) <= 4) ?? l.at(-1)!;
}
const CALLOUT_PREVIEW = [
  rect("panel", 80, 216, 1120, 320, "text", { radius: 4 }),
  text("heading", 128, 248, 1024, 176, "The one thing to remember, said in a sentence", title(56, { color: "bg", lh: 1.2 }), { verticalAlign: "bottom" }),
  text("body", 128, 440, 1024, 80, "One sentence on why it matters", body(24, { color: "bg", lh: 1.2 })),
];
const QUOTE_PREVIEW = [
  text("mark", 56, 240, 112, 264, "“", display(200, { color: "accent1", tracking: 0, lh: 0.8 })),
  text("quote-text", 176, 296, 1024, 176, "The exact words, as the person said them, kept short enough to read aloud", title(48, { lh: 1.2 })),
  line("rule", 176, 520, 40, 0, "text", 2),
  text("attribution", 232, 504, 968, 64, "Name, role", body(24, { color: "muted", lh: 1.2 })),
];
/** A text's width in em by the plain estimate lint uses to call it wrapping (a Hangul syllable 0.95, anything else 0.55). */
const plainEm = (t: string) => [...t].reduce((w, ch) => w + (HANGUL.test(ch) ? 0.95 : 0.55), 0);
const TABLE_OPTS = ["table-emphasis", "table-columns", "table-align", "focus"];
const METRIC_OPTS: DefOpts = { slots: ["focus", "title", "size", "variant"], twoTone: /^label-\d+$/, required: ["metric-1"], centre: "body", heads: ["title"] };
export const BUILTIN_COMPONENTS: Component[] = [
  // ---- whole-slide layouts: the deck's skeleton (open, turn, prove, close) ----
  def("cover", "Cover", "title set large and low, subtitle, hairline, meta lines; image: a photo behind it all, under a scrim", [
    // Tall enough for the label role of a shown deck (32px, Hangul line height 1.4), still in the head band (y ≤ 64),
    // its line centred where a read deck's 16px label has always sat (y 30–52).
    text("label", 80, 16, 1120, 48, "Event or series name", label(), { verticalAlign: "middle" }),
    text("title", 80, 136, 1080, 376, "A title that says\nwhat this is about", display(112), { verticalAlign: "bottom" }),
    text("subtitle", 80, 528, 960, 100, "One line on who it is for and why now", lead(28, { weight: 500, color: "muted" })), // room for a second line
    line("rule", 80, 636, 1120, 0, "text", 1),
    text("meta-left", 80, 652, 560, 24, "Presenter, team", label(16, { color: "text" })),
    text("meta-right", 640, 652, 560, 24, "Month 2027", label(16, { color: "text", align: "right" })),
  ], { kind: "slide", required: ["title"], imageSlots: ["image"], ties: { rule: ["meta-left", "meta-right"] }, fit: { title: [64, 56, 48], subtitle: [24, 22] },
    // The meta row is a credit (presenter, date): the caption role, small in every deck.
    roles: { label: "label", title: "display", subtitle: "lead", "meta-left": "caption", "meta-right": "caption" },
    variants: { show: { build: showCover, slots: ["label"], roles: { title: "display", subtitle: "lead", label: "label" } } } }),
  def("cover-image", "Cover with image", "cover with an image filling the right half", [
    image("image", 720, 0, 560, 720),
    text("label", 80, 16, 560, 48, "Event or series name", label(), { verticalAlign: "middle" }),
    text("title", 80, 120, 576, 376, "A title that says what this is about", display(80), { verticalAlign: "bottom" }),
    // Three lines of the talk lead role's smallest (28px × 1.4 × 3 = 118) above the rule at y 636.
    text("subtitle", 80, 508, 576, 124, "One line on who it is for", lead(24, { weight: 500, color: "muted" })),
    line("rule", 80, 636, 576, 0, "text", 1),
    text("meta-left", 80, 652, 576, 24, "Presenter · Month 2027", label(16, { color: "text" })),
  ], { kind: "slide", required: ["title"], ties: { rule: ["meta-left"] }, roles: { label: "label", title: "display", subtitle: "lead", "meta-left": "caption" },
    // Past the role's smallest size a long title steps on in the title role (a half-width cover), a subtitle to 22.
    fit: { title: [64, 56, 48, 44], subtitle: [24, 22] } }),
  adaptive("statement", "Statement", "one claim at display size, centred when short, else on the left; label above, one supporting line", statementBuild,
    // The supporting line is the lead role in shown and talk decks (rules.json type.support.min), the body role in read decks.
    { kind: "slide", required: ["claim"], slots: ["accent", "size"], roles: { label: "label", claim: "statement", support: "lead" }, variants: { show: { build: showStatement, slots: ["label", "support", "accent", "size"], roles: { label: "label", claim: "statement", support: "lead" } },
      read: { build: statementBuild, slots: ["accent", "size"], roles: { label: "label", claim: "statement", support: "body" } } }, foot: true }),
  adaptive("split-image", "Image half", "image fills the right half (bleed), or variant inset: inside the margins so page furniture stays readable; title and short text left", splitImage,
    { kind: "slide", required: ["title"], slots: ["variant", "size"], centre: "slide", leading: /^title$/ }),
  adaptive("section", "Section", "section opener on the slide background; big number in the accent; up to three next items (those left out go)", (f) => [
    text("number", 80, 96, 400, 136, "01", number(128, { color: "accent1" })),
    text("title", 80, 304, 1080, 200, "Section title", display(96), { verticalAlign: "bottom" }),
    line("rule", 80, 536, 1120, 0, "text", 1),
    // What the section covers, on the grid's three columns under the rule (the first at the title's left edge).
    ...columns(3, 48).xs.slice(0, count(f, /^next-(\d+)/, 0, 3)).map((x, i) => text(`next-${i + 1}`, x, 560, 341, 72, ["What comes first", "What comes next", "Where it ends"][i], body(22, { color: "muted" }))),
  ], { kind: "slide", fit: { title: [96, 80, 64, 56] }, variants: { show: { build: showSection, slots: ["number"], roles: { number: "body", title: "display" } } } }),
  adaptive("section-panel", "Section divider", "louder section opener on a full-bleed panel: the recipe's section colour (accent1 in a pitch deck, else the text colour); number, title, one line", sectionPanel,
    { kind: "slide", required: ["title"] }),
  adaptive("closing", "Closing", "last slide: the sentence to remember, then one to three who / what / when rows; contact optional", closingPage,
    { kind: "slide", required: ["message"], centre: "slide", leading: /^message$/ }),
  // The body area starts at y 244 (table-clean's default place); a few short findings take larger type. Filled with a
  // table (tab-separated), the ruled table takes the body's place and the rule under the head message goes: the table's
  // own 2px header rule would sit just below it and read as a double line.
  adaptive("report-page", "Report page", "Korean report/IR page: section label, optional deck-name, topic title, head message, body (several lines are set as 개조식 bullets, one as prose), or fill \"table\" with tab-separated rows for a ruled table there (table-emphasis: the column framed, 1 = first; table-columns: relative widths \"2,3,3,4\"; table-align: \"left,right,right\"); source, page number. The body area is x 80, y 244 (36px under a two-line head), w 1120, h 388 (to y 632). Leave body and table out and the page draws no rule under its head: a spec-list, comparison, metric-grid, table-clean, process or timeline inserted next fills the body area by itself and its own top rule is the page's (pass y 244 and h 388 to place it yourself; a chart: x 80, y 244, w 1120, h 388). With body filled, a metric-grid (or row layout, or a chart added with no y or h) shares the body area with the bullets: figures on top, bullets under them, in either order (the summary page: head message, figures, bullets). A page whose body was filled keeps its rule: deleting the body leaves it — delete \"rule\" too", reportPage,
    { kind: "slide", slots: ["table", ...TABLE_OPTS], required: ["title"] }),
  def("screenshot", "Screenshot", "a real product screen large on a surface band, cropped at the foot", [
    text("title", 80, 56, 760, 120, "What this screen lets you do", title(44, { lh: 1.1 })),
    text("caption", 880, 56, 320, 128, "One line on what to look at", caption(18)),
    rect("band", 0, 192, 1280, 528, "surface"),
    image("image", 160, 224, 960, 496, { radius: 12, stroke: { color: "muted", width: 1 } }),
  ], { kind: "slide", required: ["title"], roles: { title: "title", caption: "body" } }),
  // ---- body layouts, under a slide title ----
  adaptive("metric-grid", "Numbers", "two or three key numbers over hairlines, each with what it measures; source (numbers as large as the widest allows); variant lead: the lit one large on the left, the others beside it", (f, theme, sq, scale, _r, room) => metricGrid(f, undefined, theme, sq, scale, room), METRIC_OPTS),
  adaptive("metric-grid-2", "Two numbers", "two key numbers", (f, theme, sq, scale, _r, room) => metricGrid(f, 2, theme, sq, scale, room), METRIC_OPTS),
  adaptive("metric-grid-4", "Four numbers", "four key numbers: one row when every label is one short line and the row fills its room, else 2 × 2", (f, theme, sq, scale, _r, room) => metricGrid(f, 4, theme, sq, scale, room), METRIC_OPTS),
  // A ruled table for figures: header over a 2px rule, hairlines between rows, figure columns right; filled from
  // tab-separated text, it takes the rows and columns given. At y 244, under a report-page's head message too.
  adaptive("table-clean", "Table", "a ruled table for figures: fill \"table\" with tab-separated rows (first row the header; a last row starting 합계/Total is set as a total); columns as wide as their text needs, or table-columns (relative widths \"2,3,3,4\"); focus lights a row (its number, 1 = the first under the header, or its first cell); table-emphasis frames a column (1 = first: the current period); table-align \"left,right,right\"; h opens the rows to fill that height (up to 88px a row; a short table then steps its body type up so its rows reach the box); source in the foot band; on a report page use its own table slot instead", (f, _t, _s, scale = "talk") => [
    ruledTable(), ...(f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []),
  ], { required: ["table"], slots: TABLE_OPTS }),
  adaptive("chart-focus", "Chart with takeaway", "bar chart with one highlighted category beside its takeaway: fill \"chart\" with tab-separated rows (header: label, series names; then category and values) and focus (the category lit, its name or number, default the last; with several series the series lit, its name, default the last: the current period); unit (over the chart: left out, the unit every series header gives in brackets, none for no line), note and source optional", chartFocus,
    { required: ["takeaway", "chart"], slots: ["chart", "focus", "unit"], keep: /^unit$/,
      variants: { show: { build: chartFocusShow, slots: ["unit", "chart", "focus"], roles: { takeaway: "title", unit: "caption", source: "caption" } } } }),
  adaptive("chart-pair", "Two charts", "two small charts side by side on one measure (shares, counts): chart-1 and chart-2 take tab-separated rows as chart does, chart-1-title and chart-2-title name each, focus-1 / focus-2 the bar lit in each; one value scale and aligned plots, so equal values draw at equal lengths; unit and source optional", chartPair,
    { required: ["chart-1", "chart-2"], slots: ["chart-1", "chart-2", "focus-1", "focus-2", "unit", "title"], foot: true }),
  adaptive("bento", "Bento", "feature or results summary: a hero tile and four tiles, one in the accent", bento, { required: ["hero-title"], centre: "body" }),
  adaptive("label-list", "Label and list", "heading left, two to four parallel points right", labelList, { fit: { heading: [56, 48, 44, 40, 36, 32] }, required: ["heading"], centre: "body" }),
  // Step and year numbers at display size above the track (64px only in the tighter short-text variant), the row a
  // little below the middle of the space under the title.
  adaptive("process", "Steps", "two to four steps in order, numbered; focus: the step lit in the accent (1 = first, 0 = none); step-N-body optional", processLayout,
    { slots: ["focus", "title", "variant"], keep: /^num-\d+$/, required: ["step-1"], foot: true, centre: "body", heads: ["title"] }),
  adaptive("timeline-years", "Timeline", "two to five years, dates or quarters (\"26 Q3\") on an axis, the current span marked (current: its item, 1 = first, 0 = none), or with now (its label, e.g. 지금) and now-at (the item it follows) a now marker between two", timelineLayout,
    { slots: ["now", "now-at", "current", "title", "variant"], aliases: Object.fromEntries(range(4).map((i) => [`date-${i + 1}`, [`year-${i + 1}`]])), required: ["year-1"], foot: true, centre: "body", heads: ["title"] }),
  // Two to four people: a column each; with fewer, taller photos.
  adaptive("team", "Team", "two to four people: photo, name, role", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:photo|name|role)-(\d+)/, 2, 4), { xs, w } = columns(n, 32), ph = n === 4 ? 256 : 288, y = n === 4 ? 192 : 184;
    const names = range(n).map((i) => f[`name-${i + 1}`] ?? "Name Surname"), roles = range(n).map((i) => f[`role-${i + 1}`] ?? "Role, one line");
    const ns = roleStyle("lead", scale, hangulIn(...names)), rs = roleStyle("body", scale, hangulIn(...roles), { color: "muted" });
    const nz = sizeFor(names, roleLadder("lead", scale, hangulIn(...names)), w, 1, faceOf(theme, ns, wideOf(sq, "name-#"))), rz = sizeFor(roles, roleLadder("body", scale, hangulIn(...roles)), w, 2, faceOf(theme, rs, wideOf(sq, "role-#")));
    const nh = Math.ceil(Math.min(2, most(names, nz, w, faceOf(theme, ns))) * nz * koLh(names, ns.lh ?? 1.2)) + 4, rh = Math.ceil(Math.min(3, most(roles, rz, w, faceOf(theme, rs))) * rz * koLh(roles, rs.lh ?? 1.4)) + 4;
    const pic = Math.min(ph, 648 - y - 16 - nh - 8 - rh);
    return xs.flatMap((x, i) => [
      image(`photo-${i + 1}`, x, y, w, pic, { radius: 8 }),
      text(`name-${i + 1}`, x, y + pic + 16, w, nh, "Name Surname", { ...ns, size: nz }),
      text(`role-${i + 1}`, x, y + pic + 16 + nh + 8, w, rh, "Role, one line", { ...rs, size: rz }),
    ]);
  }, { required: ["name-1"], centre: "body" }),
  // Names and credentials, no photos (pitch: "use photos or a names-and-credentials list"): two to six people in two
  // columns, the name in the lead role over its credentials in the body role, on hairlines.
  adaptive("team-list", "Team list", "two to six people without photos: name-N (name and role) over credential-N lines (track record); two columns on hairlines", teamList,
    // Its preview draws three; an insert takes up to six (r3 C4: the listing said name-1…3, layouts.md 1..6).
    { required: ["name-1"], centre: "body", slots: [3, 4, 5].flatMap((i) => [`name-${i + 1}`, `credential-${i + 1}`]) }),
  def("quote-portrait", "Quote with portrait", "quotation beside the speaker's photo", [
    image("photo", 0, 0, 448, 720),
    text("quote-text", 528, 96, 672, 432, "The exact words, as the person said them, short enough to read aloud", title(44, { lh: 1.2 }), { verticalAlign: "bottom" }),
    line("mark", 528, 564, 48, 0, "accent1", 4),
    text("attribution", 528, 584, 672, 88, "Name\nRole, organisation", body(20, { color: "muted" })),
  ], { kind: "slide", required: ["quote-text"], roles: { "quote-text": "title", attribution: "body" }, twoTone: /^attribution$/ }),
  adaptive("image-full", "Full image", "image across the slide above a caption band: the caption (the slide's words, in the body role; size sets them larger, up to the title role on one line) and an optional credit right", (f, theme, sq, scale = "talk") => {
    const cap = valueOf(f, "caption", "What and where this is"), cs = roleStyle("body", scale, hangulIn(cap), { color: "text" });
    // The credit's box is as wide as its longest line needs on one line (half the band at most) and the caption takes the
    // rest, a 40px gap between them (r6 A10: a 280px credit box wrapped an ordinary credit, and widened by hand it ran over
    // an 840px caption box whose caption was short).
    const cls = roleStyle("caption", scale, hangulIn(f.label), { align: "right", color: "muted" }), credit = f.label?.trim() ?? "";
    const lw = !filled(f) ? 280 : credit ? Math.min(540, Math.max(160, Math.ceil(Math.max(...credit.split("\n").map((l) => numberWidth(l, cls.size!, faceOf(theme, cls, wideOf(sq, "label"))))) / 0.94) + 16)) : 0;
    const cw = !filled(f) ? 840 : lw ? 1120 - lw - 40 : 1120;
    // `size` sets a caption that is the slide's only words larger than body text, on one line (r7 A23).
    const bodies = roleLadder("body", scale, hangulIn(cap)), ups = ["title", "lead"].flatMap((r) => roleLadder(r, scale, hangulIn(cap))).filter((z) => z > bodies[0] && z <= (capOf(f) ?? 0)), up = ups.find((z) => fits(cap, z, cw, 1, faceOf(theme, cs, wideOf(sq, "caption"))));
    const cz = up ?? sizeFor([cap], bodies, cw, 1, faceOf(theme, cs, wideOf(sq, "caption")));
    const lines = Math.min(2, most([cap], cz, cw, faceOf(theme, cs))), ch = Math.ceil(lines * cz * koLh([cap], cs.lh ?? 1.4)) + 4, band = ch + 32;
    return [
      image("image", 0, 0, 1280, 720 - band),
      text("caption", 80, 720 - band + 16, cw, ch, "What and where this is", { ...cs, size: cz }, { verticalAlign: "middle" }),
      ...(f.label?.trim() || !filled(f) ? [text("label", 1200 - lw, 720 - band + 16, lw, ch, "Credit or date", cls, { verticalAlign: "middle" })] : []),
    ];
  }, { kind: "slide", required: ["caption"], roles: { caption: "body", label: "caption" }, aliases: { credit: ["label"] }, slots: ["size"] }), // the label is the photo's credit
  adaptive("image-grid", "Image grid", "two or three examples, an image and caption each", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:image|caption|sub)-(\d+)/, 2, 3), { xs, w } = columns(n, 48);
    const caps = range(n).map((i) => f[`caption-${i + 1}`] ?? "Name of the example"), subs = range(n).map((i) => f[`sub-${i + 1}`] ?? (filled(f) ? "" : "What it shows, one line"));
    const ls = roleStyle("lead", scale, hangulIn(...caps)), cz = sizeFor(caps, roleLadder("lead", scale, hangulIn(...caps)), w, 2, faceOf(theme, ls, wideOf(sq, "caption-#")));
    const cl = Math.min(2, most(caps, cz, w, faceOf(theme, ls))), ch = Math.ceil(cl * cz * koLh(caps, ls.lh ?? 1.2)) + 4;
    const ss = smallRead(scale, hangulIn(...subs)), sh = subs.some(Boolean) ? Math.ceil(2 * ss.size! * koLh(subs, ss.lh ?? 1.35)) + 4 : 0;
    // The pictures take the room the captions leave above the foot band.
    const ih = Math.min(n === 3 ? 320 : 360, 640 - 176 - 16 - ch - (sh ? 8 + sh : 0));
    return xs.flatMap((x, i) => [
      image(`image-${i + 1}`, x, 176, w, ih),
      text(`caption-${i + 1}`, x, 176 + ih + 16, w, ch, "Name of the example", { ...ls, size: cz }),
      ...(subs[i] ? [text(`sub-${i + 1}`, x, 176 + ih + 16 + ch + 8, w, sh, "What it shows, one line", ss)] : []),
    ]);
  }, { required: ["caption-1"], centre: "body" }),
  adaptive("matrix-2x2", "2 × 2 matrix", "positioning on two axes; ours a larger accent dot; up to three others (those left out go); title: the slide's title over it", (f, theme, sq, scale = "talk", recipe) => {
    // Its own content title (r4 C3): the axes then span the room under it, every label kept on its anchor.
    const head = ownTitle(f, scale, theme, sq), top0 = head.length ? Math.max(168, underTitle(head)) : 168, Y = (y: number) => Math.round(top0 + ((y - 168) * (640 - top0)) / (640 - 168));
    // Quadrant and option labels in the body role (two lines where they need them).
    const bs = roleStyle("body", scale, true, { color: "muted" }), bz = bs.size!, line2 = Math.ceil(2 * bz * 1.55) + 4, line1 = Math.ceil(bz * 1.55) + 4;
    const qh = (t: string | undefined) => (t && !fits(t, bz, 240, 1, faceOf(theme, bs, wideOf(sq, "q#"))) ? line2 : line1);
    // Ours at weight 700 beside its accent dot. With a recipe in the body role: one text level under the slide title, as
    // the rest (a lead-size label came within 2× of a 48px title, lint weak-hierarchy); without one in the lead role (the
    // old check wants one text over 24px under a title).
    const ut = f["us-label"] ?? "Us", usRole: Role = recipe ? "body" : "lead", usBase = roleStyle(usRole, scale, true, { weight: 700 });
    const uz = [...roleLadder(usRole, scale, true), ...roleLadder("body", scale, true)].find((z) => fits(ut, z, 300, 1, faceOf(theme, usBase))) ?? roleLadder("body", scale, true).at(-1)!;
    const us = { ...usBase, size: uz }, ul = Math.min(2, most([ut], uz, 300, faceOf(theme, us))), uh0 = Math.ceil(ul * uz * 1.55) + 4, uy = Y(ul > 1 ? 360 : 330);
    // The label's top on the dot's when they would sit a few px apart (lint near-align).
    const uh = Math.abs(uh0 / 2 - 14) <= 6 ? 28 + Math.max(0, uh0 - 28) : uh0, ly = Math.abs(uy - Math.round(uh / 2) - (uy - 14)) <= 6 ? uy - 14 : uy - Math.round(uh / 2);
    return [
      ...head,
      line("x-axis", 160, Y(404), 960, 0, "muted", 1),
      line("y-axis", 640, top0, 0, 640 - top0, "muted", 1),
      text("x-label", 880, Y(404) + 8, 240, 24, "Axis label →", label(16, { align: "right" })),
      text("y-label", 656, top0, 200, 24, "↑ Axis label", label(16)),
      // The top two end where the "us" label starts; the bottom two end above the foot band.
      ...([[160, 184, "left"], [880, 184, "right"], [160, 640, "left"], [880, 640, "right"]] as const).map(([x, y, align], i) => {
        const h = qh(f[`q${i + 1}`]);
        return text(`q${i + 1}`, x, i < 2 ? Y(y) : y - h, 240, h, ["Quadrant one", "Quadrant two", "Quadrant three", "Quadrant four"][i], { ...bs, align, ...(h === line2 && { lh: 1.2 }) });
      }),
      dot("us", 796, uy - 14, 28, "accent1"),
      text("us-label", 836, ly, 300, uh, "Us", us, { verticalAlign: "middle" }),
      ...([[320, uy + 64], [440, Y(548)], [660, Y(480)]] as const).slice(0, count(f, /^item-(\d+)/, 0, 3)).flatMap(([x, y], i) => [
        dot(`item-${i + 1}`, x, y, 16, "text"),
        text(`item-${i + 1}-label`, x + 32, y + 8 - Math.round(line2 / 2), 200, line2, `Option ${["A", "B", "C"][i]}`, { ...bs, color: "text" }, { verticalAlign: "middle" }),
      ]),
    ];
  }, { slots: ["title"] }),
  // Two to four features against one to three options, the rows centred under the title (taller with fewer).
  adaptive("feature-matrix", "Feature comparison", "two to four features against us and up to two alternatives (● / –)", (f, theme, sq, scale = "talk", recipe) => {
    const n = count(f, /^(?:feature|mark)-(\d+)/, 2, 4), m = count(f, /^(?:head-|mark-\d+-)(\d+)$/, 1, 3);
    const feats = range(n).map((i) => f[`feature-${i + 1}`] ?? "First capability"), bs = roleStyle("body", scale, hangulIn(...feats));
    const rowAt = (z: number) => Math.max(n === 4 ? 80 : 96, Math.ceil(Math.min(3, most(feats, z, 400, faceOf(theme, bs, wideOf(sq, "feature-#")))) * z * koLh(feats, bs.lh ?? 1.4)) + 24);
    const fl = [...roleLadder("body", scale, hangulIn(...feats)), ...(recipe ? [] : [18, 16])];
    const fz = fl.find((z) => 76 + n * rowAt(z) <= 448) ?? fl.at(-1)!, row = rowAt(fz);
    const top = filled(f) ? centred(76 + n * row, 184) : 184, colW = 680 / m;
    const cx = (j: number) => 520 + j * colW + (colW - 200) / 2;
    return [
      // Column heads are read in a shown deck: the body role there, a label in a read one.
      text("head-feature", 80, top, 400, 48, "Feature", scale === "read" ? label(16) : roleStyle("body", scale, hangulIn(f["head-feature"]), { color: "muted" })),
      ...range(m).map((j) => text(`head-${j + 1}`, cx(j), top, 200, 48, ["Us", "Option A", "Option B"][j], { ...(scale === "read" ? label(16) : roleStyle("body", scale, hangulIn(f[`head-${j + 1}`]), { color: "muted" })), align: "center", ...(j === 0 && { color: "accent1", weight: 700 }) })),
      line("head-rule", 80, top + 56, 1120, 0, "text", 2),
      ...range(n).flatMap((i) => {
        const y = top + 56 + i * row + (row - 48) / 2;
        return [
          text(`feature-${i + 1}`, 80, top + 64 + i * row, 400, row - 16, ["First capability", "Second capability", "Third capability", "Fourth capability"][i], { ...bs, size: fz }, { verticalAlign: "middle" }),
          // Every mark one size (a row family); ours in the text colour, the others muted.
          ...range(m).map((j) => text(`mark-${i + 1}-${j + 1}`, cx(j), y, 200, Math.ceil(roleStyle("lead", scale, false).size! * 1.2) + 4, j === 0 || (i + j) % 2 ? "●" : "–", { ...bs, size: roleStyle("lead", scale, false).size!, align: "center", lh: 1.2, ...(j ? { color: "muted" } : { weight: 700 }) }, { verticalAlign: "middle" })),
          line(`rule-${i + 1}`, 80, top + 56 + (i + 1) * row, 1120, 0, "muted", 1),
        ];
      }),
    ];
  }, { required: ["feature-1"], centre: "body" }),
  // ---- kept from v1, set in the type roles ----
  adaptive("quote", "Quote", "a short quotation large under an accent quotation mark, who said it under it (a short one centred)", (f, theme, sq, scale = "talk") => {
    if (!filled(f)) return structuredClone(QUOTE_PREVIEW);
    const q = valueOf(f, "quote-text", ""), short = centres(q);
    const block = centredBlock(f, [
      // A short quote at the statement size; a longer one in the title role (the room under a title holds four lines).
      { name: "quote-text", placeholder: "The exact words", role: short ? "statement" : "title", lines: short ? 2 : 4, ...(!short && { style: { size: quoteSize(q, scale, theme) }, fixed: true }) },
      { name: "attribution", placeholder: "Name, role", role: "body", lines: 3, style: { color: "muted" }, gap: 32, under: RATIO[scale] },
    ], scale, theme, sq, short ? { x: 160, w: 960 } : { x: 176, w: 1024, align: "left" });
    const qt = block.find((e) => e.name === "quote-text"), at = block.find((e) => e.name === "attribution");
    if (!qt) return block; // no quote given: the insert names what is missing
    // The mark beside the first line (above it when centred), the rule before a left-set attribution; the whole is
    // centred under the title by the finishing pass.
    const mark = text("mark", short ? 540 : 168, qt.y - 136, 200, 128, "“", display(160, { color: "accent1", tracking: 0, lh: 0.8, ...(short && { align: "center" as const }) }));
    return [mark, ...block.map((e) => (e === at && !short ? { ...e, x: 232, w: 968 } : e)), ...(at && !short ? [line("rule", 176, at.y + 16, 40, 0, "text", 2)] : [])];
  }, { required: ["quote-text"], keep: /^mark$/, foot: true, centre: "body" }),
  // Two or three rows a side, the block centred under the title. Two equal options stand side by side on the page;
  // recommend (1 or 2) puts that option on a surface panel.
  adaptive("comparison", "Two columns", "two options side by side, two or three rows each; recommend: 1 or 2 puts that option on a panel (left out: two equal options, no panel)", comparisonLayout,
    { aliases: { "left-body": ["left-1", "left-2", "left-3"], "right-body": ["right-1", "right-2", "right-3"] }, slots: ["recommend"], required: ["left-1", "right-1"], centre: "body" }),
  adaptive("callout", "Callout", "one point not to miss, large on a text-colour panel", (f, theme, sq, scale = "talk", recipe) => {
    if (!filled(f)) return structuredClone(CALLOUT_PREVIEW);
    // The panel holds its text: the heading in the statement role (three lines at most, then the title role), the body
    // in the body role, 32px in from the panel's edges; the whole centred under the slide title.
    const h = valueOf(f, "heading", ""), b = f.body ?? "", w = 1024;
    const hd = [...roleLadder("statement", scale, hangulIn(h)).map((z) => ({ st: roleStyle("statement", scale, hangulIn(h), { color: "bg" }), z })), ...roleLadder("title", scale, hangulIn(h)).map((z) => ({ st: roleStyle("title", scale, hangulIn(h), { color: "bg" }), z }))];
    const bs = roleStyle("body", scale, hangulIn(b), { color: "bg" }), bl = [...roleLadder("body", scale, hangulIn(b)), ...(recipe ? [] : [18, 16])];
    const H = (t: string, st: Style, z: number) => (t ? Math.ceil(most([t], z, w, faceOf(theme, st, wideOf(sq, "heading"))) * z * koLh([t], st.lh ?? 1.2)) + 4 : 0);
    const room = 448 - 64;
    // The measuring pass steps the heading down (its squeeze) past what the estimate allows.
    const hd1 = hd.slice(Math.min(hd.length - 1, Math.max(0, sq?.heading ?? 0)));
    const pick = hd1.find((o) => H(h, o.st, o.z) <= room * 0.66) ?? hd1.at(-1)!, hh = H(h, pick.st, pick.z);
    const bz = bl.find((z) => H(b, bs, z) + 16 + hh <= room) ?? bl.at(-1)!, bh = b ? H(b, bs, bz) : 0;
    const panelH = 64 + hh + (bh ? 16 + bh : 0), top = centred(panelH, 176, reachOf(recipe));
    return [
      rect("panel", 80, top, 1120, panelH, "text", { radius: 4 }),
      text("heading", 128, top + 32, w, hh, h, { ...pick.st, size: pick.z }),
      ...(bh ? [text("body", 128, top + 32 + hh + 16, w, bh, b, { ...bs, size: bz })] : []),
    ];
  }, { required: ["heading"] }),
  adaptive("spec-list", "Key–value list", "three or four label–value rows; focus: the row lit in the accent (1 = first; none by default)", specList, { required: ["key-1", "value-1"], centre: "body", foot: true, slots: ["focus"] }),
  adaptive("before-after", "Before and after", "two states, the after side on a panel: before and after each a number with its unit, then a line on it (e.g. \"3일\\n손으로 맞추던 재고 대사\"), or one short sentence; the after number in the accent", beforeAfter,
    { required: ["before", "after"], centre: "body", slots: ["before-note", "after-note", "size"], aliases: { before: ["before", "before-note"], after: ["after", "after-note"] }, foot: true }),
  adaptive("agenda", "Agenda", "contents list of three to five numbered sections; focus: the section lit (1 = first, 0 = none)", (f, theme, sq, scale = "talk") => {
    const n = count(f, /^(?:number|item)-(\d+)/, 3, 5), on = lit(f, "focus", n);
    const items = range(n).map((i) => f[`item-${i + 1}`] ?? ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i]);
    // The items in the title role, as large as fits one line; rows 2.2 lines apart, the list centred under the title.
    const t = filled(f) ? roleSize("title", scale, items, 1024, 1, theme, wideOf(sq, "item-#")) : { size: 36, st: title(36) };
    const rowH = Math.ceil(t.size * 1.3) + 4, pitch = Math.max(rowH + 20, Math.min(96, Math.floor(448 / n))), top = !filled(f) ? 208 : centred(n * pitch - 16);
    return range(n).flatMap((i) => [
      text(`number-${i + 1}`, 80, top + i * pitch, 88, rowH, String(i + 1), number(t.size, { tracking: 0, lh: 1.2, color: i + 1 === on ? "accent1" : "muted" })),
      text(`item-${i + 1}`, 176, top + i * pitch, 1024, rowH, ["Where we are", "What we found", "What we propose", "What it costs", "Next steps"][i], { ...t.st, size: t.size, lh: 1.2 }),
      line(`rule-${i + 1}`, 176, top + rowH + 12 + i * pitch, 1024, 0),
    ]);
  }, { slots: ["focus"], keep: /^number-\d+$/, required: ["item-1"], centre: "body" }),
  // ---- spec v3: shown and read deck layouts (set in the deck's type scale) ----
  adaptive("hero-stat", "Hero number", "one number at stage size, centred, what it measures in one line, its source small at the foot; accent: \"0\" sets the number in the text colour (a problem, a cost)", (f, theme, sq, scale = "talk") => heroStat(f, theme, sq, scale, "footnote"),
    { kind: "slide", limits: { number: [8, 8], caption: [28, 48, 1], footnote: [60, 100] }, aliases: { source: ["footnote"] }, roles: HERO_ROLES("footnote"), slots: ["size", "accent"] }),
  adaptive("statement-center", "Centred statement", "a short claim centred: its second line (the payoff) is set in accent1 (one line stays in the text colour); one supporting line", statementCenter,
    { kind: "slide", limits: { claim: [24, 40, 2], support: [40, 80, 1] }, roles: { claim: "statement", support: "lead" }, imageSlots: ["image"], required: ["claim"], foot: true, slots: ["accent", "size"] }),
  adaptive("feature-name", "Feature name", "a section or feature named alone at display size: a small kicker over 1–4 words, centred; gradient: a theme gradient's name (hero) paints the name", featureName,
    { kind: "slide", limits: { kicker: [12, 24], name: [14, 28, 1] }, roles: { name: "display" }, slots: ["gradient"] }),
  adaptive("focus-list", "Focus list", "a list with the item being discussed lit and the rest dimmed (focus: its number, 1 = first); optional large figure left; step it with stepRun", focusList,
    { kind: "slide", limits: { "item-1..11": [24, 48, 1] }, slots: ["focus", "figure", "title"], foot: true }),
  adaptive("bar-compare", "Bar comparison", "two to four options on one measure: name (and a small sub-name), value at the end, a thin bar to scale (bar-N: its relative length), no axis; focus: the row lit", barCompare,
    { kind: "slide", limits: { title: [20, 40], "name-1..4": [16, 32], "sub-1..4": [12, 20], "value-1..4": [10, 16] }, slots: ["focus", ...range(4).map((i) => `bar-${i + 1}`)], roles: { title: "title" }, foot: true }),
  adaptive("recap-grid", "Recap grid", "everything announced: up to 18 names in three columns, no descriptions; optional title", recapGrid,
    { kind: "slide", limits: { "item-1..18": [14, 28, 1] }, slots: ["title"] }),
  adaptive("agenda-progress", "Agenda with progress", "the agenda again before each section (current: the item now, 1 = first): done items muted, the current one lit, the rest faint; talk and read decks set it as a ruled list with section numbers and, given page-N, page numbers; optional title label", agendaProgress,
    { kind: "slide", limits: { "item-1..7": [18, 36, 1] }, slots: ["current", "title", ...range(7).map((i) => `page-${i + 1}`)], roles: { title: "label" } }),
  adaptive("closing-line", "Closing line", "the end of a shown deck: the line to remember, what is available where, a URL; no thank-you", closingLine,
    { kind: "slide", limits: { line: [28, 56, 2], availability: [20, 40] }, roles: { line: "statement", availability: "lead", url: "label" }, imageSlots: ["image"], required: ["line"] }),
  adaptive("kpi-verdict", "KPI and verdict", "IR figure on report-page's head: section label, optional deck-name, metric label (the topic), the verdict in figures (the head message), unit line (32px under the verdict), the chart from under it to y 640 (704 wide, a 368px note right whose lines are bullets — U+2028 breaks a line inside one; no note: 1120 wide) (fill \"chart\" with tab-separated rows; labelled as the recipe says: every bar in report and review, the ends in IR), a note, source", kpiVerdict,
    { kind: "slide", required: ["verdict", "chart"], slots: ["chart", "focus"], limits: { "metric-label": [16, 32], verdict: [30, 50, 2] } }),
  adaptive("exhibit", "Exhibit", "consulting exhibit: figure label, action title (the conclusion as a sentence), metric and unit, the chart or table (replace the data), notes, source", exhibit,
    { kind: "slide", required: ["title", "chart"], keep: /^exhibit-label$/, slots: ["chart", "focus", "section-label", "deck-name"], limits: { "exhibit-label": [10, 16], "chart-title": [30, 60] }, roles: { "exhibit-label": "label", title: "title", "chart-title": "lead", unit: "caption", notes: "caption", source: "caption" } }),
  adaptive("screen-zoom", "Screen and zoom", "a real screen on a stage panel, the part being discussed framed and shown enlarged (fill image and zoom with the same picture, crop the zoom to the frame); optional title", screenZoom,
    { kind: "slide", limits: { label: [16, 32] }, slots: ["title"], roles: { label: "body" } }),
  adaptive("spec-callout", "Spec callouts", "a product detail on the right, up to three specs (spec-N-label small, spec-N the name) on thin leader lines to the point each names (spec-N-at: \"x,y\", fractions of the image, e.g. \"0.4,0.3\")", specCallout,
    { kind: "slide", limits: { "spec-1..3-label": [10, 16], "spec-1..3": [14, 28, 2] }, slots: range(3).map((i) => `spec-${i + 1}-at`) }),
  adaptive("product-stage", "Product stage", "a product alone (a cut-out PNG in image) with one light behind it from the theme (bloom), a small kicker and a two-line label right; no shadow with the light", productStage,
    { kind: "slide", limits: { kicker: [12, 24], label: [16, 32, 2] }, roles: { kicker: "lead", label: "lead" } }),
  adaptive("quote-on-image", "Quote on image", "a quotation over a full-bleed photo of the place or scene, on a scrim rising from the bottom in the background colour; who said it under it", quoteOnImage,
    { kind: "slide", limits: { "quote-text": [40, 80, 3], attribution: [20, 40] }, roles: { "quote-text": "statement", attribution: "body" } }),
  adaptive("availability", "Availability", "when and where: a small kicker, the date or 'Today' large, the line-up or screens under it", availability,
    { kind: "slide", limits: { kicker: [10, 20], when: [12, 20, 1] }, roles: { kicker: "lead", when: "display" } }),
  adaptive("pricing", "Pricing", "two or three tiers side by side: tier-N its name, price-N the figure (unit at half size), includes-N what it includes (a line each); recommended: the tier framed (its number), its price in the accent; size: the most px the prices take", pricing,
    { required: ["tier-1", "price-1"], slots: ["recommended", "size"], foot: true, centre: "body", limits: { "tier-1..3": [10, 20], "includes-n": [20, 40] } }),
  // ---- page furniture: the same small text in the same place on every content slide ----
  adaptive("page-furniture", "Page furniture", "section name, deck name, slide number (always the live number; \"page-number\": \"none\" leaves it off)", (_f, _theme, _sq, scale = "talk") => headBand(scale, "Section name"), { kind: "furniture" }),
  def("deck-mark", "Deck mark", "one small mark (the event or deck name) in the same corner of every slide of a shown deck", [
    text("mark", 80, 30, 400, 24, "Deck name", label(14)),
  ], { kind: "furniture", limits: { mark: [12, 24] } }),
  adaptive("agenda-tracker", "Section tracker", "the deck's two to five sections across the top, the current one in the text colour", (f) =>
    range(count(f, /^item-(\d+)/, 2, 5)).map((i) => text(`item-${i + 1}`, 80 + i * 224, 30, 208, 24, ["Context", "Findings", "Proposal", "Cost", "Next steps"][i], label(14, i === 0 ? { color: "text", weight: 700 } : {}))),
  { kind: "furniture" }),
];
export const BUILTIN_IDS = new Set(BUILTIN_COMPONENTS.map((c) => c.id));

// v1 ids that were redrawn under a new one: an insert by the old id gets the new design.
const RENAMED: Record<string, string> = { "section-title": "section-panel", "chart-takeaway": "chart-focus", steps: "process", timeline: "timeline-years", "big-number": "hero-stat" };
/** Every id an insert accepts: the built-ins and the older ids they replaced. */
export const LAYOUT_IDS = new Set([...BUILTIN_COMPONENTS.map((c) => c.id), ...Object.keys(RENAMED)]);

// ---- one role, one size: what lint role-size compares and what a later insert is held at ----
/** A layout's display slots, set at one size across the deck: its claim, number, name, title…; a row of numbers is
 * one ("metric-#"). */
const ROLE_SLOT = /^(claim|line|name|number|title|message|quote-text|takeaway|verdict|headline|metric-\d+|price-\d+|before|after)$/;
/** A section or step counter ("01", "2.", "③"), not a figure: "3" or "14" in a number slot is a figure. */
const COUNTER = /^\s*(0\d|\d{1,2}[.)]|[①-⑳])\s*$/;
const LAYOUT_ROLES = new Set([...LAYOUT_IDS].filter((id) => BUILTIN_COMPONENTS.find((c) => c.id === (RENAMED[id] ?? id))?.kind !== "furniture"));
/** The layout a top-level group is (its insert record, else its name: "metric-grid-2" is itself, "process-2" process). */
export const layoutIdOf = (g: Element) => g.type !== "group" ? undefined
  : g.component ? (LAYOUT_ROLES.has(g.component.id) ? g.component.id : undefined)
  : [g.name, g.name.replace(/-\d+$/, "")].find((n) => LAYOUT_ROLES.has(n));
/** Whether a layout's figures are drawn with one leading (metric-grid's variant "lead"): its sizes are a role of their own. */
export const isLead = (id: string | undefined, variant: string | undefined) => !!id?.startsWith("metric-grid") && variant?.trim().toLowerCase() === "lead";
/** One role's family: two or three numbers in a row are one role (metric-grid, -2); four (metric-grid-4) are another,
 * a denser row whose figures are set by its narrow columns (r5 B4: a summary's three figures held at 80 → 64px by a
 * four-figure page read weaker than the page they summarise, while 96 over 64 read as two kinds of row, not a slip).
 * A claim is one role in both statement layouts (r6 C13: 88px in one beside 72px in the other, on screen the same
 * thing), apart from a long one set left over more lines (`long`), a page of its own kind. */
export const roleFamily = (id: string, items?: number, long = false, leads = false) => (leads ? "metric-grid-lead" : id === "metric-grid-4" && items !== undefined && items <= 3 ? "metric-grid"
  : /^statement(-center)?$/.test(id) ? (long ? "statement-left" : "statement") : id.replace(/^metric-grid(-2)?$/, "metric-grid"));
/** Whether an insert's claim is set left over several lines rather than centred (statement only). */
export const longClaim = (id: string, claim: string | undefined) => id === "statement" && !!claim?.trim() && !centres(claim);
/** The family a placed layout's numbers are in, by the count it draws (r6 review: a metric-grid-4 given three numbers
 * draws the three-across row metric-grid does, at its x places, and is that row's role). */
export const familyOf = (g: Element, id: string) => roleFamily(id, g.type === "group" && /^metric/.test(id) ? walk(g.children).filter(({ el }) => /^metric-\d+$/.test(slotOf(el)) && (el.paragraphs ?? []).some((p) => p.runs.some((r) => r.text.trim()))).length : undefined,
  g.type === "group" && id === "statement" && walk(g.children).some(({ el }) => slotOf(el) === "claim" && (el.paragraphs ?? []).some((p) => p.align !== "center")), g.type === "group" && isLead(id, g.component?.options.variant));
/** The sizes one placed layout sets its display slots at, by role (`metric-grid "metric-#"`: 80): each slot's largest
 * run. The one definition of "the role's size on that slide" that lint role-size compares and a later insert is held
 * at. A group placed at another width than its design (insertComponent w) has none: its sizes are its box's, and a
 * narrow box must not set the size of wider ones. */
export function roleSizes(g: Element): Map<string, number> {
  const out = new Map<string, number>(), id = layoutIdOf(g);
  if (!id || g.type !== "group" || (g.component?.scale !== undefined && Math.abs(g.component.scale - 1) > 0.01)) return out;
  const fam = familyOf(g, id);
  // A before-after's heads are figures only when both are (r6 review: "3일" beside "실시간" is lead text, as the layout
  // draws it, and was recorded at 32px as the figures' size).
  const head = (n: string) => { const e = walk(g.children).find((x) => slotOf(x.el) === n)?.el; return paragraphsToText(e?.paragraphs ?? []).split("\n")[0]; };
  const figures = isFigure(head("before")) && isFigure(head("after"));
  for (const { el } of walk(g.children)) {
    const slot = slotOf(el);
    if (!ROLE_SLOT.test(slot) || (el.type !== "text" && el.type !== "shape")) continue;
    const runs = (el.paragraphs ?? []).flatMap((p) => p.runs).filter((r) => r.text.trim()), t = paragraphsToText(el.paragraphs ?? []);
    if (!runs.length || COUNTER.test(t)) continue;
    // A before-after's two figures are one role (a sentence there is lead text, not a display size).
    const pair = /^(before|after)$/.test(slot);
    if (pair && !figures) continue;
    const key = `${fam} "${pair ? "before/after" : slot.replace(/\d+/, "#")}"`;
    out.set(key, Math.max(out.get(key) ?? 0, Math.round(Math.max(...runs.map((r) => r.size ?? RUN_SIZE)))));
  }
  return out;
}
/** How a role is set to another size (r5 C5: the advice to hold a grid's titles named "size", which sets its numbers):
 * a layout's own title steps down to fit its words and has no size option; a main slot whose layout takes `size`
 * (numbers, a claim) by that; another (a quote, a message) only by its length. */
export function sizeRemedy(key: string, size: number, at: number, here = false): string {
  const id = key.slice(0, key.indexOf(" ")).replace(/-(left|lead)$/, ""), slot = key.slice(key.indexOf(" ") + 1), c = getComponent(id);
  if (slot === '"title"') return size < at
    ? `the title steps down to fit its words (it has no size option): shorten it until it fits at ${at}px`
    : `the titles set smaller are longer and stepped down to fit (a title has no size option): shorten them, or step this one down with "fit":{"title":1} (insertComponent with replace)`;
  if (c && slotsOf(c).includes("size")) return size > at ? here ? `pass "size":"${at}" here` : `re-run it with "size":"${at}" in text (insertComponent with replace, or {"op":"holdSizes"} for every role at once; it caps the ${/metric|price|number|before/.test(slot) ? "numbers" : "text"})` : `re-run the others with "size":"${size}" in text (insertComponent with replace)`;
  return size > at ? `shorten the longest so all can be set at one size (this layout has no size option)` : `shorten this one so it can be set larger (this layout has no size option)`;
}
/** The size of a placed layout's main display slot (its numbers, its claim: what its `size` option caps), its own
 * title aside. */
export function mainRoleSize(g: Element): number | undefined {
  const sizes = [...roleSizes(g)].filter(([k]) => !/ "title"$/.test(k)).map(([, z]) => z);
  return sizes.length ? Math.max(...sizes) : undefined;
}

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
  // A layout that takes a photo takes its credit (r3 A3, C8) and, for its main photo, an anchor (the side a cover crop keeps).
  // Screens and product cut-outs (screenshot, screen-zoom, product-stage, availability, spec-callout) are the product's own.
  const photos = isUserComponentId(c.id) || /^(screenshot|screen-zoom|product-stage|availability|spec-callout)$/.test(c.id) ? [] : imageSlotsOf(c, scale);
  return [...new Set([...walk(d.elements).flatMap(({ el }) => (el.type === "text" || el.type === "table" || (el.type === "shape" && el.paragraphs?.length) ? [el.name] : [])), ...(d.slots ?? []), ...(c.foot ? ["source"] : []),
    ...(photos.length && !c.aliases?.credit ? ["credit"] : []), ...(photos.includes("image") ? ["anchor"] : []), ...(takesTitle(c, scale) ? ["title"] : [])])];
};

/** Names of the image children an insert can fill (`images`): empty slots and images alike. */
export const imageSlotsOf = (c: Component, scale?: ScaleId) => [...new Set([...walk(designOf(c, scale).elements).flatMap(({ el }) => (el.type === "image" ? [el.name] : [])), ...(c.imageSlots ?? [])])];

// ---- finishing a built-in insert that has text (r1): what an agent inserts looks finished without hand repair ----
/** The full-bleed photo and its scrim a photo layout draws behind its text: the scrim in the background colour, dense
 * where the text sits (`at`: centred text, or a title low on the left), clear toward the edges. */
const photoBehind = (at: "centre" | "low"): Element[] => [
  image("image", 0, 0, 1280, 720),
  { ...((): ShapeEl => ({ ...rect("scrim", 0, 0, 1280, 720, "bg"), fill: at === "centre"
    // Dense at the top and foot bands (a kicker, a source: small text, 4.5:1), lighter through the middle where the
    // large title needs only 3:1 and the photo shows (three stops: the model's most).
    ? { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.84 }, { color: "bg", pos: 0.5, alpha: 0.42 }, { color: "bg", pos: 1, alpha: 0.84 }] }
    : { kind: "linear", angle: 90, stops: [{ color: "bg", pos: 0, alpha: 0.86 }, { color: "bg", pos: 0.6, alpha: 0.62 }, { color: "bg", pos: 1, alpha: 0.8 }] } }))() },
];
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
    const u = crop.l + ((x - photo.x) / (photo.w || 1)) * (1 - crop.l - crop.r), v = crop.t + ((y - photo.y) / (photo.h || 1)) * (1 - crop.t - crop.b);
    return cellColours(asset, Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)))).map((c) => overHex(c.slice(0, 7), parseInt(c.slice(7, 9) || "ff", 16) / 255, bg));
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
const withScrim = (els: Element[], scrim: NonNullable<ReturnType<typeof scrimFor>>): Element[] => {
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
const sameGradient = (a: Gradient, b: Gradient) => { const key = (g: Gradient) => JSON.stringify([g.kind, g.angle ?? 0, g.stops.map((s) => [s.color, s.pos, s.alpha ?? 1])]); return key(a) === key(b); };
/** A photo layout's group with its scrim set again for its photo as it now is (r6 A12: a crop changed with update left the
 * scrim set for the old one, and a better crop read as a contrast failure), the words where they are. Only the app's own
 * scrim: the one its record holds (W5 review: one darkened by hand, three stops as the app's are, was set back); in a deck
 * from before that, the one the app would set for the photo as it was (`was`). Undefined otherwise. `colours`: the words'
 * colours it swapped, when it turned them. */
export function rescrim(g: Element, theme: Theme, was: ImageEl): { children: Element[]; colours?: Record<string, string> } | undefined {
  if (g.type !== "group") return undefined;
  const c = getComponent(g.component?.id ?? g.name.replace(/-\d+$/, "")), img = g.children.find((e): e is ImageEl => e.type === "image" && slotOf(e) === "image"), f = scrimOf(g);
  if (!c?.imageSlots?.includes("image") || !img?.assetId || !f) return undefined;
  const set = (photo: ImageEl) => scrimFor(theme, g.children.filter((e): e is TextEl => e.type === "text"), photo, photo.assetId, f.stops[0].color === "text" ? "text" : undefined);
  const own = g.component?.scrim ?? set(was)?.fill;
  if (typeof own !== "object" || !sameGradient(own, f)) return undefined;
  const next = set(img);
  if (!next) return undefined;
  // Muted words the photo set as text are muted still for the day it goes.
  const past = parsed<WordColours>(parsed<Record<string, string> | null>(g.component?.look?.words, null)?.was, {}), now = wordColours(g.children);
  for (const [slot, ps] of Object.entries(now)) ps.forEach((p, i) => p.forEach((r, k) => { const o = past[slot]?.[i]?.[k]; if (r[1] === "text" && o?.[0] === r[0] && o[1] === "muted") r[1] = "muted"; }));
  return { children: withScrim(g.children, next), colours: next.colours && { ...next.colours, was: JSON.stringify(now) } };
}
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
  const c = imageSourceRect(photo, asset);
  const u = c.l + ((x - photo.x) / (photo.w || 1)) * (1 - c.l - c.r), v = c.t + ((y - photo.y) / (photo.h || 1)) * (1 - c.t - c.b);
  return t[Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)))];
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
const scrimAlpha = (fill: ShapeEl["fill"], photo: ImageEl, y: number) => {
  if (!fill || typeof fill !== "object" || fill.kind !== "linear") return 0;
  const t = Math.max(0, Math.min(1, (y - photo.y) / (photo.h || 1))), s = [...fill.stops].sort((a, b) => a.pos - b.pos);
  const j = s.findIndex((p) => p.pos >= t), b = s[j < 0 ? s.length - 1 : j], a = s[j < 0 ? s.length - 1 : Math.max(0, j - 1)];
  const f = b.pos === a.pos ? 0 : (t - a.pos) / (b.pos - a.pos);
  return (a.alpha ?? 1) * (1 - f) + (b.alpha ?? 1) * f;
};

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
const FOOT = /^(source|footnote|contact|page-number|section-label|deck-name|credit|scrim|image|panel|stage|band|bloom)$/;
/** A part that fills the slide: a photo, or a layout's panel. */
export const fullBleed = (e: Element) => e.w >= 1200 && e.h >= 600;
/** Page furniture a built-in draws in the head or foot band (a source, a footnote, the slide number, the section label):
 * it stays in its band when the body is placed, moved or resized (r3 C8: a moved metric-grid took its source off the
 * slide). */
export const inBand = (e: Element) => /^(source|footnote|contact|page-number|section-label|deck-name|credit)$/.test(slotOf(e)) && e.type === "text" && (e.y >= 620 || e.y + e.h <= 64);
/** The children moved so their content block (everything but `heads`, the foot band and full-bleed panels and photos)
 * is centred in the content area below the heads, on the 8px grid. */
function centreBlock(children: Element[], area: "slide" | "body", heads: string[], theme?: Theme, below = 0, reachY = 504): Element[] {
  const head = children.filter((e) => heads.includes(e.name) && e.type === "text");
  const parts = children.filter((e) => !heads.includes(e.name) && !FOOT.test(e.name) && !fullBleed(e));
  if (!parts.length) return children;
  // Ink inside its box: a built-in's box holds the lines its text lays out in (the measuring pass steps type that
  // overflows down and loosens a box laid out for more lines than real layout takes), where the estimate inkOf counts
  // at 94% of the width can run a line or two longer and centre the block that much high (split-image, 40px).
  const boxes = parts.map((e) => { if (e.type !== "text") return e; const k = inkOf(e, theme), y = Math.max(k.y, e.y); return { y, h: Math.min(k.y + k.h, e.y + e.h) - y }; });
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.y + b.h)), boxBottom = Math.max(...parts.map((e) => e.y + e.h));
  const [a0, a1] = area === "slide" ? [64, 656] : [176, 624];
  const from = Math.max(below, head.length ? Math.max(...head.map((e) => { const k = inkOf(e as TextEl, theme); return k.y + k.h + 32; })) : a0);
  // A short block still reaches 70% of the height (y 504, lint vertical-balance); with no title, as a low-centred row.
  // Boxes, not ink, for the bounds: lint measures the reach and the foot band by them.
  const want = (from + a1) / 2 - (top + bottom) / 2, reach = area === "body" ? reachY - boxBottom : -Infinity;
  // Never above the room's top, never within 8px of the foot band (y 656); with no room for both, the gap under the title
  // narrows from 32 to 8 before the block reaches the foot band.
  const lo = Math.ceil((from - top) / 8) * 8, hi = Math.floor((648 - boxBottom) / 8) * 8;
  // Under a title (its own, or the slide's: `below`) the block hangs from the rhythm under it (r5 C1, C8: centred low it
  // left an empty band under the title on every titled slide), and drops only as far as reaching the balance line needs.
  const titled = area === "body" && (head.length > 0 || below > 0);
  const dy = titled ? Math.min(Math.max(rhythmTop(from) - Math.round(top), Math.ceil(reach / 8) * 8), Math.max(hi, lo - 24))
    : Math.min(Math.max(Math.min(Math.max(snap(want), Math.ceil(Math.min(reach, a1 - boxBottom) / 8) * 8), hi), lo), Math.max(hi, lo - 24));
  if (!dy) return children;
  return children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e));
}
/** How low a body block under a title reaches (lint vertical-balance, rules.json layout.balance.min): 70% of the height
 * (y 504), a read deck's 77% (y 555, r2: 80% of a report page's body area). */
export function reachOf(recipe: string | undefined) { return Math.ceil((kbNum("layout.balance.min", recipe) / 100) * 720); }
/** Built-ins whose rows an insert's h lays out over that height (r2): row pitch and air grow within ROW_AIR, a short row
 * steps its type up inside the deck's scale, the block hangs from the box's top when it still falls short (dropping only
 * to reach the balance line). */
export const FILLABLE = new Set(["spec-list", "comparison", "metric-grid", "metric-grid-2", "metric-grid-4", "table-clean", "closing", "process", "timeline-years", "chart-pair", "pricing", "before-after"]);
/** The children moved so their block (furniture and full-bleed parts aside) starts at `top`, centred in `h` when shorter
 * (h 0: at the top), and low enough to reach `reach` (lint vertical-balance) when the box reaches it (r3 B9: a metric
 * row centred in the body area the balance advice names, y 244 h 388, ended 2px short of a read page's 77%). */
function placeBlock(children: Element[], top: number, h: number, reach = 0, fixed: string[] = []): Element[] {
  const parts = children.filter((e) => !FOOT.test(e.name) && !fullBleed(e) && !fixed.includes(e.name));
  if (!parts.length) return children;
  const y0 = Math.min(...parts.map((e) => e.y)), bh = Math.max(...parts.map((e) => e.y + e.h)) - y0;
  const low = h && top + h >= reach ? Math.min(top + h - bh, Math.ceil((reach - bh) / 8) * 8) : -Infinity;
  // Hung from the box's top (r5 A6, B14: centred in it, a block that could not fill it floated between two empty bands),
  // dropping only as far as reaching the balance line needs.
  const dy = Math.max(top, low) - y0;
  return dy ? children.map((e) => (parts.includes(e) ? { ...e, y: e.y + dy } : e)) : children;
}
/** A ruled table whose rows are lower than one line of their type with its padding (the app grows those on commit: round r7
 * B6, a table 2px over its share of a page, its words one line each, was told to shorten them): its header row gives up its
 * air first, then in a read deck the body type steps down from 22 inside its body role, so the rows drawn are the rows kept. */
export function tightTable(t: TableEl, room: number, scale: ScaleId): TableEl {
  const n = t.rows.length - 1, line = (z: number) => linePx(LINE_HEIGHT, z) + 2 * CELL_PAD, total = t.rows.reduce((a, b) => a + b, 0);
  if (!t.rules || n < 1 || (total <= room && t.rows.slice(1).every((h) => h >= line(22)))) return t;
  const sizes = scale === "read" ? [22, ...LADDER.filter((z) => z < 22 && z >= face("body", "read", true).size[0])] : [22];
  const least = (z: number) => line(z < 22 ? 16 : 18) + n * line(z), z = sizes.find((s) => least(s) <= room) ?? sizes.at(-1)!;
  const head = Math.max(line(z < 22 ? 16 : 18), Math.min(t.rows[0], room - n * line(z))), body = Math.max(line(z), Math.min(Math.max(...t.rows.slice(1)), Math.floor((room - head) / n)));
  const rows = [head, ...t.rows.slice(1).map(() => body)], sized = (row: TableEl["cells"][number], size: number) => row.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => ({ ...x, size })) })) }));
  return { ...t, rows, ...(z < 22 && { cells: t.cells.map((row, r) => sized(row, r ? z : t.header ? 16 : z)) }), h: rows.reduce((a, b) => a + b, 0) };
}
/** A ruled table filled into a box it cannot reach with its rows at their most (fillTable: 88px, four lines of air at
 * 22px): its body type steps up the body then lead role, the rows with it (four times the size at most), while every
 * body cell keeps the lines it had (r5 C13: three rows in a 556px box stopped at y 556, the bottom fifth empty). */
export function growTable(t: TableEl, room: number, scale: ScaleId, theme?: Theme): TableEl {
  const head = t.rows[0], R = t.rows.length, want = R > 1 ? Math.floor((room - head) / (R - 1)) : 0, base = 22;
  if (!t.rules || R < 2 || t.rows.slice(1).some((h) => h < 88) || want <= 88) return t;
  const texts = t.cells.slice(1).flatMap((row) => row.map((c, k) => ({ t: paragraphsToText(c.paragraphs), w: t.columns[k] - 2 * (t.padding ?? 12) })));
  const hg = hangulIn(...texts.map((x) => x.t)), st = roleStyle("body", scale, hg), fc = faceOf(theme, st);
  const keeps = (z: number) => texts.every((x) => !x.t.trim() || textLines(x.t, z, x.w, fc) <= textLines(x.t, base, x.w, fc));
  const ups = [...new Set([...roleLadder("body", scale, hg), ...roleLadder("lead", scale, hg)])].filter((z) => z > base && keeps(z)).sort((a, b) => a - b);
  const z = ups.find((x) => 4 * x >= want) ?? ups.at(-1);
  if (!z) return t;
  // The header row keeps the table's proportion to its body (18 : 22), its label type stepping up with it (r5 review:
  // a 32px body under its 18px header read as two tables), its row taller by its type's growth.
  // A header label that would take another line at that size steps back down (a narrow figure column).
  const heads = t.cells[0].map((c, k) => ({ t: paragraphsToText(c.paragraphs), w: t.columns[k] - 2 * (t.padding ?? 12) }));
  const headKeeps = (s: number) => heads.every((x) => !x.t.trim() || textLines(x.t, s, x.w, fc) <= textLines(x.t, 18, x.w, fc));
  let hz = t.header ? Math.max(18, Math.round((z * 18) / base / 2) * 2) : undefined;
  while (hz !== undefined && hz > 18 && !headKeeps(hz)) hz -= 2;
  const top = hz ? head + Math.ceil((hz - 18) * 1.25) : head;
  const rowH = Math.min(4 * z, Math.floor((room - top) / (R - 1))), rows = [top, ...t.rows.slice(1).map(() => rowH)];
  const sized = (row: TableEl["cells"][number], size: number) => row.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => ({ ...x, size })) })) }));
  const cells = t.cells.map((row, r) => (r > 0 ? sized(row, z) : hz ? sized(row, hz) : row));
  return { ...t, rows, cells, h: rows.reduce((a, b) => a + b, 0) };
}
/** Slots a built-in sets as bullets when given several lines (finishInsert), after their type is fitted. */
export const bulleted = (id: string, slot: string) => (id === "report-page" || id === "kpi-verdict") && (slot === "body" || slot === "note");
/** A built-in insert with text, finished: required slots checked (an error message when one is missing), unfilled
 * text slots not drawn, a photo given to a photo layout put behind its text, Hangul labels out of the mono face (its
 * Latin space reads as a double gap), each row family at one size (the smallest any member took), the block centred.
 * With no text at all (the editor's insert) it is the design's preview, unchanged. */
export function finishInsert(c: Component, children: Element[], given: Fill, images: Record<string, string>, scale: ScaleId, theme?: Theme, recipe?: string, slide: Element[] = [], box?: { top?: number; h: number }, notes?: string[], crops: Record<string, ImageEl["crop"]> = {}, swapped: Record<string, string> = {}): Element[] | string {
  if (!filled(given)) return children;
  const missing = (c.required ?? []).filter((s) => !given[s]?.trim());
  if (missing.length) return `insertComponent: component '${c.id}' needs ${missing.map((s) => `'${s}'`).join(", ")} filled`;
  const slots = new Set(slotsOf(c, scale));
  const drop = (els: Element[]): Element[] => els.flatMap((e): Element[] => {
    if (e.type === "group") return [{ ...e, children: drop(e.children) }];
    const text = e.type === "text" || e.type === "table" || (e.type === "shape" && e.paragraphs?.length);
    return text && slots.has(e.name) && !given[e.name]?.trim() && !c.keep?.test(e.name) && !(e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => r.field))) ? [] : [e];
  });
  let out = drop(children);
  const names = new Set(walk(out).map((n) => n.el.name));
  if (c.ties) out = out.filter((e) => !c.ties![e.name] || c.ties![e.name].some((t) => names.has(t)));
  if (c.foot && given.source?.trim() && !names.has("source")) out.push(footLine("source", 80, 960, given.source, scale, given.source));
  const photo = c.imageSlots?.includes("image") && images.image !== undefined && !out.some((e) => e.type === "image" && e.name === "image");
  const own = wordColours(out);
  if (photo)
    // On a photo muted text loses its contrast: every text there takes the text colour. A crop the call keeps (a
    // replace's, an anchor) is the photo's: the calm-crop search below leaves it.
    out = [...photoBehind(scale === "show" || c.id !== "cover" ? "centre" : "low").map((e) => (e.type === "image" && crops.image ? { ...e, crop: crops.image } : e)), ...out.map((e) => (e.type === "text" ? { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => (r.color === "muted" ? { ...r, color: "text" } : r)) })) } : e))];
  out = out.map((e) => unmono(e));
  // A number's label is named alike with one line or several (r6 C9, C10: one line was grey, the first of two dark bold, and
  // one deck showed both); a quotation's one-line attribution stays muted.
  if (c.twoTone) out = out.map((e) => (e.type === "text" && c.twoTone!.test(e.name) && (e.paragraphs.length > 1 || e.name !== "attribution")
    ? { ...e, paragraphs: e.paragraphs.map((p, i) => ({ ...p, runs: p.runs.map((r) => ({ ...r, color: i ? "muted" : "text", ...(i ? {} : { weight: Math.max(600, r.weight ?? 400) }) })) })) } : e));
  // A chart takes the recipe's axis and value labels and its scale's data size, as one the agent adds does (rules.json
  // chart.axis / valueLabels, type-scale.json data; r2 B6: kpi-verdict labelled only its ends in a report deck).
  if (recipe) out = out.map((e) => (e.type === "chart" ? chartDefaults(e, recipe, scale) : e));
  // Two or three bars are the slide: their labels read as its figures, a step over the chart text of a fuller one.
  if (recipe && c.id === "chart-focus") out = out.map((e) => (e.type === "chart" && e.categories.length <= 3 && e.series.length === 1 ? { ...e, fontSize: { show: 36, talk: 28, read: 20 }[scale] } : e));
  // A section panel in the recipe's section colour (recipes.json background: a pitch deck opens sections on an accent
  // panel; the others invert to the text colour).
  if (c.id === "section-panel" && recipe === "pitch") out = out.map((e) => (e.name === "panel" && e.type === "shape" ? { ...e, fill: "accent1" } : e));
  // A report page's body of several lines is 개조식: bullets (a marker typed at a line's start goes); one stays prose. So
  // is a kpi-verdict's note (r3 B7).
  out = out.map((e) => (bulleted(c.id, e.name) && e.type === "text" && e.paragraphs.length > 1
    ? { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, list: "bullet" as const, runs: p.runs.map((r, i) => (i ? r : { ...r, text: r.text.replace(/^\s*[·•\-–*]\s*/, "") })) })) } : e));
  out = out.map((e) => (e.type === "table" && e.name === "table" ? tableOptions(e, given) : e));
  // A leading figure is larger than the others, its label too, on purpose.
  out = evenFamilies(out, isLead(c.id, given.variant) ? /^(metric|label)-\d+$/ : undefined).map(holdLine);
  if (c.slots?.includes("accent")) out = accentLine(out, given, c.id === "closing-line" ? "line" : c.id === "hero-stat" ? "number" : "claim");
  // A body layout starts under the slide's title as it is set (a two-line title ends lower than the usual y 176).
  const titleEnd = c.centre === "body" ? Math.max(0, ...slide.filter((e): e is TextEl => e.type === "text" && e.y >= 40 && e.y < 176).map((e) => { const k = inkOf(e, theme); return Math.ceil(k.y + k.h) + 32; })) : 0;
  // Given a box (insertComponent h), the block was laid out for its height: it goes there, centred when it is shorter.
  // A table hangs from the top of its box, as from a page's head.
  // A body layout's own title stays on the title line: the box is the block's under it (r4 C6).
  if (box) out = placeBlock(out, box.top ?? (c.kind === "slide" ? 72 : Math.max(176, titleEnd)), c.id === "table-clean" ? 0 : box.h, c.kind ? 0 : reachOf(recipe), ["title"]);
  // A single row of steps, dates or numbers with no title, in a shown or talk deck, sits low, reaching 78% of the height
  // (LOW_ROW; r3 B11, A26–28, C5, C8, C14, C19).
  // Under a title it hangs from the rhythm under it instead (centreBlock), reaching the deck's balance line at least.
  else if (c.centre) out = centreBlock(out, c.centre, c.heads ?? [], theme, titleEnd, ROW_LOW.has(c.id) && scale !== "read" && !titleEnd && !out.some((e) => (c.heads ?? []).includes(e.name)) ? LOW_ROW : reachOf(recipe));
  // A title set low on a photo takes its label along: over the words, not alone in the far corner of the photo (r2).
  const [title, label] = ["title", "label"].map((n) => out.find((e): e is TextEl => e.type === "text" && e.name === n));
  if (photo && c.id === "cover" && scale !== "show" && title && label) {
    // The title's box (set to the bottom) then starts under the label, so the two boxes do not overlap.
    const top = Math.max(16, Math.floor((inkOf(title, theme).y - label.h - 8) / 8) * 8), below = top + label.h;
    out = out.map((e) => (e === label ? { ...label, y: top } : e === title && title.y < below ? { ...title, y: below, h: title.y + title.h - below } : e));
  }
  // The photo's credit once the words are where they stay: on the foot line clear of them, else in the head band.
  if (given.credit?.trim() && !names.has("credit")) out = withCredit(out, scale, given.credit, theme);
  // The scrim over a photo, once the words are where they will stay: as light as they allow. First the photo's crop slides
  // along its slack to put its calmest part under the words (r3 B17: a tree's crown ran through a centred statement).
  if (photo) {
    // The words by their ink, not their boxes (a short support line in a full-width box covers a third of it).
    const asset = getAsset(images.image), words = out.filter((e): e is TextEl => e.type === "text" && !inBand(e)).map((e) => ({ ...e, ...inkOf(e, theme) }));
    const calm = asset && calmCrop(words, out.find((e): e is ImageEl => e.type === "image" && e.name === "image")!, asset);
    if (calm) out = out.map((e) => (e.type === "image" && e.name === "image" ? { ...e, crop: calm } : e));
  }
  if (photo) {
    const img = out.find((e): e is ImageEl => e.type === "image" && e.name === "image")!, scrim = scrimFor(theme, out.filter((e): e is TextEl => e.type === "text"), img, images.image);
    const asset = getAsset(images.image), words = out.filter((e): e is TextEl => e.type === "text" && !inBand(e)).map((e) => ({ ...e, ...inkOf(e, theme) }));
    const share = asset && busyShare(words, img, asset, (_x, y) => scrimAlpha(scrim?.fill, img, y));
    if (share !== undefined && share >= kbNum("photo.busy.share")) {
      notes?.push(`insertComponent "${c.id}": the words still sit on a busy part of the photo (edges as large as their strokes under ${Math.round(share * 100)}% of them${img.crop ? ", after moving the crop to its calmest offset" : ""}); ${calmAdvice(asset!, img)}`);
    }
    const lost = scrim?.colours && out.some((e) => e.type === "text" && e.paragraphs.some((p) => p.runs.some((r) => typeof r.color === "string" && /^accent/.test(r.color) && scrim.colours![r.color] === "bg")));
    if (lost) notes?.push(`insertComponent "${c.id}": the accent line takes the words' own colour: on this photo no shade of the theme's accent reads as strongly as the words beside it and still looks like it`);
    const shaded = Object.entries(scrim?.colours ?? {}).filter(([a, v]) => /^accent/.test(a) && v.startsWith("#"));
    if (shaded.length) notes?.push(`insertComponent "${c.id}": on this photo the accent line is ${shaded.map(([a, v]) => `${v}, the theme's ${a} in a shade that reads there`).join(" and ")}`);
    Object.assign(swapped, scrim?.colours, { was: JSON.stringify(own) });
    if (scrim) out = withScrim(out, scrim);
  }
  return out;
}
/** A photo credit (r3 A3, C8) on the foot line at caption size, in the widest stretch of it no photo covers (a full-bleed
 * photo lies under a scrim and counts as free): beside a half-slide photo, never on it. Beside a source line it takes the
 * right half, right-aligned. */
function withCredit(els: Element[], scale: ScaleId, value: string, theme?: Theme): Element[] {
  const foot = (e: Element) => e.y < FOOT_LINE.y + FOOT_LINE.h && e.y + e.h > FOOT_LINE.y;
  const photos = els.filter((e) => e.type === "image" && !fullBleed(e));
  const hit = (a: Element, c: TextEl) => a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
  // The foot line's widest stretch no photo covers (a full-bleed photo lies under a scrim and counts as free).
  let spans: [number, number][] = [[80, 1040]];
  for (const p of photos.filter(foot)) spans = spans.flatMap(([a, b]) => [[a, Math.min(b, p.x - 24)], [Math.max(a, p.x + p.w + 24), b]] as [number, number][]).filter(([a, b]) => b - a >= 160);
  const [a, b] = spans.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0] ?? [80, 1040];
  // Text that sits on the foot line (a source, a presenter); a body text running into the band is the layout's own.
  const taken = els.filter((e) => e.type === "text" && foot(e) && e.y >= 620 && e.name !== "page-number" && e.x < b && e.x + e.w > a);
  const line = (x: number, w: number, right: boolean) => footLine("credit", x, w, value, scale, value, right ? { align: "right" } : {});
  const st = roleStyle("caption", scale, hangulIn(value)), need = Math.ceil(numberWidth(value, st.size!, faceOf(undefined, st)) / 0.94) + 16;
  // Beside the foot line's words, right-aligned, as wide as it needs (at least half the line when there is room).
  const inkEnd = taken.length ? Math.max(...taken.map((e) => { const k = inkOf(e as TextEl); return k.x + k.w; })) : -Infinity;
  const x = taken.length ? Math.max(snap(inkEnd + 24), Math.min(snap((a + b) / 2), snap(b - need - 4))) : a;
  const onFoot = line(x, b - x, taken.length > 0), shrunk = els.map((e) => (taken.includes(e) ? { ...e, w: Math.min(e.w, x - 24 - e.x) } : e));
  // Clear of photos and of other text by its ink (a long role or caption runs past its box into the foot band).
  const clear = (c: TextEl, all: Element[]) => !all.some((e) => e !== c && !taken.includes(e) && (e.type === "text" || e.type === "image") && !fullBleed(e) && (hit(e, c) || (e.type === "text" && hit({ ...e, ...inkOf(e, theme) }, c))));
  const footOk = taken.every((e) => e.x < x - 24 && (e.paragraphs?.[0]?.align ?? "left") === "left") && clear(onFoot, els);
  if (footOk && b - x >= need) return [...shrunk, onFoot];
  // No room there (a cover's presenter and date, a portrait's attribution, a long source): the head band, right, beside
  // a label cut to the left half, when no photo or other text is there.
  const label = els.map((e) => (e.type === "text" && e.y < 64 && e.x < 640 && e.x + e.w > 616 ? { ...e, w: 536 } : e)), onHead = { ...line(640, 560, true), y: 26 };
  if (clear(onHead, label)) return [...label, onHead];
  return footOk ? [...shrunk, onFoot] : [...els, line(a, b - a, false)];
}
/** The row (index) a table's `focus` names: a body row's number (1 = the first under the header), or its first cell's words. */
export function litRowOf(t: TableEl, focus: string | undefined): number | undefined {
  const k = focus?.trim(), h = t.header ? 1 : 0, words = (c: TableEl["cells"][number][number]) => flatLine(c.paragraphs).trim();
  if (!k || /^(0|none)$/i.test(k)) return undefined;
  const byName = t.cells.findIndex((row, r) => r >= h && words(row[0]) === k), r = byName >= 0 ? byName : /^\d+$/.test(k) ? Number(k) - 1 + h : -1;
  return r >= h && r < t.rows.length ? r : undefined;
}
const litWeight = (k: number) => (k ? 600 : 700);
type Cell = TableEl["cells"][number][number];
/** The row a page is about set apart (round r7 B14: six report pages of tables, steps and lists with no focal colour looked
 * alike): on the surface colour, its words bold, its label in the accent; what was set on it by hand (a fill, a colour, a
 * bolder weight) stays. */
export function litTable(t: TableEl, focus: string | undefined): TableEl {
  const at = litRowOf(t, focus);
  return at === undefined ? t : { ...t, cells: t.cells.map((row, r) => (r !== at ? row : row.map((c, k): Cell => ({ ...c, fill: c.fill ?? "surface", paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => ({ ...x, weight: Math.max(litWeight(k), x.weight ?? 0), ...(!k && x.color === undefined && { color: "accent1" }) })) })) })))) };
}
/** A row's name: its first cell's words. */
export const rowWords = (row: Cell[]) => flatLine(row[0].paragraphs).trim();
/** The row lit now. The group's record (`look`) says which was lit (`row`: its place and its name): that row, wherever it has
 * moved (a row put over it by hand, W6 re-review n7), lit or set plain by hand since: a row the user made look lit is theirs
 * (W6 review 4 n2). With its name edited, the one at `focus`'s or its old place or the only one that looks lit (on a fill, or
 * with the fill taken off: n3). No record (an older build's): the row `focus` names, else the only one that looks lit. */
export function litRowNow(t: TableEl, focus: string | undefined, look: Record<string, string> = {}): number | undefined {
  if (!focus?.trim() || /^(0|none)$/i.test(focus.trim())) return undefined;
  const bold = (row: Cell[]) => row.every((c, k) => c.paragraphs.every((p) => p.runs.every((x) => (x.weight ?? 0) >= litWeight(k) && (k > 0 || x.color === "accent1")))) && rowWords(row) !== "";
  const looks = (row: Cell[]) => bold(row) && row.every((c) => c.fill !== undefined), body = t.cells.map((_, r) => r).slice(t.header ? 1 : 0);
  const only = (which: (row: Cell[]) => boolean) => { const at = body.filter((r) => which(t.cells[r])); return at.length === 1 ? at[0] : undefined; };
  const named = litRowOf(t, focus);
  let row: [number, string] | undefined;
  const v = parsed<unknown>(look.row, null);
  if (Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "string") row = [v[0], v[1]];
  if (row) {
    const same = body.filter((r) => rowWords(t.cells[r]) === row![1]);
    if (same.length) return same.includes(row[0]) ? row[0] : same[0];
    const at = body.includes(row[0]) && bold(t.cells[row[0]]) ? row[0] : undefined;
    return only(looks) ?? at ?? only(bold) ?? named;
  }
  if (named !== undefined && (!look.lit || looks(t.cells[named]))) return named;
  return only(looks) ?? named;
}
/** What a row holds by itself, for the record of the group that lights it: each cell's fill, and its runs' weights and colours. */
export const rowStyle = (row: Cell[]) => row.map((c) => [c.fill ?? null, ...c.paragraphs.flatMap((p) => p.runs.map((x) => [x.weight ?? null, x.color ?? null]))]);
/** A lit row (litTable) set as it was (`style`: rowStyle before; none: plain), but for what was changed by hand since. */
export function unlitRow(row: Cell[], style: unknown): Cell[] {
  const was = Array.isArray(style) ? style as unknown[][] : [];
  return row.map((c, k) => {
    const [fill, ...runs] = was[k] ?? [], { fill: now, ...cell } = c, keep = now !== "surface" ? now : (fill as Cell["fill"] | null | undefined) ?? undefined;
    let i = 0;
    return { ...cell, ...(keep !== undefined && { fill: keep }), paragraphs: c.paragraphs.map((p) => ({ ...p, runs: p.runs.map((x) => {
      const [w, col] = (runs[i++] ?? []) as unknown[], { weight, color, ...run } = x;
      const wt = weight === litWeight(k) ? (w as number | null | undefined) ?? undefined : weight, cl = !k && color === "accent1" ? (col as typeof color | null) ?? undefined : color;
      return { ...run, ...(wt !== undefined && { weight: wt }), ...(cl !== undefined && { color: cl }) };
    }) })) } as Cell;
  });
}
/** A table slot's options given at insert (r2 B15): `table-emphasis` frames a column (1 = first), `table-columns`
 * sets relative column widths ("2,3,3,4", scaled to the table's width), `table-align` each column's alignment
 * ("left,right,right" or "l,r,r"). A list that does not match the table's columns is left out. */
function tableOptions(t: TableEl, given: Fill): TableEl {
  const list = (slot: string) => (given[slot] ?? "").split(/[,\s]+/).filter(Boolean);
  const n = t.columns.length, out: TableEl = { ...t };
  const em = Number(given["table-emphasis"]?.trim());
  if (Number.isInteger(em) && em >= 1 && em <= n) out.emphasisColumn = { index: em - 1 };
  const ws = list("table-columns").map(Number);
  if (ws.length === n && ws.every((w) => w > 0)) {
    const total = ws.reduce((a, b) => a + b, 0), cols = ws.map((w) => Math.round((t.w * w) / total));
    cols[n - 1] += t.w - cols.reduce((a, b) => a + b, 0);
    out.columns = cols;
  }
  const AL = { l: "left", c: "center", r: "right" } as const, al = list("table-align").map((a) => AL[a[0]?.toLowerCase() as keyof typeof AL]);
  if (al.length === n && al.every(Boolean)) out.columnAlign = al;
  return out;
}
/** A chart as a deck with `recipe` sets it: the recipe's axis and value labels ("all" every point: of every series when
 * there are several, so a prior period's bars are labelled beside the current's), its scale's data size (type-scale.json data: shown and talk decks at the reading
 * floor). In shown and talk decks a chart of chart.labelAll.max categories or fewer with one series labels every value
 * and so draws no grid (r3 B13: the other bars' values had to be said aloud; unlabelled grid lines read as decoration). */
export function chartDefaults<T extends { axis?: string; labels?: unknown; fontSize?: number; categories?: unknown; series?: unknown }>(e: T, recipe: string, scale: ScaleId): T {
  return { ...e, ...chartLook(e, recipe), fontSize: face("data", scale, false).size[1] };
}
/** The axis and value labels a chart takes in a deck with `recipe` (chartDefaults; lint chart-axis compares by it).
 * `own`: the labels the chart sets itself, when it does. */
export function chartLook(e: { categories?: unknown; series?: unknown; kind?: unknown }, recipe: string, own?: unknown): { axis: string; labels: true | string } {
  const l = kbMode("chart.valueLabels", recipe), axis = kbMode("chart.axis", recipe) as string;
  const n = Array.isArray(e.categories) ? e.categories.length : undefined, one = !Array.isArray(e.series) || e.series.length <= 1;
  if (covers("chart.labelAll.max", recipe) && e.kind !== "pie" && n !== undefined && n <= kbNum("chart.labelAll.max", recipe) && one)
    return { labels: true, axis: axis === "minimal" ? "none" : axis };
  const labels = l === "all" ? (one ? true : "all") : l, shown = own ?? labels;
  // Bars that carry every value need no grid: its lines run through the labels and say nothing they do not (round r7 B13).
  const every = e.kind !== "line" && e.kind !== "pie" && (shown === "all" || (shown === true && one));
  return { axis: every && axis === "minimal" ? "none" : axis, labels };
}
/** Furniture inserted on a slide with a photo keeps off it (r1 C19: the slide number on a white façade): text that would
 * sit on a picture ends 24px short of its left edge, right-aligned text (the deck name, the slide number) moved there. */
export function clearOfImages(children: Element[], slide: Element[]): Element[] {
  const photos = walk(slide).map((n) => n.el).filter((e) => e.type === "image" && e.w * e.h > 40000);
  const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const moved = new Set<Element>();
  const out = children.map((e) => {
    const p = photos.find((q) => hit(e, q));
    if (!p || e.type !== "text") return e;
    const edge = p.x - 24, right = e.paragraphs[0]?.align === "right";
    // With no room beside the photo (it starts where the text does: a portrait on the left, a full-bleed photo) the text
    // stays as it is, in its place on every slide, for lint to say a photo slide carries no furniture (r3: squeezed to
    // 80px it wrapped, and the fit note told the agent to shorten it).
    if (right ? edge - 80 < 160 : edge - e.x < 160) return e;
    const m = right ? (() => { const w = Math.min(e.w, Math.max(80, Math.floor((edge - 80) / 2))); return { ...e, x: edge - w, w }; })() : { ...e, w: Math.max(80, edge - e.x) };
    moved.add(m);
    return m;
  });
  // A text left of one moved there now ends 16px before it (the section label beside the deck name).
  return out.map((e) => { const m = [...moved].find((o) => o !== e && hit(o, e) && e.x < o.x); return m ? { ...e, w: Math.max(40, m.x - 16 - e.x) } : e; });
}
/** Runs in the mono face that hold Hangul set in the body face (weight 600 for a label), no tracking. */
function unmono(e: Element): Element {
  if (e.type === "group") return { ...e, children: e.children.map(unmono) };
  if (e.type !== "text" || !e.paragraphs.some((p) => p.runs.some((r) => r.font === "mono" && HANGUL.test(r.text)))) return e;
  return { ...e, paragraphs: e.paragraphs.map((p) => ({ ...p, runs: p.runs.map(({ font, tracking, ...r }) => (font === "mono" && HANGUL.test(r.text) ? { ...r, weight: Math.max(600, r.weight ?? 0) } : { ...r, ...(font && { font }), ...(tracking && { tracking }) })) })) };
}
/** A one-paragraph text whose box is shorter than one line of its own type (a build that sized the box by the Latin line
 * height before the Hangul one was set, r3) grown to that line, about the same middle (top or bottom kept as it aligns):
 * the app's measure calls such a box overflowing whatever the text, and no shorter text mends it. */
function holdLine(e: Element): Element {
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
    const { locked: _l, slot: _s, ...e } = el;
    const fonts = (ps: Paragraph[]) => ps.map((p) => ({ ...p, runs: p.runs.map(({ font, ...r }) => (font === undefined || font === theme.fonts.body ? r : { ...r, font })) }));
    // A group's insert record is the deck's, not the saved component's (its own insert records it again).
    if (e.type === "group") { const { component: _c, ...g } = e; return { ...g, children: g.children.map(strip) }; }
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
const MAX_COMPONENT = 64 * MB;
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
    // A built-in's photo slot that is drawn only when filled (cover's image behind the title) is listed with the others.
    const slots = slotsOf(c), images = [...walk(c.elements).flatMap(({ el }) => (el.type === "image" ? [`${el.name}${el.assetId ? "" : " (empty)"}`] : [])), ...(c.imageSlots ?? []).map((s) => `${s} (behind the text, under a scrim)`)];
    const r = Math.round;
    const scales = (["show", "read"] as const).filter((sc) => c.variants?.[sc]).map((sc) => `; in ${sc} decks: ${slotsOf(c, sc).join(", ")}`).join("");
    const limits = c.limits ? `; limits (Hangul / Latin characters, lines) ${Object.entries(c.limits).map(([k, [a, b, n]]) => `${k} ${a}/${b}${n ? `×${n}` : ""}`).join(", ")}` : "";
    const required = c.required?.length ? `; required: ${c.required.join(", ")}` : "";
    return `${kind} ${c.id} "${c.name}" at ${r(c.x)},${r(c.y)} ${r(c.w)}×${r(c.h)}; text slots: ${slots.join(", ") || "none"}${required}${images.length ? `; image slots: ${images.join(", ")}` : ""}${scales}${limits}${c.use ? ` — ${c.use}` : ""}`;
  };
  const own = userComponents();
  return [
    `Components. Insert: {"op":"insertComponent","slide":0,"component":"<id>","x":80,"y":200,"w":600,"text":{"<slot>":"…"},"images":{"<image slot>":"/absolute/photo.jpg"}} (x, y default to the listed place; w scales it, keeping the aspect, type included). A built-in filled with text: a required slot left out fails the insert; every other text slot left out is not drawn; focus, current, recommend(ed), variant, gradient, bar-N, now-at and spec-N-at take a value (focus "0": none lit); chart and table take tab-separated rows; source sets a source line in the foot band. An image slot left out stays as it is (an empty one a placeholder), except a photo behind the text, drawn only when given. Slots and their use: the colabo-design skill's kb/layouts.md. Save: {"op":"saveComponent","target":"<group>","name":"…"}.`,
    ...BUILTIN_COMPONENTS.map((c) => row("built-in", c)),
    ...(own.length ? own.map((c) => row("mine", c)) : ["mine: none yet"]),
    ...unreadable.map((u) => `unreadable: ${u.id}.component (${u.error}); left in place`),
  ].join("\n");
}
