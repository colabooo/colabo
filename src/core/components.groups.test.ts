// @vitest-environment happy-dom
// A placed group and its record: a second group of one layout re-runs, a moved or copied group replaces where it is
// now, parts deleted or replaced by hand, a layout's variants, a chart's lit bar through a replace. Titles keep their
// round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples are from other
// trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { slotOf, newDeck, type Deck, type GroupEl, type TableEl, type ChartEl, type Element, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, deckFor, els, notes, lint, ins } from "./fixtures/deck";
import { mixLine } from "./outline";
import { copyOps } from "../editor/clipboard";
import { dropUserComponent, putUserComponent } from "./components";

const tables = (d: Deck, slide = 0) => els(d, slide).filter((e): e is TableEl => e.type === "table");
const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const ROW = "\n밤 배\t80%\t승객 적음";
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const failure = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); return r.ok ? "" : r.message; };

describe("r8 N2: a group moved since its record was written replaces where it is now", () => {
  const base = () => ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 100, h: 200, w: 560, text: { table: TABLE } }]).deck;
  const copied = (dx: number, dy: number) => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const c = ok(d, copyOps(d.slides[0], [g], dx, dy));
    return { deck: c.deck, copy: c.created[0] };
  };
  it("a copy pasted 300px lower (copyOps) stays there on its first replace", () => {
    const { deck, copy } = copied(0, 300);
    const before = tables(deck).map((t) => t.y).sort((a, b) => a - b);
    expect(before[1]).toBeGreaterThan(390);
    const r = ok(deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    const t = walk(g.children).map((n) => n.el).find((e) => e.type === "table")!;
    expect(t.y).toBeGreaterThan(390);
    expect(lint(r.deck, "text-overlap")).toEqual([]);
    expect(notes(r)).not.toMatch(/y 100/);
  });
  it("a copy moved right keeps its x, and the note claims no x it did not keep", () => {
    const { deck, copy } = copied(600, 0);
    const r = ok(deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(Math.round(g.x)).toBeGreaterThanOrEqual(670);
    expect(notes(r)).not.toMatch(/x 80\b/);
    expect(notes(r)).toMatch(/x 680/);
  });
  it("a group moved by update and a copy moved after it keep their place too", () => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const m = ok(d, [{ op: "update", target: g.id, props: { y: g.y + 260 } }]).deck;
    const r = ok(m, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBeGreaterThan(350);
    const { deck, copy } = copied(0, 300);
    const cg = deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    const m2 = ok(deck, [{ op: "update", target: copy, props: { x: cg.x + 40 } }]).deck;
    const r2 = ok(m2, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g2 = r2.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(walk(g2.children).map((n) => n.el).find((e) => e.type === "table")!.y).toBeGreaterThan(390);
  });
  it("a copy of a table whose rows the app grew after the insert (real-layout refit) moves its box with it, and an unmoved one keeps it", () => {
    // The app measures the inserted table with its fonts and grows rows to their text (drawn 202 for a 200 box): the
    // body's height changes after the record was written, its top-left corner does not.
    const d = structuredClone(base()), g = d.slides[0].elements[0] as GroupEl, t = g.children.find((e) => e.type === "table") as TableEl;
    t.rows = [...t.rows.slice(0, -1), t.rows.at(-1)! + 2]; t.h += 2; g.h += 2;
    const same = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(same.deck)[0].y).toBe(100);
    expect(notes(same)).not.toMatch(/moved with the group|no longer the shape/);
    const c = ok(d, copyOps(d.slides[0], [g], 0, 300)), copy = c.created[0];
    const r = ok(c.deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const cg = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(walk(cg.children).map((n) => n.el).find((e) => e.type === "table")!.y).toBe(400);
    expect(notes(r)).toMatch(/h 200 \(y 400–600\) \(moved with the group since: where it is now\)/);
  });
  it("an unmoved group still keeps its recorded box (r6: the box as drawn)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 100, h: 532, text: { title: "정시율", table: TABLE } }]).deck;
    const t0 = tables(d)[0];
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBe(t0.y);
    expect(notes(r)).toMatch(/h 463 \(y 169–632\)/);
  });
  it("a record whose group lost a part (no longer the shape it was drawn) gives way to where the block is drawn", () => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const moved = ok(d, [{ op: "update", target: g.id, props: { y: g.y + 200 } }]).deck;
    // The same deck read back from a file with a record older than "at" (no drawn place): the drawn top wins.
    const legacy = structuredClone(moved);
    const lg = legacy.slides[0].elements[0] as GroupEl;
    lg.component = { ...lg.component!, box: { x: 80, y: 100, w: 560, h: 200 } };
    delete (lg.component as { at?: unknown }).at;
    const r = ok(legacy, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: lg.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBeGreaterThan(290);
  });
});

describe("r8 review: a top part removed by hand is not a move, and audit or inquiry words are not thanks", () => {
  it("a table with its title deleted by hand replaces in its recorded box, on the slide", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "운항편별 정시율", table: TABLE } }]).deck;
    const g = d.slides[0].elements[0] as GroupEl, title = g.children.find((e) => e.name === "title")!;
    const m = ok(d, [{ op: "delete", target: title.id }]).deck;
    const r = ok(m, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    const t = tables(r.deck)[0];
    expect(t.y).toBeGreaterThanOrEqual(240);
    expect(t.y + t.h).toBeLessThanOrEqual(636);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
    expect(notes(r)).not.toMatch(/moved with the group/);
  });
  it("an audit or an inquiry count after the close is not a closing word", () => {
    const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
    const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
    for (const claim of ["내부 감사 결과와 범위", "문의 건수가 두 배로 늘었습니다"]) expect(mixLine(deckOf([...HEAD, ["statement", { claim }]]))).not.toMatch(/a closing word \(presented, outside the mix\): slide 5/);
    expect(mixLine(deckOf([...HEAD, ["statement", { claim: "감사합니다" }]]))).toMatch(/a closing word \(presented, outside the mix\): slide 5/);
  });
});

describe("r8 review 2: a move is read from the parts still there, whatever was deleted, grown or copied", () => {
  const titled = () => ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "운항편별 정시율", table: TABLE } }]).deck;
  const refit = (d: Deck, px: number) => { const g = d.slides[0].elements.at(-1) as GroupEl, t = g.children.find((e) => e.type === "table") as TableEl; t.rows = [...t.rows.slice(0, -1), t.rows.at(-1)! + px]; t.h += px; g.h += px; };
  const dropTitle = (d: Deck, id: string) => { const g = d.slides[0].elements.find((e) => e.id === id) as GroupEl; return ok(d, [{ op: "delete", target: g.children.find((e) => /^title/.test(e.name ?? ""))!.id }]).deck; };
  const replaced = (d: Deck, id: string) => {
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: id, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === id) as GroupEl;
    return { r, t: walk(g.children).map((n) => n.el).find((e): e is TableEl => e.type === "table")! };
  };
  for (const px of [2, 6]) it(`title deleted after a ${px}px refit: the table stays in its box`, () => {
    const d = structuredClone(titled()); refit(d, px);
    const id = d.slides[0].elements[0].id, { r, t } = replaced(dropTitle(d, id), id);
    expect(t.y + t.h).toBeLessThanOrEqual(636);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
    expect(notes(r)).not.toMatch(/moved with the group/);
  });
  for (const dy of [16, -100, 60]) it(`title deleted, then copied ${dy}px: the copy's table moves by ${dy} and stays on the slide`, () => {
    const d0 = titled(), id = d0.slides[0].elements[0].id, d = dropTitle(d0, id), g = d.slides[0].elements[0] as GroupEl;
    const t0 = g.children.find((e) => e.type === "table")!.y;
    const c = ok(d, copyOps(d.slides[0], [g], 0, dy)), { r, t } = replaced(c.deck, c.created[0]);
    expect(Math.abs(t.y - (t0 + dy))).toBeLessThanOrEqual(1);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
  });
  it("copied 40px lower, then the copy's title deleted: its table keeps its place", () => {
    const d0 = titled(), g = d0.slides[0].elements[0] as GroupEl, t0 = g.children.find((e) => e.type === "table")!.y;
    const c = ok(d0, copyOps(d0.slides[0], [g], 0, 40)), id = c.created[0], { t } = replaced(dropTitle(c.deck, id), id);
    expect(Math.abs(t.y - (t0 + 40))).toBeLessThanOrEqual(1);
  });
  it("a copy moved +20 whose table shrank by 20 is read as moved", () => {
    const base = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 100, h: 200, w: 560, text: { table: TABLE } }]).deck;
    const g = base.slides[0].elements[0] as GroupEl, c = ok(base, copyOps(base.slides[0], [g], 0, 20)), id = c.created[0];
    const d = structuredClone(c.deck); const cg = d.slides[0].elements.find((e) => e.id === id) as GroupEl, ct = cg.children.find((e) => e.type === "table") as TableEl;
    ct.rows = [...ct.rows.slice(0, -1), ct.rows.at(-1)! - 20]; ct.h -= 20; cg.h -= 20;
    const { t } = replaced(d, id);
    expect(t.y).toBeGreaterThanOrEqual(119);
  });
  it("a bad parts list in a saved record is dropped on load, the rest kept", async () => {
    const { recordOf } = await import("./model");
    expect(recordOf({ id: "table-clean", options: {}, box: { y: 100 }, at: { x: 1, y: 2, w: 3, h: 4, parts: [["table", 1, 2], "x", ["text", 1, 2, 3]] } })?.at?.parts).toEqual([["text", 1, 2, 3]]);
  });
});

describe("r9 7a: the second group of one layout on a slide re-runs (its parts were renamed when it was placed)", () => {
  const A = { "metric-1": "82%", "label-1": "예약 이행률", "metric-2": "24분", "label-2": "평균 대기", focus: "2", source: "자료: 병원 집계" };
  const B = { "metric-1": "91%", "label-1": "도입 뒤 이행률", "metric-2": "15분", "label-2": "도입 뒤 대기", focus: "2" };
  const two = () => ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A, { x: 80, y: 80, w: 1120 }), ins(0, "metric-grid", B, { x: 80, y: 380, w: 1120 })]).deck;
  it("a replace of the second group with part of its text keeps the rest, the option and its place", () => {
    const d = two(), before = group(d, "metric-grid-2");
    const n = ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]).deck, g = group(n, "metric-grid-2");
    expect([1, 2].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))])).toEqual([["91%", "도입 뒤 이행률"], ["12분", "도입 뒤 대기"]]);
    expect(part(g, "metric-2")!.paragraphs[0].runs[0].color).toBe("accent1");
    expect(g.component!.options.focus).toBe("2");
    expect(Math.abs(g.y - before.y)).toBeLessThanOrEqual(1);
    expect(textOf(part(group(n, "metric-grid"), "metric-2"))).toBe("24분");
  });
  it("replaced again, its slots are still its own", () => {
    const d = ok(two(), [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" }), ins(0, "metric-grid", { "label-1": "새 이행률" }, { replace: "metric-grid-2" })]).deck;
    const g = group(d, "metric-grid-2");
    expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2"))]).toEqual(["91%", "새 이행률", "12분"]);
  });
  it("a copy pasted on the same slide re-runs, and a copy of a copy", () => {
    let d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A, { x: 80, y: 80, w: 1120 })]).deck;
    for (const [i, from] of [[0, "metric-grid"], [1, "metric-grid-2"]] as const) {
      d = ok(d, copyOps(d.slides[0], [group(d, from)], 0, 150)).deck;
      const name = ["metric-grid-2", "metric-grid-3"][i];
      const r = ok(d, [ins(0, "metric-grid", { "metric-1": "77%" }, { replace: name })]);
      const g = group(r.deck, name);
      expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2"))]).toEqual(["77%", "예약 이행률", "24분"]);
    }
  });
  it("a group added by hand with taken names keeps its slots; a plain group's parts record none", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A)]).deck;
    const { id: _i, ...g } = group(d, "metric-grid");
    const n = ok(d, [{ op: "add", slide: 0, element: { ...g, name: "second" } }, { op: "add", slide: 0, element: { type: "group", name: "plain", children: [{ type: "text", name: "metric-1", paragraphs: [{ runs: [{ text: "x" }] }] }] } }]).deck;
    expect(textOf(part(group(n, "second"), "metric-1"))).toBe("82%");
    expect(walk(group(n, "plain").children).every((x) => x.el.slot === undefined)).toBe(true);
  });
  it("a table and a photo in a second group carry too; its source stays in the foot band", () => {
    const T = "운항편\t정시율\n첫 배\t96%\n막배\t91%";
    const d = ok(deckFor("forest", "pitch"), [ins(0, "table-clean", { table: T, source: "자료: 선사 집계" }, { x: 80, y: 80, w: 500 }), ins(0, "table-clean", { table: T, source: "자료: 선사 추정" }, { x: 640, y: 80, w: 500 })]).deck;
    const n = ok(d, [ins(0, "table-clean", { "table-emphasis": "2" }, { replace: "table-clean-2" })]).deck, g = group(n, "table-clean-2");
    expect(walk(g.children).some(({ el }) => el.type === "table" && el.rows.length === 3 && el.emphasisColumn?.index === 1)).toBe(true);
    expect(part(g, "source")!.y).toBeGreaterThanOrEqual(660);
  });
  it("a second group or a pasted copy from a deck saved before slots were recorded", () => {
    const bare = (e: Element): Element => { const { slot: _s, ...x } = e; return (x.type === "group" ? { ...x, children: x.children.map(bare) } : x) as Element; };
    const d = structuredClone(two());
    d.slides[0].elements = d.slides[0].elements.map(bare);
    const g = group(ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]).deck, "metric-grid-2");
    expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2")), textOf(part(g, "label-2"))]).toEqual(["91%", "도입 뒤 이행률", "12분", "도입 뒤 대기"]);
    const T2 = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "statement-center", { claim: "한 문장", support: "받침" }), ins(0, "statement-center", { claim: "두 번째", support: "둘째 받침" })]).deck);
    T2.slides[0].elements = T2.slides[0].elements.map(bare);
    const s = group(ok(T2, [ins(0, "statement-center", { claim: "바뀐 문장" }, { replace: "statement-center-2" })]).deck, "statement-center-2");
    expect([textOf(part(s, "claim")), textOf(part(s, "support"))]).toEqual(["바뀐 문장", "둘째 받침"]);
  });
  it("update cannot set slot", () => {
    const d = two(), r = applyOps(d, [{ op: "update", slide: 0, target: "label-1", props: { slot: "metric-1" } }]);
    expect(r.ok).toBe(false);
  });
  it("its display sizes are compared as the first group's are (roleSizes read renamed names)", async () => {
    const { roleSizes } = await import("./components");
    const d = ok(deckFor("forest", "pitch"), [ins(0, "statement-center", { claim: "한 문장" }), ins(0, "statement-center", { claim: "두 번째" })]).deck;
    for (const g of d.slides[0].elements) expect([...roleSizes(g).keys()]).toHaveLength(1);
    expect(els(d).filter((e) => e.slot === "claim")).toHaveLength(1);
  });
});

describe("r9 3a: a replace of a chart's data keeps the lit bar, or says it could not", () => {
  const ROWS = (a = "문학") => `자료\t비중\n${a}\t58%\n아동\t22%\n실용\t14%\n정기간행물\t6%`;
  const PAIR = { "chart-1": ROWS(), "chart-2": "연령\t비중\n성인\t71%\n청소년\t18%\n아동\t11%", unit: "단위: %" };
  const page = (more: Record<string, string> = {}) => ins(0, "report-page", { title: "자료별 대출", headline: "대출의 58%가 문학에서 나옴", source: "자료: 도서관 집계", ...more });
  const chart = (d: Deck, slot = "chart-1") => walk(d.slides[0].elements).map((n) => n.el).find((e) => slotOf(e) === slot) as ChartEl;
  it("B's case: lit by focus-1 on a page shared with bullets, the bullets taken off, then new rows with longer labels", () => {
    let d = ok(deckFor("ledger", "report"), [page({ body: "문학 16.8만 권\n아동 6.4만 권" }), ins(0, "chart-pair", { ...PAIR, "focus-1": "1" })]).deck;
    expect(group(d, "chart-pair").component!.options["focus-1"]).toBe("1");
    d = ok(d, [ins(0, "report-page", { body: "none" }, { replace: "report-page" })]).deck;
    const r = ok(d, [ins(0, "chart-pair", { "chart-1": ROWS("문학 16.8만 권") }, { replace: "chart-pair", y: 244, h: 388 })]);
    expect(chart(r.deck).highlight).toEqual(["문학 16.8만 권"]);
    expect(notes(r)).toMatch(/"focus-1"/);
    expect(chart(r.deck, "chart-2").highlight ?? []).toEqual([]);
  });
  it("a focus named by its label follows the label to another row, and by its place when the label changed", () => {
    const d = ok(deckFor("ledger", "report"), [page(), ins(0, "chart-pair", { ...PAIR, "focus-1": "아동" })]).deck;
    const moved = ok(d, [ins(0, "chart-pair", { "chart-1": "자료\t비중\n아동\t40%\n문학\t35%\n실용\t25%" }, { replace: "chart-pair" })]);
    expect(chart(moved.deck).highlight).toEqual(["아동"]);
    const renamed = ok(d, [ins(0, "chart-pair", { "chart-1": ROWS().replace("아동", "어린이") }, { replace: "chart-pair" })]);
    expect(chart(renamed.deck).highlight).toEqual(["어린이"]);
    expect(notes(renamed)).toMatch(/focus-1 stays on row 2 \("어린이"\), as "아동" was before/);
  });
  it("one the new rows do not have is said, and the default is lit", () => {
    const d = ok(deckFor("ledger", "report"), [page(), ins(0, "chart-pair", { ...PAIR, "focus-1": "아동" })]).deck;
    const r = ok(d, [ins(0, "chart-pair", { "chart-1": "자료\t비중\n문학\t60%\n실용\t40%" }, { replace: "chart-pair" })]);
    expect(notes(r)).toMatch(/focus-1 "아동" is not in the new rows/);
    expect(chart(r.deck).highlight).toEqual(["실용"]);
  });
  it("a highlight changed by hand (update) is the one kept; none stays none; the default stays the default and is not said", () => {
    const base = (more = {}) => ok(deckFor("ledger", "report"), [ins(0, "kpi-verdict", { "metric-label": "방문", verdict: "3분기 방문 41.2만 명", unit: "단위: 만 명", chart: "분기\t방문\n1Q\t35.1\n2Q\t39.4\n3Q\t41.2", source: "자료: 집계", ...more })]).deck;
    const replace = (d: Deck) => ok(d, [ins(0, "kpi-verdict", { chart: "분기\t방문\n2Q\t39.4\n3Q\t41.2\n4Q\t43.0" }, { replace: "kpi-verdict" })]);
    const by = ok(base({ focus: "3" }), [{ op: "update", slide: 0, target: "chart", props: { highlight: ["2Q"] } }]).deck;
    expect(chart(replace(by).deck, "chart").highlight).toEqual(["2Q"]);
    expect(chart(replace(base({ focus: "none" })).deck, "chart").highlight ?? []).toEqual([]);
    const def = replace(base());
    expect(chart(def.deck, "chart").highlight).toEqual(["4Q"]);
    expect(notes(def)).not.toMatch(/focus/);
  });
});

describe("r9 7c: a layout that places itself stays where its copy was put", () => {
  const FOUR = { "metric-1": "82%", "label-1": "예약 이행률은 세 병원의 평균으로 계산했습니다", "metric-2": "24분", "label-2": "평균 대기 시간은 점심 시간대에 가장 깁니다", "metric-3": "310시간", "label-3": "빈 진료 시간은 한 달을 기준으로 더했습니다", "metric-4": "8곳", "label-4": "진료실은 외래 병동만 세었습니다" };
  it("a grid copied 600px sideways, with and without a box", () => {
    for (const more of [{ w: 520, y: 100, h: 300 }, { w: 520 }]) {
      const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", FOUR, more)]).deck, g = group(d, "metric-grid-4");
      const c = ok(d, copyOps(d.slides[0], [g], 600, 0)).deck, name = c.slides[0].elements.at(-1)!.name;
      const r = ok(c, [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: name })]), n = group(r.deck, name);
      expect(Math.abs(n.x - (g.x + 600)), JSON.stringify(more)).toBeLessThanOrEqual(2);
      expect(textOf(part(n, "metric-2"))).toBe("22분");
    }
  });
  it("one moved by update, once and again, and a copy moved by update", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", FOUR, { w: 520 })]).deck, g = group(d, "metric-grid-4");
    const move = (x: Deck, name: string, dx: number, dy: number) => { const e = group(x, name); return ok(x, [{ op: "update", slide: 0, target: name, props: { x: e.x + dx, y: e.y + dy } }]).deck; };
    const re = (x: Deck, name: string) => group(ok(x, [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: name })]).deck, name);
    const a = re(move(d, "metric-grid-4", 600, 0), "metric-grid-4");
    expect([Math.abs(a.x - g.x - 600) <= 2, Math.abs(a.y - g.y) <= 2]).toEqual([true, true]);
    const b = re(move(move(d, "metric-grid-4", 500, 0), "metric-grid-4", 100, 24), "metric-grid-4");
    expect([Math.abs(b.x - g.x - 600) <= 2, Math.abs(b.y - g.y - 24) <= 2]).toEqual([true, true]);
    const c = ok(d, copyOps(d.slides[0], [g], 400, 0)).deck, name = c.slides[0].elements.at(-1)!.name, n = re(move(c, name, 200, 0), name);
    expect(Math.abs(n.x - g.x - 600)).toBeLessThanOrEqual(2);
    // Replaced, it stays there at the next replace too.
    const twice = ok(move(d, "metric-grid-4", 600, 0), [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: "metric-grid-4" })]).deck;
    expect(Math.abs(re(twice, "metric-grid-4").x - g.x - 600)).toBeLessThanOrEqual(2);
  });
  it("one nobody moved is centred again as before", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기" })]).deck, g = group(d, "metric-grid");
    const r = ok(d, [ins(0, "metric-grid", { "metric-2": "22분" }, { replace: "metric-grid" })]);
    expect([group(r.deck, "metric-grid").x, group(r.deck, "metric-grid").y]).toEqual([g.x, g.y]);
    expect(notes(r)).not.toMatch(/moved/);
  });
});

describe("r9 7b: a group whose parts were all replaced by hand is not read as moved from one coincidence", () => {
  it("three parts recorded, none left but one new text of an old one's width: no jump", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "spec-list", { "key-1": "첫 배", "value-1": "오전 6시" }, { y: 100, h: 200 })]).deck;
    const g = group(d, "spec-list"), v = part(g, "value-1")!;
    const names = walk(g.children).map((n) => n.el.name);
    const n = ok(d, [{ op: "add", slide: 0, parent: "spec-list", element: { type: "text", name: "by-hand", x: v.x, y: v.y + 260, w: v.w, h: 40, paragraphs: [{ runs: [{ text: "손으로 쓴 줄" }] }] } }, ...names.map((target) => ({ op: "delete", slide: 0, target }))]).deck;
    const r = ok(n, [ins(0, "spec-list", { "key-1": "첫 배", "value-1": "오전 6시" }, { replace: "spec-list" })]);
    expect(notes(r)).not.toMatch(/moved with the group since/);
  });
});

describe("r10 M2: after a part deleted by hand, a replace never pairs an item's words with another item's", () => {
  // Every slot's words name the item they belong to (its number), so a pairing can be read back.
  const value = (id: string, slot: string, i: number): string => /^metric-/.test(slot) ? `${i}${i}%` : /^year-/.test(slot) ? `202${i}` : /^price-/.test(slot) ? `${i}${i},000원` : /^num(ber)?-/.test(slot) ? `0${i}` : id === "feature-matrix" && /^mark-/.test(slot) ? "●" : `항목 ${i}`;
  const CASES: Record<string, string[]> = {
    "metric-grid": ["metric", "label"], "metric-grid-2": ["metric", "label"], "metric-grid-4": ["metric", "label"], process: ["step", "step-#-body"], "timeline-years": ["year", "event"],
    "spec-list": ["key", "value"], comparison: ["left", "right"], pricing: ["tier", "price", "includes"], "label-list": ["item", "item-#-body"], agenda: ["item"], "team-list": ["name", "credential"], "image-grid": ["caption", "sub"],
  };
  const COUNT: Record<string, number> = { "metric-grid-2": 2, "metric-grid-4": 4 };
  const slotName = (f: string, i: number) => (f.includes("#") ? f.replace("#", String(i)) : `${f}-${i}`);
  const words = (id: string) => ({ ...Object.fromEntries(Array.from({ length: COUNT[id] ?? 3 }, (_, k) => CASES[id].map((f) => [slotName(f, k + 1), value(id, slotName(f, k + 1), k + 1)])).flat()), ...(id === "label-list" && { heading: "묶음" }) });
  const bare = (e: Element): Element => { const { slot: _s, ...x } = e; return (x.type === "group" ? { ...x, children: x.children.map(bare) } : x) as Element; };
  /** The item each number's words belong to, wrong where one number holds words of two items. */
  const mixed = (g: GroupEl, id: string) => {
    const at = new Map<string, Set<string>>();
    for (const { el } of walk(g.children)) {
      const s = slotOf(el), f = CASES[id].find((x) => new RegExp(`^${x.includes("#") ? x.replace("#", "[0-9]+") : `${x}-[0-9]+`}$`).test(s)), t = textOf(el);
      if (f && t.trim()) { const n = /\d+/.exec(s)![0]; at.set(n, (at.get(n) ?? new Set()).add(/\d/.exec(f === "year" ? t.slice(3) : t)![0])); }
    }
    return [...at].filter(([, v]) => v.size > 1).map(([n, v]) => `${n}: ${[...v]}`);
  };
  const deckOf = (id: string, old: boolean, recipe: string) => {
    const d = structuredClone(ok(deckFor("forest", recipe), [...(old ? [ins(0, id, words(id), { x: 80, y: 60, w: 540 })] : []), ins(0, id, words(id), old ? { x: 640, y: 60, w: 540 } : {})]).deck);
    if (old) d.slides[0].elements = d.slides[0].elements.map(bare);
    return d;
  };
  for (const id of Object.keys(CASES)) for (const recipe of ["pitch", "report"]) for (const old of [false, true])
    it(`${id} (${recipe}${old ? ", a renamed copy in an older deck" : ""}): every part and every pair of parts deleted in turn`, () => {
      const d0 = deckOf(id, old, recipe), name = d0.slides[0].elements.at(-1)!.name, g0 = group(d0, name);
      const ids = walk(g0.children).map((n) => n.el).filter((e) => e.type === "text").map((e) => e.id);
      const sets = [[], ...ids.map((x) => [x]), ...ids.flatMap((x, i) => ids.slice(i + 1).map((y) => [x, y]))];
      const bad: string[] = [];
      for (const gone of sets) {
        const d = gone.length ? ok(d0, gone.map((target) => ({ op: "delete", slide: 0, target }))).deck : d0;
        const r = applyOps(d, [ins(0, id, undefined, { replace: name })]);
        if (!r.ok) { if (!gone.length) bad.push(`whole: ${r.message}`); continue; }
        if (!gone.length) expect(els(r.deck).filter((e) => /^항목|%$/.test(textOf(e))).length).toBe(els(d0).filter((e) => /^항목|%$/.test(textOf(e))).length);
        const m = mixed(group(r.deck, name), id);
        if (m.length) bad.push(`${gone.map((x) => g0.children.find((e) => e.id === x)?.name ?? x).join("+") || "none"} → ${m.join("; ")}`);
      }
      expect(bad).toEqual([]);
    }, 60000);
  const M3 = { title: "세 지표", "metric-1": "82%", "label-1": "예약 이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율", source: "자료: 병원 집계" };
  it("metric-grid with its first figure deleted: the replace fails and says what is missing, as it did", () => {
    let d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M3)]).deck;
    d = ok(d, [{ op: "delete", slide: 0, target: "metric-1" }]).deck;
    const m = failure(d, [ins(0, "metric-grid", undefined, { replace: "metric-grid" })]);
    expect(m).toMatch(/component 'metric-grid' needs 'metric-1' filled/);
    expect(m).toMatch(/"metric-grid" has no "metric-1" left, deleted by hand/);
    // With its words given again, every figure stays with its label.
    const g = group(ok(d, [ins(0, "metric-grid", { "metric-1": "85%" }, { replace: "metric-grid" })]).deck, "metric-grid");
    expect([1, 2, 3].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))])).toEqual([["85%", "예약 이행률"], ["24분", "평균 대기"], ["3.1배", "회전율"]]);
  });
  it("process with its first step deleted fails; with the whole first item deleted too", () => {
    const P = { "step-1": "듣기", "step-1-body": "열 지점 면담", "step-2": "고르기", "step-2-body": "두 안 비교", "step-3": "바꾸기", "step-3-body": "한 지점 시범" };
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", P)]).deck;
    for (const gone of [["step-1"], ["num-1", "step-1", "step-1-body", "track-1"]])
      expect(failure(ok(d, gone.map((target) => ({ op: "delete", slide: 0, target }))).deck, [ins(0, "process", undefined, { replace: "process" })])).toMatch(/needs 'step-1' filled/);
  });
  it("a second group of this build (its parts record their slots) with its first figure deleted fails too", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M3, { x: 80, y: 80, w: 540 }), ins(0, "metric-grid", M3, { x: 660, y: 80, w: 540 })]).deck;
    const gone = part(group(d, "metric-grid-2"), "metric-1")!;
    expect(failure(ok(d, [{ op: "delete", slide: 0, target: gone.id }]).deck, [ins(0, "metric-grid", undefined, { replace: "metric-grid-2" })])).toMatch(/needs 'metric-1' filled/);
  });
  it("an older deck's renamed copy is read whole: labels only under some figures, in the original or in the copy", () => {
    const { "label-3": _l, ...two } = M3, B = { "metric-1": "91%", "label-1": "도입 뒤 이행률", "metric-2": "15분", "label-2": "도입 뒤 대기", "metric-3": "3.9배", "label-3": "도입 뒤 회전" };
    const read = (first: Record<string, string>, second: Record<string, string>) => {
      const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", first, { x: 80, y: 80, w: 540 }), ins(0, "metric-grid", second, { x: 660, y: 80, w: 540 })]).deck);
      d.slides[0].elements = d.slides[0].elements.map(bare);
      const r = ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]), g = group(r.deck, "metric-grid-2");
      return { n: notes(r), got: [1, 2, 3].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))]) };
    };
    const a = read(two, B);
    expect(a.got).toEqual([["91%", "도입 뒤 이행률"], ["12분", "도입 뒤 대기"], ["3.9배", "도입 뒤 회전"]]);
    expect(a.n).toMatch(/"metric-4" is "metric-1"/);
    const { "label-1": _b, ...late } = B, b = read(M3, late);
    expect(b.got.map(([m]) => m)).toEqual(["91%", "12분", "3.9배"]);
    expect(b.got.slice(1).map(([, l]) => l)).toEqual(["도입 뒤 대기", "도입 뒤 회전"]);
  });
});

describe("r10 m2: a variant is one the layout has, and one it cannot draw is said", () => {
  const P = { "step-1": "듣기", "step-2": "고르기", "step-3": "바꾸기" }, M = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율" };
  const T = { "year-1": "2024", "event-1": "개관", "year-2": "2025", "event-2": "증축", "year-3": "2026", "event-3": "야간 개방" }, M4 = { ...M, "metric-4": "12곳", "label-4": "분관" };
  const LAYOUTS = [["process", P], ["metric-grid", M], ["metric-grid-4", M4], ["timeline-years", T]] as const;
  const leads = (g: GroupEl) => walk(g.children).map((n) => n.el).filter((e) => /^(metric|step|year)-[0-9]+$/.test(slotOf(e)));
  const across = (g: GroupEl) => { const ys = leads(g).map((e) => e.y); return Math.max(...ys) - Math.min(...ys) <= 8; };
  it("an unknown variant fails and names the ones there are, on an insert and a replace", () => {
    for (const [id, t] of LAYOUTS) expect(failure(deckFor("forest", "pitch"), [ins(0, id, { ...t, variant: "grid" })])).toMatch(new RegExp(`component '${id}' has no variant 'grid'; variants: columns, rows`));
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", P)]).deck;
    for (const v of ["inset", "row", "열"]) expect(failure(d, [ins(0, "process", { variant: v }, { replace: "process" })])).toMatch(/has no variant/);
    expect(failure(deckFor("forest", "pitch"), [ins(0, "split-image", { title: "능선", variant: "columns" })])).toMatch(/component 'split-image' has no variant 'columns'; variants: inset, bleed/);
    for (const v of ["rows", "Columns", " rows ", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "process", { ...P, title: "세 단계", variant: v })])).toBe("");
    for (const v of ["inset", "bleed", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "split-image", { title: "능선", variant: v })])).toBe("");
  });
  for (const [id, t] of LAYOUTS) for (const recipe of ["pitch", "keynote", "report"])
    it(`${id} in ${recipe}: asked for rows or columns it draws them or says why not, in every box`, () => {
      for (const [title, geo] of [["", {}], ["", { y: 400, h: 200 }], ["", { y: 480, h: 130 }], ["", { y: 300, h: 300 }], ["한 줄 제목", {}]] as const) for (const v of ["rows", "columns"]) {
        const r = ok(deckFor("forest", recipe), [ins(0, id, { ...t, variant: v, ...(title && { title }) }, geo)]), said = notes(r).includes(`"variant":"${v}" is not drawn`);
        expect([v, title, geo, said]).toEqual([v, title, geo, across(group(r.deck, id)) !== (v === "columns")]);
        if (said && v === "rows") expect(notes(r)).toMatch(/give it a "title"|larger h/);
      }
    });
  it("a kept variant that is not drawn is said at the replace too, and one that is drawn is not", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, variant: "rows" })]).deck;
    expect(notes(ok(d, [ins(0, "process", undefined, { replace: "process" })]))).toMatch(/"variant":"rows" is not drawn/);
    const r = ok(d, [ins(0, "process", { title: "세 단계" }, { replace: "process" })]);
    expect(notes(r)).not.toMatch(/is not drawn/);
    expect(across(group(r.deck, "process"))).toBe(false);
  });
  it("rows asked for are drawn wherever they fit, also where the columns would fill as much of the box", () => {
    for (const h of [300, 340, 388]) expect(across(group(ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, "step-1-body": "열 지점 면담", "step-2-body": "두 안 비교", "step-3-body": "한 지점 시범", variant: "rows" }, { y: 220, h })]).deck, "process"))).toBe(false);
  });
  it("four figures whose labels are too long for one row draw 2 × 2, and columns asked for are said", () => {
    const long = Object.fromEntries(Object.entries(M4).map(([k, v]) => [k, /^label/.test(k) ? `${v} 한 해 동안 모든 분관을 합친 값\n지난해 같은 기간과 견준 것\n세 번째 줄` : v]));
    const r = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", { ...long, title: "네 지표", variant: "columns" })]);
    expect(across(group(r.deck, "metric-grid-4"))).toBe(false);
    expect(notes(r)).toMatch(/"variant":"columns" is not drawn.*labels/);
  });
  it("a timeline with a now marker keeps its columns and says so", () => {
    expect(notes(ok(deckFor("forest", "pitch"), [ins(0, "timeline-years", { ...T, title: "세 해", now: "지금", variant: "rows" })]))).toMatch(/"variant":"rows" is not drawn.*now marker/);
  });
  it("a deck that recorded a variant the layout does not have: the replace drops it and says so", () => {
    const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, title: "세 단계" })]).deck);
    group(d, "process").component!.options.variant = "grid";
    const r = ok(d, [ins(0, "process", undefined, { replace: "process" })]);
    expect(notes(r)).toMatch(/dropped: variant grid \(it has no such variant\)/);
    expect(group(r.deck, "process").component!.options).not.toHaveProperty("variant");
  });
  it("on a report page that shares its area with bullets, rows that do not fit there are said", () => {
    const base = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "이행", headline: "이행률이 올랐습니다", body: "하나\n둘\n셋\n넷", source: "자료: 병원 집계" })]).deck;
    const r = ok(base, [ins(0, "metric-grid", { ...M, variant: "rows" })]);
    expect(notes(r).includes('"variant":"rows" is not drawn')).toBe(across(group(r.deck, "metric-grid")));
  });
});

describe("r10: what the new failures must not catch", () => {
  it("a re-run that turns every word off by name is not one that lost them", () => {
    const d = ok(deckFor("ledger", "report"), [ins(0, "page-furniture", { "section-label": "02 이용", "deck-name": "이용 리뷰" })]).deck;
    const r = ok(d, [ins(0, "page-furniture", { "section-label": "none", "deck-name": "none" }, { replace: "page-furniture" })]);
    expect(els(r.deck).filter((e) => e.type === "text").map((e) => slotOf(e))).toEqual(["page-number"]);
  });
  it("a component of the user's own whose parts are named variant and size takes words there", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "group", name: "card", children: ["variant", "size"].map((name, i) => ({ type: "text", name, x: 80, y: 80 + 60 * i, w: 300, h: 40, paragraphs: [{ runs: [{ text: name }] }] })) } }]).deck;
    const r = ok(d, [{ op: "saveComponent", slide: 0, target: "card", name: "Card" }]), c = r.saved![0];
    putUserComponent(c);
    try {
      const g = ok(r.deck, [{ op: "addSlide" }, ins(1, c.id, { variant: "왕복", size: "대형" })]).deck.slides[1].elements[0];
      expect(walk([g]).map((n) => textOf(n.el)).filter(Boolean)).toEqual(["왕복", "대형"]);
    } finally { dropUserComponent(c.id); }
  });
  it("a duration of years and months is no qualifier", () => {
    for (const t of ["1년 2개월", "1일 3시간"]) {
      const g = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: t, caption: "준비" })]).deck.slides[0].elements[0] as GroupEl;
      const runs = part(g, "number")!.paragraphs[0].runs;
      expect([t, runs[0].size === Math.max(...runs.map((r) => r.size!))]).toEqual([t, true]);
    }
  });
});
