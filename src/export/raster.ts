import { captureSlide, toBytes } from "../ai/capture";
import { SLIDE_H, SLIDE_W, type Deck } from "../core/model";
import { hiddenAt, stepCount } from "../motion/timeline";
import { writePdf, type PdfPage } from "./pdf";

const RATIO = 2;

// One page per slide (all elements, as in the editor), or with steps one page per click state 0..stepCount.
// Captures run one at a time to keep memory bounded.
export async function exportPdf(deck: Deck, { steps = false }: { steps?: boolean } = {}): Promise<Uint8Array> {
  const pages: PdfPage[] = [];
  for (const slide of deck.slides) {
    const states = steps ? Array.from({ length: stepCount(slide) + 1 }, (_, k) => hiddenAt(slide, k)) : [undefined];
    for (const hidden of states) {
      const jpeg = toBytes(await captureSlide(slide, deck.theme, { hidden, pixelRatio: RATIO, format: "jpeg", quality: 0.92 }));
      pages.push({ jpeg, width: SLIDE_W * RATIO, height: SLIDE_H * RATIO });
    }
  }
  return writePdf(pages);
}

export async function exportPng(deck: Deck, slideIndex: number, pixelRatio = RATIO): Promise<Uint8Array> {
  const slide = deck.slides[slideIndex];
  if (!slide) throw new Error(`slide index out of range: ${slideIndex}`);
  return toBytes(await captureSlide(slide, deck.theme, { pixelRatio }));
}
