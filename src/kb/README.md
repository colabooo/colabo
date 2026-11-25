# Colabo design knowledge base

The small set of files that make Colabo's decks come out the same way every time.
- **Prose** tells the agent what to do.
- **JSON** holds every number, so code (lint, the component fitter, recipes, theme tests) enforces the same values the prose cites.
- **Evidence** is in the study (plan repo research/2026-11-20-keynote-and-ir-deck-study.md). How it is wired into the app, and why, is in the plan repo's specs/design-system.md, section 13 (지식 베이스).

The JSON and this page live in `src/kb/`; the prose the agent reads ships inside the skills (`colabo install` copies each skill's `kb/` folder; the files are compiled into the binary like the skills). Code reads the JSON through `src/kb/index.ts` (`rule`, `num`, `pair`, `flag`, `mode`, `face`, `roleLadder`, and `readingFloor`: the smallest size a text may take by what it is, shared by the component fitter and lint small-text).

## Files

| File | What it is | Read by | App path |
|---|---|---|---|
| `README.md` | This page | People | `src/kb/README.md` |
| `principles.md` | The rules, short and imperative, each with a reason and a key | Agent (colabo-design skill links it) | `skills/colabo-design/kb/principles.md` |
| `layouts.md` | Content shape → layout id, slot limits, common misuse | Agent (layout choice); kb test (ids, slots, limits) | `skills/colabo-design/kb/layouts.md` |
| `recipes/<id>.md` | One page per deck type, same headings in each | Agent (colabo-deck skill links the one for the chosen recipe) | `skills/colabo-deck/kb/recipes/<id>.md` |
| `checklist.md` | Yes/no review list, each line with the lint rule that checks it, if any | Agent final pass; human review | `skills/colabo-deck/kb/checklist.md` |
| `references.md` | Index of sources | People | `src/kb/references.md` |
| `rules.json` | Numeric thresholds with `source` and `confidence` | `src/lint/rules.ts`, component fitter (`core/components.ts`), `core/recipes.ts`, generated `numbers.md` | `src/kb/` |
| `recipes.json` | Recipes as data: beats, allowed layouts, mix, motion, furniture, themes | `core/recipes.ts`, `outline` guidance, MCP `apply` description, lint | `src/kb/` |
| `type-scale.json` | Role → size, weight, line height, tracking, per scale (show / talk / read), Latin and Hangul | Component fitter, slot fill rules, generated `numbers.md` | `src/kb/` |

Generated file: `skills/colabo-design/kb/numbers.md` (from `rules.json`, `type-scale.json` and `recipes.json`, by `src/kb/numbers.ts`). The agent cannot read JSON inside an installed skill, so it reads `numbers.md`. `npm run gen:kb` rewrites it; `src/kb/kb.test.ts` fails when the committed copy is stale.

## Which file owns which fact

- **Numbers** live only in `rules.json` (thresholds, budgets, ratios, flags per recipe) and `type-scale.json` (type roles). Markdown cites them as `` `key` `` and never restates a different number.
  - A key followed by a recipe or band name means that entry of the value object. For example, `words.max.keynote` is the `keynote` entry of `words.max`.
- **Per-recipe structure** lives only in `recipes.json`: beats, layouts per beat, mix, motion defaults, furniture, background states, theme shortlist. `recipes/<id>.md` explains it and gives reasons.
- **Slot limits** (characters and lines per slot) live in the component definitions (`limits` in `core/components.ts`). `layouts.md` gives them to the agent, and the kb test compares the two.
- **Theme tokens** live in `core/themes.ts`.
- **Rules (the prose)** live in `principles.md`. Recipe files and the checklist refer to principles instead of rewording them.
- **Sources** live in `references.md` (index) and the study doc (observations).

## JSON conventions

- **Validation.** Each JSON file is parsed with its zod schema in `src/kb/schema.ts`: by `src/kb/index.ts` when the app starts, and by the kb test.
- **Rule fields.** Every rule in `rules.json` carries:
  - `value`: a number, a pair, a flag, or an object keyed by recipe or band (its entries may also be words, unit `mode`). In a per-recipe object, `none` is the value for a deck without a recipe.
  - `unit`.
  - `enforcedBy`: `lint:<id>`, `fitter`, `recipes`, `skill` or `themes-test`.
  - `status`: `existing` (the app already uses this exact value), `changed` (the app uses something else today, said in `note`) or `proposed`.
  - `source`: where the value comes from (a study section and source id, a skill, a standard, or the test round that showed it).
  - `confidence`: `measured`, `estimated` or `convention`.

## Adding something

- **A reference.** Follow the steps at the end of `references.md`. Observations go in a dated study doc, never in these files.
- **A rule.**
  1. Add the number to `rules.json` with `source`, `confidence` and `enforcedBy`.
  2. Add the imperative line to `principles.md` with its reason and `→ key`.
  3. If code should enforce it, add the lint rule or fitter use and a checklist line.
  4. Run the kb test. It checks that every key the skills' `kb/` pages cite exists, that every `enforcedBy` lint id exists in `src/lint/rules.ts`, that every layout and theme id exists, and that the files parse. Then run `npm run gen:kb`.
- **A recipe.** Add an entry to `recipes.json` and to `type-scale.json#recipeScale`, and its value to the per-recipe rules in `rules.json`. Then write a `recipes/<id>.md` with the same headings as the others: Use when, Sequence, Pacing and mix, Words, Layouts by beat, Themes, Open and close, Motion, Do / Don't. Add the id to `RECIPE_IDS` in `core/model.ts`, its name and use to `i18n.ts` (`recipe.<id>`, `recipe.<id>.use`), its row to the recipe table in colabo-deck's `SKILL.md`, its page to `src-tauri/src/install.rs` and its id to the instructions in `src-tauri/src/mcp.rs`.
- **A layout.** Add its row to `layouts.md`, list it in the recipes that use it, and add it to the component registry with its slots' type `roles` (their sizes come from `type-scale.json`). Add its id to the Components popover (`GROUPS` in `editor/ComponentsMenu.tsx`) and its name to `i18n.ts` (`component.<id>`).

## What nothing here may do

These files describe general patterns observed across many companies' decks. They must not copy or imitate any company's artwork, logos, product imagery, characters, wording, exact compositions, signature gradients, colour pairings or proprietary typefaces. Theme names and palettes are Colabo's own and are not named after any company or event. When a principle cites a source, it cites it as evidence for a pattern, not as a look to reproduce.
