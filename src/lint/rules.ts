import { HexColor, resolveColor, SLIDE_H, SLIDE_W, type Deck, type Element, type Paragraph, type Slide, type Theme } from "../core/model";
import { chartColors } from "../core/chart";
import { paragraphsToText } from "../core/text";
import { anchors, cellBox, cellKey } from "../core/table";
import { leaves } from "../core/tree";
import { CELL_RUN_SIZE, RUN_SIZE, runWeight } from "../core/textLayout";
import { FONTS, bundled } from "../fonts/registry";
import { commonFont } from "../export/fonts";
import { hiddenAt, stepCount } from "../motion/timeline";
import { contrastRatio, hue, luminance } from "./color";

export type RuleId = "off-canvas" | "text-overlap" | "contrast" | "font-count" | "near-align"
  | "ai-palette" | "emoji-bullet" | "text-density" | "text-overflow" | "chart-series" | "pie-slices"
  | "vertical-balance" | "weak-hierarchy" | "small-text" | "font-unknown" | "image-slot";
export type Warning = { slide: string; element?: string; rule: RuleId; message: string };

const paras = (el: Element): Paragraph[] => el.type === "table" ? el.cells.flatMap((row) => row.flatMap((c) => c.paragraphs)) : el.paragraphs ?? [];
const hasText = (el: Element) => paragraphsToText(paras(el)).trim() !== "";
const q = (el: Element) => `"${el.name}"`;
const fmt = (n: number) => String(Math.round(n * 100) / 100);
// Tokens resolve through the theme; anything else (e.g. "white") is not checkable.
const hexOf = (theme: Theme, c: string) => { const v = resolveColor(theme, c); return HexColor.safeParse(v).success ? v : undefined; };
// #rgba / #rrggbbaa below full alpha lets what's behind show through.
const opaque = (hex: string) => (hex.length === 5 ? hex[4].repeat(2) : hex.length === 9 ? hex.slice(7) : "ff").toLowerCase() === "ff";
// What an element shows behind text: its raw fill when solid; null when it shows pixels we can't
// compute (an image, a translucent shape or alpha fill); undefined when it isn't a backdrop
// (lines, unfilled or non-hex-filled shapes, other types).
const layer = (theme: Theme, el: Element): string | null | undefined => {
  if (el.type === "image") return null;
  if (el.type !== "shape" || el.geometry === "line" || el.fill === undefined) return undefined;
  const hex = hexOf(theme, el.fill);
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
function backdrop(theme: Theme, slide: Slide, els: Element[], i: number): string | null {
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
  const bg = hexOf(theme, bgRaw);
  const unchecked = (c: string) => `colour "${c}" on ${q(el)} is not a theme token or #hex; use a theme token or #hex so contrast can be checked`;
  if (!bg) return unchecked(bgRaw);
  let worst: { score: number; msg: string } | undefined;
  for (const r of paras(el).flatMap((p) => p.runs)) {
    if (!r.text.trim()) continue;
    const size = r.size ?? RUN_SIZE;
    const need = size >= 24 || (runWeight(r) >= 700 && size >= 19) ? 3 : 4.5;
    const fg = hexOf(theme, r.color ?? "text");
    if (!fg) return unchecked(r.color ?? "text");
    const ratio = contrastRatio(fg, bg);
    if (ratio >= need || (worst && ratio / need >= worst.score)) continue;
    // Floor so a 4.48 never prints as a passing 4.5.
    const shown = Math.floor(ratio * 10) / 10;
    worst = { score: ratio / need, msg: `contrast ${shown}:1 for ${q(el)} (${fg} on ${bg}); needs ${need === 3 ? "3.0" : need}:1 — ${luminance(fg) >= luminance(bg) ? "lighten" : "darken"} the text or change the background` };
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

// Slide composition: where the content sits, whether type has a middle level, how big the main text is.
// The title is the text with the largest type (topmost on a tie). Boxes, not laid-out text, mark where content ends.
// ponytail: a tall text box with short text counts as reaching its box bottom; measure text height if that misleads.
function composition(els: Element[]): [RuleId, string, string?][] {
  const texts = els.filter((e) => (e.type === "text" || e.type === "shape") && hasText(e));
  if (!texts.length) return [];
  const title = texts.reduce((a, b) => (maxSize(b) > maxSize(a) || (maxSize(b) === maxSize(a) && b.y < a.y) ? b : a));
  const rich = els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table");
  const out: [RuleId, string, string?][] = [];

  const words = texts.reduce((n, e) => n + wordCount(paragraphsToText(paras(e))), 0);
  const sparse = !rich && words <= 20; // a cover or section slide: little text, the title is the focal element
  const cover = sparse && texts.length <= 3; // and may sit high on purpose
  const content = els.filter((e) => e !== title && !fullSlide(e));
  if (!cover && content.length && !els.some((e) => e.type === "image" && fullSlide(e))) {
    const bottom = Math.max(...content.map((e) => e.y + e.h));
    if (bottom < 0.7 * SLIDE_H)
      out.push(["vertical-balance", `content ends at y=${fmt(bottom)} (${Math.round((bottom / SLIDE_H) * 100)}% of the height), leaving the bottom ${fmt(SLIDE_H - bottom)}px empty; centre the content in the space under the title, anchor it to the bottom, or give the slide one larger focal element`]);
  }

  const others = texts.filter((e) => e !== title);
  // A display-size title (72px+) is itself the focal element, as on a cover.
  if (texts.length >= 4 && !rich && !sparse && maxSize(title) >= 48 && maxSize(title) < 72 && others.every((e) => maxSize(e) <= 24))
    out.push(["weak-hierarchy", `${q(title)} is ${fmt(maxSize(title))}px and every other text is 24px or smaller (${texts.length} text elements, no image, chart or table); add one focal element: a key number or phrase at 36–96px, an image or a chart`, title.id]);

  const runs = others.flatMap((e) => paras(e).flatMap((p) => p.runs));
  const total = runs.reduce((n, r) => n + wordCount(r.text), 0);
  const small = runs.filter((r) => (r.size ?? RUN_SIZE) <= 18).reduce((n, r) => n + wordCount(r.text), 0);
  // With an image, chart or table as the content, small text up to caption length is a caption or source.
  if (total >= 10 && small * 2 > total && (!rich || small > 20))
    out.push(["small-text", `${small} of ${total} words outside the title are 18px or smaller; set main text at 24px or more and keep 18px for captions and sources`]);
  return out;
}

export function lintDeck(deck: Deck, opts: { slides?: string[]; overflow?: (slideId: string) => string[] } = {}): Warning[] {
  const { theme } = deck;
  const out: Warning[] = [];
  let first = true;
  for (const slide of deck.slides) {
    if (opts.slides && !opts.slides.includes(slide.id)) continue;
    const push = (rule: RuleId, message: string | undefined, element?: string) =>
      message && out.push({ slide: slide.id, ...(element && { element }), rule, message });
    const overflowed = new Set(opts.overflow?.(slide.id) ?? []);
    // Rules look at leaves (group children too, against everything incl. siblings); a group's own box is not linted.
    // Animations run on top-level elements, so a child is shown when its top-level ancestor is.
    const els = leaves(slide);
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
          const proxy: Element={id:el.id,name,type:"shape",geometry:"rect",x:el.x+box.x,y:el.y+box.y,w:box.w,h:box.h,fill:cell.fill,opacity:el.opacity,paragraphs:cell.paragraphs.map((p)=>({...p,runs:p.runs.map((r)=>({...r,size:r.size??CELL_RUN_SIZE}))}))};
          if (hasText(proxy)) push("contrast",contrast(theme,slide,[...below,proxy],below.length),el.id);
          if (overflowed.has(cellKey(el.id,row,col))) push("text-overflow",`"${name}" text overflows its cell; shorten it, lower the font size or enlarge the cell`,el.id);
        }
      } else if (hasText(el)) push("contrast", contrast(theme, slide, els, i), el.id);
      if (el.type === "chart") {
        if (el.kind !== "pie" && el.series.length >= 5) push("chart-series", `${q(el)} has ${el.series.length} series; keep to 4 or fewer, or split the chart`, el.id);
        if (el.kind === "pie" && el.categories.length >= 7) push("pie-slices", `${q(el)} has ${el.categories.length} slices; group the small ones into "Other" (5 or fewer reads best)`, el.id);
        // ponytail: checks against the slide background only, not shapes behind the chart.
        const bg = hexOf(theme, slide.background);
        chartColors(el, theme).forEach((c, j) => {
          const hex = hexOf(theme, c);
          const ratio = bg && hex ? contrastRatio(hex, bg) : 3;
          if (ratio < 3) push("contrast", `${q(el)} ${el.kind === "pie" ? `slice "${el.categories[j]}"` : `series "${el.series[j].name}"`} colour ${resolveColor(theme, c)} on ${resolveColor(theme, slide.background)} is ${fmt(ratio)}:1; graphics need 3:1 (WCAG 1.4.11)`, el.id);
        });
      }
      if (el.type === "image" && !el.assetId)
        push("image-slot", `image slot ${q(el)} is empty: it exports as a placeholder panel; fill it with update props {"path":"/absolute/photo.jpg"} or delete it`, el.id);
      for (const m of nearAlign(el, below)) push("near-align", m, el.id);
      if (el.type === "shape" && el.geometry !== "line" && el.fill && isPurple(hexOf(theme, el.fill)))
        push("ai-palette", `${q(el)} fill ${resolveColor(theme, el.fill)}: ${PURPLE}`, el.id);
      const emoji = paras(el).filter((p) => /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)/u.test(paragraphsToText([p]).trimStart())).length;
      if (emoji) push("emoji-bullet", `${q(el)} starts ${emoji} paragraph(s) with an emoji; drop it or use a plain bullet`, el.id);
      if (overflowed.has(el.id)) push("text-overflow", `${q(el)} text overflows its box; shorten it, lower the font size or enlarge the box`, el.id);
    });

    // Deck-level rules ride on the first linted slide, so linting any slide surfaces them.
    if (first) {
      first = false;
      const used = [...new Set(deck.slides.flatMap((s) => leaves(s).flatMap((e) =>
        paras(e).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => (r.font ?? theme.fonts.body).trim())))))];
      // The theme's heading and body are one pairing; every other family counts on its own.
      const pair = [theme.fonts.heading, theme.fonts.body].map((f) => f.trim().toLowerCase());
      const fonts = [...new Set(used.map((f) => f.toLowerCase()))];
      const count = fonts.filter((f) => !pair.includes(f)).length + (fonts.some((f) => pair.includes(f)) ? 1 : 0);
      if (count >= 3) push("font-count", `${count} fonts in use (${fonts.join(", ")}); stick to 1–2 font families (the theme's heading and body count as one)`);
      const unknown = [...new Map(used.filter((f) => !bundled(f) && !commonFont(f)).map((f) => [f.toLowerCase(), f])).values()];
      if (unknown.length) push("font-unknown", `${unknown.map((f) => `"${f}"`).join(", ")} ${unknown.length === 1 ? "is" : "are"} not bundled with Colabo: drawn only where installed (else a fallback font), and PPTX recipients may not have ${unknown.length === 1 ? "it" : "them"}; use a bundled font: ${FONTS.map((f) => f.family).join(", ")}`);
      for (const [name, hex] of Object.entries(theme.colors))
        if (name.startsWith("accent") && isPurple(hex)) push("ai-palette", `theme ${name} ${hex}: ${PURPLE}`);
    }
    const words = els.flatMap((e) => paragraphsToText(paras(e)).split(/\s+/).filter(Boolean)).length;
    if (words > 40) push("text-density", `${words} words; aim for ≤ 30 per slide, move detail to notes`);
    for (const [rule, message, element] of composition(els)) push(rule, message, element);
  }
  return out;
}
