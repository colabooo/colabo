# Colabo design knowledge base

The small set of files that make Colabo's decks come out the same way every time.
- **Prose** tells the agent what to do.
- **JSON** holds every number, so code (lint, the component fitter, recipes, theme tests) enforces the same values the prose cites.
- **Evidence** is in the study (plan repo research/2026-11-20-keynote-and-ir-deck-study.md). The plan for wiring it into the app is spec v3 §5 (plan repo specs/2026-11-20-design-system-v3.md).

The JSON and this page live in `src/kb/`; the prose the agent reads ships inside the skills (`colabo install` copies each skill's `kb/` folder; the files are compiled into the binary like the skills). Code reads the JSON through `src/kb/index.ts` (`rule`, `num`, `pair`, `flag`, `face`, `roleLadder`, and `readingFloor`: the smallest size a text may take by what it is, shared by the component fitter and lint small-text).

## Files

| File | What it is | Read by | App path |
|---|---|---|---|
| `README.md` | This page | People | `src/kb/README.md` |
| `principles.md` | The rules, short and imperative, each with a reason and a key | Agent (colabo-design skill links it) | `skills/colabo-design/kb/principles.md` |
| `layouts.md` | Content shape → layout id, slot limits, common misuse | Agent (layout choice); kb test (ids) | `skills/colabo-design/kb/layouts.md` |
| `recipes/<id>.md` | One page per deck type, same headings in each | Agent (colabo-deck skill links the one for the chosen recipe) | `skills/colabo-deck/kb/recipes/<id>.md` |
| `checklist.md` | Yes/no review list, each line mapped to a lint rule | Agent final pass; human review | `skills/colabo-deck/kb/checklist.md` |
| `references.md` | Index of sources | People | `src/kb/references.md` |
| `rules.json` + `rules.schema.json` | Numeric thresholds with `source` and `confidence` | `src/lint/rules.ts`, component fitter (`core/components.ts`), `core/recipes.ts`, generated `numbers.md` | `src/kb/` |
| `recipes.json` + `recipes.schema.json` | Recipes as data: beats, allowed layouts, mix, motion, furniture, themes | `core/recipes.ts` (replaces the hand-written `RECIPES`), `outline` guidance, MCP `apply` description, lint | `src/kb/` |
| `type-scale.json` + `type-scale.schema.json` | Role → size, weight, line height, tracking, per scale (show / talk / read), Latin and Hangul | Component fitter, slot fill rules, generated `numbers.md` | `src/kb/` |
| `themes.json` + `themes.schema.json` | New and changed theme tokens in the `THEMES` shape, each with the `phase` that ships it | `kb.test.ts` checks them against `core/themes.ts` once their phase is closed (`themes.ts` owns the values from then on) | `src/kb/` |

Generated files: `skills/colabo-design/kb/numbers.md` (from `rules.json`, `type-scale.json` and `recipes.json`, by `src/kb/numbers.ts`) and every `*.schema.json` (from `src/kb/schema.ts`). The agent cannot read JSON inside an installed skill, so it reads `numbers.md`. `npm run gen:kb` rewrites them; `src/kb/kb.test.ts` fails when a committed copy is stale. `open-phase.json` lists the spec v3 phases not shipped yet and which layouts (`id*` in recipes.json), lint rules and themes wait for them.

## Which file owns which fact

- **Numbers** live only in `rules.json` (thresholds, budgets, ratios, flags per recipe) and `type-scale.json` (type roles). Markdown cites them as `` `key` `` or `` `rules.json#key` `` and never restates a different number.
  - A key followed by a recipe or band name means that entry of the value object. For example, `words.max.keynote` is the `keynote` entry of `words.max`.
- **Per-recipe structure** lives only in `recipes.json`: beats, layouts per beat, mix, motion defaults, furniture, background states, theme shortlist. `recipes/<id>.md` explains it and gives reasons, and cites it as `recipes.json#<id>.<field>`.
- **Slot limits** (characters and lines per slot) live in `layouts.md` until phase V3-2. They then move next to `fit` in the component definitions, and the kb test compares them.
- **Theme tokens** for new and changed themes live in `themes.json` until they are merged into `core/themes.ts`. From then on `themes.ts` owns them, and a test checks the two agree for every id in `themes.json`.
- **Rules (the prose)** live in `principles.md`. Recipe files and the checklist refer to principles instead of rewording them.
- **Sources** live in `references.md` (index) and the study doc (observations).

## JSON conventions

- **Validation.** Each JSON file is validated by its `*.schema.json` (JSON Schema 2020-12). In the app, the schemas are generated from zod definitions in `src/kb/schema.ts` (`z.toJSONSchema`), so there is one definition and no new dependency.
- **Rule fields.** Every rule in `rules.json` carries:
  - `value`: a number, a pair, a flag, or an object keyed by recipe or band. In a per-recipe object, `none` is the value for a deck without a recipe.
  - `unit`.
  - `enforcedBy`: `lint:<id>`, `fitter`, `recipes`, `skill` or `themes-test`.
  - `status`: `existing` (the app already uses this exact value), `changed` (the app uses something else today, said in `note`) or `proposed`.
  - `source`: a study section and source id.
  - `confidence`: `measured`, `estimated` or `convention`.
  - `phase` (optional): the spec v3 phase that ships it.
- **Layout ids.** An id in `recipes.json` that ends in `*` is proposed and not yet in the component registry (NEW in `layouts.md`). The kb test allows `*` ids only while their phase is open (`open-phase.json`). Once the component exists, the `*` and the open-phase entry go.

## Adding something

- **A reference.** Follow the steps at the end of `references.md`. Observations go in a dated study doc, never in these files.
- **A rule.**
  1. Add the number to `rules.json` with `source`, `confidence` and `enforcedBy`.
  2. Add the imperative line to `principles.md` with its reason and `→ key`.
  3. If code should enforce it, add the lint rule or fitter use and a checklist line.
  4. Run the kb test. It checks that every key cited in Markdown exists, that every `enforcedBy` lint id exists in `src/lint/rules.ts`, that every layout id exists, and that the schemas validate.
- **A recipe.** Add an entry to `recipes.json` and to `type-scale.json#recipeScale`, then write a `recipes/<id>.md` with the same headings as the others: Use when, Sequence, Pacing and mix, Words, Layouts by beat, Themes, Open and close, Motion, Do / Don't. Add the id to `RECIPE_IDS` in `core/model.ts`.
- **A layout.** Add its row to `layouts.md` (marked NEW until it ships), list it in the recipes that use it, and add it to the component registry with its `fit` ladder taken from `type-scale.json`.

## What nothing here may do

These files describe general patterns observed across many companies' decks. They must not copy or imitate any company's artwork, logos, product imagery, characters, wording, exact compositions, signature gradients, colour pairings or proprietary typefaces. Theme names and palettes are Colabo's own and are not named after any company or event. When a principle cites a source, it cites it as evidence for a pattern, not as a look to reproduce.
