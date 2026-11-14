import type { Deck, Element, Paragraph } from "./model";

const MAX = 80;

function text(ps: Paragraph[]): string {
  const t = ps.map((p) => p.runs.map((r) => r.text).join("")).join(" / ");
  return t.length > MAX ? t.slice(0, MAX) + "…" : t;
}

function line(e: Element): string {
  const r = Math.round;
  const box = `"${e.name}" [${e.id}] (${r(e.x)},${r(e.y)} ${r(e.w)}×${r(e.h)})`;
  if (e.type === "text") return `  text ${box}: ${text(e.paragraphs) || '""'}`;
  const t = text(e.paragraphs ?? []);
  return `  shape:${e.geometry} ${box}${e.fill ? ` fill=${e.fill}` : ""}${t ? `: ${t}` : ""}`;
}

export function outline(deck: Deck): string {
  return deck.slides
    .flatMap((s, i) => [
      `Slide ${i + 1} [${s.id}] bg=${s.background}`,
      ...(s.elements.length ? s.elements.map(line) : ["  (empty)"]),
    ])
    .join("\n");
}
