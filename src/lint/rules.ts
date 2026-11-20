import { HexColor, gradientOf, resolveColor, type Paint, SLIDE_H, SLIDE_W, type ChartEl, type Deck, type Element, type Paragraph, type Slide, type Theme } from "../core/model";
import { axisOf, chartColors } from "../core/chart";
import { paragraphsToText } from "../core/text";
import { anchors, cellBox, cellFill, cellKey, cellParagraphs } from "../core/table";
import { leaves } from "../core/tree";
import { CELL_RUN_SIZE, RUN_SIZE } from "../core/textLayout";
import { FONTS, bundled, runType } from "../fonts/registry";
import { commonFont } from "../export/fonts";
import { hiddenAt, stepCount } from "../motion/timeline";
import { contrastRatio, hue, luminance } from "./color";
import { getAsset } from "../core/assets";
import { imageSourceRect } from "../core/image";
import { BUILTIN_COMPONENTS, LAYOUT_IDS } from "../core/components";
import { recipeOf } from "../core/recipes";
import { KB_RECIPES, RULES, covers, flag, koBand, mode, num, pair, rule as kbRule, scaleOf } from "../kb";

export const RULE_IDS = ["off-canvas", "text-overlap", "contrast", "font-count", "near-align", "ai-palette", "emoji-bullet", "text-density", "text-overflow", "chart-series", "pie-slices", "vertical-balance", "weak-hierarchy", "small-text", "font-unknown", "image-slot", "layout-repeat", "deck-rhythm", "furniture-drift", "display-leading", "ko-orphan", "accent-area", "image-upscale", "chart-legend", "missing-source", "label-title", "double-rule", "furniture-mismatch",
  "focal-size", "composition-run", "step-run", "kpi-line", "unit-missing", "chart-axis", "accent-hues", "closing-empty",
  "gradient-use", "text-on-image", "photo-treatment"] as const;
export type RuleId = (typeof RULE_IDS)[number];
export type Warning = { slide: string; element?: string; rule: RuleId; message: string };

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

function overlaps(el: Element, below: Element[], seen: (a: string, b: string) => boolean): string[] {
  if (!hasText(el)) return [];
  return below.filter((o) => hasText(o) && seen(el.id, o.id)).flatMap((o) => {
    const w = Math.min(el.x + el.w, o.x + o.w) - Math.max(el.x, o.x);
    const h = Math.min(el.y + el.h, o.y + o.h) - Math.max(el.y, o.y);
    return w > 0 && h > 0 ? [`${q(el)} overlaps text ${q(o)} by ${fmt(w)}×${fmt(h)}px; move one or resize so they don't touch`] : [];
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
  below = below.filter((o) => !free(o));
  const xs = (e: Element): [string, number][] => [["x", e.x], ["center-x", e.x + e.w / 2], ["right", e.x + e.w]];
  return below.flatMap((o) => {
    const axes = [[xs(el), xs(o)], [[["y", el.y]], [["y", o.y]]]] as [string, number][][][];
    return axes.flatMap(([ours, theirs]) => {
      const d = ours.map(([, v], n) => Math.abs(v - theirs[n][1]));
      if (d.some((x) => x < 1)) return [];
      const k = d.findIndex((x) => x <= 6);
      if (k < 0) return [];
      const [name, v] = ours[k];
      return [`${name}=${fmt(v)} vs ${name}=${fmt(theirs[k][1])} (${q(el)} vs ${q(o)}): align or separate clearly`];
    });
  });
}

// Largest run size in an element's text (empty runs ignored).
const maxSize = (el: Element) => Math.max(0, ...paras(el).flatMap((p) => p.runs).filter((r) => r.text.trim()).map((r) => r.size ?? RUN_SIZE));
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const fullSlide = (el: Element) => el.w * el.h >= 0.9 * SLIDE_W * SLIDE_H;

// Page furniture (spec v2 §2: a head band above y 64, a foot band from y 620): small and repeated by design, so it
// counts toward neither small-text nor text-density.
const furnitureBand = (e: Element) => e.y + e.h <= 64 || e.y >= 620;

/** Per-recipe slide checks of spec v3: focal size, the verdict line, the unit line, the chart's axis. */
function slideRules(deck: Deck, slide: Slide, els: Element[], push: (rule: RuleId, message: string | undefined, element?: string) => void) {
  const recipe = deck.recipe;
  if (!recipe) return;
  const content = els.filter((e) => !furnitureBand(e)), t = texts(content);
  const charts = els.filter((e): e is ChartEl => e.type === "chart"), rich = isRich(els);
  // Lists in focus mark their focus by contrast, not size.
  const list = LISTS.has(layoutOf(slide) ?? "");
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
      push("unit-missing", `a chart with no unit on the slide; write it under the title or at the chart's top left ("단위: 억 원", "$ in billions", "% of respondents")`, charts[0].id);
  }
  for (const c of charts) if (c.kind !== "pie" && covers("chart.axis", recipe)) {
    const want = mode("chart.axis", recipe);
    if (axisOf(c) !== want) push("chart-axis", `(info) ${q(c)} draws a ${axisOf(c)} axis; ${an(recipe)} deck's charts use "${want}" (update axis)`, c.id);
  }
}
const LISTS = new Set(["focus-list", "recap-grid", "agenda-progress", "bar-compare"]);
/** Words that name a unit (rules.json chart.unitLine). */
const UNIT = /단위|[%％$€£¥₩]|(^|\s)in (billions|millions|thousands|\$|%)|억|만|원|천|조|명|건|개|곳|배|시간|분|초|billion|million|thousand|percent|hours?|minutes?|days?|users|\bpp\b|%p/i;

// Layouts that centre a block on the slide on purpose (vertical-balance does not apply).
const CENTRED = new Set(["hero-stat", "statement-center", "feature-name", "closing-line", "availability", "focus-list", "recap-grid", "agenda-progress"]);
const texts = (els: Element[]) => els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
// Text slots that hold one statement or name (rules.json words.statement.max).
const STATEMENT_SLOTS = new Set(["claim", "line", "name"]);
// Slide composition: where the content sits, whether type has a middle level, how big the main text is.
// The title is the text with the largest type (topmost on a tie). Boxes, not laid-out text, mark where content ends.
// ponytail: a tall text box with short text counts as reaching its box bottom; measure text height if that misleads.
function composition(els: Element[], recipe: string | undefined, centred = false): [RuleId, string, string?][] {
  const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
  if (!texts.length) return [];
  const title = texts.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
  // A bar comparison's bars are its chart.
  const rich = els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table" || /^fill-\d+$/.test(e.name));
  const out: [RuleId, string, string?][] = [];

  const words = texts.reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
  const sparse = !rich && words <= 20; // a cover or section slide: little text, the title is the focal element
  const cover = sparse && texts.length <= 3; // and may sit high on purpose
  const content = els.filter((e) => e !== title && !fullSlide(e));
  // A block centred on purpose (a statement, a name, a list in focus) leaves the bottom empty by design.
  if (!cover && !centred && content.length && !els.some((e) => e.type === "image" && fullSlide(e))) {
    const bottom = Math.max(...content.map((e) => e.y + e.h));
    if (bottom < (num("layout.balance.min") / 100) * SLIDE_H)
      out.push(["vertical-balance", `content ends at y=${fmt(bottom)} (${Math.round((bottom / SLIDE_H) * 100)}% of the height), leaving the bottom ${fmt(SLIDE_H - bottom)}px empty; centre the content in the space under the title, anchor it to the bottom, or give the slide one larger focal element`]);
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
    const seq = (e: Element) => /^\s*\d{1,2}\s*$/.test(paragraphsToText(paras(e)));
    const focal = texts.filter((e) => !seq(e)).reduce<Element | undefined>((a, b) => (!a || maxSize(b) > maxSize(a) ? b : a), undefined) ?? title;
    const slideTitle = (e: Element) => e !== focal && e.y < 140 && e.x < 160 && maxSize(e) >= 36 && maxSize(e) <= 64;
    const top = maxSize(focal), next = Math.max(0, ...texts.filter((e) => e !== focal && !furnitureBand(e) && !seq(e) && !slideTitle(e)).map(maxSize).filter((s) => s < top)), ratio = num("type.focalRatio.min", recipe);
    if (!rich && next > 0 && top / next < ratio)
      out.push(["weak-hierarchy", `${q(focal)} is ${fmt(top)}px and the next text ${fmt(next)}px (${fmt(top / next)}×); ${an(recipe)} slide needs its focal text ${ratio}× the next: enlarge it, shrink the rest, or move the rest to notes`, focal.id]);
  }

  const min = num("type.body.min", recipe);
  const runs = others.filter((e) => !furnitureBand(e)).flatMap((e) => paras(e).flatMap((p) => p.runs));
  const total = runs.reduce((n, r) => n + wordCount(r.text), 0);
  const small = runs.filter((r) => (r.size ?? RUN_SIZE) < min).reduce((n, r) => n + wordCount(r.text), 0);
  // With an image, chart or table as the content, small text up to caption length is a caption or source.
  if (total >= 10 && small * 2 > total && (!rich || small > 20))
    out.push(["small-text", recipe ? `${small} of ${total} words outside the title are under ${min}px; set main text at ${min}px or more (${recipe}) and keep smaller sizes for captions and sources`
      : `${small} of ${total} words outside the title are ${min - 1}px or smaller; set main text at 24px or more and keep ${min - 1}px for captions and sources`]);
  const tiny = texts.filter((e) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && (r.size ?? RUN_SIZE) < num("type.caption.min"))));
  for (const e of tiny) out.push(["small-text", `${q(e)} has text under ${num("type.caption.min")}px; nothing on a slide reads smaller than that, sources and furniture included`, e.id]);
  return out;
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
// The built-in layout a top-level group was inserted as (its name is the id, "-2" when taken), page furniture aside.
const LAYOUTS = new Set([...LAYOUT_IDS].filter((id) => BUILTIN_COMPONENTS.find((c) => c.id === id)?.kind !== "furniture"));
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
const words = (els: Element[]) => els.reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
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
    if (best[1] >= 2 && Math.max(Math.abs(el.x - x), Math.abs(el.y - y)) > 4)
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
      push("composition-run", `${n} slides in a row open with a title top left over a body block; a ${deck.recipe} deck changes composition every ${most} at most (a centred statement, a hero number, a full image, a screen)`);
  }
  if (i === deck.slides.length - 1 && i > 0 && !(deck.recipe && covers("closing.thanksOnly", deck.recipe) && flag("closing.thanksOnly", deck.recipe))) {
    const said = leaves(slide).filter(hasText).map((e) => paragraphsToText(paras(e)).trim());
    if (said.length && said.every((t) => THANKS.test(t)))
      push("closing-empty", `the last slide only says "${said.join(" / ")}"; end on what to remember and what happens next (closing-line: the line, where to go, a URL; closing: the decision, owner and date)`);
  }
  if (!whole || i !== 0) return;
  if (deck.recipe && covers("color.accentHues.max", deck.recipe)) {
    const hues = deckHues(deck), most = num("color.accentHues.max", deck.recipe);
    if (hues.length > most) push("accent-hues", `the deck uses ${hues.length} accent hues (${hues.join(", ")}); a ${deck.recipe} deck keeps to ${most}: one accent, meaning one thing`);
  }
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
  const i = deck.slides.indexOf(slide), content = i > 0 && i < deck.slides.length - 1 && !OPENERS.has(layoutOf(slide) ?? "") && !sparseSlide(slide);
  if (f.pageNumber && content && !number) return `${an(deck.recipe)} deck numbers every content page; insert page-furniture (or a page-number run with field slideNumber) at the same place as on the other pages`;
}

// A read deck's running pages, repeated on purpose (rules.json deck.layoutRepeat.max note).
const READ_PAGES = new Set(["report-page", "kpi-verdict", "exhibit"]);
/** The step run a slide belongs to: its first slide's id. */
const runOf = (s: Slide) => s.stepOf ?? s.id;
/** A title-top-left-over-body composition: the largest text sits at x < 160, y < 140 at 36–64px, and text or a chart
 * sits under it below y 180 (spec v3 §4.5, measured without the component's name). */
function titledBody(s: Slide): boolean {
  const els = leaves(s).filter((e) => !furnitureBand(e));
  const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
  if (!texts.length) return false;
  const top = texts.reduce((a, b) => (maxSize(b) > maxSize(a) ? b : a)), size = maxSize(top);
  return top.x < 160 && top.y < 140 && size >= 36 && size <= 64 && els.some((e) => e !== top && e.y > 180 && (e.type === "chart" || ((e.type === "text" || e.type === "shape") && hasText(e))));
}
const THANKS = /^(감사합니다|고맙습니다|감사드립니다|thank you|thanks|q\s*&\s*a|questions\??|질문|질의응답|질문 있으신가요\??)[.!]?$/i;
/** The non-neutral hues a deck paints with (theme tokens resolved, 30° bins), for accent-hues. */
function deckHues(deck: Deck): string[] {
  const used = new Set<string>();
  // A theme's own gradients (gradient.hero) are its palette, not extra accents.
  const add = (c: Paint | undefined) => { if (typeof c === "string" && c.startsWith("gradient.")) return; for (const h of (c && paintHexes(deck.theme, c, "#ffffff")) || []) used.add(h.slice(0, 7).toLowerCase()); };
  for (const s of deck.slides) for (const e of leaves(s)) {
    for (const p of paras(e)) for (const r of p.runs) if (r.text.trim()) add(r.color);
    if (e.type === "shape") { add(e.fill); add(e.stroke?.color); }
    if (e.type === "chart") for (const c of chartColors(e, deck.theme)) add(c);
    if (e.type === "table") for (const row of e.cells) for (const c of row) add(c.fill);
  }
  const bins = new Set([...used].map((h) => hue(h)).filter((c) => c.s >= 25 && c.l > 12 && c.l < 92).map((c) => Math.round(c.h / 30) % 12));
  return [...bins].map((b) => `${b * 30}°`);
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
const DOUBLE_HINT = `on a report page fill its "table" slot instead (insertComponent report-page with text.table, tab-separated rows: the page drops its own rule), or delete the line`;
/** Two rules of the same width (±8px) that read as one doubled line: within 8px of each other, or a line just above a
 * ruled table (24px or less, no top rule of its own) whose header rule repeats it under the header row. */
function doubleRules(els: Element[]): [string, string][] {
  const rules = els.flatMap(rulesOf), out: [string, string][] = [];
  rules.forEach((a, i) => rules.slice(i + 1).forEach((b) => {
    if (a.el === b.el || Math.abs(a.x0 - b.x0) > 8 || Math.abs(a.x1 - b.x1) > 8) return;
    const [hi, lo] = a.y <= b.y ? [a, b] : [b, a];
    const near = lo.y - hi.y <= 8;
    const overTable = lo.header && lo.el.type === "table" && hi.el.type === "shape" && lo.el.y - hi.y >= 0 && lo.el.y - hi.y <= 32 && !lo.el.rules?.top;
    if (near || overTable) out.push([lo.el.id, `${hi.what} and ${lo.what} run the same width ${fmt(lo.y - hi.y)}px apart${overTable ? " with only the header row between" : ""} and read as a double line; ${DOUBLE_HINT}`]);
  }));
  return out;
}

// One element's type checks: display line height, last-line orphans are measured (ko-orphan) in measure.ts.
function displayLeading(el: Element, recipe: string | undefined): string | undefined {
  if (el.type === "table") return; // cells are lines of their own
  if (recipe && /^(metric-\d+|number|figure)$/.test(el.name)) return; // a number with its unit is one line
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
  const meets = (a: Element, b: Element) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const floor = paintHexes(theme, slide.background)?.[0]?.slice(0, 7) ?? "#000000";
  els.forEach((el, i) => {
    if (!hasText(el) || el.type === "image") return;
    const img = els.slice(0, i).reverse().find((e) => e.type === "image" && e.assetId && meets(e, el)) as (Element & { type: "image" }) | undefined;
    if (!img) return;
    const between = els.slice(els.indexOf(img) + 1, i).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill && meets(e, el)) as (Element & { type: "shape" })[];
    // A solid panel under the text: the contrast rule checks it.
    if (between.some((s) => layer(theme, s) && !isGradient(theme, s.fill))) return;
    const scrims = between.filter((s) => layer(theme, s) !== undefined);
    if (!scrims.length) {
      // Page furniture (a slide number in a corner) is not the slide's text.
      if (strict && !FURNITURE.has(el.name)) out.push([el.id, `${q(el)} sits on the photo ${q(img)} with nothing under it; put a scrim (a gradient from the background colour, as quote-on-image does) or a panel under the text`]);
      return;
    }
    const asset = getAsset(img.assetId!), c = asset && imageSourceRect(img, asset);
    let worst: { ratio: number; need: number } | undefined;
    for (const r of paras(el).flatMap((p) => p.runs)) {
      if (!r.text.trim()) continue;
      const size = r.size ?? RUN_SIZE, need = size >= 24 || (runType(r, theme).weight >= 700 && size >= 19) ? num("contrast.text.min", "large") : num("contrast.text.min", "normal");
      const fgs = paintHexes(theme, r.color ?? "text", floor);
      if (!fgs) continue;
      for (let sy = 0; sy <= 4; sy++) for (let sx = 0; sx <= 4; sx++) {
        const x = Math.max(img.x, Math.min(img.x + img.w, el.x + (el.w * sx) / 4)), y = Math.max(img.y, Math.min(img.y + img.h, el.y + (el.h * sy) / 4));
        // The photo there (its cell mean, or mid grey when its colours are unknown), then each scrim over it.
        let under = "#808080";
        if (asset?.grid && c) {
          const u = c.l + ((x - img.x) / (img.w || 1)) * (1 - c.l - c.r), v = c.t + ((y - img.y) / (img.h || 1)) * (1 - c.t - c.b);
          const cell = asset.grid[Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)))];
          under = over(cell.slice(0, 7), alphaOf(cell), floor);
        }
        for (const s of scrims) {
          const g = gradientOf(theme, s.fill), hex = hexOf(theme, typeof s.fill === "string" ? s.fill : "") ?? "#000000";
          const at = g ? gradientAt(theme, g, s, x, y) : { hex: hex.slice(0, 7), alpha: alphaOf(hex) };
          under = over(at.hex, at.alpha * (s.opacity ?? 1), under);
        }
        for (const fg of fgs) { const ratio = contrastRatio(fg, under); if (ratio < need && (!worst || ratio / need < worst.ratio / worst.need)) worst = { ratio, need }; }
      }
    }
    if (worst) out.push([el.id, `${q(el)} on the photo ${q(img)} is ${Math.floor(worst.ratio * 10) / 10}:1 through its scrim at its weakest point; needs ${worst.need === 3 ? "3.0" : worst.need}:1 — make the scrim more opaque where the text sits, move the text onto its dense end, or pick a calmer part of the photo`]);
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
        if (el.kind === "pie" && el.categories.length > slices) push("pie-slices", `${q(el)} has ${el.categories.length} slices; group the small ones into "Other" (5 or fewer reads best)`, el.id);
        // ponytail: checks against the slide background only, not shapes behind the chart.
        const bg = paintHexes(theme, slide.background)?.[0];
        chartColors(el, theme).forEach((c, j) => {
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
      if (orphaned.has(el.id)) push("ko-orphan", `${q(el)} ends with one word alone on its last line; break the line yourself ("\\n" between phrases) or change the width`, el.id);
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
    const n = words(els.filter((e) => !furnitureBand(e))), recipe = deck.recipe, report = recipe === "report";
    // A recap grid is the one slide that names everything (rules.json words.max applies elsewhere).
    if (n > num("words.max", recipe) && layoutOf(slide) !== "recap-grid") push("text-density", `${n} words; ${recipe ? `${an(recipe)} slide carries at most ${num("words.max", recipe)} (aim ${num("words.target", recipe)})` : `aim for ≤ ${num("words.target")} per slide`}, move detail to notes`);
    for (const e of els.filter((e) => STATEMENT_SLOTS.has(e.name))) {
      const t = paragraphsToText(paras(e)), w = wordCount(t), most = num("words.statement.max", HANGUL.test(t) ? "hangul" : "latin");
      if (w > most) push("text-density", `${q(e)} is a ${w}-word statement; keep it to ${most} (split it over two slides or move the rest to notes)`, e.id);
    }
    if (report && n > 40 && !leaves(slide).some((e) => e.name === "headline"))
      push("text-density", `a ${n}-word report page without a head message; add a "headline" text under the title that states the page's conclusion`);
    const sparse = sparseSlide(slide);
    if (!sparse) {
      const accent = leaves(slide).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill === "accent1").reduce((a, e) => a + e.w * e.h, slide.background === "accent1" ? SLIDE_W * SLIDE_H : 0);
      if (accent > (num("color.accentArea.max") / 100) * SLIDE_W * SLIDE_H) push("accent-area", `accent1 fills ${Math.round((accent / (SLIDE_W * SLIDE_H)) * 100)}% of a content slide; keep large accent areas for covers and section slides and use the accent for one mark`);
      const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
      // A year or a step number ("2026", "2026년", "01") at display size marks a sequence, not a key figure.
      const figure = (t: string) => /\d/.test(t) && !/^\s*((19|20)\d\d년?|0?\d)\s*$/.test(t);
      const numberText = texts.some((e) => paras(e).some((p) => p.runs.some((r) => (r.size ?? RUN_SIZE) >= 64 && figure(r.text))));
      const sourced = texts.some((e) => /^source/i.test(e.name) || /(^|\s)(source|sources|출처|자료)\s*[:：]/i.test(paragraphsToText(paras(e))));
      const required = KB_RECIPES.find((r) => r.id === deck.recipe)?.furniture.source === "required";
      if ((els.some((e) => e.type === "chart") || numberText) && !sourced)
        push("missing-source", `${required ? "" : "(info) "}a chart or key number with no source on the slide; add a small "source" line (who measured it, when)${required ? `; ${an(deck.recipe)} deck sources every figure` : ""}`);
      if (texts.length) {
        const title = texts.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
        const t = paragraphsToText(paras(title)).trim(), w = t.split(/\s+/).length;
        const verb = HANGUL.test(t) ? /(다|요|함|임|음|됨|까|죠|자|라)[.!?]?$/.test(t) : false;
        // A report page's title is its topic; its head message ("headline") carries the conclusion.
        const headline = leaves(slide).some((e) => (e.name === "headline" || e.name === "verdict") && hasText(e));
        if (scaleOf(deck.recipe) !== "show" && !headline && maxSize(title) >= 36 && maxSize(title) < 72 && !/\d/.test(t) && !verb && w <= (HANGUL.test(t) ? 2 : 3))
          push("label-title", `(info) title ${q(title)} "${t}" is a label; write the slide's conclusion as a sentence ("매출이 두 배가 됐습니다", "Churn fell 18%")`, title.id);
      }
    }
    slideRules(deck, slide, els, push);
    const centred = CENTRED.has(layoutOf(slide) ?? "") || texts(els).every((e) => paras(e).every((p) => p.align === "center"));
    for (const [rule, message, element] of composition(els, deck.recipe, centred)) push(rule, message, element);
    push("furniture-mismatch", furnitureMismatch(deck, slide));
    for (const [element, message] of doubleRules(els)) push("double-rule", message, element);
  }
  return out;
}
