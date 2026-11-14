// Golden decks for `npm run check:pptx`. Writes only when COLABO_EXPORT_CHECK=1 so `npm test` stays pure.
// Per deck: <name>.pptx, <name>.json, and <name>-ref-N.html (our SlideView render, for side-by-side).
import { describe, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, writeFileSync } from "node:fs";
import { DeckSchema, newDeck, type Deck, type Element } from "../../core/model";
import { SlideView } from "../../render/SlideView";
import { exportPptx } from "./package";

declare const process: { env: Record<string, string | undefined> };
const OUT = ".superpowers/export-check";

let n = 0;
const at = (x: number, y: number, w: number, h: number) => ({ id: `e${++n}`, name: `el ${n}`, x, y, w, h });
const text = (x: number, y: number, w: number, h: number, t: string, extra: Partial<Element & { type: "text" }> = {}): Element => ({
  ...at(x, y, w, h),
  type: "text",
  paragraphs: t.split("\n").map((line) => ({ runs: [{ text: line }] })),
  ...extra,
});

function textDeck(): Deck {
  const deck = newDeck();
  deck.theme.colors.accent2 = "#db2777";
  deck.slides = [
    {
      ...deck.slides[0],
      elements: [
        text(80, 60, 1120, 80, "", { paragraphs: [{ runs: [{ text: "Quarterly review", bold: true, size: 56 }] }] }),
        text(80, 170, 540, 200, "", {
          paragraphs: [
            { runs: [{ text: "Plain, " }, { text: "bold", bold: true }, { text: ", " }, { text: "italic", italic: true }, { text: ", " }, { text: "underline", underline: true }] },
            { runs: [{ text: "accent1 ", color: "accent1" }, { text: "accent2 ", color: "accent2" }, { text: "#16a34a", color: "#16a34a" }] },
            { runs: [{ text: "" }] },
            { runs: [{ text: "Tom & Jerry <tag> \"quoted\" it's 🎉🚀", size: 20 }] },
          ],
        }),
        text(660, 170, 540, 200, "", {
          paragraphs: [
            { runs: [{ text: "한글 문단입니다. 줄바꿈이 상자 너비에서 자연스럽게 일어나는지 확인합니다.", size: 28 }] },
            { align: "right", runs: [{ text: "오른쪽 정렬", color: "muted" }] },
          ],
        }),
        text(80, 420, 340, 220, "", { verticalAlign: "middle", paragraphs: [{ align: "center", runs: [{ text: "middle / centre" }] }] }),
        text(470, 420, 340, 220, "", { verticalAlign: "bottom", paragraphs: [{ align: "right", runs: [{ text: "bottom / right", size: 32 }] }] }),
        text(860, 420, 340, 220, "Rotated 15°\nopacity 0.5", { rotation: 15, opacity: 0.5 }),
      ],
      notes: "Speaker notes: mention Q3 & Q4 <growth>.\n한글 노트 줄.",
    },
  ];
  return DeckSchema.parse(deck);
}

function shapeDeck(): Deck {
  const deck = newDeck();
  const shape = (x: number, y: number, w: number, h: number, extra: Partial<Element & { type: "shape" }>): Element => ({
    ...at(x, y, w, h),
    type: "shape",
    geometry: "rect",
    ...extra,
  });
  const base = deck.slides[0];
  deck.slides = [
    {
      ...base,
      id: "s1",
      background: "surface",
      elements: [
        shape(60, 60, 260, 160, { fill: "accent1", paragraphs: [{ runs: [{ text: "rect", color: "bg" }] }] }),
        shape(360, 60, 260, 160, { geometry: "roundRect", fill: "#f59e0b", stroke: { color: "text", width: 4 }, paragraphs: [{ runs: [{ text: "roundRect r16" }] }] }),
        shape(660, 60, 260, 160, { geometry: "roundRect", radius: 60, fill: "bg", stroke: { color: "accent1", width: 8 } }),
        shape(960, 60, 260, 160, { geometry: "ellipse", fill: "#10b981", paragraphs: [{ runs: [{ text: "ellipse", bold: true }] }] }),
        shape(60, 280, 260, 200, { geometry: "triangle", fill: "#ef4444", stroke: { color: "text", width: 3 } }),
        shape(360, 280, 260, 200, { geometry: "line" }),
        shape(660, 280, 260, 200, { geometry: "line", stroke: { color: "accent1", width: 8 } }),
        shape(960, 300, 260, 160, { fill: "accent1", rotation: 30, opacity: 0.4, paragraphs: [{ runs: [{ text: "30° 40%" }] }] }),
        shape(60, 540, 1160, 4, { geometry: "line", stroke: { color: "muted", width: 2 } }),
        shape(60, 580, 400, 100, { stroke: { color: "#7c3aed", width: 2 }, paragraphs: [{ align: "left", runs: [{ text: "outline only, left text" }] }] }),
      ],
      notes: "",
    },
    {
      ...base,
      id: "s3",
      elements: [
        shape(60, 60, 360, 240, { geometry: "ellipse", fill: "accent1", paragraphs: [{ runs: [{ text: "ellipse with a longer label that wraps", color: "bg" }] }] }),
        shape(460, 60, 360, 240, { geometry: "triangle", fill: "#f59e0b", rotation: 10, paragraphs: [{ runs: [{ text: "triangle text", bold: true }] }] }),
        shape(860, 60, 360, 240, { geometry: "line", stroke: { color: "muted", width: 3 }, paragraphs: [{ runs: [{ text: "labelled line" }] }] }),
        shape(60, 400, 1160, 0, { geometry: "line", stroke: { color: "accent1", width: 0 } }),
      ],
      notes: "",
    },
    { ...base, id: "s2", background: "#0f172a", elements: [text(80, 300, 1120, 120, "", { paragraphs: [{ align: "center", runs: [{ text: "Dark hex background", size: 64, color: "#f8fafc" }] }] })], notes: "" },
  ];
  return DeckSchema.parse(deck);
}

describe.skipIf(process.env.COLABO_EXPORT_CHECK !== "1")("golden PPTX decks", () => {
  it("writes golden decks", () => {
    mkdirSync(OUT, { recursive: true });
    for (const [name, deck] of [["text", textDeck()], ["shapes", shapeDeck()]] as const) {
      writeFileSync(`${OUT}/${name}.pptx`, exportPptx(deck));
      writeFileSync(`${OUT}/${name}.json`, JSON.stringify(deck, null, 2));
      deck.slides.forEach((slide, i) => {
        const body = renderToStaticMarkup(createElement(SlideView, { slide, theme: deck.theme }));
        writeFileSync(`${OUT}/${name}-ref-${i + 1}.html`, `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:12px system-ui}</style>${body}`);
      });
    }
  });
});
