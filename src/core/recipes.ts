import type { RECIPE_IDS } from "./model";
import type { ThemeId } from "./themes";

// Deck style recipes (spec v2 §5.1): a theme, the layouts that open, turn, carry and close the deck, and its rhythm.
// The agent records one with setTheme {recipe}; it is agent-facing metadata (outline, lint), never exported.
export type Recipe = { id: (typeof RECIPE_IDS)[number]; use: string; themes: ThemeId[]; cover: string; section: string; content: string[]; closing: string; rhythm: string; words: number };

export const RECIPES: Recipe[] = [
  { id: "keynote", use: "tech talks, launches, conference keynotes", themes: ["noir", "graphite"],
    cover: "cover (no image)", section: "section on the surface background (updateSlide background surface), number in the accent",
    content: ["statement", "screenshot", "bento", "chart-focus", "metric-grid"], closing: "closing",
    rhythm: "a statement every 2–4 slides; one idea per slide", words: 15 },
  { id: "pitch", use: "investor and sales decks", themes: ["cobalt", "marigold", "tomato", "forest"],
    cover: "cover with meta lines", section: "section-panel with its panel set to accent1",
    content: ["statement", "metric-grid", "chart-focus", "feature-matrix", "matrix-2x2", "team", "timeline-years"], closing: "closing (the ask and next steps)",
    rhythm: "problem → solution → why now → market → competition → model → team → financials → ask; 3–4 sections", words: 30 },
  { id: "editorial", use: "talks, humanities, annual reports, culture", themes: ["paper", "ink", "moss", "stone"],
    cover: "cover-image", section: "section (large number)",
    content: ["split-image", "quote-portrait", "label-list", "image-full", "statement"], closing: "closing",
    rhythm: "alternate text slides and image slides", words: 30 },
  { id: "report", use: "Korean business reports, IR, public sector", themes: ["report", "forest", "harbor"],
    cover: "cover with organisation and date", section: "section-panel, then agenda-tracker on its pages",
    content: ["report-page", "table-clean", "chart-focus", "metric-grid", "spec-list", "comparison"], closing: "closing (conclusion and requests)",
    rhythm: "3–6 report-pages per section, each with a head message; figures in the report-page's own table slot (tab-separated rows; the ruled table takes the body's place and the page rule goes, so there is no double line); a chart or metric-grid: delete body, insert at y 244; page-furniture or report-page labels on every page", words: 70 },
  { id: "lesson", use: "teaching and workshops", themes: ["moss", "marigold", "cobalt"],
    cover: "cover", section: "section",
    content: ["process", "label-list", "image-grid", "comparison", "before-after"], closing: "closing (assignment and next session)",
    rhythm: "a recap slide every 5–7 slides", words: 40 },
];

export const recipeOf = (id: string | undefined) => RECIPES.find((r) => r.id === id);
