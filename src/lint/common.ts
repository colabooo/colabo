import { SLIDE_H, SLIDE_W, type Element, type Paragraph, type Slide, type Theme } from "../core/model";
import { paragraphsToText } from "../core/text";
import { leaves } from "../core/tree";
import { RUN_SIZE } from "../core/textLayout";
import { runAdvances, textAdvance } from "../fonts/registry";
import { hiddenAt, stepCount } from "../motion/timeline";
import { BUILTIN_COMPONENTS, LAYOUT_IDS } from "../core/components";
import { num } from "../kb";

export const RULE_IDS = ["off-canvas", "text-overlap", "contrast", "font-count", "near-align", "ai-palette", "emoji-bullet", "text-density", "text-overflow", "chart-series", "pie-slices", "vertical-balance", "weak-hierarchy", "small-text", "font-unknown", "image-slot", "layout-repeat", "deck-rhythm", "furniture-drift", "display-leading", "ko-orphan", "accent-area", "image-upscale", "chart-legend", "missing-source", "label-title", "double-rule", "furniture-mismatch",
  "focal-size", "composition-run", "step-run", "kpi-line", "unit-missing", "chart-axis", "accent-hues", "closing-empty", "blank-slide",
  "gradient-use", "text-on-image", "photo-treatment", "placeholder-text", "sibling-size", "accent-uses", "transition-types", "role-size", "chart-scale",
  "effect-slop", "shouty-copy", "side-margins", "uneven-gap", "motion-duration",
  "decor-line", "small-print", "page-meta", "index-mark", "boxed-text", "heavy-type"] as const;
export type RuleId = (typeof RULE_IDS)[number];

export const paras = (el: Element): Paragraph[] => el.type === "table" ? el.cells.flatMap((row) => row.flatMap((c) => c.paragraphs)) : el.paragraphs ?? [];
export const hasText = (el: Element) => paragraphsToText(paras(el)).trim() !== "";
export const q = (el: Element) => `"${el.name}"`;
/** "a keynote", "an ir" deck. */
export const an = (recipe: string | undefined) => `${/^[aeiou]/.test(recipe ?? "") ? "an" : "a"} ${recipe}`;
export const fmt = (n: number) => String(Math.round(n * 100) / 100);

// Whether two elements are ever both shown once a click step has finished (always, without animations).
export function together(slide: Slide): (a: string, b: string) => boolean {
  if (!slide.animations.length) return () => true;
  const states = Array.from({ length: stepCount(slide) + 1 }, (_, k) => hiddenAt(slide, k));
  return (a, b) => states.some((h) => !h.has(a) && !h.has(b));
}

// Largest run size in an element's text (empty runs ignored).
export const maxSize = (el: Element) => Math.max(0, ...paras(el).flatMap((p) => p.runs).filter((r) => r.text.trim()).map((r) => r.size ?? RUN_SIZE));
/** Words as the skills define them (numbers.md): what lies between spaces, a Korean 어절 one ("출생아 수(2024)" is two,
 * "승인(투자 11억 원)" three: a bracket counts with the word it touches). Not words: a mark with no letter or digit (a
 * dash, a slash, a bullet typed by hand), a circled numeral ("①": r5 B16) and the item marker that starts a line
 * ("1.", "2)", "(3)"); the same figure inside a line is one ("rose to 12." is four words, "(up from 10)" three). */
const ITEM_MARK = /^(\d{1,2}[.)]|\(\d{1,2}\))$/, CIRCLED = /^[①-⑳]$/u;
export const wordCount = (s: string) => s.split(/\r?\n/).reduce((n, line) => n + line.split(/\s+/).filter(Boolean).filter((t, i) => /[\p{L}\p{N}]/u.test(t) && !CIRCLED.test(t) && !(i === 0 && ITEM_MARK.test(t))).length, 0);
export const fullSlide = (el: Element) => el.w * el.h >= 0.9 * SLIDE_W * SLIDE_H;

// Page furniture (plan repo specs/design-system.md 2: a head band above y 64, a foot band from y 620): small and repeated by
// design, so it counts toward neither small-text nor text-density.
export const furnitureBand = (e: Element) => e.y + e.h <= 64 || e.y >= 620;
/** A step or section numeral ("01", "2.", "③"): a component's own counter, neither a word nor a key figure. */
const seqText = (t: string) => /^\s*(\d{1,2}|[①-⑳])[.)]?\s*$/.test(t);
export const isSeq = (e: Element) => seqText(paragraphsToText(paras(e)));

/** Where a text's ink ends on the right: its longest line (estimated from the font's advances), placed by its
 * alignment; a picture, chart, table or filled shape ends at its box. */
export function inkRight(e: Element, theme: Theme): number {
  if (e.type !== "text" && !(e.type === "shape" && e.fill === undefined && hasText(e))) return e.x + e.w;
  return Math.max(-Infinity, ...paras(e).filter((p) => paragraphsToText([p]).trim()).map((p) => {
    const lines = [0];
    for (const r of p.runs) r.text.split("\n").forEach((part, k) => { if (k) lines.push(0); lines[lines.length - 1] += textAdvance(part, runAdvances(r, theme)) * (r.size ?? RUN_SIZE); });
    const w = Math.min(e.w, Math.max(...lines)), a = p.align ?? "left";
    return a === "left" ? e.x + w : a === "center" ? e.x + (e.w + w) / 2 : e.x + e.w;
  }));
}
export const textLeaves = (els: Element[]) => els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
/** The largest text, the topmost on a tie. */
export const mainText = (els: Element[]) => els.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
/** A year or a step number ("2026", "2026년", "01"): it marks a sequence. */
export const SEQUENCE_NUMBER = /^((19|20)\d\d년?|0?\d)$/;
/** A number with at most a short unit and no space ("250개", "38%", "$4.2M", "+12.7%"): a key figure, not a year or a
 * step numeral. */
export const isKeyFigure = (e: Element) => { const t = paragraphsToText(paras(e)).trim(); return /^[+\-−]?\D{0,2}?[\d.,]*\d[^\s\d]{0,4}$/.test(t) && !SEQUENCE_NUMBER.test(t) && !seqText(t); };

// The built-in layout a top-level group was inserted as (its name is the id, "-2" when taken), page furniture aside.
const LAYOUTS = new Set([...LAYOUT_IDS].filter((id) => BUILTIN_COMPONENTS.find((c) => c.id === id)?.kind !== "furniture"));
/** A figure alone, with at most a short unit ("31만 개", "2.34조", "+12.7%", "$4.2M"). */
export const KEY_NUMBER = /^[+\-−]?\D{0,2}?[\d.,]*\d\s?[^\s\d]{0,4}( [^\s\d]{1,2})?$/;
export const layoutOf = (s: Slide) => s.elements.flatMap((e) => (e.type === "group" ? [LAYOUTS.has(e.name) ? e.name : e.name.replace(/-\d+$/, "")] : [])).find((n) => LAYOUTS.has(n));
export const FURNITURE = new Set(["section-label", "page-number", "deck-name"]);
/** Words as text-density counts them: what lies between spaces (a Korean 어절 is one), a component's own step numerals
 * ("01", "02") and table cells (data, kept in check by table.rows.max) left out. */
export const words = (els: Element[]) => els.filter((e) => e.type !== "table" && !isSeq(e)).reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
/** Where a slide's counted words are, most first ("body 31, title 9"), for a budget that is near or past. */
export const wordsBy = (els: Element[]) => els.filter((e) => e.type !== "table" && !isSeq(e)).map((e) => [e.name, wordCount(paragraphsToText(paras(e)))] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
export const isRich = (els: Element[]) => els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table");
/** A cover, section or statement slide: little text and no chart, table or image. */
export const sparseSlide = (s: Slide) => { const els = leaves(s); return !isRich(els) && words(els) <= 20; };

/** What shows of each leaf: its own opacity times its groups'. */
export const shownOpacity = (els: Element[], k = 1): [string, number][] => els.flatMap((e): [string, number][] => { const o = k * (e.opacity ?? 1); return e.type === "group" ? shownOpacity(e.children, o) : [[e.id, o]]; });
/** Leaves shown at the dimmed strength or fainter (rules.json emphasis.dimOpacity max), their groups' opacity included. */
export function dimmedLeaves(slide: Slide): Set<string> {
  const max = num("emphasis.dimOpacity", "max");
  return new Set(shownOpacity(slide.elements).filter(([, o]) => o <= max + 1e-9).map(([id]) => id));
}
