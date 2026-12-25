// The house style (recipe and theme plain): white, black type, one grey; a title on the left third and the content on the
// right two thirds, both centred on the slide's middle; SemiBold and Regular only, no rules, no boxes, nothing small. The
// geometry is the owner's signed-off deck's (src/lint/fixtures/house-good.json). Sizes are fixed but for the ladders named
// here; text that does not fit at the smallest fails the insert, naming the slot.
import { fail } from "../draft";
import { parsed, type Element, type ShapeEl, type Theme } from "../model";
import { HANGUL } from "../text";
import { text, rect, image, at, adaptive, filled, range, lit, type Build, type Component, type Fill } from "./parts";
import { faceOf, fits, isFigure, textLines, width, wrapWords, type Style } from "./type";

/** Left column (the title block), right column (the content), the slide's middle. */
const LX = 80, LW = 368, RX = 488, RW = 712, MID = 360, FULL = 1120;
/** A centred block starts under the head band (y 64); one that tall reaches into the foot band (y ≥ 620) as far as y 656,
 * as the reference's three stacked numbers do, and no further. */
const TOP = 64, END = 656;

type Block = { h: number; make: (y: number) => Element[] };
const stack = (parts: (Block | number)[]): Block => {
  const h = parts.reduce<number>((t, p) => t + (typeof p === "number" ? p : p.h), 0);
  return { h, make: (y) => parts.flatMap((p) => { if (typeof p === "number") { y += p; return []; } const out = p.make(y); y += p.h; return out; }) };
};
/** Blocks side by side (a 2 × 2 row of numbers): as tall as the tallest. */
const side = (parts: Block[]): Block => ({ h: Math.max(...parts.map((p) => p.h)), make: (y) => parts.flatMap((p) => p.make(y)) });
const gapped = (parts: Block[], gap: number) => stack(parts.flatMap((p, i) => (i ? [gap, p] : [p])));

/** The theme's heading weight, which SemiBold text in the body face takes too. */
const semi = (theme?: Theme) => theme?.fonts.headingWeight ?? 600;
const heading = (lh: number, more: Style = {}): Style => ({ font: "heading", tracking: -10, lh, ...more });
const regular = (lh: number, more: Style = {}): Style => ({ lh, ...more });

function tooLong(id: string, slot: string, value: string, size: number, w: number, lines: number, theme: Theme | undefined, st: Style): never {
  const fc = faceOf(theme, st), took = textLines(value, size, w * 0.94, fc), per = Math.max(1, Math.floor((w * 0.94) / (width(value, size, fc) / Math.max(1, [...value].length))));
  return fail(`insertComponent "${id}": "${slot}" takes ${took} lines at ${size}px in its ${w}px column and holds ${lines} (about ${per * lines} characters like these${lines > 1 ? `, ${per} a line` : ""}); shorten it or split the slide`);
}
/** One text at the largest of `sizes` at which it keeps to `lines` lines in `w`, its box as tall as the lines it takes. */
function line(id: string, slot: string, value: string, x: number, w: number, sizes: number[], lines: number, st: Style, theme?: Theme, more: Style = {}): Block & { size: number } {
  const fc = faceOf(theme, st), size = sizes.find((z) => fits(value, z, w, lines, fc)) ?? tooLong(id, slot, value, sizes.at(-1)!, w, lines, theme, st);
  // Latin display type (60px and up) is set tight; the line heights here are the Hangul ones the reference was set in.
  const lh = size >= 60 && !HANGUL.test(value) ? 1.05 : st.lh!;
  const n = Math.min(lines, Math.max(1, textLines(value, size, w, fc))), h = Math.ceil(size * lh * n);
  return { h, size, make: (y) => [text(slot, x, y, w, h, value, { ...st, ...more, size, lh })] };
}
/** A block centred on the slide's middle, kept between the head and the foot band. */
function centre(id: string, b: Block, what: string): Element[] {
  if (b.h > END - TOP) fail(`insertComponent "${id}": ${what} is ${Math.ceil(b.h)}px tall and the slide holds ${END - TOP}px; shorten it or split the slide`);
  return b.make(Math.max(TOP, Math.round(MID - b.h / 2)));
}
/** A slot's words: given (filled), its sample in the preview, else none. */
const word = (f: Fill, slot: string, sample: string) => (filled(f) ? f[slot]?.trim() ?? "" : sample);
/** Tab-separated rows, each row's cells trimmed: a row may begin with an empty cell (a table's corner), which trimming
 * the whole text would take away and shift that row's cells one column left. */
const rowsOf = (f: Fill, slot: string, sample: string) =>
  (filled(f) ? f[slot] ?? "" : sample).split("\n").filter((l) => l.trim()).map((l) => l.split("\t").map((c) => c.trim()));

/** The title on the left (40px, up to three lines), a grey note under it, then the explaining text (up to four lines). */
function left(id: string, f: Fill, theme?: Theme): Element[] {
  const title = line(id, "title", word(f, "title", "Week 1: what changed"), LX, LW, [40], 3, heading(1.3), theme);
  const note = word(f, "note", ""), explain = word(f, "explain", "What the slide shows");
  return centre(id, stack([title,
    ...(note ? [16, line(id, "note", note, LX, LW, [24], 2, regular(1.5, { color: "muted" }), theme)] : []),
    ...(explain ? [note ? 12 : 20, line(id, "explain", explain, LX, LW, [24], 4, regular(1.4), theme)] : [])]), "the title block");
}
/** The two columns side by side: the right one moved a few px (at most 12) where one of its tops would fall 1–6px from a
 * top on the left, which reads as a slip (lint near-align), not as two centred blocks. */
function beside(l: Element[], r: Element[]): Element[] {
  const near = (s: number) => r.some((a) => l.some((b) => { const d = Math.abs(a.y + s - b.y); return d >= 1 && d <= 6; }));
  const s = [0, ...range(12).flatMap((i) => [-(i + 1), i + 1])].find((k) => !near(k)) ?? 0;
  return [...l, ...r.map((e) => ({ ...e, y: e.y + s }))];
}
/** A big number's box sits this far left of its column so its ink lines up with the text under it. */
const optical = (size: number) => Math.round(size / 24);

const cover: Build = (f, theme) => {
  const id = "plain-cover", title = line(id, "title", word(f, "title", "A title that says what this is about"), LX, FULL, [72, 64, 56], 2, heading(1.2), theme);
  const sub = word(f, "subtitle", "One line on who it is for and why now"), meta = word(f, "meta", "Date · Name");
  return centre(id, stack([title, ...(sub ? [16, line(id, "subtitle", sub, LX, FULL, [28], 2, regular(1.4), theme)] : []),
    ...(meta ? [40, line(id, "meta", meta, LX, FULL, [20], 1, regular(1.5, { color: "muted" }), theme)] : [])]), "the cover's text");
};

const LIST_SAMPLE = [["First point", "What it means for the room"], ["Second point", "Why it matters now"], ["Third point", "Why it comes last"]];
const list: Build = (f, theme) => {
  const id = "plain-list", n = filled(f) ? Math.max(0, ...Object.keys(f).filter((k) => f[k].trim()).map((k) => Number(/^item-(\d+)/.exec(k)?.[1] ?? 0))) : 3;
  if (filled(f) && (n < 2 || n > 5)) fail(`insertComponent "${id}": it takes 2 to 5 items (item-1 … item-5), ${n} given`);
  const sw = semi(theme), gap = n <= 3 ? 48 : n === 4 ? 40 : 32;
  const items = range(n).map((i) => {
    const s = LIST_SAMPLE[i] ?? LIST_SAMPLE[0], head = word(f, `item-${i + 1}`, s[0]), desc = word(f, `item-${i + 1}-desc`, s[1]);
    if (!head) fail(`insertComponent "${id}": item-${i + 1} is empty; give items 1 to ${n} in order`);
    // A logo (images logo-N) on the head's line, 12px after its text, as tall as the line and up to 200px wide, whole.
    const aspect = Number(f[`logo-${i + 1}`]), lw = aspect > 0 ? Math.min(200, Math.round(45 * aspect)) : 0, st = regular(1.4, { weight: sw });
    const hw = lw ? RW - 12 - lw : RW, t = line(id, `item-${i + 1}`, head, RX, hw, [32], 2, st, theme);
    // shortcut: a head that wraps puts its logo after the column's end of its first line, not its measured first line.
    const lx = RX + Math.min(hw, Math.ceil(width(head, 32, faceOf(theme, st)))) + 12;
    const h: Block = lw ? { h: t.h, make: (y) => [...t.make(y), image(`logo-${i + 1}`, lx, y, lw, 45, { fit: "contain", radius: 0 })] } : t;
    return desc ? stack([h, 8, line(id, `item-${i + 1}-desc`, desc, RX, RW, [26], 2, regular(1.5), theme)]) : h;
  });
  const end = word(f, "conclusion", "");
  return beside(left(id, f, theme), centre(id, stack([gapped(items, gap), ...(end ? [48, line(id, "conclusion", end, RX, RW, [32], 2, regular(1.4, { weight: sw }), theme)] : [])]), "the list"));
};

const NUMBER_SAMPLE = [["203.3만", "Daily visits, measured"], ["63.1만", "People who asked something"], ["31.0%", "Share of visits that asked"], ["4.2만", "A fourth number"]];
const numbers: Build = (f, theme) => {
  const id = "plain-numbers", n = filled(f) ? Math.max(0, ...Object.keys(f).filter((k) => f[k].trim()).map((k) => Number(/^(?:metric|label|sub)-(\d+)$/.exec(k)?.[1] ?? 0))) : 3;
  if (filled(f) && n > 4) fail(`insertComponent "${id}": it takes 1 to 4 numbers, ${n} given`);
  // No number is lit by default (lit clamps its default to 1).
  const at = f.focus?.trim() ? lit(f, "focus", n) : 0, st = heading(1.2, { weight: semi(theme) });
  const nums = range(n).map((i) => word(f, `metric-${i + 1}`, NUMBER_SAMPLE[i][0]));
  nums.forEach((v, i) => { if (!v) fail(`insertComponent "${id}": metric-${i + 1} is empty; give numbers 1 to ${n} in order`); });
  const w = n === 4 ? 340 : RW, ladder = n === 1 ? [200, 160, 128, 104] : n === 4 ? [72] : [96, 80, 72], fc = faceOf(theme, st);
  // One size for every number of the slide: the largest at which each fits its box on one line. A figure has no space to
  // wrap at, so it is measured whole, without the margin a wrapping line keeps (the reference's "120.1만건" at 72 in 340px).
  const fitsBox = (v: string, z: number) => width(v, z, fc) <= w + optical(z);
  const size = ladder.find((z) => nums.every((v) => fitsBox(v, z)));
  if (size === undefined) {
    const i = nums.findIndex((v) => !fitsBox(v, ladder.at(-1)!)), z = ladder.at(-1)!;
    fail(`insertComponent "${id}": "metric-${i + 1}" ("${nums[i]}") is ${Math.ceil(width(nums[i], z, fc))}px at ${z}px and its column holds ${w + optical(z)}px on one line; write it shorter (a larger unit: 만, 억, K, M) or split the slide`);
  }
  // `short`: the label on one line and no second line under it (what the block would take: the message when it is too tall).
  const metric = (i: number, x: number, short = false) => {
    const z = size!, h = Math.ceil(z * 1.2), label = word(f, `label-${i + 1}`, NUMBER_SAMPLE[i][1]), sub = short ? "" : word(f, `sub-${i + 1}`, "");
    const num: Block = { h, make: (y) => [text(`metric-${i + 1}`, x - optical(z), y, w + optical(z), h, nums[i], { ...st, size: z, ...(at === i + 1 && { color: "accent1" }) })] };
    const one: Block = { h: Math.ceil(26 * 1.5), make: () => [] };
    return stack([num, ...(label ? [4, short ? one : line(id, `label-${i + 1}`, label, x, w, [26], 2, regular(1.5), theme)] : []), ...(sub ? [line(id, `sub-${i + 1}`, sub, x, w, [24], 2, regular(1.5, { color: "muted" }), theme)] : [])]);
  };
  const blockOf = (short: Set<number>) => n === 4 ? gapped([side([metric(0, RX, short.has(0)), metric(1, RX + 372, short.has(1))]), side([metric(2, RX, short.has(2)), metric(3, RX + 372, short.has(3))])], 48) : gapped(range(n).map((i) => metric(i, RX, short.has(i))), 36);
  const block = blockOf(new Set());
  if (block.h > END - TOP) {
    // The labels' second lines are what makes the block too tall (the numbers' size is set by their width): name the
    // ones to take out, from the last number back, until it fits, and say how many the slide has room for.
    const extra = range(n).filter((i) => metric(i, RX, true).h < metric(i, RX).h), cut = new Set<number>();
    for (const i of [...extra].reverse()) { if (blockOf(cut).h <= END - TOP) break; cut.add(i); }
    const keep = extra.length - cut.size, said = [...cut].reverse().map((i) => word(f, `sub-${i + 1}`, "") ? `the second line of "label-${i + 1}"` : `the end of "label-${i + 1}" (it wraps to a second line)`);
    fail(`insertComponent "${id}": the numbers are ${Math.ceil(block.h)}px tall and the slide holds ${END - TOP}px; ${["one", "two", "three", "four"][n - 1]} number${n > 1 ? "s" : ""} at ${size}px leave room for ${keep ? `a second line under ${keep === 1 ? "one label" : `${keep} labels`}` : "one line under each label"}: put ${said.join(" and ")} in explain or drop ${cut.size > 1 ? "them" : "it"}, or split the slide`);
  }
  return beside(left(id, f, theme), centre(id, block, "the numbers"));
};

const statement: Build = (f, theme) => {
  const id = "plain-statement", said = word(f, "claim", "The one thing to remember, said in a sentence");
  // 96px while the claim keeps to two lines; a longer one steps down the three-line ladder.
  const claim = fits(said, 96, FULL, 2, faceOf(theme, heading(1.3))) ? line(id, "claim", said, LX, FULL, [96], 2, heading(1.3), theme) : line(id, "claim", said, LX, FULL, [72, 64, 56, 48], 3, heading(1.3), theme);
  const by = word(f, "by", ""), explain = word(f, "explain", "");
  return centre(id, stack([claim, ...(by ? [40, line(id, "by", by, LX, FULL, [28], 2, regular(1.5, { color: "muted" }), theme)] : []),
    ...(explain ? [28, line(id, "explain", explain, LX, FULL, [24], 4, regular(1.4), theme)] : [])]), "the statement");
};

/** A figure with thousands separators and a unit after it ("1,700억", "31.0%"): its number, or undefined. */
const amount = (t: string) => { const m = /^[+]?(\d[\d,]*(?:\.\d+)?|\.\d+)/.exec(t.trim()); return m ? Number(m[1].replace(/,/g, "")) : undefined; };
const BARS_SAMPLE = "First\t49\nSecond\t47\nThird\t44\tthe one we make\nFourth\t38";
const bars: Build = (f, theme) => {
  const id = "plain-bars", sw = semi(theme);
  const rows = rowsOf(f, "bars", BARS_SAMPLE);
  if (rows.length < 2 || rows.length > 8) fail(`insertComponent "${id}": "bars" takes 2 to 8 rows (label<TAB>value, a note optional), ${rows.length} given`);
  const values = rows.map((r, i) => {
    const v = amount(r[1] ?? "");
    return v === undefined ? fail(`insertComponent "${id}": row ${i + 1} of "bars" ("${r.join("\\t")}") has no value: write label<TAB>value, the value a number from zero up ("1,700억", "31.0%")`) : v;
  });
  const lit = new Set((f.highlight ?? "").split(",").map((s) => Math.round(Number(s))).filter((k) => k >= 1 && k <= rows.length));
  const nameSt = regular(1.5), valueSt = regular(1.5, { weight: sw }), noteSt = regular(1.5, { color: "muted" });
  const nf = faceOf(theme, { ...nameSt, size: 24 }), vf = faceOf(theme, { ...valueSt, size: 26 }), tf = faceOf(theme, { ...noteSt, size: 24 });
  const wide = (t: string, z: number, fc: typeof nf) => Math.ceil(width(t, z, fc) / 0.94);
  rows.forEach((r, i) => { if (!fits(r[0], 24, 220, 1, nf)) tooLong(id, `bars row ${i + 1}'s label`, r[0], 24, 220, 1, theme, nameSt); });
  const labelW = Math.min(220, Math.max(...rows.map((r) => wide(r[0], 24, nf)))), x0 = RX + labelW + 16;
  // Each row's value (12px after its bar) and note fit in the column: the longest bar ends where the tightest row allows.
  const tail = rows.map((r) => 12 + wide(r[1], 26, vf) + (r[2] ? 12 + wide(r[2], 24, tf) : 0));
  const top = Math.max(...values) || 1, k = Math.min(...values.map((v, i) => (v > 0 ? (RX + RW - x0 - tail[i]) / v : Infinity)));
  if (!Number.isFinite(k) || k * top < 120) fail(`insertComponent "${id}": the values and notes leave the longest bar ${Math.max(0, Math.floor(k * top))}px of the ${RX + RW - x0}px after the labels; shorten the notes or the labels`);
  const bh = rows.length <= 5 ? 48 : 36, pitch = bh + (rows.length <= 5 ? 32 : 24);
  // A row's words share their bar's top and height, set in its middle (a 36px bar: 7px over and under it), so the row
  // reads as one line (lint near-align compares tops).
  const tall = bh === 48 ? 48 : bh + 14, over = (tall - bh) / 2, mid = { verticalAlign: "middle" as const };
  const rowsBlock: Block = { h: (rows.length - 1) * pitch + bh, make: (y0) => rows.flatMap((r, i) => {
    const y = y0 + i * pitch, len = values[i] > 0 ? Math.max(2, Math.round(values[i] * k)) : 0, // a tiny value still shows
      on = lit.has(i + 1), vx = x0 + len + 12, vw = wide(r[1], 26, vf);
    return [
      text(`name-${i + 1}`, RX, y - over, labelW, tall, r[0], { ...nameSt, size: 24 }, mid),
      ...(len > 0 ? [rect(`fill-${i + 1}`, x0, y, len, bh, on ? "accent1" : "accent2", { radius: 0 })] : []),
      // Without a note the value's box runs to the column's end: its right edge then never sits a few px off a bar's.
      text(`value-${i + 1}`, vx, y - over, r[2] ? vw : RX + RW - vx, tall, r[1], { ...valueSt, size: 26, ...(on && { color: "accent1" }) }, mid),
      ...(r[2] ? [text(`note-${i + 1}`, vx + vw + 12, y - over, RX + RW - (vx + vw + 12), tall, r[2], { ...noteSt, size: 24 }, mid)] : []),
    ];
  }) };
  const caption = word(f, "caption", "");
  return beside(left(id, f, theme), centre(id, stack([...(caption ? [line(id, "caption", caption, RX, RW, [24], 2, regular(1.5, { color: "muted" }), theme), 24] : []), rowsBlock]), "the bars"));
};

const TABLE_SAMPLE = "Task\tFirst\tSecond\nBooking\tDone\tDone\nCertificate\tDone\tFailed\nPayment\tFailed\tFailed";
const table: Build = (f, theme) => {
  const id = "plain-table", sw = semi(theme);
  const rows = rowsOf(f, "table", TABLE_SAMPLE);
  const C = Math.max(...rows.map((r) => r.length)), B = rows.length - 1;
  if (C < 2 || C > 5 || B < 2 || B > 6) fail(`insertComponent "${id}": "table" takes a header row and 2 to 6 rows of 2 to 5 tab-separated cells; ${B + 1} rows of up to ${C} cells given`);
  const headSt = regular(1.5, { color: "muted" }), cellSt = regular(1.5), firstSt = regular(1.5, { weight: sw });
  // Cells step 26 → 24 → 22 (the header two px under them) to the largest size at which every cell keeps to one line.
  const st = (z: number, r: number, c: number) => (r === 0 ? { ...headSt, size: z - 2 } : c === 0 ? { ...firstSt, size: z } : { ...cellSt, size: z });
  const needAt = (z: number) => range(C).map((c) => Math.max(...rows.map((row, r) => Math.ceil(width(row[c] ?? "", st(z, r, c).size, faceOf(theme, st(z, r, c))) / 0.94))));
  const roomAt = (z: number) => RW - 32 * (C - 1) - needAt(z).reduce((a, b) => a + b, 0);
  const z = [26, 24, 22].find((k) => roomAt(k) >= 0);
  if (z === undefined) fail(`insertComponent "${id}": its cells need ${RW - roomAt(22)}px across at 22px and the column holds ${RW}px, one line each; shorten the widest cells (${needAt(22).map((w, c) => `column ${c + 1} ${w}px`).join(", ")}) or split the table`);
  const need = needAt(z!), room = roomAt(z!);
  // The spare width goes to the columns alike; a column of figures only lines up on its right edge.
  const ws = need.map((w) => w + Math.floor(room / C)), xs = ws.map((_, c) => RX + ws.slice(0, c).reduce((a, b) => a + b + 32, 0));
  ws[C - 1] = RX + RW - xs[C - 1];
  const right = range(C).map((c) => c > 0 && rows.slice(1).every((row) => !row[c] || isFigure(row[c])));
  const block: Block = { h: B * 60 + 39, make: (y0) => rows.flatMap((row, r) => range(C).flatMap((c) => !row[c] ? [] : [
    text(r === 0 ? `head-${c + 1}` : `cell-${r}-${c + 1}`, xs[c], y0 + r * 60 + (r === 0 ? 2 : 0), ws[c], r === 0 ? 36 : 39, row[c], { ...st(z!, r, c), ...(right[c] && { align: "right" as const }) }),
  ])) };
  return beside(left(id, f, theme), centre(id, block, "the table"));
};

const picture: Build = (f, theme) => {
  const id = "plain-image", caption = word(f, "caption", "");
  // The picture's shape (`image`: its width / height, when known) at its largest inside 712 × 480, at the column's left,
  // so its left edge is the caption's.
  const k = Number(f.image), w = k > 0 ? Math.min(RW, Math.round(480 * k)) : RW, h = k > 0 ? Math.min(480, Math.round(RW / k)) : 480;
  const pic: Block = { h, make: (y) => [image("image", RX, y, w, h, { fit: "contain", radius: 0 })] };
  return beside(left(id, f, theme), centre(id, stack([pic, ...(caption ? [12, line(id, "caption", caption, RX, RW, [22], 2, regular(1.5, { color: "muted" }), theme)] : [])]), "the picture and its caption"));
};

const SOURCES_SAMPLE = "Publisher, “Title of the article” (2026.12.15)\nAgency, report name (2026.12.18)\nOwn measurement, how and when";
const sources: Build = (f, theme) => {
  const id = "plain-sources", st = regular(1.5), fc = faceOf(theme, { ...st, size: 20 });
  const lines = word(f, "sources", SOURCES_SAMPLE).split("\n").map((l) => l.trim()).filter(Boolean);
  const entries = lines.map((l, i) => { const h = Math.ceil(20 * 1.5 * Math.max(1, textLines(l, 20, RW, fc))); return { h, make: (y: number) => [text(`sources-${i + 1}`, RX, y, RW, h, l, { ...st, size: 20 })] }; });
  const block = gapped(entries, 12);
  if (block.h > END - TOP) fail(`insertComponent "${id}": the sources are ${Math.ceil(block.h)}px tall at 20px and the slide holds ${END - TOP}px; shorten them or put the rest on a second sources slide`);
  return beside(left(id, f, theme), centre(id, block, "the sources"));
};

const CODE_SAMPLE = "const paid = orders\n  .filter((o) => o.paid)\n  .map((o) => o.total);";
/** A snippet as given, one line a paragraph, leading spaces kept (the renderer keeps white space), never wrapped: in the
 * theme's mono face at the largest of 24, 22, 20 at which its longest line keeps to one line and all its lines fit. */
const code: Build = (f, theme) => {
  const id = "plain-code", st = regular(1.5, { font: "mono" }), fc = faceOf(theme, st);
  const lines = (filled(f) ? f.code ?? "" : CODE_SAMPLE).split("\n"), n = lines.length;
  const fitsAt = (z: number) => lines.every((l) => fits(l, z, RW, 1, fc)) && n * z * 1.5 <= END - TOP;
  const z = [24, 22, 20].find(fitsAt);
  if (z === undefined) {
    const long = lines.reduce((a, l) => ([...l].length > [...a].length ? l : a), ""), len = [...long].length;
    const per = Math.floor((RW * 0.94) / (width(long || "0", 20, fc) / Math.max(1, len))), most = Math.floor((END - TOP) / 30);
    fail(`insertComponent "${id}": "code" has ${n} lines, the longest ${len} characters; at 20px its ${RW}px column holds ${per} characters a line and ${most} lines; shorten the lines or split the snippet over two slides`);
  }
  const h = Math.ceil(n * z! * 1.5), block: Block = { h, make: (y) => [text("code", RX, y, RW, h, lines.join("\n"), { ...st, size: z })] };
  return beside(left(id, f, theme), centre(id, block, "the code"));
};
// ---- plain-diagram: named nodes on a grid, the connectors drawn between them ----
const NODES_SAMPLE = "Web app|React\tServer|Node\tDatabase", EDGES_SAMPLE = "Web app\t->\tServer\tREST\nServer\t--\tDatabase";
type DNode = { name: string; sub: string; r: number; c: number; n: number };
type DEdge = { i: number; from: DNode; to: DNode; kind: string; label: string; said: string };
/** Edges from one node into a column to its right that has another row in it: one run, one trunk, a stub each. */
type Elbow = { a: DNode; col: number; edges: DEdge[]; other: (e: DEdge) => DNode };
/** Rows of tab-separated cells, as rowsOf reads them (the record read back numbers its nodes the same way). */
const gridOf = (t: string) => t.split("\n").filter((l) => l.trim()).map((l) => l.split("\t").map((c) => c.trim()));
const edgeLines = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split("\t").map((c) => c.trim()));
/** The diagram's nodes, edges and how each edge is drawn; fails naming the node or the edge that cannot be. */
function diagramOf(id: string, nodesText: string, edgesText: string) {
  // Trailing empty cells make no column.
  const rows = gridOf(nodesText).map((r) => r.slice(0, r.reduce((k, c, i) => (c ? i + 1 : k), 0)));
  const R = rows.length, C = Math.max(0, ...rows.map((r) => r.length));
  if (R < 1 || R > 6 || C < 1 || C > 4) fail(`insertComponent "${id}": "nodes" takes 1 to 6 rows of 1 to 4 tab-separated cells (name or name|sub, an empty cell an empty place); ${R} row${R === 1 ? "" : "s"} of up to ${C} cells given`);
  const nodes: DNode[] = [];
  rows.forEach((row, r) => row.forEach((cell, c) => {
    if (!cell) return;
    const [name, ...rest] = cell.split("|").map((x) => x.trim()), sub = rest.join(" ").trim();
    if (!name) fail(`insertComponent "${id}": row ${r + 1}, column ${c + 1} of "nodes" ("${cell}") has no name; write name or name|sub`);
    const twin = nodes.find((m) => m.name === name);
    if (twin) fail(`insertComponent "${id}": the node "${name}" is in "nodes" twice (row ${twin.r + 1}, column ${twin.c + 1} and row ${r + 1}, column ${c + 1}); give each node its own name`);
    nodes.push({ name, sub, r, c, n: nodes.length + 1 });
  }));
  if (nodes.length < 2) fail(`insertComponent "${id}": "nodes" has ${nodes.length} node; a diagram takes at least 2`);
  const byName = new Map(nodes.map((m) => [m.name, m])), names = nodes.map((m) => `"${m.name}"`).join(", ");
  const edges = edgeLines(edgesText).map((cells, k): DEdge => {
    const [from = "", kind = "", to = "", label = ""] = cells, said = `"${from} ${kind} ${to}"`;
    if (!["->", "<->", "--"].includes(kind)) fail(`insertComponent "${id}": line ${k + 1} of "edges" ("${cells.join("\\t")}") is not from<TAB>kind<TAB>to (a label after a third tab optional), kind ->, <-> or --`);
    for (const end of [from, to]) if (!byName.has(end)) fail(`insertComponent "${id}": edge ${said}: no node is named "${end}"; the nodes are ${names}`);
    if (from === to) fail(`insertComponent "${id}": edge ${said} joins "${from}" to itself; an edge joins two nodes`);
    return { i: k + 1, from: byName.get(from)!, to: byName.get(to)!, kind, label, said };
  });
  const hs: [DEdge, DNode, DNode][] = [], vs: [DEdge, DNode, DNode][] = [], groups = new Map<string, Elbow>();
  for (const e of edges) {
    const [p, q] = [e.from, e.to].sort((x, y) => x.c - y.c || x.r - y.r);
    if (p.c === q.c) {
      const hit = nodes.find((m) => m.c === p.c && m.r > p.r && m.r < q.r);
      if (hit) fail(`insertComponent "${id}": edge ${e.said}: the node "${hit.name}" stands between them in column ${p.c + 1}; move it to another cell or drop the edge`);
      vs.push([e, p, q]);
      continue;
    }
    // From the node in the lower-numbered column: a straight line in one row, else the elbow into the other column.
    const key = `${p.n}:${q.c}`, g = groups.get(key) ?? { a: p, col: q.c, edges: [], other: (x: DEdge) => (x.from === p ? x.to : x.from) };
    g.edges.push(e);
    groups.set(key, g);
  }
  const elbows: Elbow[] = [];
  for (const g of groups.values()) {
    const ends = g.edges.map(g.other);
    if (ends.every((m) => m.r === g.a.r)) { for (const e of g.edges) hs.push([e, g.a, g.other(e)]); continue; }
    elbows.push(g);
  }
  for (const [e, p, q] of hs) {
    const hit = nodes.find((m) => m.r === p.r && m.c > p.c && m.c < q.c);
    if (hit) fail(`insertComponent "${id}": edge ${e.said}: the node "${hit.name}" stands between them in row ${p.r + 1}; move it to another cell or drop the edge`);
  }
  for (const g of elbows) {
    const e = g.edges[0], hit = nodes.find((m) => m.r === g.a.r && m.c > g.a.c && (m.c < g.col || (m.c === g.col && !g.edges.some((x) => g.other(x) === m))));
    if (hit) fail(`insertComponent "${id}": edge ${e.said}: the node "${hit.name}" stands on its run in row ${hit.r + 1}; move it to another cell or drop the edge`);
    // One label on the shared run: an edge given none takes the others'.
    const labels = new Set(g.edges.map((x) => x.label).filter(Boolean));
    for (const x of g.edges) x.label = [...labels][0] ?? "";
    if (labels.size > 1) fail(`insertComponent "${id}": the edges from "${g.a.name}" into column ${g.col + 1} (${g.edges.map((x) => x.said).join(", ")}) share one line out of it and one label: give them the same label, or none`);
  }
  // Two elbows into one column share its trunk's x: their trunks may not overlap.
  const span = (g: Elbow) => { const rs = [g.a.r, ...g.edges.map((x) => g.other(x).r)]; return [Math.min(...rs), Math.max(...rs)]; };
  for (const g of elbows) for (const h of elbows) if (g !== h && g.col === h.col && g.a.n < h.a.n && span(g)[0] <= span(h)[1] && span(h)[0] <= span(g)[1])
    fail(`insertComponent "${id}": the edges ${g.edges[0].said} and ${h.edges[0].said} would run down one line into column ${g.col + 1}; move "${g.a.name}" or "${h.a.name}" to another row`);
  return { R, C, nodes, edges, hs, vs, elbows };
}
/** Which ends of a segment drawn from `p` to `q` carry a head for edge `e` (the head at its `to`, both for <->). */
const headAt = (e: DEdge, m: DNode) => e.kind === "<->" || (e.kind === "->" && e.to === m);
const arrowOf = (start: boolean, end: boolean): ShapeEl["arrow"] => (start && end ? "both" : start ? "start" : end ? "end" : undefined);
/** A 2px line in the text colour (a line's default stroke), from (x, y) w across and h down. */
const seg = (name: string, x: number, y: number, w: number, h: number, arrow?: ShapeEl["arrow"]): ShapeEl => ({ ...at(name, x, y, w, h), type: "shape", geometry: "line", stroke: { color: "text", width: 2 }, ...(arrow && { arrow }) });
/** The room a gap needs for an edge across it: 16 off each end, 48px of line or the label and 16; an elbow's trunk stands
 * 40 before the far node. A gap nothing crosses keeps 40. */
const GAP = 40, CAP = 240;
const diagram: Build = (f, theme) => {
  const id = "plain-diagram", d = diagramOf(id, filled(f) ? f.nodes ?? "" : NODES_SAMPLE, filled(f) ? f.edges ?? "" : EDGES_SAMPLE);
  const nameSt = heading(1.4, { weight: semi(theme) }), subSt = regular(1.5, { color: "muted" }), labelSt = regular(1.5, { color: "muted" });
  const sf = faceOf(theme, { ...subSt, size: 20 }), lf = faceOf(theme, { ...labelSt, size: 20 }), nf = faceOf(theme, nameSt);
  const raw = (t: string, z: number, fc: typeof nf) => Math.ceil(width(t, z, fc));
  const box = (t: string, z: number, fc: typeof nf) => Math.ceil(width(t, z, fc) / 0.94); // a text's box keeps the 6% margin
  const labelW = (e: DEdge) => (e.label ? raw(e.label, 20, lf) : 0);
  const across = (e: DEdge) => Math.max(48, e.label ? labelW(e) + 16 : 0);
  const plan = (z: number) => {
    const nameW = (m: DNode) => raw(m.name, z, nf);
    // A column is as wide as its widest box (the text / 0.94, the slack every plain fit check keeps), so no box passes x 1200.
    const cols = range(d.C).map((c) => Math.max(0, ...d.nodes.filter((m) => m.c === c).map((m) => Math.max(box(m.name, z, nf), m.sub ? box(m.sub, 20, sf) : 0)),
      ...d.vs.filter(([e, p]) => p.c === c && e.label).map(([e]) => 28 + box(e.label, 20, lf))));
    const need = range(Math.max(0, d.C - 1)).map(() => GAP), why: (DEdge | undefined)[] = need.map(() => undefined);
    const ask = (g: number, k: number, e: DEdge) => { if (k > need[g]) { need[g] = k; why[g] = e; } };
    for (const [e, , q] of d.hs) ask(q.c - 1, 32 + across(e), e);
    for (const g of d.elbows) ask(g.col - 1, 56 + across(g.edges[0]), g.edges[0]);
    return { z, nameW, cols, need, why, total: cols.reduce((a, b) => a + b, 0) + need.reduce((a, b) => a + b, 0) };
  };
  const plans = [26, 24, 22].map(plan), p = plans.find((q) => q.total <= RW);
  if (!p) {
    const q = plans.at(-1)!, k = q.cols.indexOf(Math.max(...q.cols)), widest = d.nodes.filter((m) => m.c === k).map((m) => (box(m.name, 22, nf) >= (m.sub ? box(m.sub, 20, sf) : 0) ? m.name : m.sub)).sort((a, b) => b.length - a.length)[0];
    const g = q.need.indexOf(Math.max(...q.need)), edge = q.why[g];
    fail(`insertComponent "${id}": the diagram is ${q.total}px wide at 22px and the column holds ${RW}px; its widest column is column ${k + 1} (${q.cols[k]}px, "${widest}")${edge ? `, and edge ${edge.said} needs ${q.need[g]}px between columns ${g + 1} and ${g + 2}` : ""}: shorten the names, the subs${edge?.label ? " or the label" : ""}, or put the nodes in fewer columns`);
  }
  const { z, nameW, cols, need } = p!;
  // The width left over goes to the gaps alike, none past 240 (a gap that needs more keeps its need); the rest stays empty on the right.
  const extra = d.C > 1 ? (RW - p!.total) / (d.C - 1) : 0, gaps = need.map((k) => (k > CAP ? k : Math.min(CAP, k + extra)));
  const xs = range(d.C).map((c) => Math.round(RX + cols.slice(0, c).reduce((a, b) => a + b, 0) + gaps.slice(0, c).reduce((a, b) => a + b, 0)));
  const nh = Math.ceil(z * 1.4), bh = nh + (d.nodes.some((m) => m.sub) ? 30 : 0), vert = d.vs.length > 0;
  let gap = vert ? 96 : 40;
  const tall = (g: number) => d.R * bh + (d.R - 1) * g;
  if (tall(gap) > END - TOP) {
    gap = Math.floor((END - TOP - d.R * bh) / Math.max(1, d.R - 1));
    const least = vert ? 64 : 24;
    if (gap < least) fail(`insertComponent "${id}": "nodes" has ${d.R} rows, ${tall(least)}px tall at ${z}px with ${least}px between them, and the slide holds ${END - TOP}px: too many rows; drop the subs or split the diagram over two slides`);
  }
  // A label over a line in the first row rises above the row's top: the block starts that much higher.
  const lifted = d.hs.some(([e, pp]) => e.label && pp.r === 0) || d.elbows.some((g) => g.edges[0].label && g.a.r === 0);
  const half = Math.round(nh / 2), pad = lifted ? Math.max(0, 36 - half) : 0;
  const block: Block = { h: pad + tall(gap), make: (y0) => {
    const top = (m: DNode) => y0 + pad + m.r * (bh + gap), mid = (m: DNode) => top(m) + half, x = (m: DNode) => xs[m.c];
    const end = (m: DNode) => x(m) + nameW(m) + 16; // the measured text's end, not its box's
    const over = (name: string, x1: number, x2: number, y: number, label: string) =>
      text(name, x1, y - 36, x2 - x1, 30, label, { ...labelSt, size: 20, align: "center" });
    const out: Element[] = d.nodes.flatMap((m) => [
      text(`node-${m.n}`, x(m), top(m), box(m.name, z, nf), nh, m.name, { ...nameSt, size: z }),
      ...(m.sub ? [text(`node-${m.n}-sub`, x(m), top(m) + nh, box(m.sub, 20, sf), 30, m.sub, { ...subSt, size: 20 })] : []),
    ]);
    const edgesOut: [number, Element[]][] = [];
    for (const [e, l, r] of d.hs) {
      const x1 = end(l), x2 = x(r) - 16, y = mid(l);
      edgesOut.push([e.i, [seg(`edge-${e.i}`, x1, y, x2 - x1, 0, arrowOf(headAt(e, l), headAt(e, r))), ...(e.label ? [over(`edge-${e.i}-label`, x1, x2, y, e.label)] : [])]]);
    }
    for (const [e, u, w] of d.vs) {
      const lx = x(u) + 12, y1 = top(u) + bh + 12, y2 = top(w) - 12, tx = lx + 16;
      edgesOut.push([e.i, [seg(`edge-${e.i}`, lx, y1, 0, y2 - y1, arrowOf(headAt(e, u), headAt(e, w))),
        ...(e.label ? [text(`edge-${e.i}-label`, tx, Math.round((y1 + y2) / 2 - 15), x(u) + cols[u.c] - tx, 30, e.label, { ...labelSt, size: 20 })] : [])]]);
    }
    for (const g of d.elbows) {
      const first = g.edges[0], t = xs[g.col] - 40, x1 = end(g.a), y = mid(g.a), ys = [y, ...g.edges.map((e) => mid(g.other(e)))];
      edgesOut.push([first.i, [
        seg(`edge-${first.i}-run`, x1, y, t - x1, 0, arrowOf(g.edges.some((e) => headAt(e, g.a)), false)),
        seg(`edge-${first.i}-trunk`, t, Math.min(...ys), 0, Math.max(...ys) - Math.min(...ys)),
        ...g.edges.map((e) => seg(`edge-${e.i}`, t, mid(g.other(e)), x(g.other(e)) - 16 - t, 0, arrowOf(false, headAt(e, g.other(e))))),
        ...(first.label ? [over(`edge-${first.i}-label`, x1, t, y, first.label)] : []),
      ]]);
    }
    return [...out, ...edgesOut.sort((a, b) => a[0] - b[0]).flatMap(([, els]) => els)];
  } };
  return beside(left(id, f, theme), centre(id, block, "the diagram"));
};

/** The title block alone: the right column is the agent's own (anything no layout draws). */
const free: Build = (f, theme) => left("plain-free", f, theme);

// Slots past the preview's (it draws three items, three numbers) and the words each slot holds at its smallest size.
const items = (from: number, to: number) => range(to - from + 1).flatMap((i) => [`item-${from + i}`, `item-${from + i}-desc`]);
const LEFT_LIMITS = { title: [27, 45, 3], note: [30, 50, 2], explain: [60, 100, 4] } as Record<string, [number, number, number]>;
const ALL = /^/; // every slot keeps the line height its build set (Hangul included)
const own = (c: Component, colors: Record<string, string> = {}): Component => ({ ...c, colors: { accent2: "#757575", accent3: "#949494", ...colors } });
export const PLAIN_COMPONENTS: Component[] = [
  own(adaptive("plain-cover", "Plain cover", "the house style's cover: the title large on the left, a subtitle under it, one grey meta line (a date and a name); nothing else", cover,
    { kind: "slide", required: ["title"], leading: ALL, limits: { title: [38, 66, 2], subtitle: [78, 134, 2], meta: [54, 94, 1] } })),
  own(adaptive("plain-list", "Plain list", "the house style's list: the title, a grey note and the explaining text on the left; two to five items on the right, item-N's first line its head (SemiBold) and its next lines (or item-N-desc) the description, up to two lines; conclusion optional under them; images logo-N put a logo after item-N's head", list,
    { kind: "slide", required: ["title", "item-1"], leading: ALL, imageSlots: range(5).map((i) => `logo-${i + 1}`), slots: ["note", "conclusion", ...items(4, 5)], aliases: Object.fromEntries(range(5).map((i) => [`item-${i + 1}`, [`item-${i + 1}`, `item-${i + 1}-desc`]])),
      limits: { ...LEFT_LIMITS, "item-1..5": [42, 74, 2], "item-1..5-desc": [52, 90, 2], conclusion: [42, 74, 2] } })),
  own(adaptive("plain-numbers", "Plain numbers", "the house style's numbers: the title block on the left; one to four numbers on the right, each with label-N under it (a second line, or sub-N, in grey): one at 200px, two or three stacked at 96, four 2 × 2 at 72; write the unit as part of the number (\"203.3만\", \"31.0%\"), set at its size; focus (1 = first) sets that number apart, none by default", numbers,
    { kind: "slide", required: ["title", "metric-1"], leading: ALL, slots: ["note", "metric-4", "label-4", ...range(4).map((i) => `sub-${i + 1}`), "focus"], aliases: Object.fromEntries(range(4).map((i) => [`label-${i + 1}`, [`label-${i + 1}`, `sub-${i + 1}`]])),
      limits: { ...LEFT_LIMITS, "metric-1..4": [9, 13, 1], "label-1..4": [52, 90, 2] } })),
  own(adaptive("plain-statement", "Plain statement", "the house style's one sentence across the slide (96px in up to two lines, else 72px down to 48 in up to three); by: who said it, when it is a quotation (write the quotation marks yourself); explain: one or two lines under it; also the close", statement,
    { kind: "slide", required: ["claim"], leading: ALL, slots: ["by", "explain"], limits: { claim: [66, 117, 3], by: [78, 134, 2], explain: [176, 300, 4] } })),
  own(adaptive("plain-bars", "Plain bars", "the house style's bars: the title block on the left; fill \"bars\" with 2 to 8 tab-separated rows label<TAB>value (a short note optional as a third field), values from zero (\"1,700억\", \"31.0%\"); highlight: the rows set apart (\"3\" or \"3,4\"), grey otherwise; caption optional over them. The rows draw name-N, fill-N, value-N and note-N", bars,
    { kind: "slide", required: ["title", "bars"], leading: ALL, slots: ["note", "caption", "bars", "highlight"], keep: /^(name|value|note)-\d+$/, data: "bars", limits: { ...LEFT_LIMITS, caption: [58, 98, 2] } })),
  own(adaptive("plain-table", "Plain table", "the house style's table: the title block on the left; fill \"table\" with tab-separated rows, the first the header (grey), then 2 to 6 rows of 2 to 5 cells, one line each; the first column SemiBold, columns of figures right-aligned; no rules, no fills. The cells draw head-N and cell-R-C", table,
    { kind: "slide", required: ["title", "table"], leading: ALL, slots: ["note", "table"], keep: /^(head-\d+|cell-\d+-\d+)$/, data: "table", limits: LEFT_LIMITS })),
  own(adaptive("plain-image", "Plain image", "the house style's picture: the title block on the left; the image in the right column (up to 480px tall, whole, not cropped); caption optional under it", picture,
    { kind: "slide", required: ["title"], leading: ALL, slots: ["note", "caption"], limits: { ...LEFT_LIMITS, caption: [62, 106, 2] } })),
  own(adaptive("plain-sources", "Plain sources", "the house style's last slide: a title (\"출처\") on the left, every source on the right at 20px, one a line as author. (year). title. site. without the URL (the full references with URLs go once in the first sources slide's notes; a slide's notes name its sources briefly); about 14 one-line sources fit, the rest on a second sources slide. The lines draw sources-N", sources,
    { kind: "slide", required: ["title", "sources"], leading: ALL, slots: ["note", "explain", "sources"], keep: /^sources-\d+$/, data: "sources", limits: { title: [27, 45, 3], sources: [476, 826, 14] } })),
  own(adaptive("plain-code", "Plain code", "the house style's code: the title block on the left; \"code\" on the right, the snippet as given (one line a \\n, leading spaces kept, never wrapped) in the theme's mono face at 24, 22 or 20px, the largest at which its longest line fits 712px; no syntax colours", code,
    { kind: "slide", required: ["title", "code"], leading: ALL, slots: ["note", "code"], limits: LEFT_LIMITS })),
  own(adaptive("plain-diagram", "Plain diagram", "the house style's diagram: the title block on the left; \"nodes\" a grid, a line a row of up to 4 tab-separated cells (name or name|sub, an empty cell an empty place), up to 6 rows; \"edges\" a line each, from<TAB>kind<TAB>to<TAB>label, kind -> <-> or --, the label optional; the connectors are drawn for you. The nodes draw node-N and node-N-sub, the edges edge-N and edge-N-label", diagram,
    { kind: "slide", required: ["title", "nodes"], leading: ALL, slots: ["note", "nodes", "edges"], keep: /^(node-\d+(-sub)?|edge-\d+(-run|-trunk|-label)?)$/, data: "nodes", limits: LEFT_LIMITS })),
  own(adaptive("plain-free", "Plain free", "the house style's title block alone, for anything no layout draws: your own elements go in the right column, x 488 to 1200, y 64 to 656, their text 20px or more", free,
    { kind: "slide", required: ["title"], leading: ALL, slots: ["note"], limits: LEFT_LIMITS })),
];

// ---- line breaks: the house style breaks its own lines so that no last line is one short word alone ----
/** Lint ko-orphan's test (src/lint/measure.ts lastWordAlone, shortTailAlone) on lines of words: display text (32px and
 * up) whose last line is one 어절, or a short paragraph (two or three lines) whose last line is six characters or fewer
 * under a line at least half as long again. Text without Hangul (words space-separated): display text whose last line is
 * one word, or a short paragraph whose last line is one word of twelve characters or fewer. */
export function orphaned(lines: string[][], size: number): boolean {
  if (lines.length < 2) return false;
  if (size >= 32) return lines.at(-1)!.length === 1;
  const chars = (l: string[]) => [...l.join("")].length, tail = chars(lines.at(-1)!);
  if (!HANGUL.test(lines.flat().join(""))) return lines.length <= 3 && lines.at(-1)!.length === 1 && tail <= LATIN_TAIL_MAX;
  return lines.length <= 3 && tail <= TAIL_MAX && chars(lines.at(-2)!) >= 1.5 * tail;
}
const TAIL_MAX = 6, LATIN_TAIL_MAX = 12;
/** The last lines of a one-paragraph text, its words wrapped at `size` in `w` with the theme's advances: where the last
 * line is an orphan, the break before it moves back a word at a time, as long as the new last line still fits on one
 * line (the line count, and the slot's limit, stay as they are) and is no orphan. Undefined when it is none, or no move
 * mends it. */
export function lineBreak(value: string, size: number, w: number, fc: ReturnType<typeof faceOf>): string | undefined {
  const lines = wrapWords(value, size, w, fc);
  if (!lines || !orphaned(lines, size)) return undefined;
  const prev = lines.at(-2)!, last = lines.at(-1)!;
  for (let m = 1; m < prev.length; m++) {
    const moved = [...prev.slice(prev.length - m), ...last], next = [...lines.slice(0, -2), prev.slice(0, prev.length - m), moved];
    if (wrapWords(moved.join(" "), size, w, fc)?.length !== 1 || orphaned(next, size)) continue;
    return `${next.slice(0, -1).flat().join(" ")}\n${moved.join(" ")}`;
  }
  return undefined;
}
/** A drawn slot with its line broken by lineBreak: text of one paragraph and one run that the agent did not break
 * itself (no "\n" in it) and that is not code; anything else as it is. */
export function unorphan(el: Element, theme?: Theme): Element {
  if (el.type !== "text" || el.paragraphs.length !== 1 || el.paragraphs[0].runs.length !== 1) return el;
  const p = el.paragraphs[0], run = p.runs[0];
  if (run.text.includes("\n") || !run.size || run.font === "mono") return el; // code keeps its lines
  const broken = lineBreak(run.text, run.size, el.w, faceOf(theme, run));
  return broken === undefined ? el : { ...el, paragraphs: [{ ...p, runs: [{ ...run, text: broken }] }] };
}

// ---- the data a plain layout drew, read back from its cells (a replace or an update that leaves the data out) ----
const cellText = (e: Element | undefined) => (e?.type === "text" ? e.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join(" ").replace(/\s*\n\s*/g, " ").trim() : "");
/** The data slot (bars, table or sources) as the rows its cells draw, and plain-bars' highlight as the bars lit
 * (unless `lit` is given in the call). Empty when the group draws none. */
export function drawnData(g: { children: Element[]; component?: { look?: Record<string, string> } }, slot: string, lit = false): Record<string, string> {
  const parts = new Map(g.children.map((e) => [e.name, e]));
  // plain-diagram's nodes and edges as its last insert gave them (the group's record), with the words its node-N,
  // node-N-sub and edge-N-label hold now: a renamed node renames its edges' ends.
  if (slot === "nodes") {
    const rec = parsed<{ nodes?: string; edges?: string }>(g.component?.look?.diagram, {});
    if (!rec.nodes) return {};
    let n = 0;
    const renamed = new Map<string, string>(), now = (name: string, k: string) => (parts.has(name) ? cellText(parts.get(name)) : k);
    const nodes = gridOf(rec.nodes).map((row) => row.map((cell) => {
      if (!cell) return "";
      const [name, ...rest] = cell.split("|").map((x) => x.trim()), id = `node-${++n}`, was = rest.join(" ").trim();
      const named = now(id, name), sub = parts.has(id) ? now(`${id}-sub`, "") : was;
      renamed.set(name, named);
      return sub ? `${named}|${sub}` : named;
    }).join("\t")).join("\n");
    const lines = edgeLines(rec.edges ?? ""), label = new Map<number, string>();
    // A label drawn once over a shared run (named after its first edge) is every edge's of that run.
    try {
      for (const e of diagramOf("plain-diagram", rec.nodes, rec.edges ?? "").elbows) if (parts.has(`edge-${e.edges[0].i}-label`)) for (const x of e.edges) label.set(x.i, cellText(parts.get(`edge-${e.edges[0].i}-label`)));
    } catch { /* a record that no longer lays out keeps its labels */ }
    const edges = lines.map(([from = "", kind = "", to = "", l = ""], k) => [renamed.get(from) ?? from, kind, renamed.get(to) ?? to, label.get(k + 1) ?? now(`edge-${k + 1}-label`, l)].filter((c, j) => j < 3 || c).join("\t")).join("\n");
    return { nodes, edges };
  }
  const nums = (re: RegExp) => [...parts.keys()].flatMap((n) => { const m = re.exec(n); return m ? [m.slice(1).map(Number)] : []; });
  const most = (xs: number[]) => Math.max(0, ...xs);
  if (slot === "bars") {
    const n = most(nums(/^name-(\d+)$/).map(([i]) => i));
    const rows = Array.from({ length: n }, (_, k) => [cellText(parts.get(`name-${k + 1}`)), cellText(parts.get(`value-${k + 1}`)), cellText(parts.get(`note-${k + 1}`))].filter((c, j) => j < 2 || c).join("\t"));
    const on = Array.from({ length: n }, (_, k) => k + 1).filter((k) => { const f = parts.get(`fill-${k}`); return f?.type === "shape" && f.fill === "accent1"; });
    return { ...(n && { bars: rows.join("\n") }), ...(!lit && n && { highlight: on.length ? on.join(",") : "0" }) };
  }
  if (slot === "table") {
    const cells = nums(/^cell-(\d+)-(\d+)$/), C = most([...nums(/^head-(\d+)$/).map(([c]) => c), ...cells.map(([, c]) => c)]), R = most(cells.map(([r]) => r));
    if (!C) return {};
    const row = (name: (c: number) => string) => Array.from({ length: C }, (_, c) => cellText(parts.get(name(c + 1)))).join("\t");
    return { table: [row((c) => `head-${c}`), ...Array.from({ length: R }, (_, r) => row((c) => `cell-${r + 1}-${c}`))].join("\n") };
  }
  const lines = Array.from({ length: most(nums(/^sources-(\d+)$/).map(([i]) => i)) }, (_, k) => cellText(parts.get(`sources-${k + 1}`))).filter(Boolean);
  return lines.length ? { [slot]: lines.join("\n") } : {};
}
