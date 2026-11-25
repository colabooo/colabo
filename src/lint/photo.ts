import { gradientOf, type Paint, type Deck, type Element, type Slide, type Theme } from "../core/model";
import { leaves } from "../core/tree";
import { RUN_SIZE } from "../core/textLayout";
import { runType } from "../fonts/registry";
import { contrastRatio } from "./color";
import { cellColours, getAsset } from "../core/assets";
import { imageSourceRect } from "../core/image";
import { busyShare, calmAdvice, inBand, inkOf } from "../core/components";
import { RULES, num } from "../kb";
import { paras, hasText, q, layoutOf, FURNITURE } from "./common";
import { hexOf, paintHexes, alphaOf, over, layer, isGradient, gradientAt } from "./paint";

// ---- depth (spec v3 M1, M5): gradients, text over photos, one photo treatment ----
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
export function gradientUse(theme: Theme, slide: Slide, els: Element[]): string[] {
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

/** Text over a photo: under it a scrim (gradient or translucent shape) or a solid panel, and the text clears
 * contrast.text.min against what shows through (the photo's cell colours under the text, the scrim over them).
 * `strict`: also name text that has neither (decks with a recipe; older decks keep their lint). */
export function textOnImage(theme: Theme, slide: Slide, els: Element[], strict: boolean): [string, string][] {
  const out: [string, string][] = [];
  // What shows of an element is its own opacity times its groups' (a hand-made scrim grouped with its photo).
  const shown = new Map<string, number>();
  const walkOp = (list: Element[], k: number) => { for (const e of list) { const o = k * (e.opacity ?? 1); if (e.type === "group") walkOp(e.children, o); else shown.set(e.id, o); } };
  walkOp(slide.elements, 1);
  const opacity = (e: Element) => shown.get(e.id) ?? e.opacity ?? 1;
  const meets = (a: Element, b: Element) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const floor = paintHexes(theme, slide.background)?.[0]?.slice(0, 7) ?? "#000000";
  els.forEach((el, i) => {
    if (!hasText(el) || el.type === "image") return;
    const img = els.slice(0, i).reverse().find((e) => e.type === "image" && e.assetId && meets(e, el)) as (Element & { type: "image" }) | undefined;
    if (!img) return;
    const between = els.slice(els.indexOf(img) + 1, i).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill && meets(e, el)) as (Element & { type: "shape" })[];
    // A solid panel under the text: the contrast rule checks it.
    if (between.some((s) => layer(theme, { ...s, opacity: opacity(s) }) && !isGradient(theme, s.fill))) return;
    const scrims = between.filter((s) => layer(theme, s) !== undefined);
    // Page furniture (a slide number in a corner) is not the slide's text: with nothing under it, it is checked against
    // the photo itself (a page number put on a full-bleed photo).
    if (!scrims.length && !FURNITURE.has(el.name)) {
      if (strict) out.push([el.id, `${q(el)} sits on the photo ${q(img)} with nothing under it; put a scrim (a gradient from the background colour, as quote-on-image does) or a panel under the text`]);
      return;
    }
    const asset = getAsset(img.assetId!), c = asset && imageSourceRect(img, asset);
    // `busy`: the words read against the photo's cell means but not against its spread (a lit window, a bird).
    let worst: { ratio: number; need: number } | undefined, busy = true;
    for (const r of paras(el).flatMap((p) => p.runs)) {
      if (!r.text.trim()) continue;
      const size = r.size ?? RUN_SIZE, need = size >= 24 || (runType(r, theme).weight >= 700 && size >= 19) ? num("contrast.text.min", "large") : num("contrast.text.min", "normal");
      const fgs = paintHexes(theme, r.color ?? "text", floor);
      if (!fgs) continue;
      for (let sy = 0; sy <= 4; sy++) for (let sx = 0; sx <= 4; sx++) {
        const x = Math.max(img.x, Math.min(img.x + img.w, el.x + (el.w * sx) / 4)), y = Math.max(img.y, Math.min(img.y + img.h, el.y + (el.h * sy) / 4));
        // The photo there (its cell's mean and spread, or mid grey when its colours are unknown), then each scrim over it.
        let cells = ["#808080"];
        if (asset?.grid && c) {
          const u = c.l + ((x - img.x) / (img.w || 1)) * (1 - c.l - c.r), v = c.t + ((y - img.y) / (img.h || 1)) * (1 - c.t - c.b);
          cells = cellColours(asset, Math.min(7, Math.max(0, Math.floor(v * 8))) * 8 + Math.min(7, Math.max(0, Math.floor(u * 8)))).map((cell) => over(cell.slice(0, 7), alphaOf(cell), floor));
        }
        cells.forEach((cell, k) => {
          let under = cell;
          for (const s of scrims) {
            const g = gradientOf(theme, s.fill), hex = hexOf(theme, typeof s.fill === "string" ? s.fill : "") ?? "#000000";
            const at = g ? gradientAt(theme, g, s, x, y) : { hex: hex.slice(0, 7), alpha: alphaOf(hex) };
            under = over(at.hex, at.alpha * opacity(s), under);
          }
          for (const fg of fgs) {
            const ratio = contrastRatio(fg, under);
            if (ratio >= need) continue;
            if (!k) busy = false;
            if (!worst || ratio / need < worst.ratio / worst.need) worst = { ratio, need };
          }
        });
      }
    }
    // Texture (r3 B17): letters that pass contrast can still cross a tree's crown or lit windows. The share of the words'
    // points over a cell whose edge texture shows through the scrims at photo.busy.edge or more (stars and specks aside).
    // A line on the foot line or in the head band (a source, a photo credit) is read as furniture is: by its contrast
    // against the photo's darkest and lightest spots (above), not its texture (r3 A12: a 14px credit over a ridge).
    const share = asset && !FURNITURE.has(el.name) && !inBand(el) && !(worst && busy) ? busyShare([el.type === "text" ? { ...el, ...inkOf(el, theme) } : el], img, asset, (x, y) => 1 - scrims.reduce((k, s) => {
      const g = gradientOf(theme, s.fill), hex = hexOf(theme, typeof s.fill === "string" ? s.fill : "") ?? "#000000";
      return k * (1 - (g ? gradientAt(theme, g, s, x, y).alpha : alphaOf(hex)) * opacity(s));
    }, 1)) : undefined;
    if (share !== undefined && share >= num("photo.busy.share") && !worst) out.push([el.id, `${q(el)} on the photo ${q(img)} crosses a busy part of it (edges as large as its strokes under ${Math.round(share * 100)}% of the words), though every letter passes contrast; ${calmAdvice(asset!, img)}`]);
    if (worst && busy && scrims.length) out.push([el.id, `${q(el)} on the photo ${q(img)} crosses light and dark spots (lit windows, lights, birds, branches): ${Math.floor(worst.ratio * 10) / 10}:1 at the worst of them through its scrim (needs ${worst.need === 3 ? "3.0" : worst.need}:1); the photo is too busy behind the words — move them to a calm, even area of the photo, or use split-image (the photo beside the words)`]);
    else if (worst) out.push([el.id, scrims.length ? `${q(el)} on the photo ${q(img)} is ${Math.floor(worst.ratio * 10) / 10}:1 through its scrim at its weakest point; needs ${worst.need === 3 ? "3.0" : worst.need}:1 — make the scrim more opaque where the text sits, move the text onto its dense end, or pick a calmer part of the photo`
      : `page furniture ${q(el)} sits on the photo ${q(img)} at ${Math.floor(worst.ratio * 10) / 10}:1 (needs ${worst.need === 3 ? "3.0" : worst.need}:1); a full-bleed photo slide carries no furniture: delete it here, or keep the photo inside the margins`]);
  });
  return out;
}

/** Photos (not screens: images named screen…/screenshot/zoom) in one deck: all colour or all black-and-white. */
export function photoTreatment(deck: Deck): string | undefined {
  const photos = deck.slides.flatMap((s) => leaves(s)).filter((e) => e.type === "image" && e.assetId && !/^(screen|screenshot|zoom)/i.test(e.name)) as (Element & { type: "image" })[];
  const grey = photos.filter((e) => e.grayscale).length;
  if (grey && grey < photos.length) return `(info) ${grey} of ${photos.length} photos are black-and-white and the rest in colour; give every photo in the deck one treatment`;
}
