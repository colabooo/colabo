import { resolveColor, slotOf, type Paint, SLIDE_H, SLIDE_W, type Deck, type Element, type Slide } from "../core/model";
import { chartColors } from "../core/chart";
import { paragraphsToText } from "../core/text";
import { leaves, walk } from "../core/tree";
import { hue } from "../core/color";
import { arrangementOf, layoutIdOf, roleSizes, sizeRemedy } from "../core/components";
import { KB_RECIPES, covers, flag, num, pair } from "../kb";
import { type RuleId, paras, hasText, q, an, fmt, maxSize, fullSlide, furnitureBand, isSeq, textLeaves, isKeyFigure, layoutOf, FURNITURE, sparseSlide } from "./common";
import { fillOf, paintHexes } from "./paint";

/** Openers, section and agenda slides and closings: no figure there is an exhibit that needs a source. */
export const NOT_EXHIBITS = new Set(["cover", "cover-image", "section", "section-panel", "feature-name", "agenda", "agenda-progress", "agenda-tracker", "closing", "closing-line"]);
// Opening, turning and image slides: what breaks a run of content slides (deck-rhythm).
const BREAKS = new Set(["cover", "cover-image", "statement", "section", "section-panel", "split-image", "image-full", "quote-portrait", "screenshot", "closing", "big-number",
  "hero-stat", "statement-center", "feature-name", "agenda-progress", "closing-line", "availability", "spec-callout", "screen-zoom", "recap-grid", "product-stage", "quote-on-image"]);
// What fills the slide behind everything: a full-slide shape's fill, else the slide background.
const backState = (s: Slide) => {
  const panel = leaves(s).find((e) => e.type === "shape" && e.geometry !== "line" && e.fill && fullSlide(e));
  const p = panel?.type === "shape" && panel.fill ? panel.fill : s.background;
  return typeof p === "string" ? p : "a gradient";
};

/** The display slots set at another size than the same role's on another slide (lint role-size), by slide (0-based):
 * the slides above the tightest size, with the size to hold. Two or three numbers in a row are one role (metric-grid,
 * -2: "metric-#"), four another (components roleFamily), one size a slide (its largest); a step run is one slide. */
const ROLE_SIZES = new WeakMap<Deck, { slide: number; group: string; message: string }[]>();
function roleSizeWarnings(deck: Deck) {
  const memo = ROLE_SIZES.get(deck);
  if (memo) return memo;
  // Each layout's display sizes as the insert holds them (components roleSizes: one definition for both).
  const sizes = new Map<string, Map<number, { slide: number; group: string }[]>>();
  deck.slides.forEach((s, k) => {
    if (s.stepOf) return;
    for (const g of s.elements) for (const [key, sz] of roleSizes(g)) { const at = sizes.get(key) ?? sizes.set(key, new Map()).get(key)!; at.set(sz, [...(at.get(sz) ?? []), { slide: k, group: g.id }]); }
  });
  const out: { slide: number; group: string; message: string }[] = [];
  // A difference the eye sees side by side (more than 10%) is a warning, with the remedy: hold the role at the size the
  // tightest slide allows (r3 B12: numbers at 112 and 176px on neighbouring slides, reported as info nobody saw).
  for (const [key, at] of sizes) if (at.size > 1) {
    const least = Math.min(...at.keys()), tight = at.get(least)!.map((x) => x.slide + 1);
    for (const [sz, where] of at) if (sz !== least) for (const w of where) {
      const others = [...at].filter(([z]) => z !== sz).sort((a, b) => a[0] - b[0]).map(([z, ss]) => `${z}px on slide${ss.length > 1 ? "s" : ""} ${ss.map((x) => x.slide + 1).join(", ")}`).join(" and ");
      out.push({ slide: w.slide, group: w.group, message: `${sz / least > 1.1 ? "" : "(info) "}${key} is ${sz}px here and ${others}; one role reads as one size across the deck: hold it at one size (the tightest is ${least}px, slide${tight.length > 1 ? "s" : ""} ${tight.join(", ")}): ${sizeRemedy(key, sz, least)}` });
    }
  }
  // Steps or dates down their area on one slide and side by side on another (W5 review: numerals at 72 and 120px in one deck):
  // the layout's own choice by the room under each title, the same one everywhere once `variant` says so.
  const laid = new Map<string, { slide: number; group: string; as: "columns" | "rows"; z: number; down: boolean }[]>();
  deck.slides.forEach((s, k) => {
    if (s.stepOf) return;
    for (const g of s.elements) {
      const id = layoutIdOf(g), as = id === "process" || id === "timeline-years" ? arrangementOf(g) : undefined;
      if (!id || !as || g.type !== "group" || (g.component?.scale !== undefined && Math.abs(g.component.scale - 1) > 0.01)) continue;
      const z = Math.max(0, ...walk(g.children).filter(({ el }) => /^(num|year)-\d+$/.test(slotOf(el))).map(({ el }) => maxSize(el)));
      // Whether it could go down its area: not with a now marker between two columns, nor with no area (W5 re-review n1).
      const has = (n: string) => walk(g.children).some(({ el }) => slotOf(el) === n), down = !has("now") && (has("title") || g.component?.box?.h !== undefined || s.elements.some((e) => /^report-page(-\d+)?$/.test(e.name)));
      laid.set(id, [...(laid.get(id) ?? []), { slide: k, group: g.id, as, z, down }]);
    }
  });
  const laidAs = (id: string, as: "columns" | "rows") => (as === "columns" ? "side by side" : id === "process" ? "down the area in rows" : 'over and under its axis ("rows")'), of = { process: "numerals", "timeline-years": "dates" } as Record<string, string>;
  for (const [id, all] of laid) {
    const [cols, rows] = (["columns", "rows"] as const).map((v) => all.filter((x) => x.as === v));
    if (!cols.length || !rows.length || Math.max(...all.map((x) => x.z)) <= 1.1 * Math.min(...all.map((x) => x.z))) continue;
    // Said on the fewer (on a tie, the later ones).
    const odd = cols.length < rows.length || (cols.length === rows.length && cols[0].slide > rows[0].slide) ? cols : rows, rest = odd === cols ? rows : cols;
    const where = (xs: typeof all) => `slide${xs.length > 1 ? "s" : ""} ${xs.map((x) => x.slide + 1).join(", ")} (${of[id]} ${[...new Set(xs.map((x) => fmt(x.z)))].join(", ")}px)`;
    for (const x of odd) {
      const can = (ys: typeof all, as: string) => as === "columns" || ys.every((y) => y.down);
      const ways = [can([x], rest[0].as) && `re-run this one with "variant":"${rest[0].as}" in text`, can(rest, x.as) && `re-run the other${rest.length > 1 ? "s" : ""} with "variant":"${x.as}"${can([x], rest[0].as) ? "" : " in text"}`].filter(Boolean).join(", or ").replace(", or re-run the", ", or the");
      if (ways) out.push({ slide: x.slide, group: x.group, message: `${id} is set ${laidAs(id, x.as)} here (${of[id]} ${fmt(x.z)}px) and ${laidAs(id, rest[0].as)} on ${where(rest)}; one layout reads as one across the deck: ${ways} (insertComponent with replace)` });
    }
  }
  ROLE_SIZES.set(deck, out);
  return out;
}

// Whole-deck rhythm and furniture, on the slides being linted; each slide is compared with its neighbours.
export function deckRules(deck: Deck, slide: Slide, push: (rule: RuleId, message: string | undefined, element?: string) => void, whole: boolean) {
  const i = deck.slides.indexOf(slide);
  const here = layoutOf(slide), before = i > 0 ? layoutOf(deck.slides[i - 1]) : undefined;
  // Report pages are the report recipe's running page, repeated on purpose; the steps of a step run are one slide.
  const stepped = i > 0 && runOf(slide) === runOf(deck.slides[i - 1]);
  if (here && here === before && !READ_PAGES.has(here) && !stepped && num("deck.layoutRepeat.max", deck.recipe) > 0) push("layout-repeat", `slide ${i} and this slide both use the "${here}" layout; vary it (another layout for this content, or a statement, number or image slide between)`);
  // Furniture: where most slides put it.
  for (const el of leaves(slide).filter((e) => FURNITURE.has(e.name))) {
    const spots = deck.slides.flatMap((s) => leaves(s).filter((e) => e.name === el.name).map((e) => `${Math.round(e.x)},${Math.round(e.y)}`));
    const [best] = [...spots.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
    const [x, y] = best[0].split(",").map(Number);
    // Furniture is the same on every page: a pixel off shows when pages are flipped (two layouts' heads 2px apart).
    if (best[1] >= 2 && Math.max(Math.abs(el.x - x), Math.abs(el.y - y)) >= 1)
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
  if (covers("deck.compositionRun.max", deck.recipe) && num("deck.compositionRun.max", deck.recipe) > 0) {
    const most = num("deck.compositionRun.max", deck.recipe);
    let n = 0;
    for (let k = i; k >= 0 && titledBody(deck.slides[k]); k--) if (k === i || runOf(deck.slides[k]) !== runOf(deck.slides[k + 1])) n++;
    const next = deck.slides[i + 1];
    if (n > most && !(next && titledBody(next) && runOf(next) !== runOf(slide)))
      push("composition-run", `${n} slides in a row open with a title top left over a body block (whatever the block: steps, a table, numbers); ${an(deck.recipe)} deck changes composition every ${most} at most. Move one that this recipe has and that is not a titled page between them, or say one of these as one: ${others(deck.recipe!, "titled")}`);
    // Claims set as centred text alone on one ground: a run of them, and many of them however spread (r6 A6: ten of a
    // talk's 22 content slides, never four in a row, read as one slide repeated).
    const claims = plainClaims(deck), here = claims.indexOf(slide);
    if (here >= 0) {
      let k = 1;
      const counted = deck.slides.filter((s) => runOf(s) === s.id), at = counted.indexOf(slide);
      while (claims.includes(counted[at - k])) k++;
      if (k > most && !claims.includes(counted[at + 1]))
        push("composition-run", `${k} slides in a row are a claim centred alone on the same ground; ${an(deck.recipe)} deck changes composition every ${most} at most: ${others(deck.recipe!, "claim")}`);
      const content = counted.filter((s, j) => j > 0 && j < counted.length - 1 && !NOT_EXHIBITS.has(layoutOf(s) ?? ""));
      if (here === claims.length - 1 && claims.length > 2 * most && claims.length > PLAIN_SHARE * content.length)
        push("composition-run", `${claims.length} of the deck's ${content.length} content slides are a claim centred alone on the same ground (slides ${claims.map((s) => deck.slides.indexOf(s) + 1).join(", ")}): they read as one slide repeated. Keep the few that turn the talk and give the others another composition: ${others(deck.recipe!, "claim")}`);
    }
  }
  if (i === deck.slides.length - 1 && i > 0 && !(deck.recipe && covers("closing.thanksOnly", deck.recipe) && flag("closing.thanksOnly", deck.recipe))) {
    const said = leaves(slide).filter(hasText).map((e) => paragraphsToText(paras(e)).trim());
    if (said.length && said.every((t) => THANKS.test(t)))
      push("closing-empty", `the last slide only says "${said.join(" / ")}"; end on what to remember and what happens next (closing-line: the line, where to go, a URL; closing: the decision, owner and date)`);
  }
  // A slide with nothing on it but page furniture (round r7 A18: one left behind when two ideas were merged). One with a
  // ground of its own (a dark pause) is meant.
  if (whole && deck.slides.length > 1 && !slide.stepOf && slide.background === "bg" && !leaves(slide).some((e) => !FURNITURE.has(slotOf(e)) && (e.type !== "text" || hasText(e))))
    push("blank-slide", "nothing is on this slide; fill it or delete it (deleteSlide)");
  // One role, one size (r5 B14, C4: the finding was filed under slide 1, the cover): on each slide whose role stands
  // larger than the tightest slide's, on its group.
  if (whole && !slide.stepOf) for (const f of roleSizeWarnings(deck).filter((x) => x.slide === i)) push("role-size", f.message, f.group);
  // Filed on the first slide that has the extra hue, which names it (round r7 A16: on slide 1 for a colour on slide 23).
  if (whole && deck.recipe && covers("color.accentHues.max", deck.recipe)) {
    const hues = deckHues(deck), most = num("color.accentHues.max", deck.recipe);
    for (const h of hues.slice(most)) if ([...h.where.keys()][0] === i)
      push("accent-hues", `the deck uses ${hues.length} accent hues (${hues.map((x) => x.hue).join(", ")}); a ${deck.recipe} deck keeps to ${most}: one accent, meaning one thing. ${h.hue} is on ${[...h.where].slice(0, 4).map(([k, e]) => `slide ${k + 1} (${q(e)})`).join(", ")}${h.where.size > 4 ? ` and ${h.where.size - 4} more` : ""}`, h.where.get(i)!.id);
  }
  if (!whole || i !== 0) return;
  // Kinds of transition between slides, a cut included: a third kind reads as decoration (checklist D13).
  const kinds = new Map<string, number>();
  for (const s of deck.slides.slice(1)) kinds.set(s.transition.effect, (kinds.get(s.transition.effect) ?? 0) + 1);
  const kindsMax = num("motion.transitionTypes.max");
  if (kinds.size > kindsMax) push("transition-types", `(info) the deck moves between slides in ${kinds.size} ways (${[...kinds].map(([k, n]) => `${k === "none" ? "cut" : k} on ${n}`).join(", ")}); keep to ${kindsMax} (motion.transitionTypes.max): cut between slides, step runs included, and one transition into sections`);
  const states = new Set(deck.slides.map(backState)), most = num("deck.backgroundStates.max"), every = pair("deck.sectionEvery", deck.recipe)[1];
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
    if (every > 0 && run === every) push("deck-rhythm", `slides ${k - every + 2}–${k + 1} are ${every} content slides in a row with no section, statement or image slide; break them up`);
  }
}

// Page numbers and section labels where the recipe wants them (recipes.json <id>.furniture): none on shown decks, on
// every content slide of read and pitch decks. Openers, sections and closings are not content slides.
export const OPENERS = new Set(["cover", "cover-image", "section", "section-panel", "closing", "statement", "image-full", "quote-portrait", "statement-center", "feature-name", "agenda-progress", "closing-line"]);
export function furnitureMismatch(deck: Deck, slide: Slide): string | undefined {
  const f = KB_RECIPES.find((r) => r.id === deck.recipe)?.furniture;
  if (!f) return;
  const all = leaves(slide).flatMap((e) => paras(e).flatMap((p) => p.runs.map((r) => ({ e, r }))));
  const number = all.some(({ r }) => r.field === "slideNumber"), label = leaves(slide).some((e) => e.name === "section-label" && hasText(e));
  if (!f.pageNumber && (number || label))
    return `${an(deck.recipe)} deck shows no ${number ? "page number" : "section label"}${f.deckMark ? " (one small deck-mark at most)" : ""}; delete it`;
  // A photo that runs under the page number's corner (1120,666) makes the slide a picture slide, not a page.
  const bleed = leaves(slide).some((e) => e.type === "image" && e.x + e.w >= 1200 && e.y + e.h >= 690);
  const i = deck.slides.indexOf(slide), content = i > 0 && i < deck.slides.length - 1 && !OPENERS.has(layoutOf(slide) ?? "") && !sparseSlide(slide) && !bleed;
  // One rule (r2 B8): a content page carries the section label and the page number, once; a deck name is optional.
  const twice = (["section-label", "page-number"] as const).find((n) => leaves(slide).filter((e) => e.name === n || (n === "page-number" && paras(e).some((p) => p.runs.some((r) => r.field === "slideNumber")))).length > 1);
  if (twice) return `this page draws its ${twice} twice (a page layout's own and page-furniture's): report-page, kpi-verdict and exhibit carry the section label, the page number and an optional deck name (their deck-name slot); delete the page-furniture group`;
  if (f.pageNumber && content && !number) return `${an(deck.recipe)} deck numbers every content page; insert page-furniture (or a page-number run with field slideNumber) at the same place as on the other pages (a slide whose photo bleeds to the bottom right corner is a picture slide and needs none)`;
  if (f.pageNumber && f.sectionLabel && content && !label) return `${an(deck.recipe)} deck puts the section label on every content page (with the page number; a deck name is optional); fill section-label (report-page, kpi-verdict, exhibit) or insert page-furniture with it`;
}

// A read deck's running pages, repeated on purpose (rules.json deck.layoutRepeat.max note).
const READ_PAGES = new Set(["report-page", "kpi-verdict", "exhibit"]);
/** The step run a slide belongs to: its first slide's id. */
const runOf = (s: Slide) => s.stepOf ?? s.id;
/** A title-top-left-over-body composition: the slide's topmost text sits at x < 160, y < 140 at 36–64px, and text, a chart
 * or a table sits under it below y 180 (plan repo specs/design-system.md 11, measured without the component's name). The
 * body's figures may be larger than the title (r6 C12: steps, a table, numbers and a before-after, four titled pages in a
 * row, where only the slide's largest text was looked at). Openers, sections and the close are not. */
function titledBody(s: Slide): boolean {
  if (OPENERS.has(layoutOf(s) ?? "")) return false;
  const els = leaves(s).filter((e) => !furnitureBand(e));
  const t = textLeaves(els).filter((e) => !isSeq(e));
  if (!t.length) return false;
  const top = t.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a)), size = maxSize(top);
  return top.x < 160 && top.y < 140 && size >= 36 && size <= 64 && els.some((e) => e !== top && e.y > 180 && (e.type === "chart" || e.type === "table" || ((e.type === "text" || e.type === "shape") && hasText(e))));
}
/** The share of a shown deck's content slides that may be a claim alone on one ground before they read as one slide. */
const PLAIN_SHARE = 1 / 3;
/** A claim centred alone on the slide: the statement layouts, or the like by hand (up to three texts, all centred, the
 * largest no figure), with no picture, chart, table or panel. Sections, covers and closes are not. */
function plainClaim(s: Slide): boolean {
  const els = leaves(s).filter((e) => !furnitureBand(e) && !FURNITURE.has(e.name)), id = layoutOf(s);
  if (els.some((e) => e.type === "image" || e.type === "chart" || e.type === "table" || (e.type === "shape" && e.geometry !== "line" && e.fill !== undefined))) return false;
  if (id !== undefined && id !== "statement" && id !== "statement-center") return false;
  const t = textLeaves(els);
  if (!t.length || t.length > 3 || !t.every((e) => paras(e).every((p) => p.align === "center"))) return false;
  return !isKeyFigure(t.reduce((a, b) => (maxSize(b) > maxSize(a) ? b : a)));
}
/** The deck's plain claims on the ground most of them share (a step run once; not the cover or the last slide). */
const PLAIN = new WeakMap<Deck, Slide[]>();
function plainClaims(deck: Deck): Slide[] {
  const memo = PLAIN.get(deck);
  if (memo) return memo;
  const all = deck.slides.filter((s, i) => i > 0 && i < deck.slides.length - 1 && runOf(s) === s.id && plainClaim(s)), grounds = new Map<string, Slide[]>();
  for (const s of all) grounds.set(backState(s), [...(grounds.get(backState(s)) ?? []), s]);
  const out = [...grounds.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  PLAIN.set(deck, out);
  return out;
}
/** What else the recipe has to set such a slide as: its own beats' layouts of another composition, by what they need. */
function others(recipe: string, of: "titled" | "claim"): string {
  const has = new Set(KB_RECIPES.find((r) => r.id === recipe)?.beats.flatMap((b) => b.layouts) ?? []);
  const pick = (ids: string[]) => ids.filter((id) => has.has(id)).join(", ");
  const photo = pick(["split-image", "image-full", "quote-on-image", "quote-portrait", "screenshot", "screen-zoom", "product-stage"]), number = pick(["hero-stat"]), list = pick(["focus-list", "bar-compare", "process", "before-after", "label-list"]), quote = pick(["quote"]);
  return (of === "titled"
    ? [pick(["statement-center", "statement"]) && `its conclusion alone as a claim (${pick(["statement-center", "statement"])})`, number && `its one figure (${number})`, photo && `a picture or a screen (${photo})`]
    : [`a photo behind the words (the "image" slot of statement-center)`, number && `the claim's figure alone (${number})`, photo && `a picture or a screen beside or under the words (${photo})`, list && `the things it names, shown (${list})`, quote && `someone's words (${quote})`, `another ground for the ones that turn the talk (updateSlide background "text" or "surface", its words in "bg" or "text"; deck.backgroundStates.max ${num("deck.backgroundStates.max")})`]).filter(Boolean).join("; ");
}
const THANKS = /^(감사합니다|고맙습니다|감사드립니다|thank you|thanks|q\s*&\s*a|questions\??|질문|질의응답|질문 있으신가요\??)[.!]?$/i;
const NEUTRALS = ["bg", "surface", "text", "muted"];
/** The non-neutral hues a deck paints with (theme tokens resolved, 30° bins), for accent-hues: the theme accent's first, then
 * by how many slides have them; with the slides (index) and what has each there. */
type Hue = { hue: string; where: Map<number, Element> };
const HUES = new WeakMap<Deck, Hue[]>();
function deckHues(deck: Deck): Hue[] {
  const known = HUES.get(deck);
  if (known) return known;
  const bins = new Map<number, Map<number, Element>>();
  const bin = (hex: string) => { const c = hue(hex); return c.s >= 25 && c.l > 12 && c.l < 92 ? Math.round(c.h / 30) % 12 : undefined; };
  // The theme's neutrals (bg, surface, text, muted) are its paper and ink, however tinted (paper's surface #e9e1d2),
  // and its own gradients (gradient.hero) its palette: neither is an extra accent.
  const neutral = new Set(NEUTRALS.map((t) => resolveColor(deck.theme, t).slice(0, 7).toLowerCase()));
  deck.slides.forEach((s, i) => {
    for (const e of leaves(s)) {
      const add = (c: Paint | undefined) => {
        if (typeof c === "string" && c.startsWith("gradient.")) return;
        for (const h of (c && paintHexes(deck.theme, c, "#ffffff")) || []) {
          const b = neutral.has(h.slice(0, 7).toLowerCase()) ? undefined : bin(h.slice(0, 7).toLowerCase());
          if (b === undefined) continue;
          const at = bins.get(b) ?? new Map<number, Element>();
          if (!at.has(i)) at.set(i, e);
          bins.set(b, at);
        }
      };
      for (const p of paras(e)) for (const r of p.runs) if (r.text.trim()) add(r.color);
      if (e.type === "shape") { add(fillOf(e)); add(e.stroke?.color); }
      if (e.type === "chart") for (const c of chartColors(e, deck.theme)) add(c);
      if (e.type === "table") for (const row of e.cells) for (const c of row) add(c.fill);
    }
  });
  const main = bin(resolveColor(deck.theme, "accent1").slice(0, 7).toLowerCase());
  const out = [...bins].sort((a, b) => Number(b[0] === main) - Number(a[0] === main) || b[1].size - a[1].size).map(([b, where]) => ({ hue: `${b * 30}°`, where }));
  HUES.set(deck, out);
  return out;
}
