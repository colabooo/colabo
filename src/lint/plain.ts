// The plain recipe's house style (owner feedback on five decks, Dec 2026): white ground, black type, one grey, SemiBold and
// Regular only, no rules, no boxes, nothing small, sources in the speaker notes. What a deck in any other recipe may do on
// purpose (the built-in layouts draw rules, cards and numerals) is a tell here, so these rules run only where rules.json
// gives `plain.*` an entry for the deck's recipe.
import { type Element, type Slide, type Theme } from "../core/model";
import { paragraphsToText } from "../core/text";
import { CELL_RUN_SIZE, RUN_SIZE } from "../core/textLayout";
import { inkOf } from "../core/components";
import { runType } from "../fonts/registry";
import { covers, num, pair } from "../kb";
import { type RuleId, paras, hasText, q, maxSize } from "./common";
import { hexOf, paintHexes } from "./paint";

type Hit = [RuleId, string, string | undefined];
const text = (e: Element) => paragraphsToText(paras(e)).trim();
const clip = (t: string) => ([...t].length > 20 ? `${[...t].slice(0, 20).join("").trimEnd()}…` : t);
const runSize = (e: Element, size: number | undefined) => size ?? (e.type === "table" ? CELL_RUN_SIZE : RUN_SIZE);

/** Whether the plain rules apply to a deck of `recipe`. */
export const isPlain = (recipe: string | undefined) => covers("plain.smallPrint.min", recipe);

const SOURCES_TITLE = new Set(["출처", "참고 자료", "Sources", "References"]);
/** The sources slide: inserted from plain-sources, or (built by hand) titled as one. */
export const sourcesSlide = (slide: Slide, els: Element[]) => madeBy(slide, "plain-sources") || els.some((e) => e.type === "text" && SOURCES_TITLE.has(text(e)));

const ofLayout = (g: Element, layout: string) => g.type === "group" && (g.component?.id === layout || g.name.replace(/-\d+$/, "") === layout);
/** Whether the slide has a group inserted from `layout`. */
const madeBy = (slide: Slide, layout: string) => slide.elements.some((g) => ofLayout(g, layout));
/** The ids of the slots `name` matches in the slide's `layout` groups. */
export const slotsIn = (slide: Slide, layout: string, name: RegExp) => new Set(slide.elements.flatMap((g) => g.type === "group" && ofLayout(g, layout)
  ? g.children.filter((e) => name.test(e.name)).map((e) => e.id) : []));
/** The ids of the code a plain-code slide sets in the mono face: not label styling, and not words to read. */
export const codeOf = (slide: Slide) => slotsIn(slide, "plain-code", /^code$/);

/** decor-line: lines and bars no thicker than plain.decorLine.thickness.max; one warning a slide. */
function decorLines(els: Element[], recipe: string): Hit[] {
  const most = num("plain.decorLine.thickness.max", recipe);
  const rects = els.filter((e) => e.type === "shape" && e.geometry === "rect");
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  // A chart's bars, however short: two or more rects sharing a left edge and a height of 24px or more (horizontal bars), or
  // a bottom edge and a width of 24px or more (vertical bars).
  const bar = (e: Element) => e.type === "shape" && e.geometry === "rect" && rects.some((o) => o !== e
    && ((e.h >= 24 && near(o.x, e.x) && near(o.h, e.h)) || (e.w >= 24 && near(o.y + o.h, e.y + e.h) && near(o.w, e.w))));
  const lines = els.filter((e) => e.type === "shape" && (e.geometry === "line" || Math.min(e.w, e.h) <= most) && !bar(e));
  if (!lines.length) return [];
  const names = lines.slice(0, 3).map(q).join(", ") + (lines.length > 3 ? ` and ${lines.length - 3} more` : "");
  return [["decor-line", `${lines.length} decorative line${lines.length > 1 ? "s" : ""} or thin bar${lines.length > 1 ? "s" : ""} (${names}); remove ${lines.length > 1 ? "them" : "it"} and separate by space`, lines[0].id]];
}

/** small-print: a run under plain.smallPrint.min, the sources slide included; one warning per text. */
function smallPrint(els: Element[], recipe: string): Hit[] {
  const floor = num("plain.smallPrint.min", recipe);
  return els.flatMap((e): Hit[] => {
    const small = paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim() && runSize(e, r.size) < floor).sort((a, b) => runSize(e, a.size) - runSize(e, b.size));
    return small.length ? [["small-print", `${q(e)} sets "${clip(small[0].text.trim())}" at ${runSize(e, small[0].size)}px${small.length > 1 ? ` (${small.length} runs)` : ""}; nothing in a plain deck is under ${floor}px: set it at ${floor}px or more, or move it to the notes`, e.id]] : [];
  });
}

const SOURCE_LEAD = /^(출처|자료|sources?)\s*[·:：—]/i;
/** page-meta: small text placed as page furniture (head band, foot band, top-right corner) or a source line, both off the
 * sources slide, and a live slide number anywhere. */
function pageMeta(els: Element[], sources: boolean, theme: Theme, recipe: string): Hit[] {
  const size = num("plain.pageMeta.size.max", recipe), [cornerX, cornerBottom] = pair("plain.pageMeta.corner", recipe);
  return els.flatMap((e): Hit[] => {
    if (!hasText(e) || e.type === "table") return [];
    const t = text(e), bottom = e.y + e.h, left = e.type === "text" ? inkOf(e, theme).x : e.x;
    if (!sources && SOURCE_LEAD.test(t)) return [["page-meta", `${q(e)} is a source line on the slide ("${clip(t)}"); put the source in the slide's notes ("출처: …") and remove the line`, e.id]];
    if (paras(e).some((p) => p.runs.some((r) => r.field === "slideNumber"))) return [["page-meta", `${q(e)} is a slide number; a plain deck has no page furniture: remove it`, e.id]];
    // The sources slide may say when its list was checked, top right (the signed-off deck does).
    const placed = sources ? undefined : bottom <= 64 ? "in the head band" : e.y >= 620 ? "in the foot band" : left >= cornerX && bottom <= cornerBottom ? "in the top-right corner" : undefined;
    return placed && maxSize(e) <= size ? [["page-meta", `${q(e)} ("${clip(t)}") is small text ${placed}, set as page meta; a source goes in the slide's notes ("출처: …"), and dates, units and section names go in the left column under the title or are dropped`, e.id]] : [];
  });
}

const ENCLOSED = /[\u2460-\u24FF\u2776-\u2793\u3251-\u32BF]/u;
/** A counter alone: "01", "3", "1.", "2)", "03 /" (not "0", and not a bare two-digit figure such as "38", which is content). */
const COUNTER = /^(0\d|[1-9]|\d{1,2}\s*[.)/])$/;
/** The ids of plain-numbers' metrics: peers, each a quantity. */
export const metricsOf = (slide: Slide) => slotsIn(slide, "plain-numbers", /^metric-\d+$/);
/** index-mark: circled or enclosed numerals, and a numeral alone set as a counter (large or in an accent); a plain
 * layout's data slot (`data`: a metric, a bar's value, a table cell) is a quantity, never a counter. */
function indexMarks(els: Element[], theme: Theme, recipe: string, data: Set<string>): Hit[] {
  const big = num("plain.indexMark.size.min", recipe), accent = theme.colors.accent1?.toLowerCase();
  const accented = (c: unknown) => typeof c === "string" && (c.startsWith("accent") || (!!accent && hexOf(theme, c)?.slice(0, 7).toLowerCase() === accent));
  return els.flatMap((e): Hit[] => {
    const t = text(e), m = ENCLOSED.exec(t);
    if (m) return [["index-mark", `${q(e)} numbers its item with "${m[0]}"; remove the numeral: the order is the order of the items`, e.id]];
    const runs = paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim());
    return e.type !== "table" && !data.has(e.id) && COUNTER.test(t) && (maxSize(e) >= big || runs.some((r) => accented(r.color))) ? [["index-mark", `${q(e)} is a counter ("${t}"); remove the numeral: the order is the order of the items`, e.id]] : [];
  });
}

/** How much of `a`'s box lies inside `b`'s (0–1). */
const inside = (a: Element, b: Element) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, a.w * a.h) : 0;
};
/** boxed-text: text on a filled card (at least plain.boxedText.size.min) or inside a visible stroke. A bar of a drawn chart
 * carries no text of its own and its value sits beside it, so it is never this. */
function boxedText(slide: Slide, els: Element[], theme: Theme, recipe: string): Hit[] {
  const [minW, minH] = pair("plain.boxedText.size.min", recipe), share = num("plain.boxedText.inside.min", recipe);
  const bg = paintHexes(theme, slide.background)?.[0]?.slice(0, 7).toLowerCase();
  const texts = els.filter((e) => e.type === "text" && hasText(e));
  return els.flatMap((e): Hit[] => {
    if (!(e.type === "shape" && e.geometry !== "line") && e.type !== "image") return [];
    const on = hasText(e) || texts.some((t) => inside(t, e) >= share);
    if (!on) return [];
    const fill = e.type === "shape" && e.fill !== undefined ? paintHexes(theme, e.fill, bg) : undefined;
    const filled = !!fill?.some((h) => h.slice(0, 7).toLowerCase() !== bg) && e.w >= minW && e.h >= minH;
    const s = e.stroke, ink = s && s.width > 0 ? hexOf(theme, s.color) : undefined, stroked = !!ink && ink.slice(0, 7).toLowerCase() !== bg && !(ink.length === 9 && ink.endsWith("00"));
    if (!filled && !stroked) return [];
    return [["boxed-text", `${q(e)} is a ${filled ? "filled card" : "framed box"} with text on it; set the text on the page itself and group by space and weight, not by a card`, e.id]];
  });
}

/** heavy-type: a run heavier than plain.weight.max (Bold); shouty-copy: label styling (a mono face, wide letter-spacing,
 * a label of Latin capitals). One warning each per text. */
const CAPS = /^[A-Z]{2,}[.,:]?$/;
function plainType(els: Element[], theme: Theme, recipe: string, code: Set<string>): Hit[] {
  const most = num("plain.weight.max", recipe), wide = num("plain.labelTracking.min", recipe), mono = theme.fonts.mono?.toLowerCase();
  return els.flatMap((e): Hit[] => {
    const runs = paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim()), out: Hit[] = [];
    const heavy = runs.find((r) => { const k = runType(r, theme); return Math.max(k.weight, k.eaWeight) > most; });
    if (heavy) out.push(["heavy-type", `${q(e)} sets "${clip(heavy.text.trim())}" in weight ${runType(heavy, theme).weight}; use the heading weight ${most} or 400`, e.id]);
    const label = runs.find((r) => r.font === "mono" || (!!mono && r.font?.toLowerCase() === mono)) ? "a mono face"
      : runs.find((r) => (r.tracking ?? 0) >= wide) ? `letter-spacing of ${wide} or more`
      : paras(e).some((p) => { const t = paragraphsToText([p]).trim(), w = t.split(/\s+/); return !/[a-z\p{Script=Hangul}]/u.test(t) && w.filter((x) => CAPS.test(x)).length >= 2; }) ? "a label in Latin capitals" : undefined;
    if (label && !code.has(e.id)) out.push(["shouty-copy", `${q(e)} uses label styling (${label}); a plain deck sets labels in sentence case, in the body face, without tracking`, e.id]);
    return out;
  });
}

/** Every plain rule on one slide; [] for a deck of another recipe or none. */
export function plainRules(recipe: string | undefined, slide: Slide, els: Element[], theme: Theme): Hit[] {
  if (!recipe || !isPlain(recipe)) return [];
  const sources = sourcesSlide(slide, els), free = madeBy(slide, "plain-free"); // plain-free's right column is the agent's diagram
  const data = new Set([...metricsOf(slide), ...slotsIn(slide, "plain-bars", /^value-\d+$/), ...slotsIn(slide, "plain-table", /^cell-\d+-\d+$/)]);
  // plain-diagram's own connectors are its content, not decoration; a line drawn by hand beside them still is.
  const drawn = slotsIn(slide, "plain-diagram", /^edge-\d+(-run|-trunk)?$/), own = els.filter((e) => !drawn.has(e.id));
  return [...(free ? [] : decorLines(own, recipe)), ...smallPrint(els, recipe), ...pageMeta(els, sources, theme, recipe), ...indexMarks(els, theme, recipe, data), ...(free ? [] : boxedText(slide, els, theme, recipe)), ...plainType(els, theme, recipe, codeOf(slide))];
}
