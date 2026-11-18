import { expect, it } from "vitest";
import { newDeck, type Deck } from "../core/model";
import { deckFontFiles, fontWarning, missingFonts } from "./fonts";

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

const textDeck = (runs: object[], body = "Pretendard"): Deck => {
  const d = newDeck();
  d.theme.fonts.body = body;
  d.slides[0].elements.push({ id: "e1", name: "t", type: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs }] } as any);
  return d;
};

it("names the static faces PowerPoint is told about, and Pretendard for Hangul in a Latin-only font", () => {
  expect(missingFonts(textDeck([{ text: "a", weight: 600 }, { text: "가", font: "Inter", weight: 300 }]))).toEqual(["Pretendard", "Pretendard SemiBold", "Inter Light", "Pretendard Light"]);
  expect(missingFonts(textDeck([{ text: "a", font: "Arial", bold: true }], "Arial"))).toEqual([]);
});

it("offers the font hand-off when the deck uses bundled fonts, and not once they were handed off", () => {
  const d = textDeck([{ text: "Hi", bold: true }]);
  expect(fontWarning(d)).toBe("Fonts not embedded: Pretendard. PCs without them will substitute another font. Export again with fonts: true to save the font files and their licences next to the PPTX for the recipient to install.");
  expect(fontWarning(d, true)).toBe("Fonts not embedded: Pretendard. PCs without them will substitute another font.");
});

it("hands off the used faces, Pretendard only where a Latin-only font sets Hangul", () => {
  expect(deckFontFiles(textDeck([{ text: "Hi", font: "Inter", weight: 600 }, { text: "x", weight: 900 }]))).toEqual({
    files: ["/fonts/inter/Inter-SemiBold.ttf", "/fonts/inter/OFL.txt"],
    missing: ["Pretendard Black"],
  });
  expect(deckFontFiles(textDeck([{ text: "한글", font: "Inter" }])).files).toEqual(["/fonts/inter/Inter-Regular.ttf", "/fonts/inter/OFL.txt", "/fonts/pretendard/OFL.txt", "/fonts/pretendard/Pretendard-Regular.otf"]);
});
