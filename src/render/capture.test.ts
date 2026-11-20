import { describe, expect, it } from "vitest";
import { areaDiffers, neverLessCovered, restAgrees, shadowReach, untilEveryFaceDiffers } from "./capture";

describe("text paint wait", () => {
  const px = (v: number) => new Uint8ClampedArray([v, v, v, 255]);
  it("keeps re-reading while a text area still matches the drawing without text, then goes on", async () => {
    let frames = 0;
    // The face arrives on the third frame: the text area is blank (equal to the blank) until then.
    const ok = await untilEveryFaceDiffers(() => [[px(9), frames >= 3 ? px(240) : px(9)], [px(0), px(9)]], [0, 1], 1000, async () => void frames++);
    expect(ok).toBe(true);
    expect(frames).toBe(3);
  });
  it("a face shown in one area is in: its covered text elsewhere does not hold the wait", async () => {
    let frames = 0;
    const ok = await untilEveryFaceDiffers(() => [[px(240), px(9)], [px(0), px(9)]], [0, 0], 1000, async () => void frames++);
    expect(ok).toBe(true);
    expect(frames).toBe(0);
  });
  it("ends at the timeout when some text never shows (covered, or the colour of what is behind it)", async () => {
    const ok = await untilEveryFaceDiffers(() => [[px(9)], [px(9)]], [0], 30, () => new Promise((r) => setTimeout(r, 5)));
    expect(ok).toBe(false);
  });
});

describe("whole-drawing check (r1 A13: a photo shown, its background gone)", () => {
  // 4×2 RGBA drawings; the image area is the left 2×2.
  const img = { x: 0, y: 0, w: 2, h: 2, m: 0 };
  const draw = (left: number, right: number) => new Uint8ClampedArray([0, 1].flatMap(() => [left, left, right, right].flatMap((v) => [v, v, v, 255])));
  it("an image area counts as painted when it differs from its blank anywhere", () => {
    expect(areaDiffers(draw(9, 5), draw(5, 5), 4, img)).toBe(true);
    expect(areaDiffers(draw(5, 5), draw(5, 5), 4, img)).toBe(false);
    expect(areaDiffers(draw(5, 9), draw(5, 5), 4, img)).toBe(false); // outside the area does not count
  });
  it("outside the image areas the drawing must agree with the one without images", () => {
    expect(restAgrees(draw(9, 5), draw(5, 5), 4, 2, [img], 1)).toBe(true);
    // The photo painted but the slide background under it dropped: the old check (area differs) passed this.
    expect(areaDiffers(draw(9, 0), draw(5, 5), 4, img)).toBe(true);
    expect(restAgrees(draw(9, 0), draw(5, 5), 4, 2, [img], 1)).toBe(false);
    expect(restAgrees(draw(9, 7), draw(5, 5), 4, 2, [img], 1)).toBe(true); // within the tolerance of 3
    expect(restAgrees(draw(9, 0), draw(5, 5), 4, 2, [{ ...img, m: 2 }], 1)).toBe(true); // a shadow's margin is skipped
    // any one channel off by more than the tolerance counts
    const red = new Uint8ClampedArray(draw(5, 5)); red[(0 * 4 + 3) * 4] = 200;
    expect(restAgrees(red, draw(5, 5), 4, 2, [img], 1)).toBe(false);
  });
  it("a full-bleed photo leaves no outside to compare: coverage below the drawing without images fails it", () => {
    const px = (v: number, a: number) => new Uint8ClampedArray([v, v, v, a, v, v, v, a]);
    // The photo and the slide background dropped, the scrim left over nothing: alpha 2 where the blank is opaque.
    expect(areaDiffers(px(0, 2), px(20, 255), 2, { x: 0, y: 0, w: 2, h: 1 })).toBe(true); // what the old check asked
    expect(neverLessCovered(px(0, 2), px(20, 255))).toBe(false);
    expect(neverLessCovered(px(90, 255), px(20, 255))).toBe(true);
    expect(neverLessCovered(px(90, 200), px(20, 120))).toBe(true); // a translucent slide stays translucent
  });
  it("a drop shadow's reach counts its offsets and blur, whatever its colour's notation", () => {
    expect(shadowReach("drop-shadow(rgba(18, 18, 20, 0.2) 0px 24px 40px)")).toBe(128);
    expect(shadowReach("grayscale(1)")).toBe(0);
  });
});
