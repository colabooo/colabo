import type { Paragraph, Theme } from "../core/model";
import { runPaint } from "./SlideView";
import { paragraphSize } from "../core/textLayout";
import { isFontToken, runCss, runType } from "../fonts/registry";

/** Editor DOM for paragraphs: a div per paragraph, a span per run. Spans keep the raw colour/size/font in data-*. */
export function toDom(ps: Paragraph[], theme: Theme): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const p of ps) {
    const block = document.createElement("div");
    // The block's size is its line strut, as SlideView's <p>: the largest run when every run has a size.
    // With an unsized run the editor's default (inherited) is already one of the run sizes, so no strut is taller.
    // fromDom reads sizes from the nearest span's data-size first, so this never becomes a run's size.
    if (p.runs.length && p.runs.every((r) => r.size !== undefined)) block.style.fontSize = `${paragraphSize(p, 0)}px`;
    if (p.lineHeight !== undefined) {
      block.dataset.lineHeight = String(p.lineHeight);
      block.style.lineHeight = String(p.lineHeight);
    }
    if (p.align) {
      block.dataset.align = p.align;
      block.style.textAlign = p.align;
    }
    const runs = p.runs.filter((r) => r.text);
    for (const r of runs.length ? runs : [p.runs[0] ?? { text: "" }]) {
      const span = document.createElement("span");
      if (r.color) {
        span.dataset.color = typeof r.color === "string" ? r.color : JSON.stringify(r.color);
        Object.assign(span.style, runPaint(r, theme));
      }
      if (r.size !== undefined) {
        span.dataset.size = String(r.size);
        span.style.fontSize = `${r.size}px`;
      }
      if (r.font) {
        span.dataset.font = r.font;
        span.style.fontFamily = runCss(r, theme);
      }
      // An exact weight rides in data-weight (Cmd+B inside it still wins, being nearer); plain bold stays CSS bold.
      if (r.weight !== undefined) {
        span.dataset.weight = String(r.weight);
        span.style.fontWeight = String(r.weight);
      } else if (r.bold) span.style.fontWeight = "700";
      // A heading's theme weight is drawn but not stored (no data-weight), so it stays the theme's.
      else if (isFontToken(r.font)) {
        span.dataset.themeWeight = "";
        span.style.fontWeight = String(runType(r, theme).weight);
      }
      if (r.tracking) {
        span.dataset.tracking = String(r.tracking);
        span.style.letterSpacing = `${r.tracking / 1000}em`;
      }
      // A slide-number field is one atom: not editable inside, read back whole (fromDom).
      if (r.field) {
        span.dataset.field = r.field;
        span.contentEditable = "false";
      }
      if (r.italic) span.style.fontStyle = "italic";
      if (r.underline) span.style.textDecoration = "underline";
      span.append(r.text || document.createElement("br"));
      block.append(span);
    }
    frag.append(block);
  }
  return frag;
}
