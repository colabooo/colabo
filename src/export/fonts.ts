import type { Deck } from "../core/model";
import { leaves } from "../core/tree";

// Fonts PowerPoint users usually have; anything else (including the app-bundled Pretendard) is not embedded.
const COMMON = new Set(
  [
    "Arial", "Helvetica", "Helvetica Neue", "Calibri", "Cambria", "Georgia", "Times New Roman", "Verdana",
    "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Noto Sans CJK KR",
  ].map((f) => f.toLowerCase()),
);

// The heading font is not rendered anywhere (text uses body or a run font), so it is not checked.
export function missingFonts(deck: Deck): string[] {
  const used = new Set([deck.theme.fonts.body]);
  for (const s of deck.slides)
    for (const e of leaves(s)) for (const p of e.type === "table" ? e.cells.flatMap((row) => row.flatMap((c) => c.paragraphs)) : e.paragraphs ?? []) for (const r of p.runs) if (r.font) used.add(r.font);
  return [...used].filter((f) => !COMMON.has(f.toLowerCase()));
}

/** The warning agents get; the export menu shows the same words through t("fontsNotEmbedded"). */
export function fontWarning(deck: Deck): string | null {
  const missing = missingFonts(deck);
  return missing.length ? `Fonts not embedded: ${missing.join(", ")}. PCs without them will substitute another font.` : null;
}
