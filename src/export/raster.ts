import { captureSlide, captureSlideWithText, toBytes } from "../render/capture";
import { pinAssets, referencedAssets } from "../core/assets";
import { SLIDE_H, SLIDE_W, type Deck } from "../core/model";
import { hiddenAt, stepCount } from "../motion/timeline";
import { writePdf, type PdfPage, type PdfText } from "./pdf";

const RATIO = 2;
const PAGE = { w: 960, h: 540 }, PT = PAGE.w / SLIDE_W;

// One page per slide (all elements, as in the editor), or with steps one page per click state 0..stepCount.
// Each page carries the text drawn on it as an invisible layer, read from the same DOM the image is taken of.
// Captures run one at a time to keep memory bounded; the deck's images are kept whatever document is opened meanwhile.
export async function exportPdf(deck: Deck, { steps = false }: { steps?: boolean } = {}): Promise<Uint8Array> {
  const pages: PdfPage[] = [], unpin = pinAssets(referencedAssets(deck));
  try {
    for (const slide of deck.slides) {
      const states = steps ? Array.from({ length: stepCount(slide) + 1 }, (_, k) => hiddenAt(slide, k)) : [undefined];
      for (const hidden of states) {
        const { image, text, textError } = await captureSlideWithText(slide, deck.theme, { hidden, pixelRatio: RATIO, format: "jpeg", quality: 0.92 });
        if (textError !== undefined) console.warn("PDF text layer skipped:", textError); // the page still has its image
        const jpeg = toBytes(image);
        pages.push({ jpeg, width: SLIDE_W * RATIO, height: SLIDE_H * RATIO, text: text.map((t): PdfText => ({ ...t, x: t.x * PT, y: t.y * PT, w: t.w * PT, h: t.h * PT })) });
      }
    }
  } finally {
    unpin();
  }
  return writePdf(pages, PAGE);
}

export async function exportPng(deck: Deck, slideIndex: number, pixelRatio = RATIO): Promise<Uint8Array> {
  const slide = deck.slides[slideIndex];
  if (!slide) throw new Error(`slide index out of range: ${slideIndex}`);
  return toBytes(await captureSlide(slide, deck.theme, { pixelRatio }));
}
