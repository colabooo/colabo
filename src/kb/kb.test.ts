// The knowledge base holds together: its files parse, the committed schemas and numbers page are current, every
// layout, lint rule, key and theme it names exists, and the prose cites only what the JSON holds. `npm run gen:kb`
// rewrites the generated files.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BUILTIN_COMPONENTS, imageSlotsOf, slotsOf } from "../core/components";
import { RECIPE_IDS } from "../core/model";
import { MIX_CLASS } from "../core/recipes";
import { THEMES } from "../core/themes";
import { RULE_IDS } from "../lint/rules";
import { KB_RECIPES, RULES, TYPE_SCALE, face, koBand, num } from "./index";
import { renderNumbers } from "./numbers";
import { OpenPhaseSchema, RecipesFileSchema, RulesFileSchema, ThemesFileSchema, TypeScaleFileSchema } from "./schema";
import openJson from "./open-phase.json";
import themesJson from "./themes.json";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const OPEN = OpenPhaseSchema.parse(openJson);
const isOpen = (phase: string | undefined) => !!phase && OPEN.open.includes(phase);
const LAYOUTS = new Set(BUILTIN_COMPONENTS.map((c) => c.id));
const LINT = new Set<string>(RULE_IDS);
const SCALES = ["talk", "show", "read"] as const;
const PROSE = [
  "skills/colabo-design/kb/principles.md", "skills/colabo-design/kb/layouts.md", "skills/colabo-deck/kb/checklist.md",
  ...readdirSync(new URL("skills/colabo-deck/kb/recipes/", root)).map((f) => `skills/colabo-deck/kb/recipes/${f}`),
];

describe("design knowledge base", () => {
  it("every file parses against its schema", () => {
    for (const [file, schema] of [["rules", RulesFileSchema], ["recipes", RecipesFileSchema], ["type-scale", TypeScaleFileSchema], ["themes", ThemesFileSchema]] as const)
      expect(schema.safeParse(JSON.parse(read(`src/kb/${file}.json`))).error, file).toBeUndefined();
  });

  it("the committed JSON Schemas and numbers.md are generated from the code", async () => {
    for (const [file, schema] of [["rules", RulesFileSchema], ["recipes", RecipesFileSchema], ["type-scale", TypeScaleFileSchema], ["themes", ThemesFileSchema], ["open-phase", OpenPhaseSchema]] as const)
      await expect(JSON.stringify(z.toJSONSchema(schema), null, 2) + "\n").toMatchFileSnapshot(`./${file}.schema.json`, "stale schema: run `npm run gen:kb`");
    await expect(renderNumbers() + "\n").toMatchFileSnapshot("../../skills/colabo-design/kb/numbers.md", "stale numbers.md: run `npm run gen:kb`");
  });

  it("recipes are the app's recipes, each with a type scale", () => {
    // New recipes ship in V3-1.
    expect(KB_RECIPES.filter((r) => r.status !== "new" || !isOpen("V3-1")).map((r) => r.id).sort()).toEqual([...RECIPE_IDS].sort());
    for (const r of KB_RECIPES) {
      expect(TYPE_SCALE.recipeScale[r.id], r.id).toBeDefined();
      expect(RULES[r.density.wordsKey.replace(/\.[a-z]+$/, "")], r.density.wordsKey).toBeDefined();
      expect(Math.abs(r.mix.statement + r.mix.evidence + r.mix.breather - 1), r.id).toBeLessThan(1e-9);
    }
  });

  it("every layout a recipe names is in the registry, or marked * while its phase is open", () => {
    const layoutsMd = read("skills/colabo-design/kb/layouts.md");
    for (const r of KB_RECIPES) for (const b of r.beats) for (const id of b.layouts) {
      const bare = id.replace(/\*$/, "");
      if (id.endsWith("*")) {
        expect(LAYOUTS.has(bare), `${r.id}.${b.id}: ${bare} exists now; drop its * and its open-phase entry`).toBe(false);
        expect(isOpen(OPEN.layouts[bare]), `${r.id}.${b.id}: ${id} has no open phase in open-phase.json`).toBe(true);
        expect(layoutsMd.includes(`\`${bare}\` **NEW**`), `${bare} is not marked NEW in layouts.md`).toBe(true);
      } else expect(LAYOUTS.has(id), `${r.id}.${b.id}: no component '${id}'`).toBe(true);
    }
    for (const id of Object.keys(OPEN.layouts)) expect(LAYOUTS.has(id), `${id} shipped; remove it from open-phase.json`).toBe(false);
  });

  it("layouts.md names only components that exist or are marked NEW", () => {
    const md = read("skills/colabo-design/kb/layouts.md");
    for (const [, id, flag] of md.matchAll(/^\| [^|]+ \| `([a-z0-9-]+)`( \*\*NEW\*\*)?/gm))
      expect(flag ? !LAYOUTS.has(id) && id in OPEN.layouts : LAYOUTS.has(id) || id in OPEN.layouts, `layouts.md: ${id}${flag ?? ""}`).toBe(true);
  });

  it("slot limits in layouts.md are the components' limits", () => {
    const md = read("skills/colabo-design/kb/layouts.md");
    for (const c of BUILTIN_COMPONENTS.filter((c) => c.limits)) {
      const row = md.split("\n").find((l) => l.startsWith("| ") && l.split(" | ")[1]?.startsWith(`\`${c.id}\``));
      expect(row, `layouts.md has no row for ${c.id}`).toBeDefined();
      const cited = Object.fromEntries(row!.split(" | ")[2].split(" · ").flatMap((piece) => {
        const m = /^(?:optional )?`([a-z0-9.-]+)` ([^·]*)/.exec(piece.trim()), n = m && /(\d+) \/ (\d+)(?:[^,(]*, (\d+))?/.exec(m[2]);
        return m && n ? [[m[1], n.slice(1).filter(Boolean).map(Number)]] : [];
      }));
      expect(cited, c.id).toEqual(c.limits);
    }
  });

  it("layouts.md documents every component's slots, image slots and required slots, and names no slot that does not exist", () => {
    const md = read("skills/colabo-design/kb/layouts.md");
    // A slot as the page writes it ("item-1..7", "item-n-body", "q1..4", "mark-n-n") or as a component names it ("item-3").
    const fam = (t: string) => t.replace(/\d+\.\.\d+/g, "#").replace(/-n(?=-|$)/g, "-#").replace(/\d+/g, "#");
    const VALUES = new Set(["inset"]); // option values written in the slot column
    const rows = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Content shape") && !l.startsWith("|---")).map((l) => l.split(" | "));
    const ticks = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    for (const c of BUILTIN_COMPONENTS) {
      const mine = rows.filter((r) => ticks(r[1] ?? "").includes(c.id));
      expect(mine.length, `layouts.md has no row for ${c.id}`).toBeGreaterThan(0);
      const slots = [...SCALES].flatMap((sc) => [...slotsOf(c, sc), ...imageSlotsOf(c, sc)]).concat(Object.keys(c.aliases ?? {}));
      const written = new Set(mine.flatMap((r) => ticks(r[2] ?? "")).map(fam));
      for (const f of new Set(slots.map(fam))) expect(written.has(f), `layouts.md ${c.id}: slot ${f} is not documented`).toBe(true);
      const pieces = mine.flatMap((r) => (r[2] ?? "").split(" · "));
      for (const req of c.required ?? []) expect(pieces.some((p) => ticks(p).includes(req) || ticks(p).some((t) => fam(t) === fam(req) && /required/.test(p)) ? /required/.test(p) : false), `layouts.md ${c.id}: required slot ${req} is not marked (required)`).toBe(true);
    }
    // r3 C4: a numbered range in layouts.md ("name-1..6") is the most the row's components take (the family check above
    // reads "name-1..6" and "name-1…3" alike, so team-list's listing and its page disagreed unnoticed).
    for (const r of rows) {
      const ids = ticks(r[1] ?? "").filter((id) => LAYOUTS.has(id));
      if (!ids.length) continue;
      const most = new Map<string, number>();
      for (const id of ids) { const c = BUILTIN_COMPONENTS.find((x) => x.id === id)!; for (const s of [...SCALES].flatMap((sc) => [...slotsOf(c, sc), ...imageSlotsOf(c, sc)])) { const m = /^(.*?)(\d+)(.*)$/.exec(s); if (m) { const k = fam(s); most.set(k, Math.max(most.get(k) ?? 0, Number(m[2]))); } } }
      for (const [, slot, hi] of (r[2] ?? "").matchAll(/`([a-z-]*\d+\.\.(\d+)[a-z-]*)`/g)) expect(most.get(fam(slot)), `layouts.md row ${ids.join(", ")}: \`${slot}\` vs the components' slots`).toBe(Number(hi));
    }
    // Nothing documented that no component in its row has.
    for (const r of rows) {
      const ids = ticks(r[1] ?? "").filter((id) => LAYOUTS.has(id));
      if (!ids.length) continue;
      const known = new Set(ids.flatMap((id) => { const c = BUILTIN_COMPONENTS.find((x) => x.id === id)!; return [...SCALES].flatMap((sc) => [...slotsOf(c, sc), ...imageSlotsOf(c, sc)]).concat(Object.keys(c.aliases ?? {})); }).map(fam));
      for (const t of ticks(r[2] ?? "")) if (!t.includes(".") || /\d\.\.\d/.test(t)) if (!VALUES.has(t)) expect(known.has(fam(t)), `layouts.md row ${ids.join(", ")}: \`${t}\` is no slot of it`).toBe(true);
    }
  });

  it("every lint rule rules.json names exists, unless its phase is open", () => {
    for (const [key, r] of Object.entries(RULES)) for (const e of r.enforcedBy.filter((x) => x.startsWith("lint:"))) {
      const id = e.slice(5);
      if (LINT.has(id)) continue;
      expect(isOpen(OPEN.lint[id]), `${key}: lint '${id}' does not exist and has no open phase`).toBe(true);
      expect(r.status, `${key}: enforced by missing lint '${id}' yet marked existing`).not.toBe("existing");
    }
    for (const id of Object.keys(OPEN.lint)) expect(LINT.has(id), `lint ${id} shipped; remove it from open-phase.json`).toBe(false);
  });

  it("the prose cites only keys that resolve", () => {
    const PREFIX = new Set(Object.keys(RULES).map((k) => k.split(".")[0]));
    const resolves = (key: string) => {
      if (RULES[key]) return true;
      const cut = key.lastIndexOf(".");
      const v = cut > 0 && RULES[key.slice(0, cut)]?.value;
      return !!v && typeof v === "object" && !Array.isArray(v) && Object.hasOwn(v, key.slice(cut + 1));
    };
    const field = (path: string) => {
      const [id, ...rest] = path.split(".");
      let v: unknown = KB_RECIPES.find((r) => r.id === id);
      for (const k of rest) v = v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined;
      return v !== undefined;
    };
    for (const file of PROSE) {
      const text = read(file);
      for (const [, ref] of text.matchAll(/`([a-z0-9]+(?:\.[a-zA-Z0-9<>|-]+)+)`/g)) {
        if (ref.includes("<") || !PREFIX.has(ref.split(".")[0]) || /\.(json|md|ts)$/.test(ref)) continue;
        expect(resolves(ref.replace(/\.\*$/, "")) || ref.endsWith(".*"), `${file}: \`${ref}\``).toBe(true);
      }
      for (const [, path] of text.matchAll(/recipes\.json#([a-z]+(?:\.[a-zA-Z]+)*)/g)) if (!path.includes("<")) expect(field(path), `${file}: recipes.json#${path}`).toBe(true);
      for (const [, key] of text.matchAll(/rules\.json#([a-zA-Z0-9.-]+[a-zA-Z0-9])/g)) expect(resolves(key), `${file}: rules.json#${key}`).toBe(true);
    }
  });

  it("rules and the type scale agree", () => {
    for (const r of KB_RECIPES) {
      const s = TYPE_SCALE.recipeScale[r.id];
      const lo = (role: string) => Math.min(face(role, s, false).size[0], face(role, s, true).size[0]);
      const focal = (RULES["type.focal.min"].value as Record<string, number>)[r.id];
      const body = (RULES["type.body.min"].value as Record<string, number>)[r.id];
      // The smallest a focal slide may be is no more than the scale's smallest statement; main text likewise.
      expect(focal, `type.focal.min.${r.id}`).toBeLessThanOrEqual(lo("statement"));
      expect(body, `type.body.min.${r.id}`).toBeLessThanOrEqual(lo("body"));
      // Shown and talk decks (r1b): the supporting line is the lead role at its smallest, a kicker the label role at its
      // smallest, and both are at least the body minimum; components set those roles, lint holds text to these keys.
      if (s === "read") continue;
      const support = (RULES["type.support.min"].value as Record<string, number>)[r.id], kicker = (RULES["type.kicker.min"].value as Record<string, number>)[r.id];
      expect(support, `type.support.min.${r.id}`).toBe(lo("lead"));
      expect(kicker, `type.kicker.min.${r.id}`).toBe(lo("label"));
      expect(Math.min(support, kicker), r.id).toBeGreaterThanOrEqual(body);
    }
  });

  it("every multi-line Hangul role clears the lint floor of its size band (ko.lineHeight.min)", () => {
    // hero numbers, labels and chart data are one line.
    for (const [scale, sc] of Object.entries(TYPE_SCALE.scales)) for (const [role, f] of Object.entries(sc.roles)) {
      if (["hero", "label", "data"].includes(role)) continue;
      for (const size of f.hangul.size) expect(f.hangul.lineHeight, `${scale}.${role} at ${size}px`).toBeGreaterThanOrEqual(num("ko.lineHeight.min", koBand(size)));
    }
  });

  it("themes.json matches the shipped themes for every phase that is closed", () => {
    const file = ThemesFileSchema.parse(themesJson);
    for (const t of file.themes) {
      if (isOpen(t.phase)) continue;
      const shipped = THEMES.find((p) => p.id === t.id);
      expect(shipped, `theme ${t.id}`).toBeDefined();
      if (t.colors) expect(shipped!.colors, t.id).toEqual(t.colors);
      if (t.fonts) expect(shipped!.fonts, t.id).toEqual(t.fonts);
      // Gradients as THEMES ships them (themes.json adds a `use` note to each).
      if (t.gradients) expect("gradients" in shipped! && shipped.gradients, t.id).toEqual(Object.fromEntries(Object.entries(t.gradients).map(([k, { use: _, ...g }]) => [k, g])));
      if (t.status === "new") expect(shipped!.mood, t.id).toBe(t.mood);
    }
  });

  it("every skill file ships: install.rs compiles in each one under skills/", () => {
    const install = read("src-tauri/src/install.rs");
    const files = (dir: string): string[] => readdirSync(new URL(dir, root), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? files(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
    for (const f of files("skills/").filter((f) => f.endsWith(".md"))) expect(install.includes(`"../../${f}"`), `${f} is not in install.rs SKILLS`).toBe(true);
  });

  it("colabo-deck's recipe table names every recipe, and its mix classes only components that exist", () => {
    const deck = read("skills/colabo-deck/SKILL.md");
    const table = [...deck.matchAll(/^ {3}\| [^|]+ \| `([a-z]+)` \|/gm)].map((m) => m[1]);
    expect(new Set(table)).toEqual(new Set(RECIPE_IDS));
    const mix = /within ±0\.15; (statement: .*?); the cover/.exec(deck)?.[1] ?? "";
    const named = [...mix.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(10);
    for (const id of named) expect(LAYOUTS.has(id), id).toBe(true);
    // r3 C19: outline classes slides by the same lists (MIX_CLASS).
    const listed = (k: string) => [...(new RegExp(`${k}: (.*?);`).exec(mix)?.[1] ?? "").matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]).sort();
    for (const k of ["statement", "breather"]) expect(listed(k), k).toEqual(Object.entries(MIX_CLASS).filter(([, v]) => v === k).map(([id]) => id).sort());
  });

  it("skills point only at files that ship, and state the slide count in one place (r3 C18)", () => {
    const shipped = [...PROSE, "skills/colabo-deck/SKILL.md", "skills/colabo-design/SKILL.md", "skills/colabo-motion/SKILL.md"];
    for (const f of shipped) {
      const text = read(f);
      // The JSON files stay in the app; numbers.md is generated from them and ships.
      expect(text.match(/\b(rules|recipes|type-scale|themes)\.json\b/g), f).toBeNull();
      // A talk's length turned into a slide count ("a 20-minute talk is about 40–60 slides") is outline's job (pace.aim).
      expect(text.match(/\d+[- ]?(minute|분)[^.\n]*?\d+\s*[–-]\s*\d+\s*(slides|장)/gi), f).toBeNull();
    }
  });

  it("skills point at the knowledge base files they rely on", () => {
    for (const [skill, files] of [["colabo-design", ["kb/principles.md", "kb/layouts.md", "kb/numbers.md"]], ["colabo-deck", ["kb/checklist.md", "kb/recipes/"]]] as const) {
      const text = read(`skills/${skill}/SKILL.md`);
      for (const f of files) expect(text.includes(f), `${skill}/SKILL.md does not link ${f}`).toBe(true);
    }
  });

  // r4 (round 3's testers): one rule in one place, and no file saying the opposite.
  it("light or dark goes by the room alone, with one tie-breaker (A1)", () => {
    const deck = read("skills/colabo-deck/SKILL.md");
    expect(deck).toMatch(/Light or dark goes by the room, and only the room/);
    expect(deck).toMatch(/Tie-breaker: when you do not know whether the lights go down, take light/);
    for (const f of [...PROSE, "skills/colabo-deck/SKILL.md", "skills/colabo-design/SKILL.md"]) expect(read(f), f).not.toMatch(/subject is the dark itself/);
  });
  it("the second-line advice names the decks it is for and yields to a shown deck's word budget (A8)", () => {
    const design = read("skills/colabo-design/SKILL.md");
    expect(design).toMatch(/In a talk deck on a TV \(pitch, lesson, editorial\)[^.]*second line/);
    expect(design).toMatch(/In a shown deck \(keynote, launch\) the word budget wins/);
    expect(design).not.toMatch(/On a stage or a TV a row of short items still leaves air/);
  });
  it("the word budget says what it counts (B2): titles, head messages and context lines in; the bands, tables and numerals out", () => {
    for (const t of [read("skills/colabo-design/SKILL.md"), read("skills/colabo-design/kb/numbers.md")]) expect(t).toMatch(/head message/);
    expect(read("skills/colabo-design/SKILL.md")).toMatch(/except the head band and the foot line/);
  });
  it("photo credits, unnamed sources, pitch furniture, the ask first, a matrix without facts, the summary page and text roles are each said once (A3, A6, C10, C9, C4, B17, B13)", () => {
    const deck = read("skills/colabo-deck/SKILL.md"), pitch = read("skills/colabo-deck/kb/recipes/pitch.md"), layouts = read("skills/colabo-design/kb/layouts.md");
    expect(deck).toMatch(/takes `credit`/);
    expect(layouts).toMatch(/\*\*`credit`\*\*/);
    expect(deck).toMatch(/A figure the user cites without naming its source/);
    expect(pitch).toMatch(/`statement`, `statement-center` and `hero-stat` slides included/);
    expect(pitch).toMatch(/the ask goes first as well as last/);
    expect(pitch).toMatch(/do not mark a ● or – you were not given/);
    for (const r of ["report", "review", "ir"]) expect(read(`skills/colabo-deck/kb/recipes/${r}.md`), r).toMatch(/Figures and their reasons on one page/);
    expect(read("src/ai/tools.ts")).toMatch(/"role" on a text sets it in the deck's own style/);
  });
  // r6 (round 6's testers): what they looked for and did not find, or found said two ways.
  it("the slides a minute are known before a theme is set, and a title's characters a line (A3, C6)", () => {
    const numbers = read("skills/colabo-design/kb/numbers.md");
    expect(numbers.match(/^- Length: aim [\d.]+ slides? a minute of talk/gm)).toHaveLength(5);
    expect(numbers.match(/^- Titles: one line at \d+px holds about \d+ Hangul characters/gm)).toHaveLength(8);
    expect(read("skills/colabo-deck/SKILL.md")).toMatch(/the recipe's Length line in `kb\/numbers\.md`/);
  });
  it("where an estimate's arithmetic goes in a deck presented and then sent, one way (C14)", () => {
    const pitch = read("skills/colabo-deck/kb/recipes/pitch.md");
    expect(pitch).toMatch(/the arithmetic in short in the source line/);
    expect(pitch).not.toMatch(/with the arithmetic in the notes \(`before-after`/);
    expect(read("skills/colabo-deck/SKILL.md")).toMatch(/an estimate's arithmetic goes in short in its source line, in full in the notes/);
  });
  it("a pitch opens its sections on the panel, said in the recipe file and its beats (C4)", () => {
    expect(read("skills/colabo-deck/kb/recipes/pitch.md")).toMatch(/`section-panel`, the full-bleed accent panel \(the recipe's section background\)/);
    expect(KB_RECIPES.find((r) => r.id === "pitch")!.beats.find((b) => b.id === "section-open")!.layouts).toEqual(["section-panel"]);
  });
  it("slide numbers and indexes, a re-fit by an empty replace, the cover's two lines, bullets that repeat figures (A7, A13, B4, B14)", () => {
    const deck = read("skills/colabo-deck/SKILL.md"), layouts = read("skills/colabo-design/kb/layouts.md"), report = read("skills/colabo-deck/kb/recipes/report.md"), tools = read("src/ai/tools.ts");
    expect(deck).toMatch(/Results count slides from 1 and show the 0-based index beside it/);
    expect(deck).toMatch(/`insertComponent` with `replace` and no `text` re-fits the group as it is/);
    expect(layouts).toMatch(/A `replace` with no `text` re-fits the group as it is/);
    expect(tools).toMatch(/with no text at all it re-fits the group as it is/);
    expect(report).toMatch(/its `label` names the kind of document or the meeting, not the organisation again/);
    expect(report).toMatch(/Bullets say what the figures do not/);
  });
  // W7: `uvx markitdown "<path>"`, as it was written, opens none of the four kinds (the base package has no readers), and what it
  // prints on a Windows console is in the console's code page.
  it("the command that reads the user's files has the readers and writes a file", () => {
    const deck = read("skills/colabo-deck/SKILL.md");
    expect([...deck.matchAll(/`((?:uvx|pipx) [^`]*markitdown[^`]*)`/g)].map((m) => m[1])).toEqual([
      'uvx --from "markitdown[pdf,docx,pptx,xlsx]" markitdown "<absolute path>" -o "<new file>.md"',
      'pipx run --spec "markitdown[pdf,docx,pptx,xlsx]" markitdown "<absolute path>" -o "<new file>.md"',
    ]);
    expect(deck).toMatch(/never send the file to a service/);
  });
  it("a filled table row, as it is drawn (B11, C11)", () => {
    for (const f of ["skills/colabo-design/SKILL.md", "skills/colabo-design/kb/layouts.md"]) expect(read(f), f).not.toMatch(/every row's text moves in/);
    expect(read("skills/colabo-design/SKILL.md")).toMatch(/the text of every row stays on the table's edges/);
  });
  // The blind-deck test briefs (plan/progress/blind-deck-briefs) must not leak into what testers read, or the test
  // stops being blind: round 4's tester C found its own customer's sentences in pitch.md.
  it("shipped skills and tool text carry no example from the blind-deck test briefs", () => {
    const files = [
      ...readdirSync(new URL("skills/", root), { recursive: true }).map(String).filter((f) => f.endsWith(".md")).map((f) => `skills/${f}`),
      // The built-ins' descriptions ship too: outline components: true lists them (r4 C2 read one of C's lines there).
      "src/ai/tools.ts", "src/kb/numbers.ts", "src/core/components.ts",
    ];
    const BRIEF = /빛공해|밤하늘|은하수|모루|베이커리|매장 순증|출점|루트온|한결|김포|이천|배차|정시율|객단가|A사|B사|경영회의|물류팀|미국 기준|야외 조명|철새|바다거북|유류비|12명, 31곳|39,000원|6\.6%|[−-]1\.4%|87% and 94%|\+[78]%p|"20분"|a89f93/gi;
    for (const f of files) expect(read(f).match(BRIEF), f).toBeNull();
  });
});

