// The knowledge base as code reads it. Lint, the component fitter, recipes and outline take every number from here;
// kb.test.ts checks the files against their schemas, the registry and the prose that cites them.
import rulesJson from "./rules.json";
import recipesJson from "./recipes.json";
import scaleJson from "./type-scale.json";
import { RecipesFileSchema, RulesFileSchema, TypeScaleFileSchema, type SCALE_IDS } from "./schema";

export const RULES = RulesFileSchema.parse(rulesJson).rules;
export const KB_RECIPES = RecipesFileSchema.parse(recipesJson).recipes;
export const TYPE_SCALE = TypeScaleFileSchema.parse(scaleJson);
export type ScaleId = (typeof SCALE_IDS)[number];

type Leaf = number | boolean | string | [number, number];
/** A rule's value for `recipe` ("none" for a deck without one): the recipe's entry of a per-recipe value, else the
 * "none" entry, else the value itself. Throws on a key rules.json lacks, so code and config cannot drift silently. */
export function rule(key: string, recipe?: string): Leaf {
  const r = RULES[key];
  if (!r) throw new Error(`rules.json has no '${key}'`);
  const v = r.value;
  if (typeof v !== "object" || Array.isArray(v)) return v;
  const k = recipe ?? "none";
  if (Object.hasOwn(v, k)) return v[k];
  if (Object.hasOwn(v, "none")) return v.none;
  throw new Error(`rules.json '${key}' has no entry for '${k}'`);
}
const typed = <T>(key: string, recipe: string | undefined, check: (v: Leaf) => boolean, what: string): T => {
  const v = rule(key, recipe);
  if (!check(v)) throw new Error(`rules.json '${key}' (${recipe ?? "none"}) is not ${what}`);
  return v as T;
};
export const num = (key: string, recipe?: string) => typed<number>(key, recipe, (v) => typeof v === "number", "a number");
export const pair = (key: string, recipe?: string) => typed<[number, number]>(key, recipe, Array.isArray, "a pair");
export const flag = (key: string, recipe?: string) => typed<boolean>(key, recipe, (v) => typeof v === "boolean", "a flag");
export const mode = <T extends string>(key: string, recipe?: string) => typed<T>(key, recipe, (v) => typeof v === "string", "a mode");
/** Whether a per-recipe rule names `recipe` (rules listing only some recipes leave the rest exempt). */
export const covers = (key: string, recipe: string | undefined) => {
  const v = RULES[key]?.value;
  return !!recipe && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, recipe);
};

/** The type scale a recipe uses; a deck without a recipe is talk (the scale every component was drawn in). */
export const scaleOf = (recipe: string | undefined): ScaleId => (recipe && TYPE_SCALE.recipeScale[recipe]) || "talk";
export type Face = (typeof TYPE_SCALE.scales.show.roles)[string]["latin"];
/** A role's face in a scale, Latin or Hangul. */
export function face(role: string, scale: ScaleId, hangul: boolean): Face {
  const r = TYPE_SCALE.scales[scale].roles[role];
  if (!r) throw new Error(`type-scale.json has no role '${role}'`);
  return hangul ? r.hangul : r.latin;
}
/** The fitter's sizes (px), largest first; a role's ladder is the steps inside its [min, max]. */
export const LADDER = [280, 240, 200, 160, 128, 112, 96, 88, 80, 72, 64, 56, 48, 44, 40, 36, 32, 28, 24, 22, 20, 18, 16, 14];
export function roleLadder(role: string, scale: ScaleId, hangul: boolean): number[] {
  const [lo, hi] = face(role, scale, hangul).size;
  return [...new Set([hi, ...LADDER.filter((s) => s >= lo && s <= hi), lo])].sort((a, b) => b - a);
}

/** The Hangul line-height band of text at `size` px (rules.json ko.lineHeight.min): display from 72px, statement
 * 56–71, title 32–55, body below. */
export const koBand = (size: number): "display" | "statement" | "title" | "body" => (size >= 72 ? "display" : size >= 56 ? "statement" : size >= 32 ? "title" : "body");

/** How a text is read in a shown or talk deck: a supporting line (under a statement or a hero number), a kicker (a
 * label over a heading, a cover's label, a URL), other reading text, or small by design (furniture, credits, sources,
 * units, axis text). */
export type Reading = "support" | "kicker" | "read" | "small";
/** A type role's reading: the lead role is the supporting line, the label role a kicker, caption and data small. */
export const readingOfRole = (role: string): Reading => (role === "lead" ? "support" : role === "label" ? "kicker" : role === "caption" || role === "data" ? "small" : "read");
/** The smallest size (px) a text may take in `recipe` (rules.json type.support.min, type.kicker.min, type.body.min, and
 * type.caption.min for small text); 0 in read decks and decks without a recipe, which keep their dense scale. The
 * components' fitter and lint small-text both take it from here. */
export function readingFloor(recipe: string | undefined, reading: Reading): number {
  if (!recipe || scaleOf(recipe) === "read") return 0;
  return num(reading === "support" ? "type.support.min" : reading === "kicker" ? "type.kicker.min" : reading === "read" ? "type.body.min" : "type.caption.min", recipe);
}
