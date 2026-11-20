import type { Paragraph, Run } from "./model";

// Text layout rules shared by SlideView, PPTX export, lint and table fitting.
/** Size of a run without one, in px. */
export const RUN_SIZE = 24;
/** Size of a table cell run without one, in px. */
export const CELL_RUN_SIZE = 18;
/** Table cell padding on every side, in px. */
export const CELL_PAD = 8;
/** Inset of the text inside a shape, in px: PowerPoint's default body insets (0.1in left/right, 0.05in top/bottom).
 * A line's label has none: it is centred on the line, which may be flat. */
export const SHAPE_INSET = { x: 9.6, y: 4.8 };
export const shapeInset = (el: { type: string; geometry?: string }) => (el.type === "shape" && el.geometry !== "line" ? SHAPE_INSET : { x: 0, y: 0 });
/** CSS line-height of a paragraph without its own: line box = factor × font size. */
export const LINE_HEIGHT = 1.2;
/** A run's font weight: its own, else 700 with bold, else 400. */
export const runWeight = (r: Run) => r.weight ?? (r.bold ? 700 : 400);

/** A paragraph's line strut: its largest run, the default size with no runs. */
export const paragraphSize = (p: Paragraph, defaultSize: number) => Math.max(...p.runs.map((r) => r.size ?? defaultSize), p.runs.length ? 0 : defaultSize);

/** Whole px of a line `factor` × `size` tall. WebKit truncates every line height to whole px (font size in its 1/64 px
 * layout unit, times the factor); Chromium and PowerPoint keep the fraction. Pinned to WebKit's value, so SlideView in
 * WebKit and in WebView2, lint and fit measures, and PPTX line spacing all lay out the same lines. */
export const linePx = (factor: number, size: number) => Math.floor((Math.floor(size * 64) / 64) * factor);
/** Height of one line of `p`, in px. */
export const lineBox = (p: Paragraph, defaultSize: number) => linePx(p.lineHeight ?? LINE_HEIGHT, paragraphSize(p, defaultSize));

/** A list paragraph's hanging indent in px: 1.5 × its size, whole px (PPTX marL, and indent its negative). */
export const listIndent = (p: Paragraph, defaultSize: number) => Math.round(1.5 * paragraphSize(p, defaultSize));
/** Each paragraph's list marker: "•", "–", or "1.", "2." counting the number paragraphs in a row (another paragraph
 * starts the count again, as PowerPoint's arabicPeriod does); undefined outside a list. */
export function listMarkers(ps: Paragraph[]): (string | undefined)[] {
  let n = 0;
  return ps.map((p) => (p.list === "number" ? `${++n}.` : ((n = 0), p.list === "bullet" ? "•" : p.list === "dash" ? "–" : undefined)));
}
