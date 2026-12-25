import { resolveColor, slotOf, type Paint, SLIDE_H, SLIDE_W, type ChartEl, type Deck, type Element, type Slide, type Theme } from "../core/model";
import { axisOf, chartColors, pxPerUnit, valueScale } from "../core/chart";
import { UNIT } from "../core/units";
import { HANGUL, paragraphsToText } from "../core/text";
import { leaves } from "../core/tree";
import { RUN_SIZE } from "../core/textLayout";
import { runType } from "../fonts/registry";
import { QUALIFIER_LEAD, chartLook, inkOf } from "../core/components";
import { covers, flag, koBand, num, rule as kbRule, scaleOf } from "../kb";
import { type RuleId, paras, hasText, q, an, fmt, maxSize, wordCount, fullSlide, furnitureBand, isSeq, inkRight, textLeaves, mainText, isKeyFigure, KEY_NUMBER, layoutOf, FURNITURE, words, wordsBy, isRich, dimmedLeaves } from "./common";
import { codeOf, isPlain, sourcesSlide } from "./plain";
import { fillOf } from "./paint";

/** Per-recipe slide checks (plan repo specs/design-system.md 11): focal size, the verdict line, the unit line, the
 * chart's axis. */
export function slideRules(deck: Deck, slide: Slide, els: Element[], push: (rule: RuleId, message: string | undefined, element?: string) => void) {
  const recipe = deck.recipe;
  if (!recipe) return;
  const content = els.filter((e) => !furnitureBand(e)), t = textLeaves(content);
  const charts = els.filter((e): e is ChartEl => e.type === "chart"), rich = isRich(els);
  // Lists in focus mark their focus by contrast, not size. A step run's dimmed items are still the row (r3 A7: on a
  // step the lit step alone was taken for the focal text).
  const list = LISTS.has(layoutOf(slide) ?? "") || listed(t) || listed(textLeaves(leaves(slide).filter((e) => !furnitureBand(e))));
  if (!rich && !list && t.length && covers("type.focal.min", recipe)) {
    const focal = Math.max(...t.map(maxSize)), min = num("type.focal.min", recipe);
    if (focal < min) push("focal-size", `the largest text is ${fmt(focal)}px; a ${recipe} slide without a chart, table or image needs one focal text of ${min}px or more (a number, a name, one claim)`);
  }
  const evidence = charts.length || els.some((e) => e.type === "table");
  if (evidence && covers("verdict.required", recipe) && flag("verdict.required", recipe)) {
    const verdict = leaves(slide).some((e) => /^(headline|verdict|takeaway)$/.test(e.name) && hasText(e));
    const title = t.length ? mainText(t) : undefined;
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

// Layouts that centre a block on the slide on purpose (vertical-balance does not apply).
export const CENTRED = new Set(["hero-stat", "statement-center", "feature-name", "closing-line", "availability", "focus-list", "recap-grid", "agenda-progress"]);
// Text slots that hold one statement or name (rules.json words.statement.max).
const STATEMENT_SLOTS = new Set(["claim", "line", "name"]);
// Slide composition: where the content sits, whether type has a middle level, how big the main text is.
// The title is the text with the largest type (topmost on a tie). Boxes, not laid-out text, mark where content ends.
// ponytail: a tall text box with short text counts as reaching its box bottom; measure text height if that misleads.
export function composition(els: Element[], recipe: string | undefined, theme: Theme, centred = false, drawn = els, floorOf: (e: Element) => number = () => 0, opener = false, metrics = new Set<string>()): [RuleId, string, string?][] {
  const texts = textLeaves(els);
  if (!texts.length) return [];
  const title = mainText(texts);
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
  const block = textLeaves(drawn).filter((e) => !furnitureBand(e) && !FURNITURE.has(e.name) && !isSeq(e));
  if (!rich && block.length >= 3 && !block.every((e) => paras(e).every((p) => p.align === "center"))) {
    const right = Math.max(...drawn.filter((e) => !fullSlide(e) && !furnitureBand(e) && !FURNITURE.has(e.name)).map((e) => inkRight(e, theme))), reach = num("layout.reach.min", recipe);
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
    const list = peers([...texts, ...textLeaves(drawn).filter((e) => !texts.includes(e))]);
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
    // A plain-numbers metric (`metrics`) is a figure however it is written ("12~24%", "2/3"), never the title.
    const head = texts.find((e) => e.y < 140 && maxSize(e) >= 36 && !isKeyFigure(e) && !metrics.has(e.id));
    const figs = texts.filter((e) => e !== head && isKeyFigure(e) && !furnitureBand(e));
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
  const least = (_e: Element) => num("type.caption.min", recipe);
  const tiny = texts.filter((e) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && (r.size ?? RUN_SIZE) < least(e))));
  for (const e of tiny) out.push(["small-text", `${q(e)} has text under ${least(e)}px; nothing on a slide reads smaller than that, sources and furniture included`, e.id]);
  return out;
}
/** The places a slide shows accent1: a text with an accent run, an accent shape, a chart that shows the accent (its
 * highlight, an accent series, a pie's first slice), a table with accent cells. The items of one row (value-2 and its
 * bar fill-2) are one place, as are the parts of one mark (now, now-line); a chart's highlight and a text that names it are one, as two charts highlighting the same
 * names are. More than color.accentUsesPerSlide.max is a warning. */
export function accentUses(theme: Theme, els: Element[], groupOf: (id: string) => string, bars = new Set<string>()): string | undefined {
  const accent = resolveColor(theme, "accent1").toLowerCase();
  const is = (c: Paint | undefined) => typeof c === "string" && (c === "accent1" || c.toLowerCase() === accent);
  const charts = els.filter((e): e is ChartEl => e.type === "chart" && chartColors(e, theme).some(is));
  const chartKey = (c: ChartEl) => (c.highlight?.length ? `chart:${[...c.highlight].sort().join("|")}` : `chart:${c.id}`);
  // One mark of one item: the same item number in one group (value-2, fill-2), else the same name stem (now, now-line).
  // The lit rows of one plain-bars (`bars`: their fills and values) are one group set apart: one place.
  const row = (e: Element) => bars.has(e.id) ? `${groupOf(e.id)}|bars` : `${groupOf(e.id) || e.id}|${/\d/.test(e.name) ? e.name.match(/\d+/g)!.join("-") : e.name.split("-")[0]}`;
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
    } else if (e.type === "shape" && (is(fillOf(e)) || (e.geometry === "line" && is(e.stroke?.color)))) add(row(e), e);
  }
  const most = num("color.accentUsesPerSlide.max");
  if (places.size > most) return `accent1 marks ${places.size} things on this slide (${[...places.values()].map((v) => v.join(" + ")).join("; ")}); the accent marks the one thing the slide is about (color.accentUsesPerSlide.max ${most}): keep it there and set the rest in text or muted (a chart highlight and the word naming it count as one; a slide with two charts highlights the same thing in both, or in one)`;
}
/** A slide's text density as lint text-density judges it, the one rule lint and the apply result use (r5 B16, C10: the
 * budget was seen only after apply; r5 review: the result counted a recap grid lint exempts and never showed the
 * statement budget): the words outside the furniture bands against the recipe's words.max and words.target (none on a
 * recap grid, the one slide that names everything: `exempt` says why), where they are, and each statement slot (a
 * claim, line or name) against words.statement.max. */
export function textDensity(deck: Deck, slide: Slide, els = (() => { const dimmed = dimmedLeaves(slide); return leaves(slide).filter((e) => !dimmed.has(e.id)); })()) {
  const code = codeOf(slide), body = els.filter((e) => !furnitureBand(e) && !code.has(e.id)), recipe = deck.recipe;
  const statements = els.filter((e) => STATEMENT_SLOTS.has(e.name)).map((e) => { const t = paragraphsToText(paras(e)); return { el: e, words: wordCount(t), max: num("words.statement.max", HANGUL.test(t) ? "hangul" : "latin") }; }).filter((x) => x.words > 0);
  return { words: words(body), max: num("words.max", recipe), target: num("words.target", recipe), by: wordsBy(body), exempt: layoutOf(slide) === "recap-grid" ? "a recap grid names everything: no word budget" : (layoutOf(slide) === "plain-sources" || (isPlain(recipe) && sourcesSlide(slide, els))) ? "a sources slide lists every source in full: no word budget" : undefined, statements };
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
export function doubleRules(els: Element[]): [string, string][] {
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
export function heavyRows(els: Element[], theme: Theme): [string, string][] {
  const head = els.find((e) => (e.name === "headline" || e.name === "verdict") && hasText(e));
  if (!head) return [];
  const top = (e: Element) => paras(e).flatMap((p) => p.runs).filter((r) => r.text.trim()).reduce<{ size: number; weight: number }>((m, r) => {
    const s = r.size ?? RUN_SIZE, w = (r.text.match(/[가-힯]/) ? runType(r, theme).eaWeight : runType(r, theme).weight);
    return s > m.size || (s === m.size && w > m.weight) ? { size: s, weight: w } : m;
  }, { size: 0, weight: 0 });
  const h = top(head);
  return textLeaves(els).filter((e) => e !== head && e.y >= head.y + head.h - 1 && !furnitureBand(e) && !FURNITURE.has(e.name) && !/^(year|metric|price)-\d+$/.test(slotOf(e)) && !KEY_NUMBER.test(paragraphsToText(paras(e)).trim()))
    .flatMap((e) => { const r = top(e); return r.size >= h.size && r.weight >= h.weight ? [[e.id, `${q(e)} is ${fmt(r.size)}px at weight ${r.weight}, as heavy as the head message ${q(head)} (${fmt(h.size)}px, ${h.weight}); a read page's rows sit under it: set them in the body role (\`type.body.min\` up, at most the lead role's smallest) or a lighter weight`] as [string, string]] : []; });
}
/** Two bar or line charts on one slide that show one kind of value (the same format prefix and suffix, or neither with
 * overlapping data) on different value axes: equal values draw at different lengths (r2 B7: 46% longer than 61%). */
export function chartScales(els: Element[]): [string, string][] {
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
export function displayLeading(el: Element, recipe: string | undefined): string | undefined {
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
