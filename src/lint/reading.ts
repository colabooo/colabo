import { slotOf, type Element, type Paragraph } from "../core/model";
import { HANGUL, paragraphsToText } from "../core/text";
import { anchors } from "../core/table";
import { leaves } from "../core/tree";
import { CELL_RUN_SIZE } from "../core/textLayout";
import { BUILTIN_COMPONENTS, designOf, family } from "../core/components";
import { num, readingFloor, readingOfRole, scaleOf, type Reading, type ScaleId } from "../kb";
import { paras, hasText, q, an, fmt, maxSize, wordCount, isSeq, textLeaves, FURNITURE } from "./common";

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
export function placeholders(els: Element[]): [string, string][] {
  const texts = els.filter((e) => e.type !== "table" && hasText(e));
  return texts.flatMap((e) => {
    const t = norm(paragraphsToText(paras(e))), slots = PLACEHOLDERS.get(t);
    // The mark for a slot the user will write themselves.
    if (t.startsWith("[직접 작성]")) return [[e.id, `${q(e)} is marked "[직접 작성]" for the user to write ("${t}"); tell the user it is still to be written, or write it when they give the words`]];
    if (!slots) return [];
    const n = wordCount(t), korean = texts.some((o) => o !== e && HANGUL.test(paragraphsToText(paras(o))));
    const own = slots.has(family(e.name)) || slots.has(family(e.name.replace(/-\d+$/, "")));
    if (!(n >= 3 || /@|\.example\b/.test(t) || (korean && (n >= 2 || own)))) return [];
    return [[e.id, `${q(e)} still shows the component's sample text "${t}"; write the real text or delete the element (a slot you leave unfilled keeps its sample)`]];
  });
}

// ---- reading size in shown and talk decks: every text a viewer has to read reaches its reading floor (kb readingFloor) ----
/** Small by design (down to type.caption.min): furniture, credits, sources, units, axis text. */
const LABEL_NAME = /^(mark|section-label|page-number|deck-name|meta|meta-left|meta-right|exhibit-label|x-label|y-label|(num|number|year)-\d+|sources?|credit|footnote|unit|attribution|notes?|contact)(-\d+)?$/;
/** Read at the kicker floor (type.kicker.min): a label over a heading, a URL, a small name or spec, a marker's label. */
const KICKER_NAME = /^(label|kicker|url|now|sub-\d+|spec-\d+-label)$/;
/** A credit or source line, whatever it is called ("사진 NASA", "출처: …", "Source: …", "© …"). */
const SOURCE_TEXT = /^(출처|자료|사진|단위|source|sources|data|photo|image|credit|courtesy)(?=[\s:：.,·]|$)|(^|\s)(사진|photo|credit)(?=[\s:：])|©/i;
/** How a text reads (kb Reading): "small" (furniture, credits, sources, units, axis text: down to type.caption.min),
 * "caption" (a picture's caption: small only when the slide has other reading text, else it is what the viewer reads),
 * "kicker", "support" or "read". A built-in slot goes by its role in the deck's scale (kb readingOfRole: the label role
 * is a kicker, the lead role a supporting line); a label that explains a number ("label-2") or names a step is read. */
export function readingRole(e: Element, layout: string | undefined, scale: ScaleId): Reading | "caption" {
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
export function readingSize(recipe: string | undefined, els: Element[], layoutOf: (id: string) => string | undefined): [string, string][] {
  if (!recipe || scaleOf(recipe) === "read") return [];
  const min = num("type.body.min", recipe), scale = scaleOf(recipe);
  const texts = textLeaves(els).filter((e) => !isSeq(e));
  const roles = texts.map((e) => readingRole(e, layoutOf(e.id), scale));
  return texts.flatMap((e, i) => {
    const r = roles[i], reading: Reading = r === "caption" ? "read" : r, floor = readingFloor(recipe, reading);
    // Small text answers to the caption minimum (the tiny check in composition); a caption beside reading text likewise.
    if (reading === "small" || maxSize(e) >= floor) return [];
    const alone = r === "caption";
    if (alone && texts.some((o, k) => k !== i && roles[k] === "read" && maxSize(o) >= min)) return [];
    return [[e.id, `${q(e)} is ${fmt(maxSize(e))}px${alone ? " and the only words on the slide besides labels and credits, so it is read, not glanced at" : ""}; ${an(recipe)} deck sets ${READING_WHAT[reading]} at ${floor}px or more (${READING_KEY[reading]}): set it larger or move it to notes (furniture, credits, sources and units may stay down to ${num("type.caption.min", recipe)}px)`]];
  });
}

// ---- sibling rows: the items of one family (name-1, name-2; value-1…4) in one component are one size ----
export function siblingSizes(els: Element[], groupOf: (id: string) => string): [string, string][] {
  const fams = new Map<string, Element[]>();
  for (const e of textLeaves(els)) if (/\d/.test(e.name)) {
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
export function unevenCells(t: Extract<Element, { type: "table" }>): string | undefined {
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
