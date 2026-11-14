import { describe, expect, it } from "vitest";
import { paragraphsToText, textToParagraphs } from "./text";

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
