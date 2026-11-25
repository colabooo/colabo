import { slotOf, SLIDE_W, type Element, type Slide, type Theme } from "../core/model";
import { paragraphsToText } from "../core/text";
import { RUN_SIZE } from "../core/textLayout";
import { RULES, num, pair } from "../kb";
import { paras, hasText, q, fmt, together, maxSize, fullSlide, furnitureBand, inkRight } from "./common";

/** Drop shadows past one on a slide, or on a card that carries text: a shadow lifts one thing (unslop: glows and
 * shadowed cards are machine defaults). Pictures under one shadow are one treatment. Gradients and glows are gradient-use's. */
export function effectSlop(els: Element[]): [string | undefined, string][] {
  const cast = (e: Element) => ((e.type === "shape" || e.type === "image") && e.shadow && (e.shadow.blur || e.shadow.x || e.shadow.y) && !/^#.{6}00$/.test(e.shadow.color) ? e.shadow : undefined);
  const shadowed = els.filter(cast), most = num("effect.shadows.perSlide.max");
  const out: [string | undefined, string][] = shadowed.filter((e) => e.type === "shape" && hasText(e)).map((e) => [e.id, `${q(e)} is a drop-shadowed card; drop the shadow and separate it by space or a surface colour`]);
  const treatments = new Set(shadowed.map((e) => (e.type === "image" ? JSON.stringify(cast(e)) : e.id)));
  if (treatments.size > most) out.push([undefined, `${shadowed.length} drop shadows on one slide (${shadowed.map(q).join(", ")}); keep to ${most}: a shadow lifts one thing, such as a product on its floor`]);
  return out;
}

// Latin words in capitals ("ROI" is an acronym, "GROW YOUR BUSINESS FASTER" is shouting; three words may be a name, as "THE NORTH FACE" is).
const CAPS_WORD = /^[A-Z][A-Z0-9'’&-]+[!?.]*$/;
// Words that make a run of capitals a sentence, however short its words.
const SENTENCE_WORD = /^(THE|A|AN|AND|OR|OF|TO|IN|ON|FOR|WITH|YOUR|OUR|MY|WE|YOU|IT|IS|ARE|BE|NOW|NOT|NO|ALL|THIS|THAT|GET|GO|DO|UP)[!?.]*$/;
/** What somebody said is theirs: its words, capitals and marks are not the slide's. */
const unquoted = (t: string) => t.replace(/[“"«「『〈《][^”"»」』〉》]*[”"»」』〉》]|(?<![\p{L}\p{N}])[‘'][^’']*[’'](?![\p{L}\p{N}])/gu, " ");
/** The longest run of capitals in `t` that reads as a sentence, in words: a list of names or acronyms ("ROI, SLA and NPS",
 * "NASA ESA JAXA ISRO") is none, and a comma, a slash or a word in another case ends a run. */
function shoutedWords(t: string): number {
  let most = 0;
  for (const part of t.split(/[,，/·|&;:()–—•\n]|\s[-+]\s/)) {
    let run: string[] = [];
    for (const w of [...part.trim().split(/\s+/), ""]) {
      if (CAPS_WORD.test(w)) { run.push(w); continue; }
      const letters = run.reduce((n, x) => n + x.replace(/[^A-Z]/g, "").length, 0);
      if (run.some((x) => SENTENCE_WORD.test(x)) || letters > 4 * run.length) most = Math.max(most, run.length);
      run = /^[AI]$/.test(w) ? [...run, w] : [];
    }
  }
  return most;
}
/** Copy that shouts: a long run of capitals above label size, or exclamation marks repeated or on several lines. */
export function shoutyCopy(els: Element[]): [string | undefined, string][] {
  const out: [string | undefined, string][] = [], words = num("copy.caps.words.max"), label = num("copy.caps.labelSize.max"), bangs = num("copy.exclaim.perSlide.max");
  let exclaimed = 0;
  for (const el of els) if (slotOf(el) !== "quote") for (const pa of paras(el)) {
    const t = unquoted(paragraphsToText([pa])).trim(), caps = shoutedWords(t), size = Math.max(0, ...pa.runs.map((r) => r.size ?? RUN_SIZE));
    if (caps > words && size > label) out.push([el.id, `${q(el)} sets ${caps} words in capitals at ${size}px; write it in sentence case (capitals only for a short label at ${label}px or less)`]);
    if (/[!！]{2,}/.test(t)) out.push([el.id, `${q(el)} repeats exclamation marks ("${t.match(/\S*[!！]{2,}/)![0]}"); say it once, without them`]);
    exclaimed += (t.match(/[!！](?=[\s)\]）］]|$)/g) ?? []).length;
  }
  if (exclaimed > bangs) out.push([undefined, `${exclaimed} exclamation marks on one slide; emphasise by size, colour or dimming instead (keep to ${bangs})`]);
  return out;
}

/** Content running closer to the right edge than it starts from the left (taste-skill: equal side margins), by where its
 * words end. Bleeds (an edge at 0 or the slide's width), rotated pieces and furniture are left alone; a block that stops
 * short is vertical-balance's. */
export function sideMargins(els: Element[], theme: Theme): string | undefined {
  const content = els.filter((e) => !furnitureBand(e) && !fullSlide(e) && !e.rotation && !(e.type === "shape" && e.geometry === "line") && !(e.type === "text" && !hasText(e)));
  if (content.length < 2) return;
  const left = Math.min(...content.map((e) => e.x)), right = SLIDE_W - Math.max(...content.map((e) => inkRight(e, theme)));
  // Inside the measured margin band on the left, past it on the right: built-in insets (a list set in from a numeral
  // column) start further in and are not this.
  const [lo, hi] = pair("margin.left"), tol = num("margin.side.tolerance");
  if (right <= 0 || left < lo || left > hi || right >= lo || left - right <= tol) return;
  return `the content starts ${fmt(left)}px from the left edge but reaches ${fmt(right)}px from the right; keep the right margin ${fmt(left)}px too`;
}

/** Animations and the transition into the slide timed outside the motion tokens (entrances, exits, fade and morph).
 * Easing is not checked: it is fixed per effect (element effects linear as the PowerPoint presets they export to,
 * transitions and morph an ease-in-out), and no op sets it. */
export function motionDuration(slide: Slide): [string | undefined, string][] {
  const out: [string | undefined, string][] = [];
  const name = (id: string) => slide.elements.find((e) => e.id === id)?.name ?? id; // animations target top-level elements
  for (const a of slide.animations) {
    const key = a.kind === "entrance" ? "motion.entrance.duration" : a.kind === "exit" ? "motion.exit.duration" : undefined;
    if (!key || a.effect === "appear") continue;
    const [lo, hi] = pair(key);
    if (a.duration < lo || a.duration > hi) out.push([a.target, `"${name(a.target)}" ${a.kind} ${a.effect} runs ${a.duration} ms; keep ${a.kind}s to ${lo}–${hi} ms (${key})`]);
  }
  const t = slide.transition, range = (RULES["motion.transition.duration"].value as Record<string, [number, number]>)[t.effect];
  if (range && (t.duration < range[0] || t.duration > range[1])) out.push([undefined, `the ${t.effect} transition into this slide runs ${t.duration} ms; keep ${t.effect} to ${range[0]}–${range[1]} ms (motion.transition.duration)`]);
  return out;
}

/** Three or more items of one size and kind in a row or column with unequal gaps between them (unslop: uneven spacing).
 * Not uneven: what is placed by what it stands for (marks such as dots, ticks and stars, labels such as years, bare bars of
 * a schedule or a drawn chart), a heading over its items, a row with something in its wider gap, and items set apart on purpose: the same spacing read from either end (pairs, two wings), or groups. */
export function unevenGaps(slide: Slide, locked: (id: string) => boolean): [string, string][] {
  const items = slide.elements.filter((e) => !furnitureBand(e)), tol = num("layout.gap.tolerance"), out: [string, string][] = [], shown = together(slide);
  const near = (a: number, b: number, by = 2) => Math.abs(a - b) <= by, MARK = 48;
  const kind = (e: Element) => `${e.type}${e.type === "shape" ? e.geometry : ""}${e.type === "text" ? ` ${maxSize(e)} ${paras(e)[0]?.runs[0]?.bold ?? ""}` : ""}`;
  const within = (o: Element, e: Element) => o !== e && o.x >= e.x && o.y >= e.y && o.x + o.w <= e.x + e.w && o.y + o.h <= e.y + e.h;
  const bar = (e: Element) => e.type === "shape" && !hasText(e) && Math.min(e.w, e.h) < 2 * MARK && Math.max(e.w, e.h) >= 2 * Math.min(e.w, e.h) && !items.some((o) => within(o, e));
  const label = (e: Element) => e.type === "text" && e.w < 240; // narrower than a column of a four-column page
  for (const [pos, size, cross, crossSize] of [["x", "w", "y", "h"], ["y", "h", "x", "w"]] as const) {
    const done = new Set<string>();
    for (const e of items) {
      if (done.has(e.id)) continue;
      const row = items.filter((o) => near(o[cross], e[cross]) && near(o[crossSize], e[crossSize]) && near(o[size], e[size]) && kind(o) === kind(e)).sort((a, b) => a[pos] - b[pos]);
      row.forEach((o) => done.add(o.id));
      if (row.length < 3 || Math.max(e.w, e.h) < MARK || (e.type === "shape" && (e.geometry === "line" || Math.min(e.w, e.h) < 8)) || row.every(label) || row.every(bar) || row.some((o) => locked(o.id)) || row.some((o) => !shown(o.id, row[0].id))) continue;
      const gaps = row.slice(1).map((o, i) => o[pos] - (row[i][pos] + row[i][size])), least = Math.min(...gaps), most = Math.max(...gaps);
      if (least < 0 || most - least <= tol) continue;
      const wide = gaps.map((g) => g - least > tol), grouped = gaps.length > 2 && most >= 2 * least && gaps.every((g) => near(g, least, tol) || near(g, most, tol)) && 2 * wide.filter(Boolean).length < gaps.length;
      if (gaps.length > 2 && (gaps.every((g, i) => near(g, gaps[gaps.length - 1 - i], tol)) || grouped)) continue;
      // Something stands in the wider gap: an arrow, a rule, a "vs".
      const between = (i: number) => items.some((o) => !row.includes(o) && o[pos] < row[i + 1][pos] && o[pos] + o[size] > row[i][pos] + row[i][size] && o[pos] >= row[i][pos] && o[pos] + o[size] <= row[i + 1][pos] + row[i + 1][size] && o[cross] < e[cross] + e[crossSize] && o[cross] + o[crossSize] > e[cross]);
      if (gaps.some((_, i) => wide[i] && between(i))) continue;
      out.push([row[0].id, `${row.map(q).join(", ")} sit in a ${pos === "x" ? "row" : "column"} with gaps of ${gaps.map(fmt).join(", ")}px; space them evenly`]);
    }
  }
  return out;
}
