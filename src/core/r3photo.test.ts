// @vitest-environment happy-dom
// r3 B17: words over a photo. A synthetic asset stands in for tester A's photo: its 8 × 8 cells' spreads set by hand
// (the app reads them from the picture at 512 × 512, assets.cellSpread). Luminance range = lum(light) − lum(dark).
import { describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./assets";
import { busyShare, calmCrop, inkOf } from "./components";
import { applyOps } from "./ops";
import { newDeck, type ImageEl, type TextEl } from "./model";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";

const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const CALM: [string, string] = ["#202020ff", "#505050ff"]; // range 48: a night sky with stars (the tester's crop: 28–63)
const BUSY: [string, string] = ["#0c0c0cff", "#818181ff"]; // range 117: the tree's crown (12–129)
/** A width × height photo whose cells in columns `busyCols` (0–7) are BUSY and the rest CALM. */
async function photo(width: number, height: number, busyCols: number[]) {
  const id = await putAsset(PX), a = getAsset(id)!;
  Object.assign(a, { width, height, grid: Array(64).fill("#303030ff"), spread: Array.from({ length: 64 }, (_, k) => (busyCols.includes(k % 8) ? BUSY : CALM)) });
  return id;
}
const CLAIM = { claim: "다른 공해와 달리\n불을 끄면 하늘이 돌아온다", support: "바로 그날 밤에" };
const insert = (id: string) => {
  const r = applyOps(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, { op: "insertComponent", slide: 0, component: "statement-center", text: CLAIM, images: { image: id } }]);
  if (!r.ok) throw new Error(r.message);
  return r;
};
const image = (r: { deck: ReturnType<typeof newDeck> }) => walk(r.deck.slides[0].elements).map((n) => n.el).find((e) => e.type === "image") as ImageEl;

describe("r3 B17: the crop puts the calmest part of the photo under the words", () => {
  it("a 3:1 photo busy in its left three columns slides right: the words then lie over calm cells only", async () => {
    // Cover in 1280 × 720: the photo is drawn 2160 × 720 (scale 720 / 1280 = 0.5625), 1280 / 2160 = 59.3% of its width
    // shows, slack 40.7%. Centred, the words (x 120–1160) cover u 0.226–0.776: columns 1–6, the busy 1 and 2 among them.
    // The crop moves in eighths of the slack, nearest the centre first, and the words count by their ink. Column 3 starts
    // at u 0.375; the ink's left edge x0 maps to u = l + (x0 / 1280) × 0.593. At 5/8 (l 0.254) that needs x0 ≥ 261, at
    // 6/8 (l 0.305) x0 ≥ 151: the claim's longer line at its size starts between the two, so 6/8 is the first calm offset.
    const id = await photo(3840, 1280, [0, 1, 2]);
    const r = insert(id), img = image(r);
    const claim = walk(r.deck.slides[0].elements).map((n) => n.el).find((e) => e.name === "claim") as TextEl;
    const x0 = inkOf(claim, r.deck.theme).x;
    expect(x0).toBeGreaterThan(151);
    expect(x0).toBeLessThan(261);
    expect(img.crop!.l).toBeCloseTo(0.407 * 6 / 8, 2);
    expect(img.crop!.r).toBeCloseTo(0.407 * 2 / 8, 2);
    const words = walk(r.deck.slides[0].elements).map((n) => n.el).filter((e): e is TextEl => e.type === "text").map((e) => ({ ...e, ...inkOf(e, r.deck.theme) }));
    expect(busyShare(words, img, getAsset(id)!)).toBe(0);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image")).toEqual([]);
    // No note about the photo (r4: the result also states the sizes its display slots took).
    expect((r.notes ?? []).filter((n) => !/^insertComponent "statement-center": "claim" \d+px$/.test(n))).toEqual([]);
  });
  it("calm under the centred crop: the crop stays centred (no crop set)", async () => {
    const r = insert(await photo(3840, 1280, [0, 7]));
    expect(image(r).crop).toBeUndefined();
  });
  it("busy wherever it slides: the insert says so and names the calmer side; lint says it too", async () => {
    // Busy in columns 1–6 of a 16:9 photo (no slack): no crop can help; the calmer halves are equal left and right, top
    // and bottom alike, so no side is calmer.
    const r = insert(await photo(1920, 1080, [1, 2, 3, 4, 5, 6]));
    expect(image(r).crop).toBeUndefined();
    expect(r.notes?.[0]).toMatch(/^insertComponent "statement-center": the words still sit on a busy part of the photo \(edges as large as their strokes under \d+% of them\); no part of it is calmer/);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image").map((w) => w.message)[0]).toMatch(/crosses a busy part of it/);
    // Busy in its left half only: the right is named.
    const half = insert(await photo(1920, 1080, [0, 1, 2, 3]));
    expect(half.notes?.[0]).toMatch(/its calmer side is the right/);
  });
  it("calmCrop leaves a photo with its own crop, or not cover-fit, alone", async () => {
    const id = await photo(3840, 1280, [0, 1, 2]), a = getAsset(id)!;
    const el = { id: "i", name: "image", type: "image", x: 0, y: 0, w: 1280, h: 720, fit: "cover", assetId: id } as ImageEl;
    const words = [{ id: "t", name: "claim", type: "text", x: 120, y: 200, w: 1040, h: 200, paragraphs: [] } as unknown as TextEl];
    expect(calmCrop(words, { ...el, crop: { l: 0.1, r: 0, t: 0, b: 0 } }, a)).toBeUndefined();
    expect(calmCrop(words, { ...el, fit: "contain" }, a)).toBeUndefined();
  });
});
