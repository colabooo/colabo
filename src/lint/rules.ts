import { resolveColor, SLIDE_H, SLIDE_W, type Deck, type Element, type Paragraph, type Slide, type Theme } from "../core/model";
import { paragraphsToText } from "../core/text";
import { contrastRatio, hue } from "./color";

export type RuleId = "off-canvas" | "text-overlap" | "contrast" | "font-count" | "near-align"
  | "ai-palette" | "emoji-bullet" | "text-density" | "text-overflow";
export type Warning = { slide: string; element?: string; rule: RuleId; message: string };

const paras = (el: Element): Paragraph[] => el.paragraphs ?? [];
const hasText = (el: Element) => paragraphsToText(paras(el)).trim() !== "";
const q = (el: Element) => `"${el.name}"`;
const fmt = (n: number) => String(Math.round(n * 100) / 100);

function offCanvas(el: Element): string | undefined {
  const out = [
    ["left", -el.x], ["top", -el.y], ["right", el.x + el.w - SLIDE_W], ["bottom", el.y + el.h - SLIDE_H],
  ].filter(([, d]) => (d as number) >= 1).map(([side, d]) => `${side} ${fmt(d as number)}px`);
  if (out.length) return `${q(el)} extends off the slide (${out.join(", ")}); move or resize it to fit 0..${SLIDE_W}×0..${SLIDE_H}`;
}

function overlaps(el: Element, below: Element[]): string[] {
  if (!hasText(el)) return [];
  return below.filter(hasText).flatMap((o) => {
    const w = Math.min(el.x + el.w, o.x + o.w) - Math.max(el.x, o.x);
    const h = Math.min(el.y + el.h, o.y + o.h) - Math.max(el.y, o.y);
    return w > 0 && h > 0 ? [`${q(el)} overlaps text ${q(o)} by ${fmt(w)}×${fmt(h)}px; move one or resize so they don't touch`] : [];
  });
}

function backdrop(theme: Theme, slide: Slide, i: number): string {
  const el = slide.elements[i];
  if (el.type === "shape" && el.fill) return resolveColor(theme, el.fill);
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  for (let j = i - 1; j >= 0; j--) {
    const s = slide.elements[j];
    if (s.type === "shape" && s.fill && cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h) return resolveColor(theme, s.fill);
  }
  return resolveColor(theme, slide.background);
}

// One warning per element: the run that misses its target by the widest margin.
function contrast(theme: Theme, slide: Slide, i: number): string | undefined {
  const el = slide.elements[i];
  const bg = backdrop(theme, slide, i);
  let worst: { score: number; msg: string } | undefined;
  for (const r of paras(el).flatMap((p) => p.runs)) {
    if (!r.text.trim()) continue;
    const size = r.size ?? 24;
    const need = size >= 24 || (r.bold && size >= 19) ? 3 : 4.5;
    const fg = resolveColor(theme, r.color ?? "text");
    const ratio = contrastRatio(fg, bg);
    if (ratio >= need || (worst && ratio / need >= worst.score)) continue;
    // Floor so a 4.48 never prints as a passing 4.5.
    const shown = Math.floor(ratio * 10) / 10;
    worst = { score: ratio / need, msg: `contrast ${shown}:1 for ${q(el)} (${fg} on ${bg}); needs ${need === 3 ? "3.0" : need}:1 — darken the text or change the background` };
  }
  return worst?.msg;
}

const isPurple = (hex: string) => {
  const { h, s, l } = hue(hex);
  return h >= 235 && h <= 290 && s >= 35 && l >= 25 && l <= 75;
};
const PURPLE = "purple/indigo reads as the default AI look; pick a hue tied to the subject";

function nearAlign(el: Element, below: Element[]): string[] {
  const edges = (e: Element): [string, number][] => [["x", e.x], ["center-x", e.x + e.w / 2], ["right", e.x + e.w], ["y", e.y]];
  return below.flatMap((o) => {
    const ours = edges(el), theirs = edges(o);
    const k = ours.findIndex(([, v], n) => { const d = Math.abs(v - theirs[n][1]); return d >= 1 && d <= 6; });
    if (k < 0) return [];
    const [name, v] = ours[k];
    return [`${name}=${fmt(v)} vs ${name}=${fmt(theirs[k][1])} (${q(el)} vs ${q(o)}): align or separate clearly`];
  });
}

export function lintDeck(deck: Deck, opts: { slides?: string[]; overflow?: (slideId: string) => string[] } = {}): Warning[] {
  const { theme } = deck;
  const out: Warning[] = [];
  for (const [si, slide] of deck.slides.entries()) {
    if (opts.slides && !opts.slides.includes(slide.id)) continue;
    const push = (rule: RuleId, message: string | undefined, element?: string) =>
      message && out.push({ slide: slide.id, ...(element && { element }), rule, message });
    const overflowed = new Set(opts.overflow?.(slide.id) ?? []);

    slide.elements.forEach((el, i) => {
      const below = slide.elements.slice(0, i);
      push("off-canvas", offCanvas(el), el.id);
      for (const m of overlaps(el, below)) push("text-overlap", m, el.id);
      if (hasText(el)) push("contrast", contrast(theme, slide, i), el.id);
      for (const m of nearAlign(el, below)) push("near-align", m, el.id);
      if (el.type === "shape" && el.fill && isPurple(resolveColor(theme, el.fill)))
        push("ai-palette", `${q(el)} fill ${resolveColor(theme, el.fill)}: ${PURPLE}`, el.id);
      const emoji = paras(el).filter((p) => /^\p{Extended_Pictographic}/u.test(paragraphsToText([p]).trimStart())).length;
      if (emoji) push("emoji-bullet", `${q(el)} starts ${emoji} paragraph(s) with an emoji; drop it or use a plain bullet`, el.id);
      if (overflowed.has(el.id)) push("text-overflow", `${q(el)} text overflows its box; shorten it, lower the font size or enlarge the box`, el.id);
    });

    if (si === 0) {
      const fonts = [...new Set(deck.slides.flatMap((s) => s.elements.flatMap((e) =>
        paras(e).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.font ?? theme.fonts.body)))))];
      if (fonts.length >= 3) push("font-count", `${fonts.length} fonts in use (${fonts.join(", ")}); stick to 2 at most — one for headings, one for body`);
      for (const [name, hex] of Object.entries(theme.colors))
        if (name.startsWith("accent") && isPurple(hex)) push("ai-palette", `theme ${name} ${hex}: ${PURPLE}`);
    }
    const words = slide.elements.flatMap((e) => paragraphsToText(paras(e)).split(/\s+/).filter(Boolean)).length;
    if (words > 40) push("text-density", `${words} words; aim for ≤ 30 per slide, move detail to notes`);
  }
  return out;
}
