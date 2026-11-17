import type { Paragraph } from "./model";

// Text layout rules shared by SlideView, PPTX export, lint and table fitting.
/** Size of a run without one, in px. */
export const RUN_SIZE = 24;
/** Size of a table cell run without one, in px. */
export const CELL_RUN_SIZE = 18;
/** Table cell padding on every side, in px. */
export const CELL_PAD = 8;
/** CSS line-height: line box = factor × font size. */
export const LINE_HEIGHT = 1.2;

/** A paragraph's line strut: its largest run, the default size with no runs. */
export const paragraphSize = (p: Paragraph, defaultSize: number) => Math.max(...p.runs.map((r) => r.size ?? defaultSize), p.runs.length ? 0 : defaultSize);

/** Height of one line of `p`, in px. */
export const lineBox = (p: Paragraph, defaultSize: number) => LINE_HEIGHT * paragraphSize(p, defaultSize);
