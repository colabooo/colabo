// @vitest-environment happy-dom
// Round r5 fixes (testers of round 4: A a keynote with photos, B a quarterly report, C a sales proposal). Item numbers
// are the friction logs' (B13, C7…). Examples here are from other trades (a clinic network, a lab, a ferry line).
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { inkOf } from "./components";
import { lintDeck } from "../lint/rules";
import { num as kbNum } from "../kb";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const table = (d: Deck, slide = 0) => els(d, slide).find((e) => e.type === "table") as TableEl;

const PAGE = { "section-label": "Summary", title: "Year in brief", headline: "Visits rose 9% while waits fell by a fifth", body: "Growth: two new clinics in the north\nCost: staffing up 6% on overtime\nAsk: approve the third clinic budget", source: "Source: internal records" };
const GRID = { "metric-1": "412k", "label-1": "Visits\nup 9% on last year", "metric-2": "18 min", "label-2": "Median wait\ndown from 23 min", "metric-3": "7.4%", "label-3": "Margin\nup 0.6 pt", focus: "2" };
const ROWS = "Option\tCost and time\nOutsource\tFast start, highest cost per test\nNew lab hall\tTwo years to build, lowest running cost\nShift rota\tCheap, needs a new rota";

describe("r5 B4/B13: a metric grid beside a report page's bullets draws the size it was given", () => {
  for (const size of ["64", "72"]) it(`size ${size}: drawn, and the note says what is drawn`, () => {
    const d = ok(deckFor("report", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: PAGE }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID, size } }]);
    const drawn = top(named(r.deck, "metric-1"));
    expect(drawn).toBeLessThanOrEqual(Number(size));
    const note = (r.notes ?? []).find((n) => /"metric-#" \d+px/.test(n))!;
    expect(note).toContain(`"metric-#" ${drawn}px`);
    // The re-lay keeps the focus too.
    expect((named(r.deck, "metric-2")!.paragraphs[0].runs[0].color)).toBe("accent1");
  });
});

describe("r5 C6/A11: y and h are the block's box under the layout's own title", () => {
  it("table-clean with a title at y 244, h 388: the title stays on the title line, the table inside the box", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "Three ways to clear the lab backlog", table: ROWS, source: "Source: finance team" } }]).deck;
    expect(named(d, "title")!.y).toBeLessThan(80);
    const t = table(d);
    expect(t.y).toBeGreaterThanOrEqual(244);
    expect(t.y + t.h).toBeLessThanOrEqual(632);
  });
  it("a box that starts above the title's end starts under it and keeps its bottom (said in the result)", () => {
    const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", y: 64, h: 560, text: { title: "How a referral moves", "step-1": "Book", "step-2": "See", "step-3": "Follow up" } }]);
    expect(named(r.deck, "title")!.y).toBe(64);
    const steps = els(r.deck).filter((e) => /^num-\d$/.test(e.name));
    expect(Math.min(...steps.map((e) => e.y))).toBeGreaterThan(named(r.deck, "title")!.y + named(r.deck, "title")!.h);
    expect((r.notes ?? []).join("\n")).toMatch(/above the end of its title/);
  });
});

describe("r5 C7/A9: a replace keeps what its call leaves out", () => {
  const placed = () => ok(deckFor("cobalt", "pitch"), [
    { op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 220, h: 400, text: { table: ROWS, "table-columns": "1,3", source: "Source: finance team" } },
    { op: "updateCell", slide: 0, target: "table", row: 3, col: 0, props: { fill: "surface" } },
    { op: "updateCell", slide: 0, target: "table", row: 3, col: 1, props: { fill: "surface" } },
  ]).deck;
  it("a new h keeps the block's top, its column widths and its filled row", () => {
    const d = placed(), before = table(d);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", h: 380, text: {} }]).deck, t = table(r);
    expect(t.y).toBe(before.y);
    expect(t.columns).toEqual(before.columns);
    expect(t.cells[3].map((c) => c.fill)).toEqual(["surface", "surface"]);
  });
  it("hero-stat and process: size and focus survive a replace that changes another slot's text", () => {
    // A long number fitted small, no size given (the review: size "200" was the default for "3,000", so the old test
    // passed on any code): a replace keeping the number keeps its size, and one given a size keeps that.
    const long = { number: "1,234,567,890", caption: "Tickets sold on the ferry line" };
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: long }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { caption: "Tickets sold on the ferry line since 2019" } }]).deck;
    expect(top(named(r, "number"))).toBe(top(named(d, "number")));
    const sized = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { ...long, number: "3,000", size: "120" } }]).deck;
    const resized = ok(sized, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { caption: "Crossings a year" } }]).deck;
    expect(top(named(resized, "number"))).toBe(120);
    const p = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "Book", "step-2": "See", "step-3": "Follow up", focus: "2" } }]).deck;
    const q = ok(p, [{ op: "insertComponent", slide: 0, component: "process", replace: "process", text: { "step-3": "Call back" } }]).deck;
    expect((els(q).find((e) => e.name === "track-2") as { stroke?: { color: string } }).stroke?.color).toBe("accent1");
  });
});

describe("r5 C9: updateCell takes null to remove a prop, as update does", () => {
  it("fill and verticalAlign null remove the cell's fill and alignment", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "table-clean", text: { table: ROWS } },
      { op: "updateCell", slide: 0, target: "table", row: 1, col: 0, props: { fill: "surface", verticalAlign: "middle" } },
    ]).deck;
    expect(table(d).cells[1][0]).toMatchObject({ fill: "surface", verticalAlign: "middle" });
    const r = ok(d, [{ op: "updateCell", slide: 0, target: "table", row: 1, col: 0, props: { fill: null, verticalAlign: null } }]).deck;
    expect("fill" in table(r).cells[1][0]).toBe(false);
    expect("verticalAlign" in table(r).cells[1][0]).toBe(false);
  });
});

describe("r5 C13/B11/B5: a body block meant to fill its area fills it, and lint's advice is not circular", () => {
  const reach = (recipe: string) => Math.ceil((kbNum("layout.balance.min", recipe) / 100) * 720);
  it("C13: a three-row table in a box steps its type up and reaches the box", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 64, h: 556, text: { title: "Three ways to clear the lab backlog", table: ROWS, source: "Source: finance team" } }]).deck;
    const t = table(d);
    expect(t.y + t.h).toBeGreaterThanOrEqual(t.y + 0.9 * (620 - t.y));
    expect(t.y + t.h).toBeLessThanOrEqual(620);
    expect(t.cells[1][0].paragraphs[0].runs[0].size).toBeGreaterThan(22);
  });
  it("B11: comparison on a report page with no body fills its body area to the balance line", () => {
    const d = ok(deckFor("report", "report"), [
      { op: "insertComponent", slide: 0, component: "report-page", text: { "section-label": "Operations", title: "Wins and problems", headline: "Two wins to keep and three problems to solve", source: "Source: internal records" } },
      { op: "insertComponent", slide: 0, component: "comparison", text: { "left-title": "Worked", "left-1": "Evening hours filled within a month", "left-2": "Online booking reached 41% of visits", "right-title": "Problems", "right-1": "Two rural clinics still lose money", "right-2": "Overtime cost up 6%", "right-3": "Lab results take 3 days on average" } },
    ]).deck;
    const g = d.slides[0].elements.find((e) => e.name === "comparison")!;
    expect(g.y + g.h).toBeGreaterThanOrEqual(reach("report"));
    // Round 4 drew it at y 308–560: 65% of the 388px area, centred. Now the rows' type steps up to fill it.
    expect(g.h).toBeGreaterThanOrEqual(0.75 * 388);
    expect(lintDeck(d).filter((w) => w.rule === "vertical-balance")).toEqual([]);
  });
  it("B5: bullets beside figures that fall short at their widest spacing sit lower; lint does not ask for bullets that are there", () => {
    const d = ok(deckFor("report", "report"), [
      { op: "insertComponent", slide: 0, component: "report-page", text: { ...PAGE, body: "Sites: from 12 to 14 clinics\nHours: evening hours at five\nStaff: 38 nurses hired" } },
      { op: "insertComponent", slide: 0, component: "metric-grid-4", text: { "metric-1": "14", "label-1": "Clinics", "metric-2": "+5", "label-2": "Evening sites", "metric-3": "38", "label-3": "Nurses hired", "metric-4": "92%", "label-4": "Rating" } },
    ]).deck;
    const body = named(d, "body")!;
    expect(inkOf(body, d.theme).y + inkOf(body, d.theme).h).toBeGreaterThanOrEqual(reach("report"));
    // A page with its bullets that still ends short is told to say more, not to add bullets.
    const short = ok(d, [{ op: "update", target: body.id, props: { y: 400, h: 100 } }]).deck;
    const w = lintDeck(short).filter((x) => x.rule === "vertical-balance");
    for (const x of w) expect(x.message).not.toMatch(/put the two or three lines that explain its figures on it as the report page's bullets/);
  });
});
