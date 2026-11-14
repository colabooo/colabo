import type { Paragraph } from "../core/model";

export type Box = { x: number; y: number; w: number; h: number };
export type Corner = "nw" | "ne" | "sw" | "se";

export function resizeBox(box: Box, corner: Corner, dx: number, dy: number, keepRatio: boolean): Box {
  const west = corner[1] === "w", north = corner[0] === "n";
  let w = Math.max(1, box.w + (west ? -dx : dx));
  let h = Math.max(1, box.h + (north ? -dy : dy));
  if (keepRatio && box.w > 0 && box.h > 0) {
    const s = Math.max(w / box.w, h / box.h);
    w = Math.max(1, box.w * s);
    h = Math.max(1, box.h * s);
  }
  return { x: west ? box.x + box.w - w : box.x, y: north ? box.y + box.h - h : box.y, w, h };
}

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
