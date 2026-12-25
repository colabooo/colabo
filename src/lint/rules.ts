import { resolveColor, slotOf, SLIDE_H, SLIDE_W, type Deck, type Element, type Theme } from "../core/model";
import { chartColors, litSlice, touchingLabels } from "../core/chart";
import { HANGUL, paragraphsToText } from "../core/text";
import { anchors, cellBox, cellFill, cellKey, cellParagraphs } from "../core/table";
import { leaves, walk } from "../core/tree";
import { CELL_RUN_SIZE } from "../core/textLayout";
import { FONTS, bundled, runType } from "../fonts/registry";
import { commonFont } from "../export/fonts";
import { contrastRatio } from "../core/color";
import { getAsset } from "../core/assets";
import { imageSourceRect } from "../core/image";
import { LAYOUT_IDS, QUALIFIER_LEAD, isLead, inBand, inkOf } from "../core/components";
import { KB_RECIPES, flag, num, readingFloor, scaleOf } from "../kb";
import { type RuleId, paras, hasText, q, an, fmt, together, maxSize, furnitureBand, textLeaves, mainText, SEQUENCE_NUMBER, KEY_NUMBER, layoutOf, FURNITURE, sparseSlide, dimmedLeaves } from "./common";
import { hexOf, paintHexes, contrast, isPurple, PURPLE } from "./paint";
import { gradientUse, textOnImage, photoTreatment } from "./photo";
import { placeholders, readingRole, readingSize, siblingSizes, unevenCells } from "./reading";
import { slideRules, CENTRED, composition, accentUses, textDensity, doubleRules, heavyRows, chartScales, displayLeading } from "./composition";
import { NOT_EXHIBITS, deckRules, OPENERS, furnitureMismatch } from "./deck";
import { effectSlop, shoutyCopy, sideMargins, motionDuration, unevenGaps } from "./slop";
import { isPlain, metricsOf, plainRules, slotsIn } from "./plain";

export { RULE_IDS, wordCount } from "./common";
export { textDensity } from "./composition";

type Warning = { slide: string; element?: string; rule: RuleId; message: string };

export function offCanvas(el: Element): string | undefined {
  const out = [
    ["left", -el.x], ["top", -el.y], ["right", el.x + el.w - SLIDE_W], ["bottom", el.y + el.h - SLIDE_H],
  ].filter(([, d]) => (d as number) >= 1).map(([side, d]) => `${side} ${fmt(d as number)}px`);
  if (out.length) return `${q(el)} extends off the slide (${out.join(", ")}); move or resize it to fit 0..${SLIDE_W}×0..${SLIDE_H}`;
}

/** When one of two clashing texts is page furniture, the cause: the other one was put in the furniture's band. */
const FURNITURE_HINT = (a: Element, b: Element) => {
  const f = [a, b].find((e) => FURNITURE.has(e.name)), other = f === a ? b : a;
  return f && !FURNITURE.has(other.name) ? ` (${q(f)} is page furniture, in the ${f.y >= 620 ? "foot band y 664–692: a source there ends short of the page number, e.g. at x 1080, on the furniture's y" : "head band y 28–52"})` : "";
};
/** A text whose lines run over an edge of a chart (r6 B6: a chart grown by 46px ended inside the bullets under it, and lint
 * had no issue): its ink (inkOf) crosses the chart's box by CHART_TOUCH px or more without lying inside it, as a label put
 * on a bar does. */
const CHART_TOUCH = 4;
function chartOverlaps(el: Element, below: Element[], seen: (a: string, b: string) => boolean, theme: Theme): [string, string][] {
  const block = (e: Element) => e.type === "chart" || e.type === "table";
  return below.filter((o) => block(el) !== block(o) && seen(el.id, o.id)).flatMap((o): [string, string][] => {
    const [c, t] = block(el) ? [el, o] : [o, el];
    if (t.type !== "text" || !hasText(t) || t.rotation) return [];
    // Its ink inside its box: words past their box are text-overflow's.
    const i = inkOf(t, theme), k = { x: i.x, w: i.w, y: Math.max(i.y, t.y), h: Math.max(0, Math.min(i.y + i.h, t.y + t.h) - Math.max(i.y, t.y)) }, w = Math.min(k.x + k.w, c.x + c.w) - Math.max(k.x, c.x), h = Math.min(k.y + k.h, c.y + c.h) - Math.max(k.y, c.y);
    // A page's bullets are no label on a chart, wherever they lie in it (W6 re-review n2).
    const inside = !(c.type === "chart" && (slotOf(t) === "body" || t.paragraphs.some((p) => p.list))) && k.x >= c.x - 1 && k.x + k.w <= c.x + c.w + 1 && k.y >= c.y - 1 && k.y + k.h <= c.y + c.h + 1;
    return w >= CHART_TOUCH && h >= CHART_TOUCH && !inside ? [[t.id, `the ${c.type} ${q(c)} (to y ${Math.round(c.y + c.h)}) and the text ${q(t)} (from y ${Math.round(k.y)}) overlap by ${Math.round(w)}×${Math.round(h)}px; make the ${c.type} end 16px or more above it (on a report page insertComponent with "replace" and "h", no "y", shares the area again), or move the text`]] : [];
  });
}
/** A body panel that runs into the furniture's band, over a slide number or a source (round r7 C8: a panel moved down to y 700
 * lay under the number, and lint had no issue). A panel that bleeds off the slide or spans it, from the head band to the foot
 * (a side panel, a page card) or within the head band (a bar behind the label), is a ground, not this (W6 review m9). */
function panelOverFurniture(el: Element, els: Element[], seen: (a: string, b: string) => boolean, theme: Theme): string | undefined {
  if (el.type !== "text" || !hasText(el) || !FURNITURE.has(slotOf(el)) || !inBand(el)) return undefined;
  const i = inkOf(el, theme), over = els.find((o) => o.type === "shape" && o.geometry !== "line" && o.fill !== undefined && (o.opacity ?? 1) > 0.1 && o.w < 1200 && o.h >= 24 && o.y > 4 && o.y + o.h < SLIDE_H - 4 && seen(el.id, o.id)
    && !(o.y <= 64 && o.y + o.h >= 648) && (el.y >= 360 ? o.y < 620 : o.y + o.h > 120) && Math.min(o.x + o.w, i.x + i.w) - Math.max(o.x, i.x) >= 4 && Math.min(o.y + o.h, i.y + i.h) - Math.max(o.y, i.y) >= 4);
  return over && `the panel ${q(over)} (y ${Math.round(over.y)}–${Math.round(over.y + over.h)}) runs over the page furniture ${q(el)} (y ${Math.round(i.y)}–${Math.round(i.y + i.h)}); ${el.y >= 360 ? "end the body at y 632" : `start the body under it, at y ${Math.ceil((i.y + i.h + 16) / 8) * 8} or lower`}`;
}
function overlaps(el: Element, below: Element[], seen: (a: string, b: string) => boolean): string[] {
  if (!hasText(el)) return [];
  return below.filter((o) => hasText(o) && seen(el.id, o.id)).flatMap((o) => {
    const w = Math.min(el.x + el.w, o.x + o.w) - Math.max(el.x, o.x);
    const h = Math.min(el.y + el.h, o.y + o.h) - Math.max(el.y, o.y);
    return w > 0 && h > 0 ? [`${q(el)} overlaps text ${q(o)} by ${fmt(w)}×${fmt(h)}px; move one or resize so they don't touch${FURNITURE_HINT(el, o)}`] : [];
  });
}

// Per pair, at most one hit on x (skipped if any x kind already lines up) and one on y.
function nearAlign(el: Element, below: Element[]): string[] {
  // A turned element's box is not where it shows (a leader line at an angle); a marker dot sits on what it points at.
  const free = (e: Element) => !!e.rotation || (e.type === "shape" && e.w <= 20 && e.h <= 20);
  if (free(el)) return [];
  // Page furniture lines up with furniture, not with the body (r3 C14: a section label in the head band "near" an arrow
  // in the middle of the slide).
  const furniture = (e: Element) => furnitureBand(e) || FURNITURE.has(e.name);
  below = below.filter((o) => !free(o) && furniture(o) === furniture(el));
  const xs = (e: Element): [string, number][] => [["x", e.x], ["center-x", e.x + e.w / 2], ["right", e.x + e.w]];
  return below.flatMap((o) => {
    const axes = [[xs(el), xs(o)], [[["y", el.y]], [["y", o.y]]]] as [string, number][][][];
    return axes.flatMap(([ours, theirs]) => {
      const d = ours.map(([, v], n) => Math.abs(v - theirs[n][1]));
      if (d.some((x) => x < 1)) return [];
      const k = d.findIndex((x) => x <= 6);
      if (k < 0) return [];
      const [name, v] = ours[k];
      return [`${name}=${fmt(v)} vs ${name}=${fmt(theirs[k][1])} (${q(el)} vs ${q(o)}): align or separate clearly${FURNITURE_HINT(el, o)}`];
    });
  });
}

/** The built-in a group was inserted as, from its name ("metric-grid-2": metric-grid-2 or metric-grid taken twice). */
const componentId = (name: string) => [name, name.replace(/-\d+$/, "")].find((n) => LAYOUT_IDS.has(n));
/** A source line: a label ("출처: …", "자료 …", "근거:", "Source:", "Data:", "Based on …") or a line that says how the
 * figure was made ("… 루트온 추정", "2026년 10월 자체 분석", "company filings"). */
const SOURCE_LINE = /(^|\s)(source|sources|data|출처|자료|데이터|근거)\s*[:：]|^(출처|자료|근거|source|sources|data|based on)(?=\s)|조사|분석|추정|집계|통계|결산|공시|보고서|측정|실측|\b(survey|analysis|estimates?|estimated|report|census|filings|measured)\b/i;
/** Number slots of the built-ins (a figure with its unit at half size). */
const NUMBER_SLOT = /^(metric-\d+|price-\d+|number|figure|value-\d+|before|after)$/;

export function lintDeck(deck: Deck, opts: { slides?: string[]; overflow?: (slideId: string) => string[]; orphans?: (slideId: string) => string[] } = {}): Warning[] {
  const { theme } = deck;
  const out: Warning[] = [];
  let first = true;
  for (const slide of deck.slides) {
    if (opts.slides && !opts.slides.includes(slide.id)) continue;
    // In a plain deck small-print (20px) is the only size floor: small-text does not run there.
    const push = (rule: RuleId, message: string | undefined, element?: string) =>
      message && !(rule === "small-text" && isPlain(deck.recipe)) && out.push({ slide: slide.id, ...(element && { element }), rule, message });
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
      push("text-overlap", panelOverFurniture(el, els, seen, theme), el.id);
      for (const [id, m] of chartOverlaps(el, below, seen, theme)) push("text-overlap", m, id);
      if (el.type === "table") {
        for (const {row,col,cell} of anchors(el)) {
          const name=`${el.name} cell ${row+1},${col+1}`;
          const box=cellBox(el,row,col);
          const proxy: Element={id:el.id,name,type:"shape",geometry:"rect",x:el.x+box.x,y:el.y+box.y,w:box.w,h:box.h,fill:cellFill(el,cell,col),opacity:el.opacity,paragraphs:cellParagraphs(el,row,col).map((p)=>({...p,runs:p.runs.map((r)=>({...r,size:r.size??CELL_RUN_SIZE}))}))};
          if (hasText(proxy)) push("contrast",contrast(theme,slide,[...below,proxy],below.length),el.id);
          if (overflowed.has(cellKey(el.id,row,col))) push("text-overflow",`"${name}" text overflows its cell; ${isPlain(deck.recipe) ? "shorten it or split the slide" : "shorten it, lower the font size or enlarge the cell"}`,el.id);
        }
      } else if (hasText(el)) push("contrast", contrast(theme, slide, els, i), el.id);
      if (el.type === "chart") {
        const series = num("chart.series.max"), slices = num("chart.pie.maxSlices");
        if (el.kind !== "pie" && el.series.length > series) push("chart-series", `${q(el)} has ${el.series.length} series; keep to ${series} or fewer, or split the chart`, el.id);
        const touch = touchingLabels(el, theme);
        if (touch) push("text-overlap", `${q(el)}: ${touch.by === "label" ? `the value labels "${touch.label}" and "${touch.other}" (by "${touch.category}") touch` : `the value label "${touch.label}" (by "${touch.category}") runs into the taller bar beside it`}, with the bars as wide as they go; leave the unit to a unit line (no suffix), fewer decimals, "horizontal":true, or fewer categories`, el.id);
        if (el.kind === "pie" && el.categories.length > slices) push("pie-slices", `${q(el)} has ${el.categories.length} slices; group the small ones into "Other" (5 or fewer reads best)`, el.id);
        // ponytail: checks against the slide background only, not shapes behind the chart.
        const bg = paintHexes(theme, slide.background)?.[0];
        // A series set in the receded grey beside a highlight on the slide is that highlight's context, as the bars a
        // highlight dims are (chart-pair's unlit chart): it may read faint.
        const lit = els.some((e) => e.type === "chart" && !!e.highlight?.length);
        chartColors(el, theme).forEach((c, j) => {
          if (lit && el.kind !== "pie" && el.series[j].color === "receded") return;
          // So may a pie's rest, set back from the slice it is about.
          if (el.kind === "pie" && !litSlice(el, j)) return;
          const hex = hexOf(theme, c);
          const ratio = bg && hex ? contrastRatio(hex, bg) : 3;
          if (ratio < 3) push("contrast", `${q(el)} ${el.kind === "pie" ? `slice "${el.categories[j]}"` : `series "${el.series[j].name}"`} colour ${resolveColor(theme, c)} on ${bg} is ${fmt(ratio)}:1; graphics need 3:1 (WCAG 1.4.11)`, el.id);
        });
      }
      if (el.type === "image" && !el.assetId)
        push("image-slot", `image slot ${q(el)} is empty: it exports as a placeholder panel; fill it with update props {"path":"/absolute/photo.jpg"} or delete it`, el.id);
      if (flag("layout.nearAlign", deck.recipe)) for (const m of nearAlign(el, below)) push("near-align", m, el.id);
      for (const hex of el.type === "shape" && el.geometry !== "line" && el.fill ? paintHexes(theme, el.fill, "#ffffff") ?? [] : [])
        if (isPurple(hex)) { push("ai-palette", `${q(el)} fill ${hex}: ${PURPLE}`, el.id); break; }
      for (const r of paras(el).flatMap((p) => p.runs)) if (typeof r.color === "object" || r.color?.startsWith("gradient.")) {
        if ((paintHexes(theme, r.color, "#ffffff") ?? []).some(isPurple)) { push("ai-palette", `${q(el)} gradient text: ${PURPLE}`, el.id); break; }
      }
      const emoji = paras(el).filter((p) => /^(\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)/u.test(paragraphsToText([p]).trimStart())).length;
      if (emoji) push("emoji-bullet", `${q(el)} starts ${emoji} paragraph(s) with an emoji; drop it or use a plain bullet`, el.id);
      if (overflowed.has(el.id)) push("text-overflow", `${q(el)} text overflows its box; ${isPlain(deck.recipe) ? "shorten it or split the slide (the house style keeps its type sizes)" : "shorten it, lower the font size or enlarge the box"}`, el.id);
      // A figure in a number slot ("약 6배", "1,500만 원") is one unit, set on one line by its slot: not an orphan (r3 C5).
      if (orphaned.has(el.id) && !(NUMBER_SLOT.test(el.name) && KEY_NUMBER.test(paragraphsToText(paras(el)).trim().replace(QUALIFIER_LEAD, "")))) push("ko-orphan", `${q(el)} ends with one word alone on its last line (a short 어절 or figure under a longer line); break the line yourself (${paras(el).some((p) => p.list) ? `"\\u2028" between phrases: a line break inside the bullet, where "\\n" starts another bullet` : `"\\n" between phrases`}), shorten it or change the width`, el.id);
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
    const density = textDensity(deck, slide, els), n = density.words, recipe = deck.recipe, report = recipe === "report";
    if (n > density.max && !density.exempt) push("text-density", `${n} words (${density.by}); ${recipe ? `${an(recipe)} slide carries at most ${density.max} (aim ${density.target})` : `aim for ≤ ${density.target} per slide`}, move detail to notes`);
    for (const st of density.statements) if (st.words > st.max) push("text-density", `${q(st.el)} is a ${st.words}-word statement; keep it to ${st.max} (split it over two slides or move the rest to notes)`, st.el.id);
    // kpi-verdict's verdict is its head message (r3 B3: its page was told to add a "headline" it has no slot for).
    if (report && n > 40 && !leaves(slide).some((e) => (e.name === "headline" || e.name === "verdict") && hasText(e)))
      push("text-density", `a ${n}-word report page without a head message; add a "headline" text under the title that states the page's conclusion`);
    const sparse = sparseSlide(slide), si = deck.slides.indexOf(slide);
    const texts = textLeaves(els);
    // A key figure on any slide but the cover (a hero number is a sparse slide, and the one that most needs a source).
    // A year or a step number ("2026", "2026년", "01") at display size marks a sequence, not a key figure.
    // A key number is a text that is only a figure ("38%", "31만 개", "$4.2M") at 64px or more, not a sentence with a
    // number in it ("8년 뒤 두 배로", "3분기 실적").
    const numberText = texts.some((e) => maxSize(e) >= 64 && KEY_NUMBER.test(paragraphsToText(paras(e)).trim()) && !SEQUENCE_NUMBER.test(paragraphsToText(paras(e)).trim()));
    const kept = KB_RECIPES.find((r) => r.id === deck.recipe)?.furniture.source, required = kept === "required";
    // A recipe that keeps sources in the notes (plain) takes a source line there as the slide's.
    const sourced = texts.some((e) => /^source/i.test(e.name) || SOURCE_LINE.test(paragraphsToText(paras(e)))) || (kept === "notes" && SOURCE_LINE.test(slide.notes));
    // The cover (a cover layout, or the first of several slides without a chart or table) is not an exhibit.
    const cover = NOT_EXHIBITS.has(layoutOf(slide) ?? "") || (si === 0 && deck.slides.length > 1 && !els.some((e) => e.type === "chart" || e.type === "table"));
    // The slide's own foot-band words, quoted when none reads as a source (r3 A5: the message quoted a test leftover).
    const footText = texts.filter((e) => e.y >= 620 && !FURNITURE.has(e.name)).map((e) => paragraphsToText(paras(e)).trim()).filter(Boolean);
    if (!cover && (els.some((e) => e.type === "chart") || numberText) && !sourced)
      // A recipe that keeps sources in the notes never asks for a line on the slide (page-meta would flag it).
      if (kept === "notes") push("missing-source", `(info) a chart or key number with no source: name it in this slide's notes, in a line that starts "출처" or "Source" (who measured it, when)`);
      else push("missing-source", `${required ? "" : "(info) "}a chart or key number with no source on the slide; add a small source line (who measured it, when)${required ? `; ${an(deck.recipe)} deck sources every figure` : ""}. Lint takes as a source a text named "source…", a line that starts "출처", "자료", "근거", "Source", "Sources", "Data" or "Based on", or one that says how the figure was made (조사, 분석, 추정, 집계, 통계, 결산, 공시, 보고서, 측정, survey, analysis, estimate, report, census, filings, measured); ${footText.length ? `${footText.map((t) => `"${t}"`).join(", ")} on the foot line ${footText.length > 1 ? "are" : "is"} none of these` : "no line on this slide is one"}`);
    if (!sparse) {
      const accent = leaves(slide).filter((e) => e.type === "shape" && e.geometry !== "line" && e.fill === "accent1").reduce((a, e) => a + e.w * e.h, slide.background === "accent1" ? SLIDE_W * SLIDE_H : 0);
      if (accent > (num("color.accentArea.max") / 100) * SLIDE_W * SLIDE_H) push("accent-area", `accent1 fills ${Math.round((accent / (SLIDE_W * SLIDE_H)) * 100)}% of a content slide; keep large accent areas for covers and section slides and use the accent for one mark`);
      if (texts.length) {
        const title = mainText(texts);
        const t = paragraphsToText(paras(title)).trim(), w = t.split(/\s+/).length;
        const verb = HANGUL.test(t) ? /(다|요|함|임|음|됨|까|죠|자|라)[.!?]?$/.test(t) : false;
        // A report page's title is its topic; its head message ("headline") carries the conclusion.
        const headline = leaves(slide).some((e) => (e.name === "headline" || e.name === "verdict") && hasText(e));
        if (scaleOf(deck.recipe) !== "show" && flag("title.labelWarn", deck.recipe) && !headline && maxSize(title) >= 36 && maxSize(title) < 72 && !/\d/.test(t) && !verb && w <= (HANGUL.test(t) ? 2 : 3))
          push("label-title", `(info) title ${q(title)} "${t}" is a label; write the slide's conclusion as a sentence (e.g. "매출이 두 배가 됐습니다", "Churn fell 18%")`, title.id);
      }
    }
    slideRules(deck, slide, els, push);
    const centred = CENTRED.has(layoutOf(slide) ?? "") || texts.every((e) => paras(e).every((p) => p.align === "center"));
    // The component a leaf came in (its top-level group's built-in id), for slot roles and row families.
    const layoutAt = (id: string) => { const g = slide.elements.find((e) => e.id === top.get(id)); return g?.type === "group" ? componentId(g.name) : undefined; };
    const behind = new Set(slide.elements.filter((e) => e.type === "group" && /^previous(-\d+)?$/.test(e.name)).flatMap((g) => leaves({ elements: [g] }).map((l) => l.id)));
    const floorOf = (e: Element) => { const r = readingRole(e, layoutAt(e.id), scaleOf(deck.recipe)); return readingFloor(deck.recipe, r === "caption" ? "read" : r); };
    for (const [rule, message, element] of composition(els, deck.recipe, theme, centred, leaves(slide).filter((e) => !behind.has(e.id)), floorOf, OPENERS.has(layoutOf(slide) ?? ""), metricsOf(slide))) push(rule, message, element);
    push("furniture-mismatch", furnitureMismatch(deck, slide));
    for (const [element, message] of doubleRules(els)) push("double-rule", message, element);
    for (const [element, message] of chartScales(els)) push("chart-scale", message, element);
    if (scaleOf(deck.recipe) === "read") for (const [element, message] of heavyRows(els, theme)) push("weak-hierarchy", message, element);
    for (const [element, message] of placeholders(els)) push("placeholder-text", message, element);
    for (const [element, message] of readingSize(deck.recipe, els, layoutAt)) push("small-text", message, element);
    // A leading figure is larger than the others on purpose (metric-grid variant "lead").
    const leads = new Set(slide.elements.filter((g) => g.type === "group" && isLead(g.component?.id, g.component?.options.variant)).map((g) => g.id));
    for (const [element, message] of siblingSizes(els.filter((e) => !leads.has(top.get(e.id)!)), (id) => (top.get(id) === id ? "" : top.get(id) ?? ""))) push("sibling-size", message, element);
    for (const t of els) if (t.type === "table") push("sibling-size", unevenCells(t), t.id);
    push("accent-uses", accentUses(theme, els, (id) => (top.get(id) === id ? "" : top.get(id) ?? ""), slotsIn(slide, "plain-bars", /^(fill|value)-\d+$/)));
    // What the user locked is as they want it; nobody else can change it.
    const locked = new Set(walk(slide.elements).filter((n) => n.el.locked).flatMap((n) => leaves({ elements: [n.el] }).map((l) => l.id).concat(n.el.id))), free = els.filter((e) => !locked.has(e.id));
    for (const [element, message] of effectSlop(free)) push("effect-slop", message, element);
    for (const [element, message] of shoutyCopy(free)) push("shouty-copy", message, element);
    push("side-margins", sideMargins(free, theme));
    for (const [element, message] of unevenGaps(slide, (id) => locked.has(id))) push("uneven-gap", message, element);
    for (const [element, message] of motionDuration(slide)) push("motion-duration", message, element);
    for (const [rule, message, element] of plainRules(deck.recipe, slide, free, theme)) push(rule, message, element);
  }
  return out;
}
