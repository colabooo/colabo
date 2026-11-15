import { describe, expect, it } from "vitest";
import { paragraphsToText } from "./text";

describe("paragraphsToText", () => {
  it("joins runs and paragraphs", () => {
    expect(paragraphsToText([{ runs: [{ text: "a" }, { text: "b" }] }, { runs: [{ text: "c" }] }])).toBe("ab\nc");
  });
});
