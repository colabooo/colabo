import type { Paragraph, Theme } from "../core/model";
import { runPaint, strutFamily } from "./SlideView";
import { LINE_HEIGHT, RUN_SIZE, lineBox, linePx, listIndent, listMarkers, paragraphSize } from "../core/textLayout";
import { isFontToken, runCss, runType } from "../fonts/registry";

/** Editor DOM for paragraphs: a div per paragraph, a span per run. Spans keep the raw colour/size/font in data-*.
 * With `defaultSize` (the size an unsized run inherits) lines are spaced as SlideView spaces them (whole-px strut). */
export function toDom(ps: Paragraph[], theme: Theme, defaultSize?: number): DocumentFragment {
  const frag = document.createDocumentFragment();
  const markers = listMarkers(ps);
  for (const [i, p] of ps.entries()) {
    const block = document.createElement("div");
    // A list item: its kind rides in data-list (fromDom reads it back), its marker in data-marker, drawn by app.css in
    // the hanging indent so it is never part of the text being typed.
    if (p.list) {
      block.dataset.list = p.list;
      block.dataset.marker = markers[i];
      block.style.position = "relative";
      block.style.paddingLeft = `${listIndent(p, defaultSize ?? RUN_SIZE)}px`;
    }
    // The block's size is its line strut, as SlideView's <p>: the largest run when every run has a size.
    // With an unsized run the editor's default (inherited) is already one of the run sizes, so no strut is taller.
    // fromDom reads sizes from the nearest span's data-size first, so this never becomes a run's size.
    if (p.runs.length && p.runs.every((r) => r.size !== undefined)) block.style.fontSize = `${paragraphSize(p, 0)}px`;
    if (p.lineHeight !== undefined) {
      block.dataset.lineHeight = String(p.lineHeight);
      block.style.lineHeight = String(p.lineHeight);
    }
    if (defaultSize !== undefined) {
      block.style.lineHeight = `${lineBox(p, defaultSize)}px`;
      const strut = strutFamily(p, theme, defaultSize);
      if (strut) block.style.fontFamily = strut;
    }
    if (p.align) {
      block.dataset.align = p.align;
      block.style.textAlign = p.align;
    }
    const runs = p.runs.filter((r) => r.text);
    for (const r of runs.length ? runs : [p.runs[0] ?? { text: "" }]) {
      const span = document.createElement("span");
      if (defaultSize !== undefined) span.style.lineHeight = `${linePx(p.lineHeight ?? LINE_HEIGHT, r.size ?? defaultSize)}px`;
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
