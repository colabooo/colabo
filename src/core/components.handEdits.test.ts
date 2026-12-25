// @vitest-environment happy-dom
// What the user set or locked stays: locked blocks, parts and pages through the app's own writes, a recorded slot over
// a part's name, a row lit and lit off, words' colours set by hand when the photo changes. Titles keep their round and
// item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples are from other trades (a
// clinic network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type Deck, type Element, type GroupEl, type TextEl, type TableEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, notes, lint, ins } from "./fixtures/deck";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset, putAsset } from "./assets";
import { getComponent } from "./components";
import { fitOps } from "./fit";
import { copyOps } from "../editor/clipboard";

const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const sizeOf = (e: Element) => Math.max(...(e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const PAGE = { "section-label": "2. 이용 현황", title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };
const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A wide photo whose cells are `cell(k)`. */
async function photo(cell: (k: number) => string, n = 0) { const id = await putAsset(new Uint8Array([...PX, ...Array(n).fill(0)])); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => cell(k)), spread: undefined, texture: undefined }); return id; }

describe("r11 item 8: left from the W5 re-review", () => {
  const YEARS = { title: "항로가 열린 해", "year-1": "1998", "event-1": "첫 구간", "year-2": "2007", "event-2": "둘째 구간", "year-3": "2016", "event-3": "셋째 구간" };
  const arranged = (a: Record<string, string>, b: Record<string, string>) => lint(ok(deckFor("forest", "pitch"), [ins(0, "timeline-years", a), { op: "addSlide" }, ins(1, "timeline-years", b)]).deck, "role-size").filter((f) => f.message.includes("is set")).map((f) => f.message);

  it("the arrangement lint offers only a variant that can be drawn (n1)", () => {
    const [m, ...rest] = arranged({ ...YEARS, variant: "rows" }, { ...YEARS, now: "지금", "now-at": "2" });
    expect(rest).toEqual([]);
    expect(m).toContain('"variant":"columns"');
    expect(m).not.toContain('"variant":"rows"');
    // Neither has a marker: both ways are offered.
    const [both] = arranged({ ...YEARS, variant: "rows" }, { ...YEARS, variant: "columns" });
    expect(both).toContain('"variant":"columns"');
    expect(both).toContain('"variant":"rows"');
  });

  const G = { "metric-1": "14년", "label-1": "운영", "metric-2": "62곳", "label-2": "병원", "metric-3": "9명", "label-3": "인력" };
  const second = () => ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", G, { y: 120, h: 200 }), ins(0, "metric-grid", G, { y: 400, h: 200 })]).deck;
  for (const [what, slot] of [["padded", " metric-1 "], ["unknown", "bogus"], ["a duplicate", "metric-2"], ["an item it has not", "metric-9"]])
    it(`a slot that is ${what} in a file: the group's replace reads the part by its place (n2)`, () => {
      const raw = structuredClone(second()) as Deck, g = raw.slides[0].elements[1] as GroupEl, names = g.children.map(slotOf);
      (g.children.find((e) => slotOf(e) === "metric-1") as Element).slot = slot;
      const d = decodeDeck(encodeDeck(raw, getAsset)).deck, r = ok(d, [ins(0, "metric-grid", { "label-1": "운영 햇수" }, { replace: "metric-grid-2" })]), done = group(r.deck, "metric-grid-2");
      expect(done.children.map(slotOf).sort()).toEqual([...names].sort());
      const words = (n: string) => part(done, n).paragraphs.map((p) => p.runs.map((x) => x.text).join("")).join("\n");
      expect([1, 2, 3].map((k) => words(`metric-${k}`))).toEqual(["14년", "62곳", "9명"]);
      expect([1, 2, 3].map((k) => words(`label-${k}`))).toEqual(["운영 햇수", "병원", "인력"]);
    });
  it("a slot that is another part's, and no part's here, is the recorded one: the replace says what is missing", () => {
    const raw = structuredClone(second()) as Deck;
    ((raw.slides[0].elements[1] as GroupEl).children.find((e) => slotOf(e) === "metric-1") as Element).slot = "title";
    const r = applyOps(decodeDeck(encodeDeck(raw, getAsset)).deck, [ins(0, "metric-grid", {}, { replace: "metric-grid-2" })]);
    expect(!r.ok && r.message).toContain("needs 'metric-1' filled");
  });
  it("a part renamed by hand keeps its recorded slot", () => {
    const d = ok(second(), [{ op: "update", target: "metric-4", props: { name: "햇수" } }]).deck;
    const r = ok(d, [ins(0, "metric-grid", undefined, { replace: "metric-grid-2" })]);
    expect(part(group(r.deck, "metric-grid-2"), "metric-1").paragraphs[0].runs.map((x) => x.text).join("")).toBe("14년");
  });

  it("a size is whole px, drawn and said alike, and may be a number (n3)", () => {
    for (const size of ["96.5", 96.5, 96]) {
      const r = ok(deckFor("forest", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...G, size } }]);
      expect(Math.max(...part(group(r.deck, "metric-grid"), "metric-1").paragraphs[0].runs.map((x) => x.size!))).toBe(96);
      expect(notes(r)).not.toContain("97px");
    }
    const r = applyOps(deckFor("forest", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...G, size: 5 } }]);
    expect(!r.ok && r.message).toContain('"size" is a number of px, 12 or more');
  });
});

describe("r12 M3: a known, unique recorded slot wins over the part's name", () => {
  const CASES: [string, string, Record<string, string>][] = [
    ["keynote", "hero-stat", { number: "42%", caption: "대출이 는 관", footnote: "자료: 도서관 통계" }],
    ["report", "metric-grid", { title: "세 지표", "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", "metric-3": "3배", "label-3": "회전" }],
    ["pitch", "process", { title: "네 단계", "step-1": "듣기", "step-1-body": "묻는다", "step-2": "고르기", "step-2-body": "추린다", "step-3": "바꾸기", "step-3-body": "바꾼다" }],
    ["report", "spec-list", { "key-1": "좌석", "value-1": "120석", "key-2": "열람실", "value-2": "3곳", "key-3": "문", "value-3": "2개" }],
    ["pitch", "before-after", { before: "3일\n손으로", after: "40분\n바로" }],
    ["pitch", "timeline-years", { "year-1": "2024", "event-1": "시범", "year-2": "2025", "event-2": "확대", "year-3": "2026", "event-3": "전체" }],
    ["report", "comparison", { "left-title": "지금", "left-1": "손으로", "left-2": "느림", "right-title": "바꾼 뒤", "right-1": "자동", "right-2": "빠름" }],
    ["report", "closing", { message: "결정이 필요하다", "who-1": "운영팀", "step-1": "계약", "when-1": "3월", "who-2": "기획팀", "step-2": "예산", "when-2": "4월" }],
  ];
  it.each(CASES)("%s %s: a pasted copy's part renamed to any other slot's name or family keeps its words", (recipe, comp, text) => {
    const d0 = ok(deckFor("ink", recipe), [ins(0, comp, text)]).deck, d = ok(d0, copyOps(d0.slides[0], [group(d0, comp)], 16, 16)).deck, g = group(d, `${comp}-2`);
    const parts = walk(g.children).map((n) => n.el).filter((e) => e.paragraphs && textOf(e)), want = new Map(parts.map((e) => [slotOf(e), textOf(e)]));
    const names = new Set([...parts.map(slotOf), ...Object.keys(getComponent(comp)!.aliases ?? {}), "title", "source", "caption", "label-9", "step-9", "메모"]);
    const wrong: string[] = [];
    for (const p of parts) for (const name of names) {
      const r = applyOps(d, [{ op: "update", target: p.id, props: { name } }, ins(0, comp, {}, { replace: g.id })]);
      if (!r.ok) { if (!r.message.includes("already exists")) wrong.push(`${slotOf(p)} as "${name}": ${r.message}`); continue; }
      const got = new Map(walk(group(r.deck, `${comp}-2`).children).map((n) => [slotOf(n.el), textOf(n.el)]));
      for (const [slot, words] of want) if (got.get(slot) !== words) wrong.push(`${slotOf(p)} as "${name}": ${slot} "${got.get(slot)}"`);
    }
    expect(wrong).toEqual([]);
  });
  it("of two parts that claim one slot and whose names say nothing, the first has it", () => {
    const d = ok(deckFor("ink", "report"), [ins(0, "hero-stat", { number: "42%", caption: "대출이 는 관" })]).deck, g = group(d, "hero-stat");
    const c = part(g, "caption"), raw = structuredClone(d);
    const g2 = group(raw, "hero-stat");
    g2.children.push({ ...structuredClone(c), id: "e_extra1", name: "메모", slot: "number", paragraphs: [{ runs: [{ text: "덧붙인 말" }] }] } as TextEl);
    for (const e of g2.children) if (e.name === "number") { e.name = "숫자"; e.slot = "number"; }
    expect(textOf(part(group(ok(raw, [ins(0, "hero-stat", {}, { replace: "hero-stat" })]).deck, "hero-stat"), "number"))).toBe("42%");
  });
});

describe("r12 P1, m14: what the user locked, the app's own writes leave alone and say so", () => {
  const shared = (recipe = "report") => ok(deckFor("ink", recipe), [ins(0, "report-page", PAGE), ins(0, "chart-pair", PAIR)]).deck;
  const lock = (d: Deck, target: string) => ok(d, [{ op: "update", target, props: { locked: true } }]).deck;
  const inner = (d: Deck, g: string, slot: string) => part<Element>(group(d, g), slot);
  const five = { body: Array.from({ length: 5 }, (_, i) => `줄 ${i + 1} 대출은 두 해 이어 늘었다`).join("\n") };

  it("a locked block, and one with a locked part, stays on the page's re-lay and keeps its lock; the bullets go under it", () => {
    for (const pick of [() => "chart-pair", (d: Deck) => inner(d, "chart-pair", "chart-1").id]) {
      const r0 = shared();
      const target = pick(r0), dl = ok(r0, [{ op: "update", target, props: { locked: true } }]).deck, before = JSON.stringify(group(dl, "chart-pair"));
      const r = ok(dl, [ins(0, "report-page", five, { replace: "report-page" })]);
      expect(JSON.stringify(group(r.deck, "chart-pair"))).toBe(before);
      const body = inner(r.deck, "report-page", "body"), block = group(r.deck, "chart-pair");
      expect(body.y).toBeGreaterThanOrEqual(block.y + block.h + 24);
      expect(notes(r)).toContain('"chart-pair" is locked by the user (or a part of it is) and stays as it is; the bullets go under it');
    }
  });
  it("a locked page, or its locked bullets, stay when the block is replaced or put there; the block takes the room over them", () => {
    for (const what of ["page", "body"]) {
      const d0 = shared(), d = lock(d0, what === "page" ? "report-page" : inner(d0, "report-page", "body").id), before = JSON.stringify(group(d, "report-page"));
      for (const more of [{ h: 160 }, {}, { h: 900 }]) {
        const r = ok(d, [ins(0, "chart-pair", {}, { replace: "chart-pair", ...more })]), block = group(r.deck, "chart-pair");
        expect(JSON.stringify(group(r.deck, "report-page")), what).toBe(before);
        expect(block.y + block.h).toBeLessThanOrEqual(inner(r.deck, "report-page", "body").y);
        expect(notes(r)).toContain('the bullets of "report-page" are locked by the user and stay at y');
      }
      const chart = ok(d, [{ op: "delete", target: "chart-pair" }, { op: "add", slide: 0, element: { type: "chart", name: "c", kind: "bar", categories: ["가"], series: [{ name: "s", values: [1] }] } }]);
      expect(JSON.stringify(group(chart.deck, "report-page"))).toBe(before);
    }
    // Bullets that fill the page leave no room over them.
    const full = lock(ok(deckFor("ink", "report"), [ins(0, "report-page", { ...PAGE, ...five })]).deck, "report-page"), r = ok(full, [ins(0, "chart-pair", PAIR)]);
    expect(JSON.stringify(group(r.deck, "report-page"))).toBe(JSON.stringify(group(full, "report-page")));
    expect(notes(r)).toContain("locked by the user and stay where they are");
  });
  it("a locked rule on the page stays; both locked, both stay", () => {
    const page = ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE)]).deck, rule = inner(page, "report-page", "rule");
    if (rule) expect(inner(ok(lock(page, rule.id), [ins(0, "metric-grid", { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기" })]).deck, "report-page", "rule")).toEqual({ ...rule, locked: true });
    const d = lock(lock(shared(), "chart-pair"), "report-page"), before = JSON.stringify(d.slides[0].elements);
    expect(JSON.stringify(ok(d, [{ op: "insertComponent", slide: 0, component: "page-furniture", text: { "deck-name": "도서관" } }]).deck.slides[0].elements.slice(0, 2))).toBe(before);
  });
  it("a replace keeps the locks of its group and parts", () => {
    const d0 = shared(), d = lock(lock(d0, inner(d0, "chart-pair", "chart-2").id), "chart-pair"), r = ok(d, [ins(0, "chart-pair", { "chart-1-title": "대출 권수" }, { replace: "chart-pair" })]).deck;
    expect(group(r, "chart-pair").locked).toBe(true);
    expect(walk(group(r, "chart-pair").children).filter((n) => n.el.locked).map((n) => slotOf(n.el))).toEqual(["chart-2"]);
  });
  it("holdSizes leaves a locked layout out and says so, and holds the others", () => {
    const g = (slide: number, size: string) => ins(slide, "metric-grid", { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", size });
    const d0 = ok(deckFor("ink", "pitch"), [{ op: "addSlide" }, { op: "addSlide" }, g(0, "64"), g(1, "120"), g(2, "96")]).deck, d = lock(d0, d0.slides[1].elements[0].id), before = JSON.stringify(d.slides[1]);
    const r = ok(d, [{ op: "holdSizes" }]), size = (i: number) => sizeOf(part(group(r.deck, "metric-grid", i), "metric-1"));
    expect([size(0), size(1), size(2)]).toEqual([64, 120, 64]);
    expect(JSON.stringify(r.deck.slides[1])).toBe(before);
    expect(notes(r)).toMatch(/held .* at 64px on slide 3.*Not held: .* on slide 2: locked by the user/);
    const p = lock(d0, part(group(d0, "metric-grid", 1), "label-1").id);
    expect(JSON.stringify(ok(p, [{ op: "holdSizes" }]).deck.slides[1])).toBe(JSON.stringify(p.slides[1]));
  });
  it("a step run leaves a locked element's opacity, on the first slide and its copies", () => {
    const t = (name: string, y: number, more: object = {}) => ({ op: "add", slide: 0, element: { type: "text", name, x: 80, y, w: 400, h: 40, paragraphs: [{ runs: [{ text: name }] }], ...more } });
    const d0 = ok(deckFor("ink", "lesson"), [t("one", 100), t("two", 200), t("stay", 300), t("a", 400), t("b", 460)]).deck;
    const d = lock(lock(ok(d0, [{ op: "group", targets: ["a", "b"], slide: 0, name: "pair" }]).deck, "stay"), "a"), r = ok(d, [{ op: "stepRun", slide: 0, steps: [{ focus: ["one"] }, { focus: ["two"] }] }]);
    for (const s of r.deck.slides) {
      const op = (name: string) => walk(s.elements).find((n) => n.el.name === name)!.el.opacity;
      expect([op("stay"), op("a"), op("pair")]).toEqual([undefined, undefined, undefined]);
      expect(op("b")).toBeLessThan(1);
    }
    expect(notes(r)).toContain('"stay", "a" are locked by the user and keep their opacity');
  });
  it("a crop leaves the scrim and the words' colours where one of them, or the group, is locked, and says so", async () => {
    const light = await photo(() => "#f4f4f4ff"), dark = await photo((k) => (k < 8 ? "#101010ff" : "#202020ff"), 1);
    const d0 = ok(deckFor("daylight", "keynote"), [ins(0, "statement-center", { claim: "천천히 걸으면\n더 많이 보인다" }, { images: { image: light } })]).deck;
    const swap = (d: Deck) => ok(d, [{ op: "update", slide: 0, target: "image", props: { assetId: dark } }]), rest = (d: Deck) => JSON.stringify(group(d, "statement-center").children.filter((e) => e.name !== "image"));
    // Unlocked, the dark photo moves the scrim and turns the words.
    for (const slot of ["scrim", "claim"]) expect(part<Element>(group(swap(d0).deck, "statement-center"), slot)).not.toEqual(part<Element>(group(d0, "statement-center"), slot));
    for (const what of ["scrim", "claim", "statement-center"]) {
      const d = lock(d0, what), r = swap(d);
      expect(rest(r.deck), what).toBe(rest(d));
      expect(notes(r)).toContain(`"${what}" is locked by the user`);
    }
  });
  it("a theme change does not grow a locked table's rows; its own change does", () => {
    const table = { op: "add", slide: 0, element: { type: "table", name: "t", x: 80, y: 120, w: 600, h: 120, columns: [300, 300], rows: [60, 60], cells: [["가", "나"], ["다", "라"]].map((row) => row.map((text) => ({ paragraphs: [{ runs: [{ text }] }] }))) } };
    const d = ok(deckFor("ink", "report"), [table]).deck, locked = lock(d, "t"), tall = () => 90;
    const themed = (x: Deck) => ok(x, [{ op: "setTheme", preset: "forest" }]).deck;
    expect(fitOps(d, themed(d), tall)).toHaveLength(1);
    expect(fitOps(locked, themed(locked), tall)).toEqual([]);
    const own = ok(locked, [{ op: "updateCell", target: "t", row: 0, col: 0, props: { paragraphs: [{ runs: [{ text: "길게" }] }] } }]).deck;
    expect(fitOps(locked, own, tall)).toHaveLength(1);
  });
});

describe("r12 m3, m4: a table's focus", () => {
  const ROWS = "지점\t예약\n본관\t1,204\n분관\t688\n신관\t410";
  const table = (d: Deck) => part<TableEl>(group(d, "table-clean"), "table");
  const made = (focus = "1") => ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: ROWS, focus })]).deck;
  const again = (d: Deck, text: Record<string, string> = {}) => ok(d, [ins(0, "table-clean", text, { replace: "table-clean" })]);
  const cell = (d: Deck, row: number, col: number, props: object) => ok(d, [{ op: "updateCell", target: table(d).id, row, col, props }]).deck;
  const run = (d: Deck, row: number, col: number) => { const { text: _t, size: _s, ...r } = table(d).cells[row][col].paragraphs[0].runs[0]; return { fill: table(d).cells[row][col].fill, ...r }; };

  it("a row lit and lit off again is as it was, and so is one set by hand before, while or after it is lit", () => {
    const plain = run(made("2"), 1, 1), off = (d: Deck) => again(d, { focus: "2" }).deck;
    for (const c of [0, 1]) expect(run(off(made()), 1, c)).toEqual(run(made("2"), 1, c));
    expect(plain).toEqual({ fill: undefined });
    // While lit.
    const lit = cell(made(), 1, 1, { fill: "#ffeeaa", paragraphs: [{ runs: [{ text: "1,204", italic: true, color: "#aa0000" }] }] });
    expect(run(again(lit).deck, 1, 1)).toEqual({ fill: "#ffeeaa", italic: true, color: "#aa0000", weight: 600 });
    expect(run(off(lit), 1, 1)).toEqual({ fill: "#ffeeaa", italic: true, color: "#aa0000" });
    // Before: a fill, a bold figure and a bold, coloured name go through it.
    let d = made("none");
    d = cell(d, 1, 1, { fill: "#ffeeaa", paragraphs: [{ runs: [{ text: "1,204", weight: 600 }] }] });
    d = cell(d, 1, 0, { fill: "surface", paragraphs: [{ runs: [{ text: "본관", weight: 700, color: "#aa0000" }] }] });
    const hand = [run(d, 1, 0), run(d, 1, 1)], on = again(d, { focus: "1" }).deck;
    expect([run(on, 1, 0), run(on, 1, 1)]).toEqual(hand);
    expect(run(on, 1, 1).weight).toBe(600);
    for (const x of [off(on), off(again(on).deck), again(on, { focus: "none" }).deck]) expect([run(x, 1, 0), run(x, 1, 1)]).toEqual(hand);
    expect(table(off(on)).cells[2][1].fill).toBe("surface");
  });
  it("a focus that names no row is said, at insert and when the new rows lack it", () => {
    for (const focus of ["9", "없음", "2,3", "지점"]) expect(notes(ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: ROWS, focus })])), focus).toContain(`"focus":"${focus}" names nothing here, so nothing is lit by it (a row's number, 1–3, or its first cell's words)`);
    for (const focus of ["1", "본관", "none", "0"]) expect(notes(ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: ROWS, focus })]))).not.toContain("names nothing");
    const r = again(made("본관"), { table: "지점\t예약\n북관\t9\n남관\t12" });
    expect(notes(r)).toContain("dropped: focus 본관 (the new rows have none of that name or number)");
    expect(notes(r)).not.toContain("options kept");
    expect(group(r.deck, "table-clean").component!.options.focus).toBeUndefined();
    expect(notes(ok(deckFor("ink", "pitch"), [ins(0, "process", { "step-1": "접수", "step-2": "진료", "step-3": "수납", focus: "7" })]))).toMatch(/"focus":"7" names no item here \(it takes an item's number: 1–3\)/);
  });
});

describe("r12 items 3, 4: the words' colours come back with another photo, or none", () => {
  const T = { claim: "천천히 걸으면\n더 많이 보인다", support: "강변길은 물때를 따라 바뀝니다" };
  const put = async (preset: string, tone: string, n: number) => ok(deckFor(preset, "keynote"), [{ ...ins(0, "statement-center", T), images: { image: await photo(() => tone, n) } }]).deck;
  const colours = (d: Deck, slot = "claim") => part(group(d, "statement-center"), slot).paragraphs.map((p) => p.runs[0].color ?? "text");
  const again = (d: Deck, images: Record<string, string>) => ok(d, [{ ...ins(0, "statement-center", {}, { replace: "statement-center" }), images }]).deck;
  const bare = (preset: string) => ok(deckFor(preset, "keynote"), [ins(0, "statement-center", T)]).deck;
  const PRESETS: [string, string, string][] = [["daylight", "#14161aff", "#f2f2f2ff"], ["forest", "#14161aff", "#f2f2f2ff"], ["noir", "#f2f2f2ff", "#14161aff"], ["marigold", "#14161aff", "#f2f2f2ff"], ["ledger", "#14161aff", "#f2f2f2ff"]];

  it.each(PRESETS)("%s: with the photo removed the words are as without one, in no colour of the ground", async (preset, tone) => {
    const d = await put(preset, tone, 3);
    expect(colours(d)[0]).toBe("bg");
    const r = again(d, { image: "none" }), plain = bare(preset);
    expect([colours(r), colours(r, "support")]).toEqual([colours(plain), colours(plain, "support")]);
    expect(walk(group(r, "statement-center").children).map((n) => slotOf(n.el))).not.toContain("scrim");
    expect(lint(r, "contrast")).toEqual([]);
    // Also from a deck of an older build, with no record of what was swapped: no words in the ground's colour.
    const old = structuredClone(d);
    delete group(old, "statement-center").component!.look;
    expect([...colours(again(old, { image: "none" })), ...colours(again(old, { image: "none" }), "support")]).not.toContain("bg");
  });
  it.each(PRESETS)("%s: a photo of the other tone takes them back, the first one again turns them again", async (preset, tone, other) => {
    const d = await put(preset, tone, 4), before = colours(d), swapped = again(d, { image: await photo(() => other, 5) });
    expect(colours(swapped)).toEqual(colours(await put(preset, other, 6)));
    expect(colours(again(swapped, { image: await photo(() => tone, 4) }))).toEqual(before);
    expect(colours(again(d, {}))).toEqual(before);
  });
  it("a photo swapped with update records the words it turned, and a colour set by hand stays", async () => {
    const d0 = await put("daylight", "#f2f2f2ff", 7), dark = await photo(() => "#14161aff", 8);
    const d = ok(d0, [{ op: "update", slide: 0, target: "image", props: { assetId: dark } }]).deck;
    expect(colours(d)).toEqual(["bg", "#5ba1ff"]);
    expect(colours(again(d, { image: "none" }))).toEqual(colours(bare("daylight")));
    const hand = ok(d, [{ op: "update", target: part(group(d, "statement-center"), "support").id, props: { style: { color: "#ffd400" } } }]).deck;
    expect(colours(again(hand, {}), "support")).toEqual(["#ffd400"]);
  });
});
