import type { Paragraph } from "./model";

export function textToParagraphs(text: string, prev: Paragraph[]): Paragraph[] {
  return text.split("\n").map((line, i) => {
    const { text: _t, ...style } = prev[i]?.runs[0] ?? prev[0]?.runs[0] ?? { text: "" };
    const align = prev[i]?.align;
    return { ...(align && { align }), runs: [{ text: line, ...style }] };
  });
}

export function paragraphsToText(ps: Paragraph[]): string {
  return ps.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
}
