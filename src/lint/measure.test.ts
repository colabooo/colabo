// @vitest-environment happy-dom
// ko-orphan's layout reading (lastWordAlone) with each character's line given by hand: happy-dom lays nothing out, so
// a range's top is read from the line we say the character is on (32px a line).
import { afterEach, describe, expect, it, vi } from "vitest";
import { lastWordAlone, shortTailAlone } from "./measure";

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
  it("reads a character's own line, not WebKit's empty rect at the end of the line before (r1b)", () => {
    // WebKit: a character that starts a line has two client rects, an empty one where the line before ends and its own;
    // the bounding rect spans both, so it reads as being on the line before. "오늘 말씀드릴\n네 가지" then looked like
    // "네" up a line from "지": an orphan in the app, none in Chrome.
    const a = "오늘 말씀드릴\n네 가지", line = on(a, [8]), starts = new Set([0, 8]);
    const p = document.createElement("p");
    p.append(document.createTextNode(a));
    const rect = (top: number, width: number) => ({ top, left: 0, width, height: 30, right: width, bottom: top + 30, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const own = (r: Range) => rect(10 + 32 * line[r.startOffset], 10);
    const all = (r: Range) => (starts.has(r.startOffset) && r.startOffset > 0 ? [rect(10 + 32 * (line[r.startOffset] - 1), 0), own(r)] : [own(r)]);
    vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) { return all(this) as unknown as DOMRectList; });
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) { const rs = all(this); return rect(Math.min(...rs.map((x) => x.top)), 10); });
    expect(lastWordAlone(p)).toBe(false);
    // The same text really wrapped after "네" ("네" / "가지" on lines 2 and 3) is still an orphan.
    const b = on(a, [8, 10]);
    vi.restoreAllMocks();
    expect(lastWordAlone(laid(a, b))).toBe(true);
  });
});

describe("shortTailAlone (ko-orphan in notes and bullets, r2 B10)", () => {
  afterEach(() => vi.restoreAllMocks());
  it("a bullet that wrapped a short figure alone onto its second line is an orphan", () => {
    // "원재료비 +1.4%p(버터 단가 +18%)": wrapped before "+18%)" (index 18): 5 characters under 15.
    const t = "원재료비 +1.4%p(버터 단가 +18%)";
    expect(shortTailAlone(laid(t, on(t, [18])))).toBe(true);
    // "4분기 목표: 원재료비율 33%대 목표" wrapped before "33%" (index 14): "33%대목표" is 6 characters, the most a
    // tail holds (TAIL_MAX), under 11 (at least 1.5 × 6 = 9).
    const u = "4분기 목표: 원재료비율 33%대 목표";
    expect(shortTailAlone(laid(u, on(u, [14])))).toBe(true);
  });
  it("passes a long last line, one line, four lines, a mid-word wrap, Latin and an author's break", () => {
    const t = "원재료비 +1.4%p(버터 단가 +18%)";
    // Wrapped before "단가 +18%)": 7 characters spaces aside, one past TAIL_MAX.
    expect(shortTailAlone(laid(t, on(t, [15])))).toBe(false);
    expect(shortTailAlone(laid(t, on(t, [])))).toBe(false);
    expect(shortTailAlone(laid(t, on(t, [5, 10, 15, 18])))).toBe(false);
    // Wrapped inside "+1.4%p" (index 8): not at a space.
    expect(shortTailAlone(laid(t, on(t, [8])))).toBe(false);
    const l = "Raw materials up 1.4pp on butter +18%";
    expect(shortTailAlone(laid(l, on(l, [33])))).toBe(false);
    // The author's own "\n" before the tail: one line after it, no wrap.
    const a = "원재료비 +1.4%p(버터 단가\n+18%)";
    expect(shortTailAlone(laid(a, on(a, [15])))).toBe(false);
    // The line above must be 1.5 × the tail: "가나 다" over "라마바" (3 against 4.5) is a balanced wrap, not an orphan.
    const s = "가나 다 라마바";
    expect(shortTailAlone(laid(s, on(s, [5])))).toBe(false);
  });
});

describe("shortTailAlone: what it leaves alone (r2)", () => {
  afterEach(() => vi.restoreAllMocks());
  it("four laid-out lines are a paragraph, not a short block; a mid-word wrap is no tail", () => {
    const four = "가나다라마바사아자차 가나다라마바사아자차 가나다라마바사아자차 가나다라마바사아자차 끝";
    expect(shortTailAlone(laid(four, on(four, [11, 22, 33, 44])))).toBe(false);
    // Wrapped inside one word (index 11 is "타", no space before it): not an orphan however short the tail.
    const w = "가나다라마바사아자차카타파하";
    expect(shortTailAlone(laid(w, on(w, [11])))).toBe(false);
  });
  it("only the lines after the author's last break count", () => {
    // "한\n두\n…": two author lines, then a paragraph that wrapped "차카" alone: two laid-out lines after the break.
    const t = "한\n두\n가나다라마바사아자 차카";
    expect(shortTailAlone(laid(t, on(t, [2, 4, 14])))).toBe(true);
  });
});
