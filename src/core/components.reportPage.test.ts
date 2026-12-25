// @vitest-environment happy-dom
// A report page and the blocks on it: parts and hand edits kept through re-lays, before-after in the body area, a
// cell's words and a table's rows, bullets kept inside their box, a panel over the page furniture, leading and
// captions. Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the
// reviews'. Examples are from other trades (a clinic network, a ferry line, a city library, a hospital), never the test
// briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, notes, lint, ins } from "./fixtures/deck";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset } from "./assets";
import { cellParagraphs, cellStyle } from "./table";
import { linePx } from "./textLayout";
import { fitInsert } from "../ai/fit";

const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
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

describe("r12 m9: a panel over the page furniture", () => {
  const over = (panel: object) => lint(ok(deckFor("ink", "pitch"), [ins(0, "page-furniture", { "deck-name": "재고", "section-label": "1. 현황" }), { op: "add", slide: 0, index: 0, element: { type: "shape", name: "panel", geometry: "rect", fill: "surface", ...panel } }]).deck, "text-overlap").map((f) => f.message).filter((m) => m.includes('"panel"'));
  it.each([["a head band", { x: 60, y: 20, w: 1160, h: 60 }], ["an inset side panel", { x: 24, y: 24, w: 260, h: 672 }], ["a page card", { x: 24, y: 24, w: 1160, h: 672 }]])("%s is a ground", (_n, panel) => expect(over(panel)).toEqual([]));
  it("a body panel over the slide number or up over the label is said, with what can be done", () => {
    expect(over({ x: 640, y: 244, w: 560, h: 456 }).join()).toContain("end the body at y 632");
    const up = over({ x: 80, y: 20, w: 560, h: 400 });
    expect(up).toHaveLength(1);
    expect(up[0]).toMatch(/start the body under it, at y \d+ or lower/);
    const at = Number(/at y (\d+)/.exec(up[0])![1]);
    expect(over({ x: 80, y: at, w: 560, h: 400 })).toEqual([]);
  });
});
