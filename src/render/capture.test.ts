import { describe, expect, it } from "vitest";
import { untilEveryFaceDiffers } from "./capture";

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
