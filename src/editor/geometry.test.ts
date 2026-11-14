import { describe, expect, it } from "vitest";
import { paragraphsToText, resizeBox, textToParagraphs } from "./geometry";

const box = { x: 100, y: 100, w: 200, h: 100 };

describe("resizeBox", () => {
  it("keeps the opposite corner fixed", () => {
    expect(resizeBox(box, "se", 10, 20, false)).toEqual({ x: 100, y: 100, w: 210, h: 120 });
    expect(resizeBox(box, "nw", 10, 20, false)).toEqual({ x: 110, y: 120, w: 190, h: 80 });
    expect(resizeBox(box, "ne", 10, 20, false)).toEqual({ x: 100, y: 120, w: 210, h: 80 });
    expect(resizeBox(box, "sw", 10, 20, false)).toEqual({ x: 110, y: 100, w: 190, h: 120 });
  });

  it("never goes below 1", () => {
    expect(resizeBox(box, "se", -500, -500, false)).toEqual({ x: 100, y: 100, w: 1, h: 1 });
    expect(resizeBox(box, "nw", 500, 500, false)).toEqual({ x: 299, y: 199, w: 1, h: 1 });
  });

  it("keeps ratio", () => {
    expect(resizeBox(box, "se", 100, 0, true)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
    expect(resizeBox(box, "nw", 0, -50, true)).toEqual({ x: 0, y: 50, w: 300, h: 150 });
  });
});

describe("text <-> paragraphs", () => {
  it("joins runs and paragraphs", () => {
    expect(paragraphsToText([{ runs: [{ text: "a" }, { text: "b" }] }, { runs: [{ text: "c" }] }])).toBe("ab\nc");
  });

  it("keeps style of the first run and align per index, falling back to prev[0]", () => {
    const prev = [
      { align: "center" as const, runs: [{ text: "x", bold: true, size: 40 }, { text: "y", italic: true }] },
      { runs: [{ text: "z", color: "accent1" }] },
    ];
    expect(textToParagraphs("one\ntwo\nthree", prev)).toEqual([
      { align: "center", runs: [{ text: "one", bold: true, size: 40 }] },
      { runs: [{ text: "two", color: "accent1" }] },
      { runs: [{ text: "three", bold: true, size: 40 }] },
    ]);
  });

  it("works with no previous paragraphs", () => {
    expect(textToParagraphs("hi", [])).toEqual([{ runs: [{ text: "hi" }] }]);
  });
});
