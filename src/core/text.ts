import type { Paragraph } from "./model";

/** A Hangul syllable or jamo. */
export const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
export function paragraphsToText(ps: Paragraph[]): string {
  return ps.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
}
/** On one line: paragraphs joined by a space. */
export function flatLine(ps: Paragraph[]): string {
  return ps.map((p) => p.runs.map((r) => r.text).join("")).join(" ");
}
