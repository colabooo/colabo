// @vitest-environment happy-dom
// ko-orphan's layout reading (lastWordAlone) with each character's line given by hand: happy-dom lays nothing out, so
// a range's top is read from the line we say the character is on (32px a line).
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastWordAlone } from "./measure";

/** A paragraph of `text` whose character i sits on line `lines[i]`. */
function laid(text: string, lines: number[]): HTMLElement {
  const p = document.createElement("p");
  p.append(document.createTextNode(text));
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
    return { top: 10 + 32 * lines[this.startOffset], left: 0, width: 10, height: 30, right: 10, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  });
  return p;
}
const on = (text: string, breakAt: number[]) => [...text].map((_, i) => breakAt.filter((b) => i >= b).length);

describe("lastWordAlone (ko-orphan)", () => {
  afterEach(() => vi.restoreAllMocks());
  it("a wrap that leaves the last 어절 alone is an orphan", () => {
    // "오늘 말씀드릴 네 가지": "가지" (from index 10) wrapped onto line 2 alone.
    const t = "오늘 말씀드릴 네 가지";
    expect(lastWordAlone(laid(t, on(t, [10])))).toBe(true);
    // Wrapped before "네": "네 가지" is two 어절 on the last line.
    expect(lastWordAlone(laid(t, on(t, [8])))).toBe(false);
  });
  it("the author's own line break is not an orphan (round r1 C11)", () => {
    // "오늘 말씀드릴\n네 가지": the break is at index 7; line 2 holds two 어절.
    const a = "오늘 말씀드릴\n네 가지";
    expect(lastWordAlone(laid(a, on(a, [8])))).toBe(false);
    // "…네\n가지": the author put one 어절 on the last line on purpose.
    const b = "오늘 말씀드릴 네\n가지";
    expect(lastWordAlone(laid(b, on(b, [10])))).toBe(false);
    // After the author's break the last line wrapped again and left "가지" alone: an orphan.
    // The last line has no space of its own: wrapped mid-word ("가나다라 / 마바사", overflow-wrap), it holds no 어절
    // alone; the space before the author's break does not count.
    const d = "오늘 말씀드릴\n가나다라마바사";
    expect(lastWordAlone(laid(d, on(d, [8, 12])))).toBe(false);
    const c = "제목\n오늘 말씀드릴 가지";
    expect(lastWordAlone(laid(c, on(c, [3, 11])))).toBe(true);
  });
});
