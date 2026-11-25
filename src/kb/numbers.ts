// skills/colabo-design/kb/numbers.md: the knowledge base's numbers as the agent reads them (an installed skill holds
// Markdown, not JSON). kb.test.ts fails when the committed page is stale; `npm run gen:kb` rewrites it.
import { KB_RECIPES, RULES, TYPE_SCALE, face as roleFace, num, pair, scaleOf } from "./index";
import { SCALE_IDS } from "./schema";
import { RECIPE_IDS } from "../core/model";
import { THEME_IDS, presetTheme, type ThemeId } from "../core/themes";
import { runAdvances, textAdvance } from "../fonts/registry";

// Only what the app ships: recipes and themes of a later phase are left out until they exist.
/** What a word is, for every budget in words: one definition, used by lint (text-density) and the skills. */
const WORD_UNIT = "what lies between two spaces. In Korean that is an 어절: \"출생아 수(2024)\" is two words, \"우리가 하는 일\" three; a bracket counts with the word it touches, so \"증설(예산 3억 원)\" is three. A mark with no letter or digit (a dash, a slash), a circled numeral (\"①\") and the item marker that starts a line (\"1.\", \"(2)\") are not words; the same figure inside a line is (\"rose to 12.\" is four words). Text-density counts every word outside the furniture bands (the head band y 0–64 and the foot line from y 620: section label, page number, sources, credits) — titles, head messages, labels with their context lines, step descriptions, captions — and leaves out table cells (data; a table is held to `table.rows.max` rows) and a component's step numerals (\"01\", \"02\").";
const SHIPPED = KB_RECIPES.filter((r) => (RECIPE_IDS as readonly string[]).includes(r.id));
const RECIPES = SHIPPED.map((r) => r.id);
const show = (v: unknown): string => (Array.isArray(v) ? `${v[0]}–${v[1]}` : typeof v === "boolean" ? (v ? "yes" : "no") : String(v));
const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
const head = (cells: string[]) => [row(cells), row(cells.map(() => "---"))];

/** How many slides a minute the recipe's pace gives (r6 A3: the count was seen only once a theme was set); read decks are
 * sized by findings. */
const perMinute = (s: number) => String(Math.round((60 / s) * 10) / 10);
const lengthLine = (id: string) => {
  if (scaleOf(id) === "read") return [];
  const [lo, hi] = pair("pace.secondsPerSlide", id);
  return [`- Length: aim ${perMinute(num("pace.aim", id))} slide${num("pace.aim", id) === 60 ? "" : "s"} a minute of talk (${perMinute(hi)} for an audience that needs a slower pace, ${perMinute(lo)} at most), a step run once; \`outline\` says the count for your \`minutes\` once they are set.`];
};
/** What one line of a content title holds at the recipe's largest title size, in its widest theme face (r6 C6: no budget
 * for a 56px title, found by trial). */
const titleLine = (id: string, themes: string[]) => {
  const size = roleFace("title", scaleOf(id), true).size[1], least = roleFace("title", scaleOf(id), true).size[0];
  const fit = (sample: string) => Math.min(...themes.map((t) => { const theme = presetTheme(t as ThemeId); return Math.floor((1120 * 0.94) / (textAdvance(sample, runAdvances({ text: "", font: "heading", size }, theme)) * size / [...sample].length)); }));
  return `- Titles: one line at ${size}px holds about ${fit("도서관 이용이 한 해에 크게 늘었습니다")} Hangul characters, spaces included (${fit("Library visits grew in every branch this year")} Latin); a longer one takes two lines (break it yourself) or steps down, to ${least}px at least.`;
};

export function renderNumbers(): string {
  const entries = Object.entries(RULES);
  const keyed = (v: unknown) => typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).some((k) => RECIPES.includes(k));
  const perRecipe = entries.filter(([, r]) => keyed(r.value));
  const plain = entries.filter(([, r]) => !keyed(r.value));
  const recipeRow = ([k, r]: (typeof entries)[number]) => {
    const v = r.value as Record<string, unknown>;
    return row([`\`${k}\``, ...RECIPES.map((id) => (Object.hasOwn(v, id) ? show(v[id]) : "–")), r.unit]);
  };
  const face = (f: { size: number[]; weight: number; lineHeight: number; tracking: number; font?: string; caps?: boolean }, heading: boolean) =>
    `${show(f.size)} · ${heading ? "theme weight" : f.weight} · ${f.lineHeight} · ${f.tracking}${f.caps ? " caps" : ""}`;
  const HEADING = new Set(["hero", "display", "statement", "title"]);
  return [
    "# Numbers",
    "",
    "Generated from the app's `src/kb/rules.json`, `type-scale.json` and `recipes.json` (`npm run gen:kb`); do not edit by hand. The prose cites these as `` `key` `` (a rule) or `key.<recipe>` (that recipe's entry).",
    "",
    `Words (unit "words"): ${WORD_UNIT}`,
    "",
    "## Per recipe",
    "",
    "\"–\": the rule does not apply to that recipe. A deck without a recipe uses the `none` column where a rule has one (see the next table), else today's defaults.",
    "",
    ...head(["key", ...RECIPES, "unit"]),
    ...perRecipe.map(recipeRow),
    "",
    "## Fixed values and bands",
    "",
    ...head(["key", "value", "unit"]),
    ...plain.map(([k, r]) => {
      const v = r.value;
      const shown = typeof v === "object" && !Array.isArray(v) ? Object.entries(v).map(([b, x]) => `${b} ${show(x)}`).join(", ") : show(v);
      return row([`\`${k}\``, shown, r.unit]);
    }),
    ...perRecipe.filter(([, r]) => Object.hasOwn(r.value as object, "none")).length ? [
      "",
      "Decks without a recipe: " + perRecipe.filter(([, r]) => Object.hasOwn(r.value as object, "none")).map(([k, r]) => `\`${k}\` ${show((r.value as Record<string, unknown>).none)}`).join(", ") + ".",
    ] : [],
    "",
    "## Type scales",
    "",
    `Recipe → scale: ${Object.entries(TYPE_SCALE.recipeScale).filter(([r]) => RECIPES.includes(r)).map(([r, s]) => `${r} ${s}`).join(", ")}; no recipe: talk. Cells: size px · weight · line height · tracking (em/1000). Heading-font roles (hero, display, statement, title) take the theme's heading weights. Component slots set these for you; the fitter steps a slot down inside its role's range.`,
    "",
    ...SCALE_IDS.flatMap((s) => [
      `### ${s}`,
      "",
      ...head(["role", "Latin", "Hangul", "use"]),
      ...Object.entries(TYPE_SCALE.scales[s].roles).map(([role, f]) => row([role, face(f.latin, HEADING.has(role)), face(f.hangul, HEADING.has(role)), TYPE_SCALE.roles[role] ?? ""])),
      "",
    ]),
    "## Recipes",
    "",
    ...SHIPPED.flatMap((r) => [
      `### ${r.id}`,
      "",
      `${r.use}. Scale ${TYPE_SCALE.recipeScale[r.id] ?? "talk"}; themes ${r.themes.filter((t) => (THEME_IDS as string[]).includes(t)).join(", ")}; mix statement ${r.mix.statement} / evidence ${r.mix.evidence} / breather ${r.mix.breather}.`,
      "",
      // Layouts that ship in a later phase (id*) are left out until they exist.
      ...r.beats.map((b) => `- \`${b.id}\`${b.repeat ? " (repeats per section)" : ""} ${b.min}–${b.max}: ${b.layouts.filter((l) => !l.endsWith("*")).map((l) => `\`${l}\``).join(", ") || "(none yet)"}${b.note ? ` — ${b.note}` : ""}`),
      ...lengthLine(r.id),
      titleLine(r.id, r.themes.filter((t) => (THEME_IDS as string[]).includes(t))),
      `- Motion: transition ${r.motion.transition.effect}${r.motion.transition.duration ? ` ${r.motion.transition.duration} ms` : ""}${r.motion.transition.sectionEffect ? `, into sections ${r.motion.transition.sectionEffect}` : ""}; builds ${r.motion.builds}${r.motion.note ? ` (${r.motion.note})` : ""}.`,
      `- Furniture: page numbers ${show(r.furniture.pageNumber)}, section label ${show(r.furniture.sectionLabel)}, deck mark ${show(r.furniture.deckMark)}, source ${r.furniture.source}.`,
      `- Backgrounds: ${r.background.states} (${r.background.note}).`,
      "",
    ]),
  ].join("\n");
}
