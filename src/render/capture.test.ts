import { describe, expect, it } from "vitest";
import { untilEveryDiffers } from "./capture";

describe("text paint wait", () => {
  const px = (v: number) => new Uint8ClampedArray([v, v, v, 255]);
  it("keeps re-reading while a text area still matches the drawing without text, then goes on", async () => {
    let frames = 0;
    // The face arrives on the third frame: the text area is blank (equal to the blank) until then.
    const ok = await untilEveryDiffers(() => [[px(9), frames >= 3 ? px(240) : px(9)], [px(0), px(9)]], 1000, async () => void frames++);
    expect(ok).toBe(true);
    expect(frames).toBe(3);
  });
  it("ends at the timeout when some text never shows (covered, or the colour of what is behind it)", async () => {
    const ok = await untilEveryDiffers(() => [[px(9)], [px(9)]], 30, () => new Promise((r) => setTimeout(r, 5)));
    expect(ok).toBe(false);
  });
});
