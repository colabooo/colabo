import { captureSlide, toBytes } from "../ai/capture";
import { SLIDE_H, SLIDE_W, type Deck } from "../core/model";
import { hiddenAt, stepCount } from "../motion/timeline";
import { writePdf, type PdfPage, type PdfText } from "./pdf";
import { collectText } from "./textLayer";

const RATIO = 2;
const PAGE = { w: 960, h: 540 }, PT = PAGE.w / SLIDE_W;

// One page per slide (all elements, as in the editor), or with steps one page per click state 0..stepCount.
// Each page carries the text drawn on it as an invisible layer, read from the same DOM the image is taken of.
// Captures run one at a time to keep memory bounded.
export async function exportPdf(deck: Deck, { steps = false }: { steps?: boolean } = {}): Promise<Uint8Array> {
  const pages: PdfPage[] = [];
  for (const slide of deck.slides) {
    const states = steps ? Array.from({ length: stepCount(slide) + 1 }, (_, k) => hiddenAt(slide, k)) : [undefined];
    for (const hidden of states) {
      let text: PdfText[] = [];
      const collect = (node: HTMLElement) => {
        try {
          text = collectText(node).map((t) => ({ ...t, x: t.x * PT, y: t.y * PT, w: t.w * PT, h: t.h * PT }));
        } catch (e) {
          console.warn("PDF text layer skipped:", e); // the page still has its image
        }
      };
      const jpeg = toBytes(await captureSlide(slide, deck.theme, { hidden, pixelRatio: RATIO, format: "jpeg", quality: 0.92, collect }));
      pages.push({ jpeg, width: SLIDE_W * RATIO, height: SLIDE_H * RATIO, text });
    }
  }
  return writePdf(pages, PAGE);
}

export async function exportPng(deck: Deck, slideIndex: number, pixelRatio = RATIO): Promise<Uint8Array> {
  const slide = deck.slides[slideIndex];
  if (!slide) throw new Error(`slide index out of range: ${slideIndex}`);
  return toBytes(await captureSlide(slide, deck.theme, { pixelRatio }));
}
