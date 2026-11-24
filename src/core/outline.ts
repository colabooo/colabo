import type { Animation, Deck, Element, Paint, Paragraph, Slide } from "./model";
import { walk } from "./tree";
import { MIX_CLASS, recipeLine, recipeOf } from "./recipes";
import { BUILTIN_COMPONENTS } from "./components";

const BUILTIN = new Set(BUILTIN_COMPONENTS.map((c) => c.id));

const MAX = 80;

function text(ps: Paragraph[]): string {
  const t = ps.map((p) => p.runs.map((r) => (r.field ? `{${r.field}=${r.text}}` : r.text)).join("")).join(" / ");
  return t.length > MAX ? t.slice(0, MAX) + "…" : t;
}

/** A paint as outline shows it: the colour or theme gradient's name, else the gradient in short. */
const paint = (p: Paint) => typeof p === "string" ? p
  : `${p.kind}${p.kind === "linear" ? ` ${p.angle ?? 0}°` : ""}(${p.stops.map((s) => `${s.color}${s.alpha !== undefined ? `@${s.alpha}` : ""} ${s.pos}`).join(", ")})`;

function lines(e: Element, pad = "  "): string[] {
  const r = Math.round;
  const box = `"${e.name}" [${e.id}] (${r(e.x)},${r(e.y)} ${r(e.w)}×${r(e.h)})${e.locked ? " locked" : ""}`;
  if (e.type === "group") return [`${pad}group ${box}`, ...e.children.flatMap((c) => lines(c, pad + "  "))];
  if (e.type === "text") return [`${pad}text ${box}: ${text(e.paragraphs) || '""'}`];
  if (e.type === "image") {
    const corner = e.mask ? ` mask=${e.mask}` : e.radius ? ` radius=${e.radius}` : "";
    return [`${pad}image ${box} ${e.assetId ? `fit=${e.fit} asset=${e.assetId}` : "empty slot"}${corner}${e.grayscale ? " grayscale" : ""}${e.shadow ? " shadow" : ""}`];
  }
  if (e.type === "table") return [`${pad}table ${box} ${e.rows.length}×${e.columns.length}: ${text(e.cells[0].flatMap((c) => c.paragraphs))}`];
  if (e.type === "chart") {
    const cats = e.categories.join(", ");
    return [`${pad}chart:${e.kind} ${box} ${e.categories.length}×${e.series.length}: ${cats.length > MAX ? cats.slice(0, MAX) + "…" : cats}${e.highlight?.length ? `; highlight ${e.highlight.join(", ")}` : ""}`];
  }
  const t = text(e.paragraphs ?? []);
  const sh = e.shadow && ` shadow=${e.shadow.color} ${e.shadow.x},${e.shadow.y} blur ${e.shadow.blur}`;
  return [`${pad}shape:${e.geometry} ${box}${e.fill ? ` fill=${paint(e.fill)}` : ""}${sh || ""}${t ? `: ${t}` : ""}`];
}

function anim(s: Slide, a: Animation, i: number): string {
  const name = s.elements.find((e) => e.id === a.target)?.name ?? a.target;
  const timing = [a.trigger, ...(a.delay > 0 ? [`+${a.delay}ms`] : []), `${a.duration}ms`].join(", ");
  return `  anim ${i + 1}: "${name}" ${a.kind} ${a.effect}${a.from ? ` from ${a.from}` : ""} (${timing})`;
}

/** What the user is looking at, so the agent can resolve "this slide" or "the selected box". */
export function viewLine(deck: Deck, view: { slide: number; selection: string[]; editing: string | null }): string {
  const s = deck.slides[view.slide];
  const all = deck.slides.flatMap((x) => walk(x.elements).map((n) => n.el));
  const names = (ids: string[]) => ids.flatMap((id) => all.filter((e) => e.id === id).map((e) => `"${e.name}" [${e.id}]`)).join(", ");
  const selected = names(view.selection);
  const editing = view.editing ? names([view.editing]) : "";
  return [
    `Viewing: slide ${view.slide + 1}${s ? ` [${s.id}]` : ""}`,
    ...(selected ? [`selected: ${selected}`] : []),
    ...(editing ? [`editing: ${editing}`] : []),
  ].join("; ");
}

/** The deck's theme preset (if it is one) and recipe, for the agent; empty when neither applies. */
export function styleLine(deck: Deck, preset: string | undefined): string {
  const r = recipeOf(deck.recipe);
  const gradients = Object.keys(deck.theme.gradients ?? {});
  return [preset && `theme ${preset}`, r && `recipe ${recipeLine(r)}`, r && paceLine(deck, r.pace, r.aim), !r && deck.minutes && `${deck.minutes} minutes`, gradients.length && `gradients ${gradients.map((g) => `gradient.${g}`).join(", ")}`]
    .filter(Boolean).join("; ").replace(/^./, (c) => `Style: ${c}`);
}

const minutes = (s: number) => String(Math.round(s / 30) / 2);
/** A time range in words: seconds under a minute and a half (r3 A2: "about 0.5–0.5 minutes" for one slide), else
 * minutes to the half; one figure when both ends round alike. */
const span = (lo: number, hi: number) => hi < 90 ? (lo === hi ? `${lo} seconds` : `${lo}–${hi} seconds`) : minutes(lo) === minutes(hi) ? `${minutes(lo)} minutes` : `${minutes(lo)}–${minutes(hi)} minutes`;
/** Slides as the recipe's rhythm counts them: a step run's copies (stepOf) count once with their first slide. */
const countedSlides = (deck: Deck) => deck.slides.filter((s) => !s.stepOf || !deck.slides.some((f) => f.id === s.stepOf));
/** How long the deck runs at the recipe's pace (step runs counted once, r3 C19: the time estimate counted their copies),
 * and with the talk's length, the slide count that fills it and the one to aim at (rules.json pace.aim). */
export function paceLine(deck: Deck, [lo, hi]: [number, number], aim?: number): string {
  const all = deck.slides.length, n = countedSlides(deck).length;
  const count = n === all ? `${all} slide${all === 1 ? "" : "s"}` : `${all} slides, ${n} counting each step run once`;
  const now = `${count}; at ${lo}–${hi} s a slide about ${span(n * lo, n * hi)}`;
  if (!deck.minutes) return now;
  const s = deck.minutes * 60;
  return `${now}; ≈ ${Math.ceil(s / hi)}–${Math.floor(s / lo)} slides for ${deck.minutes} minutes${aim ? `, aim ${Math.round(s / aim)} (${aim} s a slide; for an audience that needs a slower pace, ${Math.ceil(s / hi)})` : ""}, step runs counted once`;
}
/** The recipe's mix on this deck (r3 C19): each counted slide but the cover and the close classed by its component
 * (MIX_CLASS), the shares against the recipe's, and which layouts went where. Empty without a recipe or with under four slides. */
export function mixLine(deck: Deck): string {
  const r = recipeOf(deck.recipe);
  // The close is the last slide with a closing layout; slides after it are an appendix, not presented, and outside the
  // mix (r5 C12: the appendix was set aside as the close and the real close counted as evidence).
  const counted = countedSlides(deck), isClose = (s: Deck["slides"][number]) => s.elements.some((e) => e.type === "group" && /^(closing|closing-line)(-\d+)?$/.test(e.name));
  const closeAt = counted.map(isClose).lastIndexOf(true), end = closeAt > 0 ? closeAt : counted.length - 1, appendix = counted.slice(end + 1);
  const slides = counted.slice(1, end);
  if (!r || slides.length < 2) return "";
  const kinds = { statement: new Map<string, number>(), evidence: new Map<string, number>(), breather: new Map<string, number>() }, none: number[] = [];
  for (const s of slides) {
    // A report page is classed by what its body holds (r3 B16: "report-page ×7" hid a table, a metric grid, a spec list):
    // the body layout on it, its table, a chart on it; else its prose.
    const ids = s.elements.flatMap((e) => (e.type === "group" ? [[e.name, e.name.replace(/-\d+$/, "")].find((n) => BUILTIN.has(n) && n !== "page-furniture" && n !== "deck-mark" && n !== "agenda-tracker")] : [])).filter((x): x is string => !!x);
    const page = ids[0] === "report-page", all = walk(s.elements).map((n) => n.el);
    const id = page ? ids.find((x) => x !== "report-page") ?? (all.some((e) => e.type === "chart") ? "report-page chart" : all.some((e) => e.type === "table") ? "report-page table" : "report-page") : ids[0];
    if (!id) { none.push(deck.slides.indexOf(s) + 1); continue; }
    const m = kinds[MIX_CLASS[id] ?? "evidence"];
    m.set(id, (m.get(id) ?? 0) + 1);
  }
  const total = slides.length - none.length;
  if (!total) return "";
  const part = (k: keyof typeof kinds) => { const n = [...kinds[k].values()].reduce((a, b) => a + b, 0); return `${k} ${(n / total).toFixed(2)} (aim ${r.mix[k]})${n ? `: ${[...kinds[k]].map(([id, c]) => `${id}${c > 1 ? ` ×${c}` : ""}`).join(", ")}` : ""}`; };
  const after = appendix.map((s) => deck.slides.indexOf(s) + 1);
  return `Mix of ${total} slides (cover and close aside, step runs once; ±0.15 is fine): ${part("statement")}; ${part("evidence")}; ${part("breather")}${none.length ? `; not classed (no component): slide${none.length > 1 ? "s" : ""} ${none.join(", ")}` : ""}${after.length ? `; after the close, an appendix (not presented, outside the mix): slide${after.length > 1 ? "s" : ""} ${after.join(", ")}` : ""}`;
}

/** `only` limits the listing to some slides; they keep their deck numbers. */
export function outline(deck: Deck, only: (s: Slide) => boolean = () => true): string {
  return deck.slides
    .flatMap((s, i) => !only(s) ? [] : [
      `Slide ${i + 1} [${s.id}] bg=${paint(s.background)}${s.stepOf ? ` step of [${s.stepOf}]` : ""}`,
      ...(s.transition.effect === "none"
        ? []
        : [`  transition: ${s.transition.effect} ${s.transition.duration}ms${s.transition.from ? ` from ${s.transition.from}` : ""}`]),
      ...(s.elements.length ? s.elements.flatMap((e) => lines(e)) : ["  (empty)"]),
      ...s.animations.map((a, j) => anim(s, a, j)),
    ])
    .join("\n");
}
