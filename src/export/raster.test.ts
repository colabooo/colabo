import { beforeEach, expect, it, vi } from "vitest";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { newDeck, type Animation, type Deck } from "../core/model";
import { captureSlideWithText } from "../render/capture";
import { writePdf } from "./pdf";
import { exportPdf } from "./raster";

vi.mock("../render/capture", () => ({
  captureSlideWithText: vi.fn(async () => ({ image: "AAAA", text: [] })),
  toBytes: () => new Uint8Array([1]),
}));
vi.mock("./pdf", () => ({ writePdf: vi.fn(() => new Uint8Array()) }));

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
  expect(captureSlideWithText).toHaveBeenCalledTimes(2);
});

it("steps PDF: stepCount + 1 pages per animated slide, 1 otherwise", async () => {
  await exportPdf(deck(), { steps: true });
  expect(pages()).toBe(3 + 1);
});

it("adds each page's text from the captured slide DOM, in points on a 960x540 page", async () => {
  vi.mocked(captureSlideWithText).mockResolvedValueOnce({ image: "AAAA", text: [{ str: "제목", x: 128, y: 72, w: 256, h: 40, angle: 90 }] });
  await exportPdf(deck());
  const [pdfPages, size] = vi.mocked(writePdf).mock.calls[0];
  expect(size).toEqual({ w: 960, h: 540 });
  expect(pdfPages.map((p) => p.text)).toEqual([[{ str: "제목", x: 96, y: 54, w: 192, h: 30, angle: 90 }], []]);
});

it("still exports the images when reading the text fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(captureSlideWithText).mockResolvedValueOnce({ image: "AAAA", text: [], textError: Error("layout") });
  await exportPdf(deck());
  expect(vi.mocked(writePdf).mock.calls[0][0].map((p) => p.text)).toEqual([[], []]);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

it("keeps the deck's images while it draws, whatever document is opened meanwhile", async () => {
  const id = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
  const d = deck();
  d.slides[1].elements.push({ id: "i", name: "i", type: "image", x: 0, y: 0, w: 10, h: 10, assetId: id, fit: "cover" });
  vi.mocked(captureSlideWithText).mockImplementationOnce(async () => (clearAssets(), { image: "AAAA", text: [] })); // another deck opened during page 1
  await exportPdf(d);
  expect(getAsset(id)).toBeDefined();
  clearAssets();
  expect(getAsset(id)).toBeUndefined(); // let go once the PDF is written
});
