import type { Animation, Deck, Element, Paragraph, Slide } from "./model";

const MAX = 80;

function text(ps: Paragraph[]): string {
  const t = ps.map((p) => p.runs.map((r) => r.text).join("")).join(" / ");
  return t.length > MAX ? t.slice(0, MAX) + "…" : t;
}

function lines(e: Element, pad = "  "): string[] {
  const r = Math.round;
  const box = `"${e.name}" [${e.id}] (${r(e.x)},${r(e.y)} ${r(e.w)}×${r(e.h)})`;
  if (e.type === "group") return [`${pad}group ${box}`, ...e.children.flatMap((c) => lines(c, pad + "  "))];
  if (e.type === "text") return [`${pad}text ${box}: ${text(e.paragraphs) || '""'}`];
  if (e.type === "image") return [`${pad}image ${box} fit=${e.fit}`];
  if (e.type === "table") return [`${pad}table ${box} ${e.rows.length}×${e.columns.length}: ${text(e.cells[0].flatMap((c) => c.paragraphs))}`];
  if (e.type === "chart") {
    const cats = e.categories.join(", ");
    return [`${pad}chart:${e.kind} ${box} ${e.categories.length}×${e.series.length}: ${cats.length > MAX ? cats.slice(0, MAX) + "…" : cats}`];
  }
  const t = text(e.paragraphs ?? []);
  const sh = e.shadow && ` shadow=${e.shadow.color} ${e.shadow.x},${e.shadow.y} blur ${e.shadow.blur}`;
  return [`${pad}shape:${e.geometry} ${box}${e.fill ? ` fill=${e.fill}` : ""}${sh || ""}${t ? `: ${t}` : ""}`];
}

function anim(s: Slide, a: Animation, i: number): string {
  const name = s.elements.find((e) => e.id === a.target)?.name ?? a.target;
  const timing = [a.trigger, ...(a.delay > 0 ? [`+${a.delay}ms`] : []), `${a.duration}ms`].join(", ");
  return `  anim ${i + 1}: "${name}" ${a.kind} ${a.effect}${a.from ? ` from ${a.from}` : ""} (${timing})`;
}

export function outline(deck: Deck): string {
  return deck.slides
    .flatMap((s, i) => [
      `Slide ${i + 1} [${s.id}] bg=${s.background}`,
      ...(s.transition.effect === "none"
        ? []
        : [`  transition: ${s.transition.effect} ${s.transition.duration}ms${s.transition.from ? ` from ${s.transition.from}` : ""}`]),
      ...(s.elements.length ? s.elements.flatMap((e) => lines(e)) : ["  (empty)"]),
      ...s.animations.map((a, j) => anim(s, a, j)),
    ])
    .join("\n");
}
