// The design knowledge base's file formats (src/kb/*.json), which index.ts parses the files with.
import { z } from "zod";

const Pair = z.tuple([z.number(), z.number()]);
const Leaf = z.union([z.number(), z.boolean(), z.string(), Pair]);

const RuleSchema = z.strictObject({
  value: z.union([z.number(), z.boolean(), Pair, z.record(z.string(), Leaf)])
    .describe("A number, a flag, a [min, max] pair, or an object keyed by recipe or band. \"none\" is a deck without a recipe."),
  unit: z.enum(["px", "words", "count", "ratio", "opacity", "percent-of-height", "percent-of-width", "percent-of-area", "contrast", "em/1000", "line-height", "ms", "seconds", "flag", "mode", "luminance"]),
  enforcedBy: z.array(z.string().regex(/^(lint:[a-z-]+|fitter|recipes|skill|themes-test)$/)).min(1)
    .describe("lint:<rule id>, fitter (component sizing), recipes (outline guidance), skill (agent guidance only), themes-test"),
  status: z.enum(["existing", "changed", "proposed"]).describe("existing: the app uses exactly this value; changed: it uses another today (note says which); proposed: not in the app yet"),
  source: z.string().min(3).describe("Where the value comes from: study section and source id"),
  confidence: z.enum(["measured", "estimated", "convention"]),
  note: z.string().optional(),
});
export const RulesFileSchema = z.strictObject({
  version: z.literal(1),
  rules: z.record(z.string().regex(/^[a-z0-9]+(\.[a-zA-Z0-9-]+)+$/), RuleSchema).describe("Flat map of dotted keys; md files cite them as `key` or `key.<recipe>`"),
}).meta({ title: "Colabo design rules (numeric thresholds)" });

const Face = z.strictObject({
  size: z.tuple([z.number().min(8).max(400), z.number().min(8).max(400)]).describe("[min, max] px on 1280×720; the fitter's ladder stays inside it"),
  weight: z.number().int().min(100).max(900).multipleOf(100).describe("Body-font roles only; heading-font roles take the theme's heading weights"),
  lineHeight: z.number().min(0.8).max(2.5),
  tracking: z.number().min(-100).max(300).describe("em/1000, the app's Run.tracking unit"),
  font: z.enum(["heading", "body", "mono"]).optional(),
  caps: z.boolean().optional(),
});
const ScaleSchema = z.strictObject({
  source: z.string(),
  roles: z.record(z.string(), z.strictObject({ latin: Face, hangul: Face })),
});
export const SCALE_IDS = ["show", "talk", "read"] as const;
export const TypeScaleFileSchema = z.strictObject({
  version: z.literal(1),
  roles: z.record(z.string(), z.string()).describe("Role id → what it is for"),
  recipeScale: z.record(z.string(), z.enum(SCALE_IDS)).describe("Recipe id → scale; a deck without a recipe is talk"),
  scales: z.strictObject({ show: ScaleSchema, talk: ScaleSchema, read: ScaleSchema }),
}).meta({ title: "Colabo type roles per recipe scale" });

const Effect = z.enum(["none", "fade", "push", "wipe", "morph"]);
const RecipeSchema = z.strictObject({
  id: z.string().regex(/^[a-z]+$/),
  use: z.string(),
  themes: z.array(z.string()).min(1).describe("Theme ids, first = default"),
  mix: z.strictObject({ statement: z.number(), evidence: z.number(), breather: z.number() })
    .describe("Target share of slide kinds (0–1, sums to 1): statement = one claim/number/name; evidence = chart, table, screen, comparison; breather = image, section, quote"),
  beats: z.array(z.strictObject({
    id: z.string().regex(/^[a-z-]+$/),
    layouts: z.array(z.string().regex(/^[a-z0-9-]+$/)).min(1).describe("Component ids"),
    min: z.number().int().min(0),
    max: z.number().int().min(1),
    repeat: z.boolean().optional().describe("This beat and the ones after it up to the next non-repeat beat repeat once per section"),
    note: z.string().optional(),
  })).min(2),
  motion: z.strictObject({
    transition: z.strictObject({ effect: Effect, duration: z.number().int(), sectionEffect: Effect.optional() }),
    builds: z.enum(["none", "sparing", "speaking-order"]),
    note: z.string().optional(),
  }),
  furniture: z.strictObject({ pageNumber: z.boolean(), sectionLabel: z.boolean(), deckMark: z.boolean(), source: z.enum(["required", "when-data", "notes", "never"]).describe("notes: sources go in the speaker notes, never on the slide") }),
  background: z.strictObject({ states: z.number().int().min(1).max(4), note: z.string() }),
});
export const RecipesFileSchema = z.strictObject({ version: z.literal(1), recipes: z.array(RecipeSchema).min(1) })
  .meta({ title: "Colabo deck recipes" });
export type KbRecipe = z.infer<typeof RecipeSchema>;
