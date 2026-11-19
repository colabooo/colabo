import type { Animation, Deck, Element, Paint, Paragraph, Slide } from "./model";
import { walk } from "./tree";
import { recipeLine, recipeOf } from "./recipes";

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
  return [preset && `theme ${preset}`, gradients.length && `gradients ${gradients.map((g) => `gradient.${g}`).join(", ")}`, r && `recipe ${recipeLine(r)}`, r && paceLine(deck, r.pace), !r && deck.minutes && `${deck.minutes} minutes`]
    .filter(Boolean).join("; ").replace(/^./, (c) => `Style: ${c}`);
}

const minutes = (s: number) => String(Math.round(s / 30) / 2);
/** How long the deck runs at the recipe's pace, and with the talk's length, the slide count that fills it. */
export function paceLine(deck: Deck, [lo, hi]: [number, number]): string {
  const n = deck.slides.length;
  const now = `${n} slide${n === 1 ? "" : "s"}; at ${lo}–${hi} s a slide about ${minutes(n * lo)}–${minutes(n * hi)} minutes`;
  return deck.minutes ? `${now}; ≈ ${Math.ceil((deck.minutes * 60) / hi)}–${Math.floor((deck.minutes * 60) / lo)} slides for ${deck.minutes} minutes` : now;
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
