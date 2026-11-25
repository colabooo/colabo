// @vitest-environment happy-dom
// The review of the round-5 fixes (fix/r4-frictions): what it broke and the tests that would have caught it. Examples
// from other trades (a clinic network, a lab, a ferry line), as in r5.test.ts.
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type GroupEl, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { cellStyle, tableOutset } from "./table";
import { lintDeck, wordCount } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
const colours = (d: Deck, re: RegExp, slide = 0) => els(d, slide).filter((e) => re.test(e.name)).map((e) => `${e.name}:${(e as TextEl).paragraphs?.[0]?.runs[0]?.color}`).sort();
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");

const GRID = { "metric-1": "1,250", "label-1": "Visits a day", "metric-2": "4,800", "label-2": "Tests a week", "metric-3": "9,600", "label-3": "Calls a month" };
const STEPS = { "step-1": "Book", "step-2": "See", "step-3": "Follow up" };
const AGENDA = { "item-1": "Where we are", "item-2": "What we change", "item-3": "What it costs" };

describe("r5 review 1: a replace carries options only into the same component", () => {
  it("metric-grid at size 80 replaced by hero-stat draws the hero-stat's own size, and says the options did not carry", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID, size: "80" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "metric-grid", text: { number: "3", caption: "New clinics this year" } }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3", caption: "New clinics this year" } }]).deck;
    expect(top(named(r.deck, "number"))).toBe(top(named(fresh, "number")));
    expect(top(named(r.deck, "number"))).toBeGreaterThan(80);
    expect(notes(r)).not.toMatch(/options kept/);
    expect(notes(r)).toMatch(/size 80\) were "metric-grid"'s and do not carry into "hero-stat"/);
  });
  it("process with focus 2 replaced by agenda lights what a fresh agenda lights", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { ...STEPS, focus: "2" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "agenda", replace: "process", text: AGENDA }]).deck;
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "agenda", text: AGENDA }]).deck;
    expect(colours(r, /^(item|number)-\d$/)).toEqual(colours(fresh, /^(item|number)-\d$/));
  });
});

describe("r5 review 2: a replace never pins a size the call did not ask for", () => {
  it("a long number drawn small, replaced by a short one, takes the short one's size", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "1,234,567,890", caption: "Tickets sold on the ferry line" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { number: "3" } }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3", caption: "Tickets sold on the ferry line" } }]).deck;
    expect(top(named(d, "number"))).toBeLessThan(top(named(fresh, "number")));
    expect(top(named(r.deck, "number"))).toBe(top(named(fresh, "number")));
    expect(notes(r)).not.toMatch(/options kept/);
  });
  it("a size the call gave is kept by a later replace that leaves it out (recorded on the group, saved with the deck)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3,000", caption: "Crossings a year", size: "120" } }]).deck;
    expect((d.slides[0].elements[0] as GroupEl).component).toMatchObject({ id: "hero-stat", options: { size: "120" } });
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { caption: "Crossings a year on the new line" } }]);
    expect(top(named(r.deck, "number"))).toBe(120);
    expect(notes(r)).toMatch(/options kept from its earlier calls: size 120/);
  });
});

describe("r5 review 3: every hold is said, and a narrow box does not set the deck's size", () => {
  it("a later grid of one- and two-digit figures is held and the result says so; lint sees such figures", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: GRID }, { op: "addSlide" }]).deck;
    const held = top(named(d, "metric-1"));
    const small = { "metric-1": "14", "label-1": "Clinics", "metric-2": "38", "label-2": "Nurses hired", "metric-3": "5", "label-3": "Evening sites" };
    const r = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: small }]);
    expect(top(named(r.deck, "metric-1", 1))).toBe(held);
    expect(notes(r)).toMatch(new RegExp(`held at ${held}px, its size on slide 1`));
    // Set larger on purpose, lint names it on that slide.
    const big = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: { ...small, size: "999" } }]).deck;
    expect(top(named(big, "metric-1", 1))).toBeGreaterThan(held * 1.1);
    expect(lintDeck(big).filter((w) => w.rule === "role-size").map((w) => w.slide)).toEqual([big.slides[1].id]);
  });
  it("a grid placed narrow (w 400) neither holds a full-width one nor is held against it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", w: 400, text: GRID }, { op: "addSlide" }]).deck;
    expect((d.slides[0].elements[0] as GroupEl).component?.scale).toBeLessThan(1);
    const few = { "metric-1": "3", "label-1": "New clinics", "metric-2": "5", "label-2": "Evening sites" };
    const r = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: few }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: few }]).deck;
    expect(top(named(r.deck, "metric-1", 1))).toBe(top(named(fresh, "metric-1")));
    expect(notes(r)).not.toMatch(/held at/);
    expect(lintDeck(r.deck).filter((w) => w.rule === "role-size")).toEqual([]);
  });
});

describe("r5 review 4: a ruled table's cell styles stay linear per cell", () => {
  it("a 30×10 ruled table with a filled row: one full cellStyle pass well under a second", () => {
    const R = 30, C = 10;
    const t: TableEl = {
      id: "t", name: "table", type: "table", x: 80, y: 80, w: 1000, h: 30 * R, columns: Array(C).fill(100), rows: Array(R).fill(30), header: true,
      rules: { header: { color: "text", width: 2 }, rows: { color: "surface", width: 1 }, bottom: { color: "text", width: 1 } },
      cells: Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => ({ paragraphs: [{ runs: [{ text: `${r}.${c}` }] }], ...(r === R - 1 && { fill: "surface" }) }))),
    };
    const t0 = performance.now();
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cellStyle(t, r, c);
    // main: ~10 ms; the cubic version: ~3 s. A generous bound for a loaded test run.
    expect(performance.now() - t0).toBeLessThan(400);
    // The filled row draws the table out past both edges (r6), its text staying on them.
    expect([tableOutset(t), cellStyle(t, 0, 0).pad.l]).toEqual([{ l: 8, r: 8 }, 0]);
  });
});

describe("r5 review 5: a kept option the new content cannot take is not claimed", () => {
  it("table-emphasis 4, replaced with a two-column table: dropped and said, not 'kept'", () => {
    const five = "Site\tQ1\tQ2\tQ3\tQ4\nNorth\t12\t14\t15\t17\nSouth\t9\t10\t12\t13";
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { table: five, "table-emphasis": "4" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { table: "Site\tVisits\nNorth\t412\nSouth\t388" } }]);
    const t = els(r.deck).find((e) => e.type === "table") as TableEl;
    expect(t.emphasisColumn).toBeUndefined();
    expect(notes(r)).not.toMatch(/options kept[^;]*table-emphasis/);
    expect(notes(r)).toContain("dropped: table-emphasis 4 (the new table has 2 columns)");
    expect((r.deck.slides[0].elements[0] as GroupEl).component?.options).toEqual({});
  });
});

describe("r5 review 6: only a line's leading item marker is not a word", () => {
  it.each([
    ["Revenue rose to 12.", 4],
    ["매출 12. 비용 5.", 4],
    ["(up from 10)", 3],
    ["1. Book the visit", 3],
    ["(2) See the nurse\n3) Follow up", 5],
    ["① Book ② See", 2],
  ])("%s → %i", (text, n) => expect(wordCount(text)).toBe(n));
});

describe("r5 review 9: a table whose body steps up keeps its header in proportion", () => {
  const SITES = "Site\tVisits\tWait\tRating\nNorth\t412\t18 min\t92%\nSouth\t388\t21 min\t88%\nEast\t240\t25 min\t85%";
  it("talk deck, body area: the header steps up with the body (18 : 22), its labels on one line", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "Clinics this quarter", table: SITES } }]).deck;
    const t = els(d).find((e) => e.type === "table") as TableEl;
    const body = t.cells[1][0].paragraphs[0].runs[0].size!, head = t.cells[0][0].paragraphs[0].runs[0].size!;
    expect(body).toBeGreaterThan(22);
    expect(head).toBeGreaterThanOrEqual(Math.round((body * 18) / 22) - 2);
    expect(head).toBeLessThan(body);
    expect(t.y + t.h).toBeLessThanOrEqual(632);
    expect(lintDeck(d).filter((w) => ["overflow", "weak-hierarchy", "sibling-size"].includes(w.rule))).toEqual([]);
  });
});
