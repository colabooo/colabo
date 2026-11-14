import { expect, it } from "vitest";
import { newDeck, type Deck } from "../core/model";
import { fontWarning } from "./fonts";

const withFonts = (heading: string, body: string, runFont?: string): Deck => {
  const d = newDeck();
  d.theme.fonts = { heading, body };
  if (runFont)
    d.slides[0].elements.push({ id: "e1", name: "t", type: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs: [{ text: "a", font: runFont }] }] } as any);
  return d;
};

it("warns about the bundled Pretendard (default theme)", () => {
  expect(fontWarning(newDeck())).toBe("Fonts not embedded: Pretendard. PCs without them will substitute another font.");
});

it("returns null when only common system fonts are used (case-insensitive)", () => {
  expect(fontWarning(withFonts("Arial", "calibri", "Malgun Gothic"))).toBeNull();
});

it("lists each unusual font once, theme fonts and run fonts", () => {
  expect(fontWarning(withFonts("Arial", "Pretendard", "Comic Neue"))).toBe(
    "Fonts not embedded: Pretendard, Comic Neue. PCs without them will substitute another font.",
  );
  expect(fontWarning(withFonts("Pretendard", "Pretendard", "Pretendard"))).toContain(": Pretendard.");
});

it("ignores the heading font, which nothing renders", () => {
  expect(fontWarning(withFonts("Pretendard", "Arial"))).toBeNull();
});
