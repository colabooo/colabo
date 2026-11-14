import { beforeEach, expect, it, vi } from "vitest";
import { newDeck, type Animation, type Deck } from "../core/model";
import { captureSlide } from "../ai/capture";
import { writePdf } from "./pdf";
import { exportPdf } from "./raster";

vi.mock("../ai/capture", () => ({ captureSlide: vi.fn(async () => "AAAA"), toBytes: () => new Uint8Array([1]) }));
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
  expect(captureSlide).toHaveBeenCalledTimes(2);
});

it("steps PDF: stepCount + 1 pages per animated slide, 1 otherwise", async () => {
  await exportPdf(deck(), { steps: true });
  expect(pages()).toBe(3 + 1);
});
