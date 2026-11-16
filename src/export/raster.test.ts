import { beforeEach, expect, it, vi } from "vitest";
import { newDeck, type Animation, type Deck } from "../core/model";
import { captureSlide } from "../ai/capture";
import { writePdf } from "./pdf";
import { exportPdf } from "./raster";
import { collectText } from "./textLayer";

const slideNode = {} as HTMLElement;
vi.mock("../ai/capture", () => ({
  captureSlide: vi.fn(async (_s: unknown, _t: unknown, o: { collect?: (n: HTMLElement) => void }) => (o.collect?.(slideNode), "AAAA")),
  toBytes: () => new Uint8Array([1]),
}));
vi.mock("./pdf", () => ({ writePdf: vi.fn(() => new Uint8Array()) }));
vi.mock("./textLayer", () => ({ collectText: vi.fn(() => []) }));

const anim = (id: string, trigger: Animation["trigger"]): Animation =>
  ({ id, target: "t", kind: "entrance", effect: "fade", trigger, delay: 0, duration: 500 });

// Slide 1: two clicks (plus one withPrevious); slide 2: no animations.
function deck(): Deck {
  const d = newDeck();
  d.slides[0].animations = [anim("a1", "onClick"), anim("a2", "withPrevious"), anim("a3", "onClick")];
  d.slides.push({ ...structuredClone(d.slides[0]), id: "s2", animations: [] });
  return d;
}

const pages = () => vi.mocked(writePdf).mock.calls[0][0].length;
beforeEach(() => vi.clearAllMocks());

it("plain PDF: one page per slide", async () => {
  await exportPdf(deck());
  expect(pages()).toBe(2);
  expect(captureSlide).toHaveBeenCalledTimes(2);
});

it("steps PDF: stepCount + 1 pages per animated slide, 1 otherwise", async () => {
  await exportPdf(deck(), { steps: true });
  expect(pages()).toBe(3 + 1);
});

it("adds each page's text from the captured slide DOM, in points on a 960x540 page", async () => {
  vi.mocked(collectText).mockReturnValueOnce([{ str: "제목", x: 128, y: 72, w: 256, h: 40, angle: 90 }]);
  await exportPdf(deck());
  expect(collectText).toHaveBeenCalledWith(slideNode);
  const [pdfPages, size] = vi.mocked(writePdf).mock.calls[0];
  expect(size).toEqual({ w: 960, h: 540 });
  expect(pdfPages.map((p) => p.text)).toEqual([[{ str: "제목", x: 96, y: 54, w: 192, h: 30, angle: 90 }], []]);
});

it("still exports the images when reading the text fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(collectText).mockImplementationOnce(() => { throw Error("layout"); });
  await exportPdf(deck());
  expect(vi.mocked(writePdf).mock.calls[0][0].map((p) => p.text)).toEqual([[], []]);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});
