import { resolveColor, type Paragraph, type Theme } from "../core/model";
import { paragraphSize } from "../core/textLayout";

/** Editor DOM for paragraphs: a div per paragraph, a span per run. Spans keep the raw colour/size/font in data-*. */
export function toDom(ps: Paragraph[], theme: Theme): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const p of ps) {
    const block = document.createElement("div");
    // The block's size is its line strut, as SlideView's <p>: the largest run when every run has a size.
    // With an unsized run the editor's default (inherited) is already one of the run sizes, so no strut is taller.
    // fromDom reads sizes from the nearest span's data-size first, so this never becomes a run's size.
    if (p.runs.length && p.runs.every((r) => r.size !== undefined)) block.style.fontSize = `${paragraphSize(p, 0)}px`;
    if (p.align) {
      block.dataset.align = p.align;
      block.style.textAlign = p.align;
    }
    const runs = p.runs.filter((r) => r.text);
    for (const r of runs.length ? runs : [p.runs[0] ?? { text: "" }]) {
      const span = document.createElement("span");
      if (r.color) {
        span.dataset.color = r.color;
        span.style.color = resolveColor(theme, r.color);
      }
      if (r.size !== undefined) {
        span.dataset.size = String(r.size);
        span.style.fontSize = `${r.size}px`;
      }
      if (r.font) {
        span.dataset.font = r.font;
        span.style.fontFamily = `${r.font}, sans-serif`;
      }
      if (r.bold) span.style.fontWeight = "700";
      if (r.italic) span.style.fontStyle = "italic";
      if (r.underline) span.style.textDecoration = "underline";
      span.append(r.text || document.createElement("br"));
      block.append(span);
    }
    frag.append(block);
  }
  return frag;
}
