import { RECIPE_IDS } from "./model";
import { THEME_IDS, type ThemeId } from "./themes";
import { BUILTIN_COMPONENTS } from "./components";
import { KB_RECIPES, num, pair, scaleOf, type ScaleId } from "../kb";
import type { KbRecipe } from "../kb/schema";

// Deck style recipes: src/kb/recipes.json read as the app ships it. The agent records one with setTheme {recipe}; it
// is agent-facing metadata (outline, lint, the components' type scale), never exported. Layouts and themes of a later
// phase (id* in the file, or not yet built) are left out until they exist.
export type RecipeId = (typeof RECIPE_IDS)[number];
export type Recipe = Omit<KbRecipe, "id" | "themes"> & { id: RecipeId; themes: ThemeId[]; scale: ScaleId; words: number; target: number; pace: [number, number]; aim: number };

const built = new Set(BUILTIN_COMPONENTS.map((c) => c.id));
export const RECIPES: Recipe[] = KB_RECIPES.filter((r) => (RECIPE_IDS as readonly string[]).includes(r.id)).map((r) => ({
  ...r,
  id: r.id as RecipeId,
  themes: r.themes.filter((t): t is ThemeId => (THEME_IDS as string[]).includes(t)),
  beats: r.beats.map((b) => ({ ...b, layouts: b.layouts.filter((l) => built.has(l)) })).filter((b) => b.layouts.length),
  scale: scaleOf(r.id),
  words: num("words.max", r.id),
  target: num("words.target", r.id),
  pace: pair("pace.secondsPerSlide", r.id),
  aim: num("pace.aim", r.id),
}));

/** How the recipe's mix (statement / evidence / breather) classes a layout (colabo-deck SKILL.md names the same
 * classes; kb.test checks it): a claim; a picture, a quote or a section opener; everything else (a figure included) is
 * evidence. Twins share a class (r4, A10 and B16: keynote's section opener feature-name counted as a statement beside
 * section and section-panel as breathers, and its number slide hero-stat as a statement beside metric-grid as evidence,
 * so a keynote built by its own beats could not reach its mix). */
export const MIX_CLASS: Record<string, "statement" | "breather"> = {
  statement: "statement", "statement-center": "statement", callout: "statement", "closing-line": "statement",
  "image-full": "breather", "split-image": "breather", quote: "breather", "quote-on-image": "breather", "quote-portrait": "breather", "image-grid": "breather", section: "breather", "section-panel": "breather", "feature-name": "breather", "agenda-progress": "breather",
};

export const recipeOf = (id: string | undefined) => RECIPES.find((r) => r.id === id);

/** The recipe in one line for the agent: use, scale, themes, budgets, its beats and their layouts, furniture. */
export function recipeLine(r: Recipe): string {
  const beats = r.beats.map((b) => `${b.repeat ? "per section " : ""}${b.id} ${b.layouts.join("/")}`).join(" → ");
  const f = r.furniture;
  const furniture = f.pageNumber ? "page furniture on content slides" : `no page numbers or section labels${f.deckMark ? " (a deck-mark at most)" : ""}`;
  return `${r.id} (${r.use}; ${r.scale} type scale; themes ${r.themes.join("/")}; ≤ ${r.words} words a slide, aim ${r.target}; ${r.pace[0]}–${r.pace[1]} s a slide; ${beats}; ${furniture}; sources ${f.source})`;
}
