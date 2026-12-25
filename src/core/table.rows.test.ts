// @vitest-environment happy-dom
// Tables: a filled row's air and rules, updateCell, ruled cells' styles, a header kept in proportion, a filled table
// drawn and exported, the lit row and its record, an item's number written another way. Titles keep their round and
// item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from r5 on are from other
// trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs; r4's follow its testers'
// decks (a keynote on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type Deck, type Element, type TextEl, type TableEl, type GroupEl } from "./model";
import { walk } from "./tree";
import { ok, deckFor, els, notes, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { cellStyle, tableOutset } from "./table";

const table = (d: Deck, slide = 0) => els(d, slide).find((e) => e.type === "table") as TableEl;
const ROWS = "Option\tCost and time\nOutsource\tFast start, highest cost per test\nNew lab hall\tTwo years to build, lowest running cost\nShift rota\tCheap, needs a new rota";
const group = (d: Deck, name: string) => d.slides[0].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;

describe("r4 B10/C6, r5 B8/C8, r6 B11/C11: a filled table row has air past the text on both sides, the text stays put and the rules end with the fill", () => {
  const table = "지역\t매장 수\t매출(억 원)\n서울\t21\t78.6\n경기 북부\t7\t17.1\n합계\t47\t148.2";
  const tableOf = (d: Deck) => els(d).find((e) => e.type === "table") as Extract<Element, { type: "table" }>;
  const filled = () => ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { table } },
    { op: "updateCell", target: "table", row: 2, col: 0, props: { fill: "surface" } }, { op: "updateCell", target: "table", row: 2, col: 1, props: { fill: "surface" } }, { op: "updateCell", target: "table", row: 2, col: 2, props: { fill: "surface" } }]).deck;
  // r5 B8, C8: the wings ran 12px past the rules; r6 B11, C11: a fill moved every row's text 12px off the title's line. The
  // text stays on the table's edges; fill and rules are drawn out to one edge past them.
  it("the outer text of every row stays on the table's edge, filled or not; the table is drawn 12px wider at both", async () => {
    const { cellStyle, tableOutset, drawnColumns } = await import("./table");
    const t = tableOf(filled());
    for (const r of [0, 1, 2, 3]) expect([cellStyle(t, r, 0).pad.l, cellStyle(t, r, 2).pad.r]).toEqual([0, 0]);
    expect([tableOutset(t), drawnColumns(t).reduce((a, b) => a + b, 0)]).toEqual([{ l: 12, r: 12 }, t.w + 24]);
    const plain = { ...t, cells: t.cells.map((r) => r.map(({ fill: _f, ...c }) => c)) };
    expect([tableOutset(plain), drawnColumns(plain)]).toEqual([{ l: 0, r: 0 }, t.columns]);
  });
  it("a fill in the first column alone draws the table out on that side only; side rules keep it in its box", async () => {
    const { tableOutset } = await import("./table");
    const t = tableOf(filled());
    const first = { ...t, cells: t.cells.map((r) => r.map(({ fill, ...c }, k) => (k === 0 && fill ? { ...c, fill } : c))) };
    expect(tableOutset(first)).toEqual({ l: 12, r: 0 });
    expect(tableOutset({ ...t, rules: { ...t.rules, sides: { color: "text", width: 1 } } })).toEqual({ l: 0, r: 0 });
  });
  it("the app's grid and the PPTX's frame are wider by the outset, one native table, no shapes beside it", async () => {
    const { createElement } = await import("react"), { renderToStaticMarkup } = await import("react-dom/server");
    const { SlideView } = await import("../render/SlideView"), { slideXml } = await import("../export/pptx/slide");
    const d = filled();
    const html = renderToStaticMarkup(createElement(SlideView, { slide: d.slides[0], theme: d.theme }));
    expect(html).toMatch(/left:-12px;top:0;right:-12px/);
    const x = slideXml(d.slides[0], d.theme), t = tableOf(d);
    expect(x).not.toContain("row fill");
    expect(x).not.toContain('marL="0"');
    expect(x).toContain(`marL="${12 * 9525}"`);
    expect(x).toContain(`<a:off x="${(t.x - 12) * 9525}" y="${t.y * 9525}"/><a:ext cx="${(t.w + 24) * 9525}"`);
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

describe("r10 m8: a filled table is drawn and exported on the slide", () => {
  const made = (x: number, w: number, fillRow = 1) => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "table", name: "t", x, y: 200, w, h: 120, columns: [w / 2, w / 2], rows: [40, 40, 40], cells: [["편", "정시율"], ["첫 배", "96%"], ["막배", "91%"]].map((r) => r.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))), rules: { top: { color: "text", width: 2 }, rows: { color: "muted", width: 1 } } } }]).deck;
    return ok(d, [0, 1].map((col) => ({ op: "updateCell", slide: 0, target: "t", row: fillRow, col, props: { fill: "surface" } }))).deck.slides[0].elements[0] as TableEl;
  };
  for (const [x, w] of [[0, 1280], [0, 600], [5, 600], [80, 1120], [680, 600], [675, 600], [-20, 600], [700, 600]])
    it(`x ${x}, w ${w}: the fill stops at the slide's edges`, async () => {
      const { tableOutset, drawnColumns } = await import("./table"), t = made(x, w), o = tableOutset(t);
      const p = t.padding ?? 8, inside = x >= 0 && x + w <= 1280;
      expect(o).toEqual({ l: Math.max(0, Math.min(p, x)), r: Math.max(0, Math.min(p, 1280 - x - w)) });
      if (inside) { expect(t.x - o.l).toBeGreaterThanOrEqual(0); expect(t.x + t.w + o.r).toBeLessThanOrEqual(1280); }
      expect(drawnColumns(t).reduce((a, b) => a + b, 0)).toBeCloseTo(t.w + o.l + o.r);
      if (inside) {
        const { tableXml } = await import("../export/pptx/table"), x = tableXml(t, 2, "t", newDeck().theme, 1);
        expect(x).toContain(`<a:off x="${(t.x - o.l) * 9525}" y="${t.y * 9525}"/><a:ext cx="${(t.w + o.l + o.r) * 9525}"`);
        expect(x).not.toMatch(/<a:off x="-/);
      }
    });
});

describe("r13 n7: the lit row of a table is the one that looks lit", () => {
  const T = { title: "관별 수", table: "관\t수\n강변\t1\n중앙\t2\n북부\t3" };
  const lit = (d: Deck) => { const t = part<TableEl>(group(d, "table-clean"), "table"); return t.cells.map((r, i) => [i, r[0].fill, r[0].paragraphs[0].runs[0].text] as const).filter((x) => x[1] === "surface").map((x) => x[2]); };
  const at = (focus: string) => ok(deckFor("ink", "report"), [ins(0, "table-clean", { ...T, focus })]).deck;
  it("its name edited by hand, the next focus lights one row, and an empty replace keeps it lit", () => {
    const d = ok(at("중앙"), [{ op: "updateCell", target: "table", row: 2, col: 0, props: { paragraphs: [{ runs: [{ text: "중앙관" }] }] } }]).deck;
    expect(lit(ok(d, [ins(0, "table-clean", { focus: "북부" }, { replace: "table-clean" })]).deck)).toEqual(["북부"]);
    const again = ok(d, [ins(0, "table-clean", {}, { replace: "table-clean" })]);
    expect(lit(again.deck)).toEqual(["중앙관"]);
    expect(notes(again)).not.toContain("dropped");
  });
  it("a row put over it by hand, the same", () => {
    const d = at("2"), t = part<TableEl>(group(d, "table-clean"), "table"), plain = structuredClone(t.cells[1]).map((c, k) => ({ ...c, paragraphs: [{ ...c.paragraphs[0], runs: [{ ...c.paragraphs[0].runs[0], text: k ? "9" : "남부" }] }] }));
    const more = ok(d, [{ op: "update", target: t.id, props: { rows: [...t.rows, 40], cells: [t.cells[0], plain, ...t.cells.slice(1)] } }]).deck;
    expect(lit(more)).toEqual(["중앙"]);
    expect(lit(ok(more, [ins(0, "table-clean", { focus: "북부" }, { replace: "table-clean" })]).deck)).toEqual(["북부"]);
    expect(lit(ok(more, [ins(0, "table-clean", {}, { replace: "table-clean" })]).deck)).toEqual(["중앙"]);
  });
  it("a row made bold by hand, with no fill, is not taken for it when the lit one was set plain", () => {
    const d = at("1"), cell = (row: number, col: number, text: string, run: object) => ({ op: "updateCell", target: "table", row, col, props: { paragraphs: [{ runs: [{ text, ...run }] }] } });
    const hand = ok(d, [cell(1, 0, "강변", { weight: 400, color: "text" }), cell(1, 1, "1", { weight: 400 }), cell(3, 0, "북부", { weight: 700, color: "accent1" }), cell(3, 1, "3", { weight: 700 })]).deck;
    const row = part<TableEl>(group(ok(hand, [ins(0, "table-clean", { focus: "2" }, { replace: "table-clean" })]).deck, "table-clean"), "table").cells[3];
    expect([row[0].paragraphs[0].runs[0].weight, row[0].paragraphs[0].runs[0].color, row[1].paragraphs[0].runs[0].weight]).toEqual([700, "accent1", 700]);
  });
});

describe("W6 review 4: the lit row by its record", () => {
  const T = { title: "관별 수", table: "관\t수\n강변\t1\n중앙\t2\n북부\t3" };
  const at = (focus: string) => ok(deckFor("ink", "report"), [ins(0, "table-clean", { ...T, focus })]).deck;
  const cell = (row: number, col: number, text: string, run: object, more: object = {}) => ({ op: "updateCell", target: "table", row, col, props: { paragraphs: [{ runs: [{ text, ...run }] }], ...more } });
  const to = (d: Deck, focus: string) => part<TableEl>(group(ok(d, [ins(0, "table-clean", { focus }, { replace: "table-clean" })]).deck, "table-clean"), "table");
  const look = (t: TableEl, r: number) => [t.cells[r][0].fill, t.cells[r][0].paragraphs[0].runs[0].weight, t.cells[r][0].paragraphs[0].runs[0].color, t.cells[r][1].paragraphs[0].runs[0].weight];
  it.each(["1", "강변"])("n2: a row made bold, accent and filled by hand is the user's, the lit one (focus %s) set plain", (focus) => {
    const d = ok(at(focus), [cell(1, 0, "강변", { weight: 400, color: "text" }, { fill: null }), cell(1, 1, "1", { weight: 400 }, { fill: null }), cell(3, 0, "북부", { weight: 700, color: "accent1" }, { fill: "#ffeeaa" }), cell(3, 1, "3", { weight: 700 }, { fill: "#ffeeaa" })]).deck;
    expect(look(to(d, "2"), 3)).toEqual(["#ffeeaa", 700, "accent1", 700]);
  });
  it.each(["1", "강변"])("n3: a lit row (focus %s) renamed, its fill taken off, is not left bold beside the new one", (focus) => {
    const t = part<TableEl>(group(at(focus), "table-clean"), "table"), run = (k: number) => ({ weight: t.cells[1][k].paragraphs[0].runs[0].weight, color: t.cells[1][k].paragraphs[0].runs[0].color });
    const d = ok(at(focus), [cell(1, 0, "강변(신축)", run(0), { fill: null }), cell(1, 1, "1", run(1), { fill: null })]).deck, after = to(d, "2");
    expect(look(after, 1)).toEqual([undefined, undefined, undefined, undefined]);
    expect(look(after, 2)[0]).toBe("surface");
  });
  it("n3: nor in a deck an older build made, with no record of the row", () => {
    const d = structuredClone(ok(at("강변"), [{ op: "updateCell", target: "table", row: 1, col: 0, props: { paragraphs: [{ runs: [{ text: "강변(신축)", weight: 700, color: "accent1" }] }] } }]).deck);
    delete (group(d, "table-clean").component as { look?: object }).look;
    const after = to(d, "2");
    expect([look(after, 1)[0], look(after, 2)[0]]).toEqual([undefined, "surface"]);
  });
  it("a row moved by hand is found by its name, and one set plain is not lit again by an empty replace's note", () => {
    const d = at("2"), t = part<TableEl>(group(d, "table-clean"), "table");
    const swapped = ok(d, [{ op: "update", target: t.id, props: { cells: [t.cells[0], t.cells[2], t.cells[1], t.cells[3]] } }]).deck;
    const after = to(swapped, "3");
    expect([1, 2, 3].map((r) => look(after, r)[0])).toEqual([undefined, undefined, "surface"]);
  });
});

describe("W6 review 3 m3: an item's number written another way", () => {
  const two = { "left-title": "가", "left-1": "나", "right-title": "다", "right-1": "라" };
  it.each(["2.0", "02"])('comparison recommend:"%s" is 2, said', (recommend) => {
    const r = ok(deckFor("ink", "pitch"), [ins(0, "comparison", { ...two, recommend })]), plain = ok(deckFor("ink", "pitch"), [ins(0, "comparison", { ...two, recommend: "2" })]);
    expect(notes(r)).toContain(`"recommend":"${recommend}" is read as 2`);
    expect(group(r.deck, "comparison").children.length).toBe(group(plain.deck, "comparison").children.length);
    expect(group(r.deck, "comparison").component!.options.recommend).toBe("2");
  });
  it('timeline-years current:"02" marks the second', () => {
    const years = { "year-1": "2024", "event-1": "시작", "year-2": "2025", "event-2": "확장", "year-3": "2026", "event-3": "정착" };
    const draw = (current: string) => JSON.stringify(group(ok(deckFor("ink", "pitch"), [ins(0, "timeline-years", { ...years, current })]).deck, "timeline-years").children.map((e) => ({ ...e, id: "" })));
    expect(draw("02")).toBe(draw("2"));
    expect(draw("02")).not.toBe(draw("3"));
  });
  it("a table names its rows by their words: \"02\" is the row called that", () => {
    const r = ok(deckFor("ink", "report"), [ins(0, "table-clean", { title: "동", table: "동\t수\n01\t1\n02\t2\n2\t3", focus: "02" })]);
    expect(part<TableEl>(group(r.deck, "table-clean"), "table").cells.map((c) => c[0].fill === "surface")).toEqual([false, false, true, false]);
  });
});
