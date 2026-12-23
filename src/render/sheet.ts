// render {sheet: true}: the deck's slides on one PNG, a grid read left to right, top to bottom.
import { SLIDE_W, type Slide, type Theme } from "../core/model";
import { captureSlide } from "./capture";
import { loadImage } from "./painted";

const WIDTH = 1536, PAD = 12, STRIP = 20, MAX = 24;

/** Which slides a sheet starting at `start` (0-based) holds out of `total`, and where each cell sits. */
export function sheetPlan(total: number, start: number) {
  const count = Math.min(MAX, total - start), cols = count > 12 ? 4 : 3, rows = Math.ceil(count / cols);
  const cellW = (WIDTH - PAD * (cols + 1)) / cols, cellH = Math.round((cellW * 9) / 16);
  const cells = Array.from({ length: count }, (_, k) => ({
    index: start + k,
    x: PAD + (k % cols) * (cellW + PAD),
    y: PAD + Math.floor(k / cols) * (STRIP + cellH + PAD) + STRIP,
  }));
  const end = start + count;
  return { cols, rows, cellW, cellH, width: WIDTH, height: PAD + rows * (STRIP + cellH + PAD), cells, end, next: end < total ? end : null };
}

/** Base64 PNG of the sheet; each slide captured at its cell's size. A slide that does not paint fails the whole sheet. */
export async function captureSheet(slides: Slide[], theme: Theme, plan: ReturnType<typeof sheetPlan>) {
  const canvas = document.createElement("canvas");
  canvas.width = plan.width; canvas.height = plan.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#d0d0d0";
  ctx.fillRect(0, 0, plan.width, plan.height);
  ctx.fillStyle = "#555555";
  ctx.font = "14px sans-serif";
  ctx.textBaseline = "middle";
  for (const { index, x, y } of plan.cells) {
    const png = await captureSlide(slides[index], theme, { pixelRatio: plan.cellW / SLIDE_W });
    ctx.drawImage(await loadImage(`data:image/png;base64,${png}`), x, y, plan.cellW, plan.cellH);
    ctx.fillText(String(index + 1), x, y - STRIP / 2);
  }
  const url = canvas.toDataURL("image/png");
  return url.slice(url.indexOf(",") + 1);
}
