// What the layouts are built from (shapes and text by role, lines stacked and centred, rows, the foot line), and what a
// component says of itself: its design by scale, its slots and images.
import { slotOf, type Element, type ImageEl, type Paragraph, type ShapeEl, type TextEl, type Theme } from "../model";
import { HANGUL } from "../text";
import { normalize, walk } from "../tree";
import { LADDER, num as kbNum, roleLadder, type ScaleId } from "../../kb";
import { family, wideOf, HEADING_ROLES, roleStyle, faceOf, textLines, sizeFor, most, koLh, hangulIn, withText, type Role, type Squeeze, type Style } from "./type";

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
  /** Built-ins: the slot whose rows the `keep` cells are drawn from (plain-bars' bars): a replace draws them from the rows
   * it is given and never carries the old cells, and fails without the rows. */
  data?: string;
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
type Variant = { elements?: Element[]; build?: Build; fit?: Record<string, number[]>; roles?: Record<string, Role>; slots?: string[] };
/** An insert's text by slot (paragraph values as their lines). */
export type Fill = Record<string, string>;

export const box = (elements: Element[]) => {
  const { x, y, w, h } = normalize([{ id: "", name: "box", type: "group", x: 0, y: 0, w: 0, h: 0, children: elements }])[0];
  return { x, y, w, h };
};

// Built-in parts. Only bg, surface, text, muted and accent1 (every built-in theme and newDeck() set them), one accent at
// most, radius ≤ 8 (images 12). Type goes by role (plan repo specs/design-system.md 3.1): display, title and
// number runs use the theme's heading font ("heading", at its weight), the rest (labels too) the body. Body parts sit
// under a 56px title at y 64 and fill the space below it; `slide` ones are a whole slide with their own title. components.test.ts lints each alone on a slide under every theme.
export const at = (name: string, x: number, y: number, w: number, h: number) => ({ id: "", name, x, y, w, h });
export const text = (name: string, x: number, y: number, w: number, h: number, value: string, style: Style = {}, extra: Partial<TextEl> = {}): TextEl => {
  const { lh, align, ...run } = style;
  return { ...at(name, x, y, w, h), type: "text", paragraphs: value.split("\n").map((t): Paragraph => ({ ...(align && { align }), ...(lh && { lineHeight: lh }), runs: [{ text: t, ...run }] })), ...extra };
};
export const rect = (name: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "rect", fill, ...extra });
export const line = (name: string, x: number, y: number, w: number, h: number, color = "muted", width = 1): ShapeEl =>
  ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color, width } });
export const dot = (name: string, x: number, y: number, d: number, fill: string, extra: Partial<ShapeEl> = {}): ShapeEl =>
  ({ ...at(name, x, y, d, d), type: "shape", geometry: "ellipse", fill, ...extra });
/** An empty image slot (insertComponent `images` fills it). */
export const image = (name: string, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl =>
  ({ ...at(name, x, y, w, h), type: "image", fit: "cover", ...extra });
// A short right-pointing arrow centred on y: a line and a triangle turned 90° as its head.
export const arrow = (name: string, x: number, y: number, w: number, color = "muted"): ShapeEl[] => [
  line(name, x, y, w - 10, 0, color, 2),
  // 14 px tall so its box edge is clearly apart from the line's y (lint near-align).
  { ...at(`${name}-head`, x + w - 14, y - 7, 14, 14), type: "shape", geometry: "triangle", fill: color, rotation: 90 },
];

// Type roles (plan repo specs/design-system.md 3.1). Line heights and tracking are the Latin ones; a fill with Hangul
// takes the Korean ones.
export const display = (size: number, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 0.95, ...more });
export const title = (size = 56, more: Style = {}): Style => ({ font: "heading", size, tracking: -10, lh: 1.05, ...more });
export const number = (size = 96, more: Style = {}): Style => ({ font: "heading", size, tracking: -20, lh: 1, ...more });
export const lead = (size = 28, more: Style = {}): Style => ({ size, weight: 600, lh: 1.2, ...more });
export const body = (size = 24, more: Style = {}): Style => ({ size, lh: 1.4, ...more });
export const label = (size = 16, more: Style = {}): Style => ({ size, weight: 500, color: "muted", lh: 1.2, ...more });
export const caption = (size = 18, more: Style = {}): Style => ({ size, color: "muted", lh: 1.35, ...more });
type Line = { name: string; placeholder: string; role: Role; lines: number; style?: Style; gap?: number; fixed?: boolean; tight?: boolean;
  /** At most the first line's size divided by this (a shown deck's focal ratio, rules.json type.focalRatio.min). */
  under?: number };
/** Lines of text set in their roles, centred as one block on the slide (around y `mid`), each at the largest size of
 * its ladder that keeps it within its lines (a squeezed family steps down further). Empty lines are left out. */
export function centredBlock(f: Fill, rows: Line[], scale: ScaleId, theme: Theme | undefined, sq: Squeeze | undefined, opts: { x?: number; w?: number; mid?: number; align?: Paragraph["align"] } = {}): Element[] {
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

export type DefOpts = Pick<Component, "aliases" | "kind" | "fit" | "slots" | "roles" | "variants" | "limits" | "required" | "keep" | "data" | "centre" | "heads" | "imageSlots" | "twoTone" | "ties" | "foot" | "leading">;
export const def = (id: string, name: string, use: string, elements: Element[], opts: DefOpts = {}): Component =>
  ({ id, name, use, ...box(elements), elements, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) });
/** A built-in drawn from what is filled in (see Component.build). */
export const adaptive = (id: string, name: string, use: string, build: Build, opts: DefOpts = {}): Component =>
  ({ ...def(id, name, use, build({}), opts), build });

// A number slot's placeholder set as a fill would set it (unit at half size).
export const unitText = (el: TextEl): TextEl => ({ ...el, paragraphs: withText(el.paragraphs, el.paragraphs[0].runs[0].text, { unit: true }) });

// ---- layouts that adapt to what is filled in: the number of items given, and short or long text ----
// A small set of variants per layout, chosen once at insert from estimated line counts; never a general layout engine
// (plan repo specs/design-system.md 9.2).
export const filled = (f: Fill) => Object.values(f).some((v) => v.trim() !== "");
/** How many items an insert fills: the highest N among slots matching `re` (N in its first group) that have text,
 * kept within min…max; with no text at all, max (the placeholder preview). */
export function count(f: Fill, re: RegExp, min: number, max: number): number {
  if (!filled(f)) return max;
  const n = Math.max(0, ...Object.entries(f).filter(([, v]) => v.trim()).map(([k]) => Number(re.exec(k)?.[1] ?? 0)));
  // Filled, a layout draws the items given, however few (r1: a row padded with sample items left holes when they went).
  return Math.min(max, Math.max(Math.min(min, 1), n));
}
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** The `size` value slot: the most px a layout's main text (its numbers, its claim) may take, so one role keeps one size
 * across slides when the agent holds it at the tightest slide's (r3 B12); undefined when not a size.
 * Whole px: a cap of 96.5 was drawn at 96.5px and said to be 97 (W5 re-review n3). */
export const capOf = (f: Fill) => { const n = Math.floor(Number(f.size?.trim())); return Number.isFinite(n) && n >= 12 ? n : undefined; };
/** Air a row of text may take above and below its lines, as a multiple of the text size: past its own size on each side
 * a ruled row reads as an empty form field, not a row (r2: 1.5 × looked like one in the app's renders of tester B's
 * spec-list and comparison; 1 × still reads as a list). */
export const ROW_AIR = 1;
/** The pitch of n rows spread over `room` (insertComponent h, r2): their own pitch `min` at least, at most the text
 * (`textH`, at `size` px) with ROW_AIR of air above and below; without a room, `min`. */
export const rowPitch = (n: number, room: number | undefined, min: number, textH: number, size: number) => {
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
export const snap = (v: number) => Math.round(v / 8) * 8;
/** Top of a block `h` tall centred in the space under a slide title (y 176–624), on the 8px grid; a short block sits a
 * little lower so it still reaches `reach` (70% of the height: lint vertical-balance), as a deliberate, low-centred row. */
export const centred = (h: number, min = 176, reach = 504) => Math.max(min, snap(400 - h / 2), Math.ceil((reach - h) / 8) * 8);
/** The room under a slide title (y 176–624) and the share of it a body block's boxes should fill: a short row of
 * numbers, steps or dates whose ink covers less than about half reads as a thin strip with empty bands above and below
 * it (r1b). Boxes run past the ink by the line height (a 128px number's box is 144px, its figures about 92px), so half
 * the room in ink is about 0.6 of it in boxes. */
export const ROOM = 448, FILL = 0.6;
/** The share of a box (insertComponent h) a row layout's block fills before the insert says it falls short (FILL). */
export const FILL_SHARE = FILL;
/** Shown and talk decks: of `plans` (the standard sizes first, then each one step larger along the scale), the first
 * whose block `h` fills FILL of the room, else the largest. One step adds well under the 0.4 of the room between FILL
 * and the room's end, so the block never reaches the foot band. */
export function grow<T extends { h: number }>(plans: T[], room = ROOM): T {
  return plans.find((q) => q.h >= FILL * room) ?? plans.at(-1)!;
}
/** In a box (a body area under a title, insertComponent h): the largest plan that still fits it, so the block grows
 * into the room it is given rather than stopping at FILL and being centred low (r5 C1, C8, A6: nine titled slides read
 * "title, an empty band, a row low on the slide"); the smallest when none fits. */
export function fitPlan<T extends { h: number }>(plans: T[], room: number): T {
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
export const above = (from: number, max: number, ok: (z: number) => boolean) => [...new Set([...LADDER, max])].filter((z) => z > from && z <= max && ok(z)).sort((a, b) => a - b);
/** The share of its room a row of items side by side fills before it is set down the area instead, and the least room that
 * is done in (a page's share beside its bullets keeps the row). */
const STACK_UNDER = 0.75, STACK_ROOM = 320;
/** A row layout given a room (the body area under its title, or a page's) whose items side by side fill less than
 * STACK_UNDER of it, their type bound by the column's width: the items are set down the area instead (r6 A21–24, C8, C10, C15, C18: a thin
 * band under the title and the bottom of the slide empty, with no words left in the recipe's budget to fill it with).
 * So are items too tall for their room side by side. `variant` chooses: "columns" keeps them side by side, "rows" sets them
 * down. */
export const stacks = (f: Fill, room: number | undefined, h: number): boolean => {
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
export const rowInset = (P: number, h: number) => { const d = Math.round((P - h) / 2); return d >= 8 ? d : P - h >= 8 ? 8 : 0; };
/** Plans that step two families up alternately (a first, then b), each through its own ascending sizes. */
export function steps(a0: number, b0: number, as: number[], bs: number[]): { a: number; b: number }[] {
  const out = [{ a: a0, b: b0 }];
  for (let i = 0, j = 0; i < as.length || j < bs.length;) {
    const last = out.at(-1)!;
    if (i < as.length) out.push({ ...last, a: as[i++] });
    if (j < bs.length) out.push({ ...out.at(-1)!, b: bs[j++] });
  }
  return out;
}
/** n columns across the 1120px content width with `gap` between: their x and width. */
export const columns = (n: number, gap: number) => ({ xs: range(n).map((i) => 80 + i * ((1120 - (n - 1) * gap) / n + gap)), w: (1120 - (n - 1) * gap) / n });
/** The foot line (colabo-design: y 664–692): every foot text (a source, a footnote, a contact, the slide number) in one
 * box at the scale's caption size and one line height, so one line fits its box at every scale (18px × 1.45 = 26.1px
 * in 28px; r3: 24px boxes overflowed with any Hangul source) and every foot line on a slide shares one baseline. */
export const FOOT_LINE = { y: 664, h: 28, lh: 1.45 } as const;
export const footLine = (name: string, x: number, w: number, placeholder: string, scale: ScaleId, value = "", more: Style = {}) =>
  text(name, x, FOOT_LINE.y, w, FOOT_LINE.h, placeholder, { ...roleStyle("caption", scale, hangulIn(value), { color: "muted" }), lh: FOOT_LINE.lh, ...more });
/** A source line in the foot band, flush left (the slide number keeps the right). */
export const footSource = (scale: ScaleId, value = "") => footLine("source", 80, 960, "Source: name, date", scale, value);
/** The source line of a layout that draws one only when it is given (and in its preview). */
export const sourceLine = (f: Fill, scale: ScaleId) => (f.source?.trim() || !filled(f) ? [footSource(scale, f.source)] : []);
/** The live slide number, right on the foot line in the source's size and face (one baseline with it). */
export const pageNumber = (scale: ScaleId) => footLine("page-number", 1120, 80, "", scale, "", { align: "right", field: "slideNumber" });
/** The focal ratio a scale's recipes keep (rules.json type.focalRatio.min): show 2.5, talk 2, read 1.3. */
export const RATIO: Record<ScaleId, number> = { show: kbNum("type.focalRatio.min", "keynote"), talk: kbNum("type.focalRatio.min", "pitch"), read: kbNum("type.focalRatio.min", "report") };
export const DIM = kbNum("emphasis.dimOpacity", "default");
/** A small line the audience still reads (a sub-name under a bar, an example's line, a marker's label): in shown and talk
 * decks the body role at its smallest (rules.json type.kicker.min, the reading floor), muted; in read decks a caption. */
export const smallRead = (scale: ScaleId, hangul: boolean): Style => scale === "read" ? roleStyle("caption", scale, hangul, { color: "muted" })
  : roleStyle("body", scale, hangul, { color: "muted", size: roleLadder("body", scale, hangul).at(-1) });
/** Text in a role at the largest size of its ladder at which every one of `texts` keeps to `lines` lines in `w`. */
export const roleSize = (role: Role, scale: ScaleId, texts: string[], w: number, lines: number, theme?: Theme, k = 1, cap = Infinity) => {
  const hangul = hangulIn(...texts), st = roleStyle(role, scale, hangul), fc = faceOf(theme, st, k);
  const ladder = roleLadder(role, scale, hangul).filter((x, _, all) => x <= cap || x === all.at(-1));
  return { size: sizeFor(texts, ladder, w, lines, fc), st, fc };
};
export const valueOf = (f: Fill, slot: string, placeholder: string) => (f[slot]?.trim() ? f[slot] : placeholder);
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
export const underTitle = (head: TextEl[]) => (head.length ? head[0].y + head[0].h - 4 + 32 : 176);
/** The room a row has under its own title (from the rhythm under it to the body area's end), when it has one and no
 * box was given (the insert gives one: the same). */
export const roomUnder = (head: TextEl[], room?: number) => room ?? (head.length ? BODY_END - rhythmTop(underTitle(head)) : undefined);
/** The display slots of the row layouts that take an own title. */
export const TITLED = new Set(["process", "timeline-years", "metric-grid", "metric-grid-2", "metric-grid-4", "focus-list", "matrix-2x2", "chart-pair"]);
/** The 1-based item an index slot ("focus", "current") names, within 1…n (default `d`). */
export const indexOf = (f: Fill, slot: string, n: number, d = 1) => Math.min(n, Math.max(1, Math.round(Number(f[slot]) || d)));
/** The item an author lights (an index slot, 1-based); "0" or "none" lights none (0); default `d`. */
export const lit = (f: Fill, slot: string, n: number, d = 1) => (/^(0|none)$/i.test(f[slot]?.trim() ?? "") ? 0 : indexOf(f, slot, n, d));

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
  // Screens and product cut-outs (screenshot, screen-zoom, product-stage, availability, spec-callout) are the product's own, and plain-list's logos are no photos.
  const photos = isUserComponentId(c.id) || /^(screenshot|screen-zoom|product-stage|availability|spec-callout|plain-list)$/.test(c.id) ? [] : imageSlotsOf(c, scale);
  return [...new Set([...walk(d.elements).flatMap(({ el }) => (el.type === "text" || el.type === "table" || (el.type === "shape" && el.paragraphs?.length) ? [el.name] : [])), ...(d.slots ?? []), ...(c.foot ? ["source"] : []),
    ...(photos.length && !c.aliases?.credit ? ["credit"] : []), ...(photos.includes("image") ? ["anchor"] : []), ...(takesTitle(c, scale) ? ["title"] : [])])];
};

/** Names of the image children an insert can fill (`images`): empty slots and images alike. */
export const imageSlotsOf = (c: Component, scale?: ScaleId) => [...new Set([...walk(designOf(c, scale).elements).flatMap(({ el }) => (el.type === "image" ? [el.name] : [])), ...(c.imageSlots ?? [])])];
/** How low a body block under a title reaches (lint vertical-balance, rules.json layout.balance.min): 70% of the height
 * (y 504), a read deck's 77% (y 555, r2: 80% of a report page's body area). */
export function reachOf(recipe: string | undefined) { return Math.ceil((kbNum("layout.balance.min", recipe) / 100) * 720); }

export const ID = /^my-[a-z0-9-]{1,60}$/;
export const isUserComponentId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
