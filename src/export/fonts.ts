import type { Deck, Paragraph } from "../core/model";
import { leaves } from "../core/tree";
import { runWeight } from "../core/textLayout";
import { handoffFiles } from "../fonts/registry";
import { eaFont, lang, runFaces } from "./pptx/text";

// Fonts PowerPoint users usually have; anything else (including the app-bundled ones) is not embedded.
const COMMON = new Set(
  [
    "Arial", "Helvetica", "Helvetica Neue", "Calibri", "Cambria", "Georgia", "Times New Roman", "Verdana",
    "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Noto Sans CJK KR",
  ].map((f) => f.toLowerCase()),
);

/** A font most PowerPoint users have installed. */
export const commonFont = (name: string) => COMMON.has(name.trim().toLowerCase());

const paragraphsOf = (deck: Deck): Paragraph[] =>
  deck.slides.flatMap((s) => leaves(s).flatMap((e) => (e.type === "table" ? e.cells.flatMap((row) => row.flatMap((c) => c.paragraphs)) : e.paragraphs ?? [])));

// The heading font is not rendered anywhere (text uses body or a run font), so it is not checked.
/** The typefaces the PPTX names (static names per weight, Pretendard for Hangul in a Latin-only font) that are not
 * common system fonts, body font first. */
export function missingFonts(deck: Deck): string[] {
  const body = deck.theme.fonts.body;
  const used = new Set([body, eaFont(body)]);
  for (const p of paragraphsOf(deck)) for (const r of p.runs) {
    const f = runFaces(r, deck.theme);
    used.add(f.latin).add(f.ea);
  }
  return [...used].filter((f) => !commonFont(f));
}

/** The bundled font files (public paths, with their licences) for the faces the deck's text uses, and the faces
 * Colabo has no installable file for. */
export function deckFontFiles(deck: Deck) {
  return handoffFiles(paragraphsOf(deck).flatMap((p) => p.runs.filter((r) => r.text).flatMap((r) => {
    const font = r.font ?? deck.theme.fonts.body, face = { weight: runWeight(r), italic: !!r.italic };
    return [{ font, ...face }, ...(lang(r.text) === "ko-KR" && eaFont(font) !== font ? [{ font: eaFont(font), ...face }] : [])];
  })));
}

/** The warning agents get; the export menu shows the same words through t("fontsNotEmbedded"). */
/** `handedOff`: the font files were saved with this export, so the hint to do so is left out. */
export function fontWarning(deck: Deck, handedOff = false): string | null {
  const missing = missingFonts(deck);
  if (!missing.length) return null;
  const handoff = !handedOff && deckFontFiles(deck).files.length ? " Export again with fonts: true to save the font files and their licences next to the PPTX for the recipient to install." : "";
  return `Fonts not embedded: ${missing.join(", ")}. PCs without them will substitute another font.${handoff}`;
}
