// @vitest-environment happy-dom
// Round 11 fixes (W6, fix/r7-frictions): what the round-7 decks met. Examples from other trades (a hospital booking
// system, a city library, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset } from "./assets";
import { lintDeck } from "../lint/rules";
import { cellParagraphs, cellStyle } from "./table";
import { barFill, cartesianLayout, chartColors, receded, sliceLabelColor, touchingLabels } from "./chart";
import { presetTheme, THEME_IDS, themeName } from "./themes";
import { chartXml } from "../export/pptx/chart";
import { linePx } from "./textLayout";
import { KB_RECIPES } from "../kb";
import { fitInsert, prepareFitOps } from "../ai/fit";
import { prepareBatch } from "../ai/batch";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });

const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
const BA = { "before-label": "지금", before: "8시간\n전화와 종이로 접수", "after-label": "도입 뒤", after: "10분\n창구에서 바로 접수" };
const box = (els: Element[]) => ({ top: Math.min(...els.map((e) => e.y)), bottom: Math.max(...els.map((e) => e.y + e.h)) });

const PAGE = { "section-label": "2. 이용 현황", title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계, 2025년 결산" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };

describe("r11 item 2: a report page's blocks keep their parts and their hand edits", () => {
  const shared = () => ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE), ins(0, "chart-pair", PAIR), { op: "update", target: "chart-1", props: { axis: "full", fontSize: 22 } }, { op: "update", target: "chart-2", props: { axis: "full", max: 40 } }]).deck;
  const look = (d: Deck, name: string) => { const c = part<ChartEl>(group(d, "chart-pair"), name); return [c.axis ?? "full", c.fontSize, c.max]; };
  const ids = (g: GroupEl) => walk(g.children).map(({ el }) => `${slotOf(el)} ${el.id}`);

  it("something else inserted on the page, and deleted again, leaves the others exactly as they were", () => {
    const d = shared(), before = JSON.stringify(d.slides[0]);
    for (const op of [ins(0, "hero-stat", { number: "42%", caption: "대출이 는 관" }), ins(0, "statement-center", { claim: "책은 짧게\n읽기는 길게" }), ins(0, "process", { "step-1": "고르기", "step-2": "빌리기" }, { x: 80, y: 300, w: 400 })]) {
      const r = ok(d, [op]), id = r.created[0];
      expect(JSON.stringify(r.deck.slides[0].elements.filter((e) => e.id !== id)), op.component).toBe(JSON.stringify(d.slides[0].elements));
      expect(JSON.stringify(ok(r.deck, [{ op: "delete", target: id }]).deck.slides[0])).toBe(before);
    }
  });

  it("the page's own bullets changed re-lay the block with its ids and its charts as set by hand", () => {
    const d = shared(), was = ids(group(d, "chart-pair"));
    const d2 = ok(d, [ins(0, "report-page", { body: `${PAGE.body}\n서부관은 개관 첫해라 비교할 해가 없다` }, { replace: "report-page" })]).deck;
    expect(ids(group(d2, "chart-pair"))).toEqual(was);
    expect(look(d2, "chart-1").slice(0, 2)).toEqual(["full", 22]);
    expect(look(d2, "chart-2")).toEqual(["full", 18, 40]);
    // An older deck's group, with no record of how it was drawn, keeps them on the page's re-lay too.
    const old = structuredClone(d);
    delete group(old, "chart-pair").component!.look;
    const d3 = ok(old, [ins(0, "report-page", { body: PAGE.body }, { replace: "report-page" })]).deck;
    expect(look(d3, "chart-2")).toEqual(["full", 18, 40]);
  });

  it("an empty replace keeps the parts' ids and what was set by hand on a chart, says so, and the drawn looks are not taken for hand ones", () => {
    const d = decodeDeck(encodeDeck(shared(), getAsset)).deck, r = ok(d, [ins(0, "chart-pair", undefined, { replace: "chart-pair" })]);
    expect(ids(group(r.deck, "chart-pair"))).toEqual(ids(group(d, "chart-pair")));
    expect(look(r.deck, "chart-2")).toEqual(["full", 18, 40]);
    expect(notes(r)).toContain('"chart-2" keeps the axis, max set on it by hand');
    // Again: the record is still of what the app drew.
    const r2 = ok(r.deck, [ins(0, "chart-pair", undefined, { replace: "chart-pair" })]);
    expect(look(r2.deck, "chart-2")).toEqual(["full", 18, 40]);
    // Nothing set by hand: the recipe's look is drawn again, also after the recipe changed.
    const plain = ok(deckFor("ink", "report"), [ins(0, "chart-focus", { takeaway: "강변관이 이끈다", chart: PAIR["chart-1"] })]).deck;
    const fresh = ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { takeaway: "강변관이 이끈다", chart: PAIR["chart-1"] })]).deck;
    const moved = ok(plain, [{ op: "setTheme", preset: "forest", recipe: "pitch" }, ins(0, "chart-focus", undefined, { replace: "chart-focus" })]);
    const c = part<ChartEl>(group(moved.deck, "chart-focus"), "chart"), f = part<ChartEl>(group(fresh, "chart-focus"), "chart");
    expect([c.axis, c.fontSize, c.labels]).toEqual([f.axis, f.fontSize, f.labels]);
    expect(notes(moved)).not.toContain("by hand");
  });

  it("nothing is taken for a hand edit where nothing was set, in any recipe (a full axis is stored unset)", () => {
    for (const recipe of ["keynote", "pitch", "lesson", "review", "report", "ir"]) for (const [id, text] of [["chart-pair", PAIR], ["chart-focus", { takeaway: "강변관이 이끈다", chart: PAIR["chart-1"] }], ["kpi-verdict", { "metric-label": "대출", verdict: "대출이 늘었다", chart: PAIR["chart-1"] }], ["exhibit", { title: "대출", chart: PAIR["chart-1"] }]] as [string, Record<string, string>][]) {
      const first = applyOps(deckFor("ink", recipe), [ins(0, id, text)]);
      if (!first.ok) continue;
      const r = ok(first.deck, [ins(0, id, undefined, { replace: id })]);
      expect(notes(r), `${recipe} ${id}`).not.toContain("by hand");
      expect(JSON.stringify(group(r.deck, id).children), `${recipe} ${id}`).toBe(JSON.stringify(group(first.deck, id).children));
    }
  });

  it("new rows take the axis and text size set by hand, not the old scale", () => {
    const r = ok(shared(), [ins(0, "chart-pair", { "chart-2": "관\t방문\n강변\t90\n중앙\t75\n북부\t60" }, { replace: "chart-pair" })]);
    const c = part<ChartEl>(group(r.deck, "chart-pair"), "chart-2");
    expect(c.axis).toBeUndefined(); // full
    expect(c.max).toBeGreaterThanOrEqual(90);
  });

  it("a replaced group keeps its animations", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: "42%", caption: "예약한 환자" }), { op: "setAnimations", slide: 0, animations: [{ target: "hero-stat", kind: "entrance", effect: "fade", trigger: "onClick" }] }]).deck;
    expect(ok(d, [ins(0, "hero-stat", { caption: "앱으로 예약한 환자" }, { replace: "hero-stat" })]).deck.slides[0].animations).toEqual(d.slides[0].animations);
  });
});

describe("r11 item 3: before-after keeps its title and fills the body area (C8, C9)", () => {
  const body = (g: GroupEl) => g.children.filter((e) => !/^(title|source)$/.test(slotOf(e)));
  for (const recipe of ["pitch", "keynote", "report"])
    it(`${recipe}: y is the block's box, never the title's, and nothing reaches the foot band`, () => {
      const d = ok(deckFor("forest", recipe), [ins(0, "before-after", { title: "접수가 열 배 빨라졌습니다", source: "자료: 병원 제공 현황", ...BA }), ins(0, "page-furniture", { "section-label": "도입 효과" })]).deck;
      const g = group(d, "before-after"), title = part(g, "title"), { top, bottom } = box(body(g));
      // Under its title the panel opens to the body area: at least 70% of it, where 215px of 456 was drawn before.
      expect(bottom).toBeLessThanOrEqual(632);
      expect(bottom - top).toBeGreaterThanOrEqual(0.7 * (632 - top));
      const moved = ok(d, [ins(0, "before-after", undefined, { replace: "before-after", y: 244 })]).deck, m = group(moved, "before-after"), b = box(body(m));
      expect(part(m, "title").y).toBe(title.y);
      expect(b.top).toBe(244);
      expect(b.bottom).toBeLessThanOrEqual(632);
      const boxed = ok(d, [ins(0, "before-after", undefined, { replace: "before-after", y: 200, h: 260 })]).deck, k = box(body(group(boxed, "before-after")));
      expect([k.top, k.bottom <= 461]).toEqual([200, true]);
      for (const x of [d, moved, boxed]) expect(lint(x, "text-overlap")).toEqual([]);
    });

  it("figures step down before the panel runs past a small box, and sentences fit one too", () => {
    for (const t of [BA, { before: "접수에 하루가 걸리고 두 번 다시 적습니다", after: "창구에서 열 분이면 끝나고 다시 적지 않습니다" }]) {
      const d = ok(deckFor("forest", "pitch"), [ins(0, "before-after", { title: "접수가 빨라졌습니다", ...t }, { y: 200, h: 200 })]).deck;
      const { top, bottom } = box(body(group(d, "before-after")));
      expect(top).toBe(200);
      expect(bottom - top).toBeLessThanOrEqual(t === BA ? 260 : 230);
    }
  });

  it("without a title or a box it is drawn as before", () => {
    const g = group(ok(deckFor("forest", "pitch"), [ins(0, "before-after", BA)]).deck, "before-after"), p = part<Element>(g, "after-panel");
    expect(p.h).toBeLessThan(330);
  });

  it("lint says when a panel runs over the slide number or a source, and not for a ground or a panel above them", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "page-furniture", { "section-label": "도입 효과" })]).deck;
    const panel = (x: number, y: number, w: number, h: number) => ok(d, [{ op: "add", slide: 0, index: 0, element: { type: "shape", name: "panel", geometry: "rect", x, y, w, h, fill: "surface" } }]).deck;
    expect(lint(panel(640, 400, 560, 300), "text-overlap").map((f) => f.message)).toEqual([expect.stringMatching(/^the panel "panel" \(y 400–700\) runs over the page furniture "page-number" .*end the body at y 632$/)]);
    for (const x of [panel(640, 400, 560, 232), panel(0, 0, 1280, 720), panel(640, 0, 640, 720), panel(640, 400, 440, 300)]) expect(lint(x, "text-overlap")).toEqual([]);
  });
});

describe("r11 item 3: a cell's words set with updateCell keep its type (C7)", () => {
  const table = () => ok(deckFor("forest", "pitch"), [ins(0, "table-clean", { title: "세 방식의 접수 비교", table: "방식\t시간\t비용\n전화\t8시간\t월 120만 원\n앱\t2시간\t월 300만 원\n창구 단말\t10분\t월 90만 원" })]).deck;
  const cells = (d: Deck) => (walk(d.slides[0].elements).map((n) => n.el).find((e) => e.type === "table") as Extract<Element, { type: "table" }>).cells;
  const set = (d: Deck, more: object = {}, run: object = {}) => ok(d, [{ op: "updateCell", target: "table", row: 3, col: 0, props: { fill: "surface", paragraphs: [{ runs: [{ text: "창구 단말", weight: 700, ...run }] }] }, ...more }]).deck;

  it("runs that name no size keep the cell's size, font and line height; a size given wins; the editor's are exact", () => {
    const d = table(), was = cells(d)[3][0].paragraphs[0], now = cells(set(d))[3][0].paragraphs[0];
    expect(now.runs[0]).toMatchObject({ text: "창구 단말", weight: 700, size: was.runs[0].size });
    expect(now.lineHeight).toBe(was.lineHeight);
    expect(cells(set(d))[3][0].fill).toBe("surface");
    expect(cells(set(d, {}, { size: 20 }))[3][0].paragraphs[0].runs[0].size).toBe(20);
    expect(cells(set(d, { exact: true }))[3][0].paragraphs[0].runs[0].size).toBeUndefined();
    expect(lint(set(d), "sibling-size")).toEqual([]);
  });

  it("lint says which cell is off its row's size, and not for a column or a header of its own size", () => {
    const d = table(), body = cells(d)[3][1].paragraphs[0].runs[0].size;
    expect(lint(set(d, {}, { size: 18 }), "sibling-size").map((f) => f.message)).toEqual([expect.stringContaining(`cell 4,1 (18px) of "table" is not the ${body}px of the cells around`)]);
    const column = ok(d, [1, 2, 3].map((row) => ({ op: "updateCell", target: "table", row, col: 2, props: { paragraphs: [{ runs: [{ text: "월 90만 원", size: 18 }] }] } }))).deck;
    for (const x of [d, column]) expect(lint(x, "sibling-size")).toEqual([]);
  });
});

describe("r11 item 3: bullets that share a report page with a block keep inside their box (B10, B11)", () => {
  const body = (d: Deck) => part(group(d, "report-page"), "body"), size = (d: Deck) => body(d).paragraphs[0].runs[0].size!;
  const need = (d: Deck) => body(d).paragraphs.length * size(d) * body(d).paragraphs[0].lineHeight!;
  const three = `${PAGE.body}\n서부관은 개관 첫해라 비교할 해가 없다`;
  const pages = (body: string, id = "chart-pair", text: Record<string, string> = PAIR) => ok(deckFor("ink", "report"), [ins(0, "report-page", { ...PAGE, body }), ins(0, id, text)]).deck;

  for (const h of [160, 240, 272, 281, 300, 388])
    it(`chart-pair h ${h}: the most it may take leaves the bullets their lines at 1.6, whatever an earlier share opened them to`, () => {
      for (const words of [PAGE.body, three]) {
        const r = ok(pages(words), [ins(0, "chart-pair", undefined, { replace: "chart-pair", h })]);
        expect(body(r.deck).y + body(r.deck).h).toBeLessThanOrEqual(632);
        expect(need(r.deck)).toBeLessThanOrEqual(body(r.deck).h);
        expect(body(r.deck).paragraphs[0].lineHeight).toBeGreaterThanOrEqual(1.6);
      }
    });

  it("bullets pressed small by an old h take their size back when a smaller one makes room, also as the page's next op", () => {
    const four = `${three}\n역전관은 주말 개관을 시작했다\n시청관은 내년에 문을 연다`;
    // As the fit leaves them: five bullets pressed under 18px by the recorded h.
    const tight = ok(pages(four), [ins(0, "chart-pair", undefined, { replace: "chart-pair", h: 270 }), ins(0, "report-page", { body: four }, { replace: "report-page", fit: { body: 3 } })]).deck;
    expect(size(tight)).toBeLessThan(18);
    const r = ok(tight, [ins(0, "chart-pair", undefined, { replace: "chart-pair", h: 180 })]);
    expect(size(r.deck)).toBeGreaterThanOrEqual(18);
    expect(need(r.deck)).toBeLessThanOrEqual(body(r.deck).h);
    // The page's own op sets what its fit chose, and bullets set by hand at two sizes stay.
    expect(size(ok(tight, [ins(0, "report-page", { body: four }, { replace: "report-page", fit: { body: 3 } })]).deck)).toBe(size(tight));
  });
});

describe("r11 item 3: a table's rows hold their type as laid out (B6)", () => {
  type Table = Extract<Element, { type: "table" }>;
  const rows = (n: number) => ["관\t목표\t실적\t달성률", ...Array.from({ length: n }, (_, i) => `${"강변 중앙 북부 서부 역전 시청 남부 동부 포구 언덕".split(" ")[i]}\t${13 - i}\t14\t108%`)].join("\n");
  const table = (d: Deck) => walk(d.slides[0].elements).map((n) => n.el).find((e): e is Table => e.type === "table")!;
  // The height one line of each row's type needs with its padding (what the app grows a lower row to on commit).
  const least = (t: Table) => t.rows.map((_, r) => linePx(1.2, Math.max(...cellParagraphs(t, r, 1).flatMap((p) => p.runs.map((x) => x.size!)))) + cellStyle(t, r, 1).pad.t * 2);

  for (const n of [2, 3, 4, 5, 6, 8, 10])
    it(`${n} rows beside bullets, alone on a page, in a box and free: no row is lower than its line`, () => {
      const pages: [string, Deck][] = [
        ["shared", ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE), ins(0, "table-clean", { table: rows(n) })]).deck],
        ["page", ok(deckFor("ink", "report"), [ins(0, "report-page", { ...PAGE, body: "none" }), ins(0, "table-clean", { table: rows(n) })]).deck],
        ["slot", ok(deckFor("ink", "report"), [ins(0, "report-page", { title: "관별 실적", headline: "두 관이 넘었다", table: rows(n) })]).deck],
        ["free", ok(deckFor("forest", "pitch"), [ins(0, "table-clean", { title: "관별 실적", table: rows(n) })]).deck],
        ["box", ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: rows(n) }, { y: 244, h: 231 })]).deck],
      ];
      for (const [what, d] of pages) { const t = table(d); t.rows.forEach((h, r) => expect(h, `${what} row ${r}`).toBeGreaterThanOrEqual(least(t)[r])); }
    });

  it("a share 2px short of the rows takes them: the header's air, then the body type down to its role's least", () => {
    for (const n of [3, 4, 5, 6]) {
      const r = ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE), ins(0, "table-clean", { table: rows(n) })]);
      expect(notes(r), `${n} rows`).not.toContain("the block needs");
      expect(Math.min(...cellParagraphs(table(r.deck), 1, 1).flatMap((p) => p.runs.map((x) => x.size!)))).toBeGreaterThanOrEqual(18);
    }
  });

  it("the fit never says to shorten a table's text: its rows grow", async () => {
    const d = ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE)]).deck;
    const r = await fitInsert(d, ins(0, "table-clean", { table: rows(6) }), async (_s, _t, ids) => ({ overflow: new Set(ids), lines: new Map() }));
    expect(r.notes.join("\n")).not.toContain('"table"');
  });

  it("lint sees a table that runs over a text under it, as it does a chart", () => {
    const d = ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: rows(5) }, { y: 200, h: 300 }), { op: "add", slide: 0, element: { type: "text", name: "under", x: 80, y: 480, w: 1120, h: 60, paragraphs: [{ runs: [{ text: "네 관 가운데 두 관이 목표를 넘었다", size: 20 }] }] } }]).deck;
    expect(lint(d, "text-overlap").map((f) => f.message).join()).toContain('the table "table"');
  });
});

describe("r11 item 3: value labels and grid (B7, B13)", () => {
  const chart = (d: Deck) => d.slides[0].elements.find((e): e is ChartEl => e.type === "chart")!;
  const two = (n: number, format: object = { decimals: 1, suffix: "%" }) => ({ op: "add", slide: 0, element: { type: "chart", name: "chart", kind: "bar", x: 80, y: 244, w: 1120, h: 360, categories: "강변 중앙 북부 서부 동부 남부 역전 시청 포구 언덕 들판 솔밭".split(" ").slice(0, n), series: [{ name: "어린이", values: Array(n).fill(32.8) }, { name: "성인", values: Array(n).fill(34.2) }], format } });

  it("bars side by side widen until their labels clear; a chart with room keeps its bars; the PPTX gap says the same", () => {
    const d = deckFor("ink", "report"), wide = chart(ok(d, [two(4)]).deck), tight = chart(ok(d, [two(8)]).deck);
    const fill = (c: ChartEl) => barFill(c, cartesianLayout(c, d.theme), d.theme);
    expect(fill(wide)).toBe(0.6);
    expect(fill(tight)).toBeGreaterThan(0.6);
    expect(touchingLabels(tight, d.theme)).toBeUndefined();
    expect(chartXml(tight, d.theme, 1)).toContain(`<c:gapWidth val="${Math.round(((1 - fill(tight)) / (fill(tight) / 2)) * 100)}"/>`);
    expect(lint(ok(d, [two(8)]).deck, "text-overlap")).toEqual([]);
  });

  it("labels that touch even so are said, with what helps; without the suffix and decimals they clear", () => {
    const d = deckFor("ink", "report");
    expect(lint(ok(d, [two(12)]).deck, "text-overlap").map((f) => f.message).join()).toMatch(/the value labels "32\.8%" and "34\.2%" \(by "강변"\) touch.*no suffix/);
    expect(lint(ok(d, [two(12, { decimals: 0 })]).deck, "text-overlap")).toEqual([]);
  });

  it("a report chart whose bars all carry their value draws no grid, and chart-axis agrees; a chart that does not keeps it", () => {
    const add = (more: object) => ok(deckFor("ink", "report"), [{ op: "add", slide: 0, element: { type: "chart", name: "chart", kind: "bar", categories: ["7월", "8월", "9월", "10월", "11월", "12월"], series: [{ name: "대출", values: [128.4, 126.9, 131.2, 135.5, 139.8, 141] }], ...more } }]).deck;
    expect(chart(add({})).axis).toBe("none");
    expect(lint(add({}), "chart-axis")).toEqual([]);
    expect(lint(ok(add({}), [{ op: "update", target: "chart", props: { axis: "minimal" } }]).deck, "chart-axis").map((f) => f.message).join()).toContain('use "none"');
    for (const more of [{ labels: "ends" }, { labels: false }, { kind: "line" }]) { expect(chart(add(more)).axis, JSON.stringify(more)).toBe("minimal"); expect(lint(add(more), "chart-axis")).toEqual([]); }
  });
});

describe("r11 item 5: a pie's rest recedes (A10, A15)", () => {
  const pie = (n: number, more: object = {}) => ({ id: "c", name: "pie", type: "chart", kind: "pie", x: 340, y: 80, w: 600, h: 560, categories: ["첫 배", "낮 배", "막배", "그 밖"].slice(0, n), series: [{ name: "승객", values: [30, 40, 20, 10].slice(0, n) }], labels: true, ...more }) as ChartEl;

  it("on every theme a pie of two draws its share in the accent and the rest in the receded grey", () => {
    for (const id of THEME_IDS) {
      const t = presetTheme(id);
      expect(chartColors(pie(2), t), id).toEqual(["accent1", receded(t)]);
      expect(chartColors(pie(4, { highlight: ["막배"] }), t)[2], id).toBe("accent1");
      expect(new Set(chartColors(pie(4, { highlight: ["막배"] }), t)).size, id).toBe(4);
    }
    // Four slices with none named stay as they were.
    expect(chartColors(pie(4), presetTheme("daylight")).slice(0, 3)).toEqual(["accent1", "accent2", "accent3"]);
    expect(receded({ ...presetTheme("ink"), colors: { ...presetTheme("ink").colors, receded: "#a89f93" } })).toBe("#a89f93");
  });

  it("lint asks no contrast of the rest, still of the share; a slice's label reads on it, in the app and the PPTX", () => {
    const deck = (over: object = {}) => ok(deckFor("daylight", "keynote", over), [{ op: "add", slide: 0, element: { ...pie(2), id: undefined } }]).deck;
    expect(lint(deck(), "contrast")).toEqual([]);
    expect(lint(deck({ theme: { colors: { accent1: "#e8e8e2" } } }), "contrast")).toHaveLength(1);
    const t = presetTheme("daylight");
    expect([sliceLabelColor(t, "#2b2b2e"), sliceLabelColor(t, "#e6e6e2")]).toEqual(["bg", "text"]);
    expect(chartXml(pie(4), t, 1)).toMatch(/<c:dLbl><c:idx val="1"\/>(?:(?!<\/c:dLbl>).)*(F4F4F1|"bg1"|"lt1")/i);
  });
});

describe("r11 item 4: what lint and the layouts missed", () => {
  it("a blank slide is said in the whole deck's lint, not for a dark pause, a one-slide deck or a slide being built (A18)", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "hero-stat", { number: "42%", caption: "정원을 못 채운 배" }), { op: "addSlide" }, { op: "addSlide", background: "text" }, ins(0, "page-furniture", { "section-label": "항로" }, { slides: [1] })]).deck;
    expect(lint(d, "blank-slide").map((f) => f.slide)).toEqual([d.slides[1].id]);
    expect(lintDeck(d, { slides: [d.slides[1].id] }).filter((f) => f.rule === "blank-slide")).toEqual([]);
    expect(lint(newDeck(), "blank-slide")).toEqual([]);
  });

  it("accent-hues names the slide and the element that hold the extra hue, and is filed there (A16)", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "hero-stat", { number: "42%", caption: "정원을 못 채운 배" }), { op: "addSlide" }, { op: "addSlide" }, { op: "add", slide: 2, element: { type: "shape", name: "lamp", geometry: "ellipse", x: 500, y: 200, w: 200, h: 200, fill: "#b36b00" } }]).deck;
    const [f, ...rest] = lint(d, "accent-hues");
    expect(rest).toEqual([]);
    expect([f.slide, f.element]).toEqual([d.slides[2].id, d.slides[2].elements[0].id]);
    expect(f.message).toMatch(/uses 2 accent hues \(210°, 30°\).*30° is on slide 3 \("lamp"\)$/);
  });

  for (const recipe of ["keynote", "pitch"])
    it(`${recipe}: a focus-list and its title share an axis: centred both, or both at the margin where it reaches across (A8)`, () => {
      const items = { "item-1": "신분증", "item-2": "승선권", "item-3": "멀미약", "item-4": "겉옷", focus: "2" };
      const at = (text: Record<string, string>, n: string) => { const p = part(group(ok(deckFor("daylight", recipe), [ins(0, "focus-list", text)]).deck, "focus-list"), n); return [p.paragraphs[0].align ?? "left", p.x]; };
      for (const t of [items, { ...items, "item-3": "멀미약과 물 한 병" }]) for (const n of [1, 2, 3, 4]) expect(at({ title: "배를 타기 전에", ...t }, `item-${n}`)).toEqual(at({ title: "배를 타기 전에", ...t }, "title"));
      const long = { title: "배를 타기 전에", "item-1": "신분증은 배에 오르기 전에 다시 확인합니다", "item-2": "승선권은 휴대전화에 저장해 둡니다", focus: "1" };
      expect(at(long, "item-1")).toEqual(["left", 80]);
      expect(at(long, "title")).toEqual(["left", 80]);
      expect(at(items, "item-1")[0]).toBe("center");
      // Nothing for lint to ask of either.
      for (const t of [{ title: "배를 타기 전에", ...items }, long]) expect(lint(ok(deckFor("daylight", recipe), [ins(0, "focus-list", t)]).deck, "vertical-balance")).toEqual([]);
    });
});

describe("r11 item 5: the theme's name and a bullet's line break", () => {
  it("a theme with an accent or another token of its own keeps its preset's name, with what is its own (B3, B4)", () => {
    for (const id of THEME_IDS) {
      const t = presetTheme(id);
      expect(themeName(t)).toBe(id);
      expect(themeName({ ...t, colors: { ...t.colors, accent1: "#8A3B12" } }), id).toBe(`${id} with accent1 #8A3B12`);
    }
    const ink = presetTheme("ink");
    expect(themeName({ ...ink, colors: { ...ink.colors, accent1: "#8a3b12", receded: "#a89f93" } })).toBe("ink with accent1 #8a3b12, receded #a89f93");
    expect(themeName(newDeck().theme)).toBeUndefined();
    expect(themeName({ ...ink, fonts: { heading: "Arial", body: "Arial" } })).toBeUndefined();
  });

  it("ko-orphan's advice in a bullet is a break inside it, which keeps one bullet (B12)", () => {
    const note = "방문이 준 관은 공사로 닫았던 북부관 한 곳\n내년 봄 다시 열면 방문이 오를 것";
    const d = ok(deckFor("ink", "report"), [ins(0, "kpi-verdict", { "metric-label": "대출 권수", verdict: "대출은 늘었다", chart: "해\t대출\n2024\t40\n2025\t42", note })]).deck, el = part(group(d, "kpi-verdict"), "note");
    const said = (x: Deck, id: string) => lintDeck(x, { orphans: () => [id] }).filter((f) => f.rule === "ko-orphan").map((f) => f.message).join();
    expect(said(d, el.id)).toContain('"\\u2028" between phrases');
    const broken = ok(d, [ins(0, "kpi-verdict", { note: note.replace("닫았던 ", "닫았던\u2028") }, { replace: "kpi-verdict" })]).deck;
    expect(part(group(broken, "kpi-verdict"), "note").paragraphs).toHaveLength(2);
    // A title's is still a "\n".
    const t = ok(deckFor("ink", "report"), [ins(0, "metric-grid", { title: "한 해의 도서관이 걸어온 길", "metric-1": "42만 권", "label-1": "대출" })]).deck;
    expect(said(t, part(group(t, "metric-grid"), "title").id)).toContain('"\\n" between phrases');
  });
});

describe("r11 item 6: monotony and focus", () => {
  const three = { title: "병원을 아는 팀", "metric-1": "14년", "label-1": "접수 시스템 운영", "metric-2": "62곳", "label-2": "함께한 병원", "metric-3": "9명", "label-3": "전담 인력" };
  const color = (g: GroupEl, n: string) => part(g, n).paragraphs[0].runs[0].color;
  const size = (g: GroupEl, n: string) => Math.max(...part(g, n).paragraphs[0].runs.map((r) => r.size!));
  const uses = (d: Deck) => lint(d, "accent-uses").map((f) => f.message);

  for (const recipe of ["pitch", "report", "keynote"])
    for (const n of [2, 3, 4])
      it(`${recipe}: metric-grid "lead" sets one of ${n} figures large and the others beside it, its own role (C2)`, () => {
        const text = Object.fromEntries(Object.entries({ ...three, "metric-4": "3곳", "label-4": "지사" }).filter(([k]) => !/\d$/.test(k) || Number(k.at(-1)) <= n));
        const id = n === 4 ? "metric-grid-4" : "metric-grid", d = ok(deckFor("forest", recipe), [ins(0, id, { ...text, variant: "lead", focus: "2" })]).deck, g = group(d, id);
        for (const k of [1, 3, 4].filter((x) => x <= n)) { expect(size(g, "metric-2")).toBeGreaterThanOrEqual(1.3 * size(g, `metric-${k}`)); expect(part(g, `metric-${k}`).x).toBe(688); }
        expect([part(g, "metric-2").x, color(g, "metric-2"), color(g, "metric-1")]).toEqual([80, "accent1", undefined]);
        expect(Math.max(...g.children.filter((e) => !/^(source|page-number)/.test(e.name)).map((e) => e.y + e.h))).toBeLessThanOrEqual(633);
        for (const rule of ["sibling-size", "text-overlap", "accent-uses", "vertical-balance"]) expect(lint(d, rule), rule).toEqual([]);
        // Kept by a replace, and it neither holds nor is held by a plain grid's size.
        const again = ok(d, [ins(0, id, { "label-1": "접수 운영" }, { replace: id })]).deck;
        expect(size(group(again, id), "metric-2")).toBe(size(g, "metric-2"));
        const two = ok(d, [{ op: "addSlide" }, ins(1, id, Object.fromEntries(Object.entries(text).filter(([k]) => k !== "title")))]);
        expect(lint(two.deck, "role-size")).toEqual([]);
        expect(notes(two)).not.toContain("held at");
      });

  it("a pitch's team beat has a page for names without photos and for facts only (C2)", () => {
    expect(KB_RECIPES.find((r) => r.id === "pitch")!.beats.find((b) => b.id === "team")!.layouts).toEqual(["team", "team-list", "metric-grid"]);
  });

  it("process lights the step it names by its numeral, across and down, and counts as one accent (C16)", () => {
    const STEPS = { title: "네 단계", "step-1": "진단", "step-2": "설치", "step-3": "시범", "step-4": "확대", focus: "3" };
    for (const variant of ["columns", "rows"]) for (const recipe of ["pitch", "report"]) {
      const d = ok(deckFor("forest", recipe), [ins(0, "process", { ...STEPS, variant })]).deck, g = group(d, "process");
      expect([1, 2, 3, 4].map((k) => color(g, `num-${k}`)), variant).toEqual(["muted", "muted", "accent1", "muted"]);
      expect(uses(d)).toEqual([]);
      const none = group(ok(deckFor("forest", recipe), [ins(0, "process", { ...STEPS, variant, focus: "0" })]).deck, "process");
      expect(color(none, "num-3")).toBe("muted");
    }
  });

  it("a hero number's accent is its author's: \"0\" sets it in the text colour and a replace keeps that (C17)", () => {
    for (const recipe of ["pitch", "keynote", "report"]) {
      const d = ok(deckFor("forest", recipe), [ins(0, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루", accent: "0" })]).deck;
      expect(color(group(d, "hero-stat"), "number")).toBe("text");
      expect(color(group(ok(d, [ins(0, "hero-stat", { number: "9시간" }, { replace: "hero-stat" })]).deck, "hero-stat"), "number")).toBe("text");
      expect(color(group(ok(d, [ins(0, "hero-stat", { accent: "1" }, { replace: "hero-stat" })]).deck, "hero-stat"), "number")).toBe("accent1");
      expect(color(group(ok(deckFor("forest", recipe), [ins(0, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루" })]).deck, "hero-stat"), "number")).toBe("accent1");
    }
  });

  describe("a report page lights the row it is about (B14)", () => {
    type Table = Extract<Element, { type: "table" }>;
    const T = "관\t목표\t실적\n강변\t13\t14\n중앙\t11\t12\n북부\t10\t9";
    const table = (d: Deck) => walk(d.slides[0].elements).map((n) => n.el).find((e): e is Table => e.type === "table")!;
    const litRows = (d: Deck) => table(d).cells.flatMap((row, r) => (row[0].fill === "surface" && row[0].paragraphs[0].runs[0].color === "accent1" && row.every((c) => c.fill === "surface") ? [r] : []));
    for (const [what, op] of [["table-clean", (focus: object) => ins(0, "table-clean", { table: T, ...focus })], ["report-page", (focus: object) => ins(0, "report-page", { title: "관별", headline: "북부만 목표에 못 미쳤다", table: T, ...focus })]] as const)
      it(`${what}: focus by number or first cell; kept, moved and taken off by a replace`, () => {
        const d = ok(deckFor("ink", "report"), [op({ focus: "북부" })]).deck;
        expect(litRows(d)).toEqual([3]);
        expect(litRows(ok(deckFor("ink", "report"), [op({ focus: "3" })]).deck)).toEqual([3]);
        expect(litRows(ok(d, [ins(0, what, undefined, { replace: what })]).deck)).toEqual([3]);
        expect(litRows(ok(d, [ins(0, what, { focus: "1" }, { replace: what })]).deck)).toEqual([1]);
        const off = ok(d, [ins(0, what, { focus: "none" }, { replace: what })]).deck;
        expect(litRows(off)).toEqual([]);
        expect(JSON.stringify(table(off).cells)).not.toMatch(/surface|accent1/);
        // No row is lit unless one is named: which row a page is about only its author knows.
        expect(litRows(ok(deckFor("ink", "report"), [op({})]).deck)).toEqual([]);
        expect(uses(d)).toEqual([]);
        // A hand-set fill on another row is kept.
        const hand = ok(d, [{ op: "updateCell", target: "table", row: 1, col: 1, props: { fill: "surface" } }, ins(0, what, { focus: "2" }, { replace: what })]).deck;
        expect([table(hand).cells[1][1].fill, litRows(hand)]).toEqual(["surface", [2]]);
      });
    it("a row the new data has not is dropped and said", () => {
      const r = ok(ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: T, focus: "3" })]).deck, [ins(0, "table-clean", { table: "관\t목표\n강변\t13" }, { replace: "table-clean" })]);
      expect(notes(r)).toContain("dropped: focus 3");
      expect(litRows(r.deck)).toEqual([]);
    });
    it("spec-list lights a row's key, comparison its recommended title; neither by default", () => {
      const s = group(ok(deckFor("ink", "report"), [ins(0, "spec-list", { "key-1": "개관", "value-1": "주 6일", "key-2": "자료", "value-2": "신간 70%", focus: "2" })]).deck, "spec-list");
      expect([color(s, "key-1"), color(s, "key-2")]).toEqual(["muted", "accent1"]);
      const plain = group(ok(deckFor("ink", "report"), [ins(0, "spec-list", { "key-1": "개관", "value-1": "주 6일" })]).deck, "spec-list");
      expect(color(plain, "key-1")).toBe("muted");
      const C = { "left-title": "전 관 22시", "left-1": "열두 명", "right-title": "두 관 24시", "right-1": "여덟 명" };
      const g = group(ok(deckFor("ink", "report"), [ins(0, "comparison", { ...C, recommend: "2" })]).deck, "comparison"), panel = part<Element>(g, "right-panel"), rule = part<Element>(g, "right-rule");
      expect([color(g, "left-title"), color(g, "right-title")]).toEqual([undefined, "accent1"]);
      // The panel holds its column's rules (they ran 16px past its right edge).
      expect([rule.x - panel.x, panel.x + panel.w - rule.x - rule.w]).toEqual([24, 24]);
    });
  });

  it("chart-focus with two bars: labels a step larger, the scale ends at the longest bar, the header's unit over it (C10)", () => {
    const CH = { takeaway: "창구가 두 배를 처리합니다", chart: "방식\t처리(건/일)\n전화\t180\n창구\t360" };
    for (const [recipe, z] of [["pitch", 28], ["report", 20], ["keynote", 36]] as const) {
      const g = group(ok(deckFor("forest", recipe), [ins(0, "chart-focus", CH)]).deck, "chart-focus"), c = part<ChartEl>(g, "chart");
      expect([c.fontSize, c.max], recipe).toEqual([z, 360]);
      if (recipe !== "keynote") expect(part(g, "unit").paragraphs[0].runs[0].text).toBe("단위: 건/일");
    }
    const unit = (more: object) => part(group(ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { ...CH, ...more })]).deck, "chart-focus"), "unit")?.paragraphs[0].runs[0].text;
    expect([unit({ unit: "하루 처리 건수" }), unit({ unit: "none" }), unit({ chart: CH.chart.replace("(건/일)", "") })]).toEqual(["하루 처리 건수", undefined, undefined]);
    // A fuller chart keeps the chart text and a round scale end.
    const six = part<ChartEl>(group(ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { ...CH, chart: `방식\t건\n${[1, 2, 3, 4, 5, 6].map((k) => `${k}월\t${170 + k}`).join("\n")}` })]).deck, "chart-focus"), "chart");
    expect([six.fontSize, six.max]).toEqual([22, undefined]);
  });
});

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

describe("r11 item 7: every role at its smallest in one op (A9, C11)", () => {
  const claims = ["접수는 짧게\n진료는 길게", "창구에서 환자가 기다리는 시간을\n열 명이 다시 나눠 씁니다"];
  // Larger first, so nothing holds the first at the second's size.
  const deck = () => ok(deckFor("forest", "pitch"), [
    ins(0, "statement-center", { claim: claims[0] }), { op: "addSlide" }, ins(1, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루" }), { op: "addSlide" }, ins(2, "statement-center", { claim: claims[1], size: "64" }), { op: "addSlide" }, ins(3, "hero-stat", { number: "1,240억 원", caption: "한 해 진료비", size: "128" }),
  ]).deck;

  it("re-runs what is larger at the smallest, and lint role-size has nothing left to say; the result names them", () => {
    const d = deck();
    expect(lint(d, "role-size").length).toBeGreaterThanOrEqual(2);
    const r = ok(d, [{ op: "holdSizes" }]);
    expect(lint(r.deck, "role-size")).toEqual([]);
    expect(notes(r)).toMatch(/holdSizes: held statement "claim" at 64px on slide 1 \(its size on slide 3\); hero-stat "number" at \d+px on slide 2 \(its size on slide 4\)/);
    // Untouched: the tightest slides, and the words of those re-run.
    for (const i of [2, 3]) expect(JSON.stringify(r.deck.slides[i])).toBe(JSON.stringify(d.slides[i]));
    expect(part(group(r.deck, "statement-center"), "claim").paragraphs.map((p) => p.runs.map((x) => x.text).join(""))).toEqual(claims[0].split("\n"));
    // Once even, it changes nothing and says so.
    const again = ok(r.deck, [{ op: "holdSizes" }]);
    expect(JSON.stringify(again.deck.slides)).toBe(JSON.stringify(r.deck.slides));
    expect(notes(again)).toContain("one size already");
  });

  it("components limits it; an unknown one fails; a step run's slide is named, not changed", () => {
    const d = deck(), r = ok(d, [{ op: "holdSizes", components: ["hero-stat"] }]);
    expect(JSON.stringify(r.deck.slides[0])).toBe(JSON.stringify(d.slides[0]));
    expect(JSON.stringify(r.deck.slides[1])).not.toBe(JSON.stringify(d.slides[1]));
    expect(applyOps(d, [{ op: "holdSizes", components: ["hero"] }]).ok).toBe(false);
    const M = (n: string) => ({ "metric-1": n, "label-1": "환자", "metric-2": "62곳", "label-2": "병원" });
    const run = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M("14년")), { op: "stepRun", slide: 0, steps: [{ focus: ["metric-1"] }, { focus: ["metric-2"] }] }, { op: "addSlide" }, ins(2, "metric-grid", { ...M("1,240억 원"), size: "72" })]).deck;
    const s = ok(run, [{ op: "holdSizes" }]);
    expect(JSON.stringify(s.deck.slides)).toBe(JSON.stringify(run.slides));
    expect(notes(s)).toContain("a step run's first slide");
  });

  it("through the app each re-run is measured as an insert is, and the plan is one line of the result", async () => {
    const d = deck(), seen: string[] = [];
    const r = await prepareFitOps(d, prepareBatch(d, [{ op: "holdSizes" }]).steps, async (_s, _t, ids) => { seen.push(...ids); return { overflow: new Set(), lines: new Map() }; });
    expect(r.steps.map((s) => (s.op as { op: string }).op)).toEqual(["insertComponent", "insertComponent"]);
    expect(seen.length).toBeGreaterThan(0);
    expect(r.steps[0].notes![0]).toMatch(/^holdSizes: held/);
    const done = ok(d, r.steps.map((s) => s.op)).deck;
    expect(lint(done, "role-size")).toEqual([]);
  });
});

describe("r11, if time allows: leading, a closing with no rows, an image-full caption", () => {
  const lh = (g: GroupEl, n: string) => part(g, n).paragraphs[0].lineHeight;
  it("closing's message and split-image's title keep their role's Korean line height (C13, A24)", () => {
    for (const recipe of ["pitch", "keynote"]) {
      const g = group(ok(deckFor("forest", recipe), [ins(0, "closing", { message: "접수는 짧게\n진료는 길게", "who-1": "병원", "step-1": "과를 고릅니다" })]).deck, "closing"), m = part(g, "message"), rule = part<Element>(g, "rule");
      expect(lh(g, "message"), recipe).toBe(1.4);
      const z = m.paragraphs[0].runs[0].size!;
      // The box holds its two lines, and the rule is where it ends.
      expect(m.h).toBeGreaterThanOrEqual(2 * z * 1.4);
      expect(rule.y - m.y - m.h).toBeLessThanOrEqual(40);
      expect(lh(group(ok(deckFor("forest", recipe), [ins(0, "closing", { message: "Book short\nCare long", "who-1": "Clinic", "step-1": "Pick a ward" })]).deck, "closing"), "message")).toBeLessThanOrEqual(1.1);
    }
    expect(lh(group(ok(deckFor("daylight", "keynote"), [ins(0, "split-image", { title: "안개가 걷히면\n첫 배가 떠난다", body: "하루 네 번" })]).deck, "split-image"), "title")).toBe(1.4);
  });
  it("a closing with no rows draws no rules; replaced with a row it draws them", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "closing", { message: "바다는 매일\n다른 길을 낸다", contact: "선사 운항팀" })]).deck;
    expect(group(d, "closing").children.map(slotOf).sort()).toEqual(["contact", "message"]);
    expect(lint(d, "double-rule")).toEqual([]);
    expect(part<Element>(group(ok(d, [ins(0, "closing", { "step-1": "표를 예약합니다" }, { replace: "closing" })]).deck, "closing"), "rule")).toBeDefined();
  });
  it("image-full's caption takes size, up to the title role on one line; without one it is as before (A23)", () => {
    const z = (text: Record<string, string>) => { const g = group(ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: "섬으로 가는 마지막 배", ...text })]).deck, "image-full"), c = part(g, "caption"); return [c.paragraphs[0].runs[0].size!, c.y >= part<Element>(g, "image").y + part<Element>(g, "image").h, c.y + c.h <= 720]; };
    expect(z({})[0]).toBeLessThanOrEqual(30);
    expect(z({ size: "48" })).toEqual([48, true, true]);
    expect(z({ size: "200" })).toEqual([52, true, true]);
    expect(z({ size: "200", caption: "섬으로 가는 마지막 배가 떠난 뒤의 선착장에는 아무도 없었고 바람만 남아 있었다고 한다" })[0]).toBeLessThanOrEqual(30);
  });
});
