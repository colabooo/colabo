// @vitest-environment happy-dom
// Where a block lands and how much of its area it fills: y, h and w given to insertComponent, a block under the slide's
// or the layout's own title, a block that shares a report page's body area, rows of short items that fill the body, and
// the balance advice. Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and
// the reviews'. Examples from r5 on are from other trades (a clinic network, a ferry line, a city library, a hospital),
// never the test briefs; r4's follow its testers' decks (a keynote on light pollution, a quarterly report, a sales
// proposal).
import { describe, expect, it } from "vitest";
import { slotOf, type Deck, type Element, type TextEl, type TableEl, type GroupEl, type ShapeEl } from "./model";
import { walk } from "./tree";
import { ok, deckFor, els, named, notes, lint, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { inkOf } from "./components";
import { num as kbNum } from "../kb";

const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const table = (d: Deck, slide = 0) => els(d, slide).find((e) => e.type === "table") as TableEl;
const PAGE = { "section-label": "Summary", title: "Year in brief", headline: "Visits rose 9% while waits fell by a fifth", body: "Growth: two new clinics in the north\nCost: staffing up 6% on overtime\nAsk: approve the third clinic budget", source: "Source: internal records" };
const GRID = { "metric-1": "412k", "label-1": "Visits\nup 9% on last year", "metric-2": "18 min", "label-2": "Median wait\ndown from 23 min", "metric-3": "7.4%", "label-3": "Margin\nup 0.6 pt", focus: "2" };
const ROWS = "Option\tCost and time\nOutsource\tFast start, highest cost per test\nNew lab hall\tTwo years to build, lowest running cost\nShift rota\tCheap, needs a new rota";
const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const tables = (d: Deck, slide = 0) => els(d, slide).filter((e): e is TableEl => e.type === "table");
const ROW = "\n밤 배\t80%\t승객 적음";
const SPEC = { "key-1": "첫 배", "value-1": "오전 6시 10분", "key-2": "막배", "value-2": "오후 9시 40분", "key-3": "배차", "value-3": "40분마다" };
const slideTitle = (x: number, y: number, w: number, h: number) => ({ op: "add", slide: 0, element: { type: "text", name: "title", x, y, w, h, paragraphs: [{ runs: [{ text: "세 운항편의 정시율이 모두 목표를 넘었습니다", size: 48 }] }] } });
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const boxOf = (es: Element[]) => ({ top: Math.min(...es.map((e) => e.y)), bottom: Math.max(...es.map((e) => e.y + e.h)) });
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;

describe("r4 B9: a block laid out in the body area by the balance advice passes the balance rule", () => {
  it("metric-grid y 244 h 388 on a report page ends at or past 77% of the height", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "3분기에 드러난 과제", headline: "경기 북부 2개점 적자 지속, 버터 단가 18% 상승" } },
      { op: "insertComponent", slide: 0, component: "metric-grid", y: 244, h: 388, text: { "metric-1": "2개점", "label-1": "적자 지속 매장(경기 북부)", "metric-2": "+18%", "label-2": "버터 단가 상승률(전년 대비)", "metric-3": "7.5개월", "label-3": "신규점 손익분기 도달 평균" } }]).deck;
    expect(lintDeck(d).filter((w) => w.rule === "vertical-balance")).toEqual([]);
  });
});

describe("r5 B4/B13: a metric grid beside a report page's bullets draws the size it was given", () => {
  for (const size of ["64", "72"]) it(`size ${size}: drawn, and the note says what is drawn`, () => {
    const d = ok(deckFor("report", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: PAGE }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID, size } }]);
    const drawn = top(named(r.deck, "metric-1"));
    expect(drawn).toBeLessThanOrEqual(Number(size));
    // Said when it is not the size asked for; the size asked for, drawn, needs no note.
    const note = (r.notes ?? []).find((n) => /"metric-#" \d+px/.test(n));
    if (drawn === Number(size)) expect(note).toBeUndefined();
    else expect(note).toContain(`"metric-#" ${drawn}px`);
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

describe("r6 item 4: a titled block hangs from a rhythm under its title and grows into the body area", () => {
  const block = (d: Deck) => { const p = els(d).filter((e) => e.type !== "group" && e.name !== "title" && !/^(source|page-number|section-label|deck-name)$/.test(e.name)); return { top: Math.min(...p.map((e) => e.y)), bottom: Math.max(...p.map((e) => e.y + e.h)) }; };
  const titleEnd = (d: Deck) => { const t = named(d, "title")!; return t.y + t.h; };
  const GRID = { title: "세 분원의 진료 실적이 모두 올랐습니다", "metric-1": "92%", "label-1": "예약 이행률\n평일 기준", "metric-2": "3.4만", "label-2": "월 진료 건수\n세 분원 합계", "metric-3": "18분", "label-3": "평균 대기\n주말 기준", source: "자료: 치과 그룹 집계" };
  it("a metric grid under its title starts within a rhythm of it, not centred low under an empty band (C1, C8)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: GRID }]).deck;
    const b = block(d);
    expect(b.top - titleEnd(d)).toBeLessThanOrEqual(130);
    expect(b.bottom).toBeGreaterThanOrEqual(504);
  });
  it("a titled table with no h fills the body area as one given it does (C10 shape, no box)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { title: "세 운항편의 정시율", table: TABLE } }]).deck;
    expect(block(d).bottom).toBeGreaterThan(600);
    expect(block(d).top - titleEnd(d)).toBeLessThanOrEqual(80);
  });
  it("a comparison given the body area hangs from its top instead of floating centred (B14)", () => {
    const CMP = { title: "두 가지 확대안", "left-title": "① 순차 확대", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "right-title": "② 동시 확대", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가", recommend: "1" };
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "comparison", y: 244, h: 388, text: CMP }]).deck;
    const b = block(d);
    // From the box's top (its panel may start 24px over its title row), or lowered just to end on the balance line (555).
    expect(b.top <= 244 || Math.abs(b.bottom - 555) <= 8).toBe(true);
    expect(b.bottom).toBeGreaterThanOrEqual(554);
  });
  it("a process re-run with y and h re-fits into the box (A6), its numerals counters beside the names (A26)", () => {
    const P = { title: "주민이 할 수 있는 세 가지", "step-1": "예약 앱 받기", "step-1-body": "가입은 회원증으로", "step-2": "시간대 고르기", "step-2-body": "두 시간 단위 예약", "step-3": "안 쓰면 취소", "step-3-body": "다른 주민에게 돌아갑니다" };
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: P }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "process", replace: "process", y: 244, h: 388, text: {} }]).deck;
    const b = block(r);
    expect(b.top).toBe(244);
    expect(b.bottom).toBeLessThanOrEqual(632);
    const num = named(r, "num-1")!.paragraphs[0].runs[0].size!, name = named(r, "step-1")!.paragraphs[0].runs[0].size!;
    expect(num).toBeLessThanOrEqual(1.6 * name);
  });
});

describe("r7 finding 4: y without h under a title never starts above the title's end", () => {
  const blockTop = (d: Deck) => Math.min(...els(d).filter((e) => e.type !== "group" && e.name !== "title" && e.y < 620).map((e) => e.y));
  const titleEnd = (d: Deck) => { const t = named(d, "title")!; return t.y + t.h; };
  it("table-clean, spec-list (two-line title) and chart-pair", () => {
    const t = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 120, text: { title: "세 운항편의 정시율이 모두 목표를 넘었습니다", table: TABLE } }]);
    expect(blockTop(t.deck)).toBeGreaterThanOrEqual(titleEnd(t.deck));
    expect(lint(t.deck, "text-overlap")).toEqual([]);
    expect(notes(t)).toMatch(/is above the end of its title/);
    const s = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "spec-list", y: 170, text: { title: "섬마을 세 항로의 새 시간표가 정시 출항률과 대기 시간을 함께 바꿉니다", "key-1": "첫 배", "value-1": "오전 6시 10분", "key-2": "막배", "value-2": "오후 9시 40분", "key-3": "배차", "value-3": "40분마다" } }]).deck;
    expect(blockTop(s)).toBeGreaterThanOrEqual(titleEnd(s));
    expect(lint(s, "text-overlap")).toEqual([]);
    const c = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", y: 120, text: { title: "두 항로의 이용객", "chart-1": "구분\t값\n봄\t3\n여름\t5", "chart-2": "구분\t값\n봄\t4\n여름\t6" } }]).deck;
    expect(blockTop(c)).toBeGreaterThanOrEqual(titleEnd(c));
  });
  it("a block with no title of its own given y over the slide's title starts under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 77, paragraphs: [{ runs: [{ text: "세 운항편의 정시율", size: 56 }] }] } },
      { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } },
    ]);
    const t = els(d.deck).find((e) => e.type === "table")!;
    expect(t.y).toBeGreaterThanOrEqual(141);
    expect(notes(d)).toMatch(/above the end of the slide's title/);
  });
});

describe("r7 finding 11: w with y and h keeps the box", () => {
  it("a narrow table given the body area starts at its box's top", () => {
    const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, w: 560, text: { title: "정시율", table: TABLE } }]);
    const t = els(r.deck).find((e) => e.type === "table")!;
    expect(t.y).toBe(244);
    expect(t.y + t.h).toBeLessThanOrEqual(633);
  });
  it("after update w + scaleText, a replace's note gives the top it draws at", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "정시율", table: TABLE } },
      { op: "update", target: "table-clean", slide: 0, props: { w: 560, scaleText: true } },
    ]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { title: "운항편별 정시율" } }]);
    const t = els(r.deck).find((e) => e.type === "table")!;
    const said = /starts at y (\d+)/.exec(notes(r))?.[1] ?? /\(y (\d+)–\d+\)/.exec(notes(r))?.[1];
    expect(said).toBeDefined();
    expect(Math.abs(t.y - Number(said))).toBeLessThanOrEqual(1);
  });
});

describe("r8 N1: the slide-title clamp looks at where the title is, and never pushes a block off or squashes it", () => {
  it("a title beside the block (no horizontal overlap) does not move a table or a spec list", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 400, 300), { op: "insertComponent", slide: 0, component: "table-clean", x: 560, y: 64, w: 640, h: 568, text: { table: TABLE } }]);
    expect(notes(t)).not.toMatch(/slide's title/);
    expect(tables(t.deck)[0].y).toBeLessThan(80);
    const s = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 400, 300), { op: "insertComponent", slide: 0, component: "spec-list", x: 560, y: 100, w: 640, text: SPEC }]);
    expect(notes(s)).not.toMatch(/slide's title/);
    expect(Math.min(...els(s.deck).filter((e) => e.type !== "group" && e.name !== "title").map((e) => e.y))).toBeLessThan(120);
  });
  it("a title below the block's y does not move it (r6: the table was drawn at 668–929, off the slide)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 560, 1120, 80), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    expect(notes(t)).not.toMatch(/slide's title/);
    const tb = tables(t.deck)[0];
    expect(tb.y).toBeLessThan(120);
    expect(tb.y + tb.h).toBeLessThanOrEqual(720);
  });
  it("a title above the block that leaves no room for it keeps the given y and says so (y alone)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 540), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    const tb = tables(t.deck)[0];
    expect(tb.y + tb.h).toBeLessThanOrEqual(720);
    expect(tb.y).toBeLessThan(120);
    expect(notes(t)).toMatch(/does not fit under it|no room under it/);
    expect(notes(t)).toMatch(/stays at y 100/);
  });
  it("a title above the block that would squash its box past fitting keeps the box given and says so (y and h)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 440), { op: "insertComponent", slide: 0, component: "table-clean", y: 64, h: 568, text: { table: `${TABLE}${ROW}` } }]);
    const tb = tables(t.deck)[0];
    expect(tb.y + tb.h).toBeLessThanOrEqual(633);
    expect(tb.y).toBeLessThan(80);
    expect(notes(t)).toMatch(/stays at y 64/);
    expect(notes(t)).not.toMatch(/starts at y 5\d\d/);
  });
  it("a title over the block with room under it still moves the block under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 77), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    expect(tables(d.deck)[0].y).toBeGreaterThanOrEqual(141);
    expect(notes(d)).toMatch(/above the end of the slide's title/);
    const b = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 77), { op: "insertComponent", slide: 0, component: "table-clean", y: 64, h: 568, text: { table: TABLE } }]);
    expect(tables(b.deck)[0].y).toBeGreaterThanOrEqual(141);
    expect(lint(b.deck, "text-overlap")).toEqual([]);
  });
});

describe("r8 N3: after a report page re-shares its body, the result describes the block as drawn", () => {
  it("no note about the recorded box it did not use", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", y: 244, h: 388, text: { "metric-1": "38%", "label-1": "a", "metric-2": "2.1만", "label-2": "b", "metric-3": "18만", "label-3": "c" } },
      { op: "insertComponent", slide: 0, component: "report-page", text: { title: "분원별 실적", headline: "세 분원 모두 늘었습니다", body: "강남 +12%\n분당 +9%\n수원 +3%", source: "자료: 진료 집계" } },
    ]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-1": "매출" } }]);
    expect(notes(r)).not.toMatch(/of the 388px box/);
    expect(notes(r)).not.toMatch(/set low in it/);
    expect(notes(r)).toMatch(/share the body area/);
  });
});

describe("r9 3b, 3c: an h or a size that is not honoured is said, with why", () => {
  const hero = (text: Record<string, string>) => ok(deckFor("daylight", "keynote"), [ins(0, "hero-stat", { caption: "첫 탐방로가 다시 열린 해", ...text })]);
  it("hero-stat size 280 over a wide number: drawn smaller, why, and what to hold", () => {
    const r = hero({ number: "2019년", size: "280" });
    expect(notes(r)).toMatch(/"size":"280" is the most it may take and is not reached: drawn at \d+px, (the hero role's largest in this deck's scale|as large as "2019년" fits)/);
  });
  it("a size reached, and one left out, say nothing of it", () => {
    expect(notes(hero({ number: "62%", size: "200" }))).not.toMatch(/not reached/);
    expect(notes(hero({ number: "2019년" }))).not.toMatch(/not reached/);
  });
  it("a grid, a statement and a before-after say it too", () => {
    const d = () => deckFor("forest", "pitch");
    const all = [ins(0, "metric-grid", { "metric-1": "1,240만 원", "label-1": "월", "metric-2": "24분", "label-2": "대기", "metric-3": "8곳", "label-3": "진료실", size: "200" }), ins(0, "statement-center", { claim: "예약 310건을 매일 아침 손으로 나누는 일이 끝납니다", size: "88" }), ins(0, "before-after", { before: "1,240만 원", after: "840만 원", size: "128" })];
    for (const op of all) expect(notes(ok(d(), [op])), op.component).toMatch(/is not reached: drawn at/);
  });
  it("comparison: long rows that cannot fill the h say how far they stop and why", () => {
    const r = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "결정 요청 2건", headline: "분관 증설과 폐관 시간 기준 합의를 요청함", source: "자료: 집계" }),
      ins(0, "comparison", { "left-title": "분관 증설", "left-1": "투자 8억 원(좌석 1석당 평균 420만 원)", "left-2": "남부 현재 분관 없음, 3분기 이동도서관 방문 1.1만 명", "right-title": "폐관 시간", "right-1": "밤 9시 이후 이용 4%(본관 5%, 분관 2%)", "right-2": "야간 인건비 월 1,200만 원(전체의 9%)" }, { y: 244, h: 388 })]);
    const g = group(r.deck, "comparison"), bottom = g.y + g.h;
    if (bottom < 244 + 0.9 * 388) expect(notes(r)).toMatch(/px (short of the h given|of the 388px box)/);
    else expect(notes(r)).not.toMatch(/short of the h given/);
  });
});

describe("r9 4: a chart given its own h on a page with bullets shares the area at that height", () => {
  const BODY = "문학 16.8만 권, 아동 6.4만 권\n성인 밖 이용은 8.4만 권";
  const PAIR = { "chart-1": "자료\t비중\n문학\t58%\n아동\t22%", "chart-2": "연령\t비중\n성인\t71%\n청소년\t29%" };
  const d0 = () => ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "대출", headline: "대출의 58%가 문학에서 나옴", body: BODY }), ins(0, "chart-pair", PAIR)]).deck;
  const end = (d: Deck) => { const g = group(d, "chart-pair"); return g.y + g.h; };
  const bodyY = (d: Deck) => els(d).find((e) => e.name === "body")!.y;
  it("h 270: the charts take it, the bullets start under them", () => {
    const r = ok(d0(), [ins(0, "chart-pair", undefined, { replace: "chart-pair", h: 270 })]);
    expect(Math.abs(end(r.deck) - (244 + 270))).toBeLessThanOrEqual(8);
    expect(bodyY(r.deck)).toBeGreaterThanOrEqual(end(r.deck) + 16);
    expect(group(r.deck, "chart-pair").component!.box).toMatchObject({ h: 270 });
  });
  it("more than the bullets leave is held there and said; a later replace keeps the height asked", () => {
    const r = ok(d0(), [ins(0, "chart-pair", undefined, { replace: "chart-pair", h: 380 })]);
    expect(notes(r)).toMatch(/leaves the bullets no room/);
    expect(bodyY(r.deck)).toBeGreaterThanOrEqual(end(r.deck) + 16);
    const again = ok(ok(d0(), [ins(0, "chart-pair", undefined, { replace: "chart-pair", h: 270 })]).deck, [ins(0, "chart-pair", { unit: "단위: %" }, { replace: "chart-pair" })]);
    expect(Math.abs(end(again.deck) - (244 + 270))).toBeLessThanOrEqual(8);
  });
});

describe("r9 1: a row of short items fills the body area it is given", () => {
  const STEPS = { "step-1": "길로만", "step-2": "되가져오기", "step-3": "멀리서 보기", "step-4": "불 끄기" };
  const block = (d: Deck) => els(d).filter((e) => e.type !== "group" && !["title", "source", "page-number", "section-label", "headline", "deck-name", "rule"].includes(slotOf(e)) && e.y >= 120);
  const CASES: [string, string, string, string, Record<string, string>][] = [
    ["daylight", "keynote", "process", "four step names", { title: "산을 지키는 네 가지", ...STEPS }],
    ["daylight", "keynote", "process", "two step names", { title: "두 가지만", "step-1": "길로만 걷기", "step-2": "쓰레기 되가져오기" }],
    ["forest", "pitch", "process", "four steps with a line each", { title: "접수되면 4분 안에 끝납니다", "step-1": "접수", "step-1-body": "기존 예약과 연결", "step-2": "자동 배정", "step-2-body": "4분 안에 확정", "step-3": "문자 안내", "step-3-body": "시간과 담당 안내", "step-4": "진료 기록", "step-4-body": "차트로 자동 저장" }],
    ["forest", "pitch", "metric-grid", "three figures, one-line labels", { title: "6개월 뒤의 숫자", "metric-1": "−31%", "label-1": "대기 시간", "metric-2": "+9%p", "label-2": "예약 이행률", "metric-3": "−72%", "label-3": "배정 업무 시간" }],
    ["forest", "pitch", "metric-grid-2", "two figures", { title: "두 숫자가 줄어듭니다", "metric-1": "−31%", "label-1": "대기 시간", "metric-2": "−72%", "label-2": "배정 업무 시간" }],
    ["forest", "pitch", "metric-grid-4", "four figures", { title: "네 숫자", "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", "metric-3": "310시간", "label-3": "빈 시간", "metric-4": "8곳", "label-4": "진료실" }],
    ["forest", "pitch", "timeline-years", "four dates", { title: "10주면 적용됩니다", "year-1": "1~2주", "event-1": "데이터 연동", "year-2": "3~6주", "event-2": "외래 시범", "year-3": "7~8주", "event-3": "성과 평가", "year-4": "9~10주", "event-4": "전체 확대", current: "2" }],
    ["daylight", "keynote", "timeline-years", "four years", { title: "길이 열린 해", "year-1": "1998", "event-1": "첫 구간", "year-2": "2007", "event-2": "능선길", "year-3": "2016", "event-3": "계곡길", "year-4": "2024", "event-4": "전 구간", current: "4" }],
  ];
  for (const [preset, recipe, component, what, text] of CASES) it(`${recipe} ${component}: ${what}`, () => {
    const r = ok(deckFor(preset, recipe), [ins(0, component, text)]), b = boxOf(block(r.deck)), t = els(r.deck).find((e) => slotOf(e) === "title")!;
    const room = 632 - (t.y + t.h);
    expect((b.bottom - b.top) / room).toBeGreaterThanOrEqual(0.75);
    expect(b.top - (t.y + t.h)).toBeLessThanOrEqual(64);
    expect(b.bottom).toBeLessThanOrEqual(648);
    for (const rule of ["near-align", "text-overlap", "weak-hierarchy", "vertical-balance", "accent-uses", "off-canvas", "sibling-size"]) expect(lint(r.deck, rule), rule).toEqual([]);
    expect(notes(r)).not.toMatch(/second line/);
  });
  const PAGE = ins(0, "report-page", { title: "이용 요약", headline: "방문이 대출보다 빠르게 늘어남", source: "자료: 도서관 집계" });
  const READ: [string, Record<string, string>][] = [
    ["process", { "step-1": "설계", "step-1-body": "좌석 412개 배치 확정", "step-2": "시범", "step-2-body": "3층에서 4주 운영", "step-3": "확대", "step-3-body": "모든 층으로 3주" }],
    ["timeline-years", { "year-1": "25 Q3", "event-1": "동부 착공", "year-2": "26 Q1", "event-2": "서부 개관", "year-3": "26 Q3", "event-3": "동부 개관", "year-4": "27 Q1", "event-4": "남부 개관" }],
    ["metric-grid", { "metric-1": "41.2만 명", "label-1": "방문자\n전년 대비 +12%", "metric-2": "28.9만 권", "label-2": "대출\n전년 대비 +4.7%", "metric-3": "0.70권", "label-3": "방문당 대출\n전년 0.75권" }],
    ["metric-grid-2", { "metric-1": "1.4만 명", "label-1": "강좌 신청\n정원 1.1만 명", "metric-2": "34%", "label-2": "앱 예약\n전년 25%" }],
    ["spec-list", { "key-1": "평일", "value-1": "오전 9시 ~ 밤 9시", "key-2": "주말", "value-2": "오전 9시 ~ 오후 6시", "key-3": "휴관", "value-3": "매월 둘째 월요일" }],
  ];
  for (const [component, text] of READ) it(`report ${component}: from the top of the page's body area past the balance line, not sunk to it`, () => {
    const r = ok(deckFor("ledger", "report"), [PAGE, ins(0, component, text)]), g = group(r.deck, component);
    const b = boxOf(walk(g.children).map((n) => n.el).filter((e) => e.y < 640));
    expect(b.top).toBeLessThanOrEqual(252);
    expect(b.bottom).toBeGreaterThanOrEqual(540);
    for (const rule of ["vertical-balance", "near-align", "text-overlap", "weak-hierarchy"]) expect(lint(r.deck, rule), rule).toEqual([]);
  });
  it("the steps keep their names and parts, so a step run and a replace work as before; focus lights one", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: "네 가지", ...STEPS, focus: "2" })]).deck;
    expect(els(d).map((e) => e.name)).toEqual(expect.arrayContaining(["num-1", "track-1", "step-1", "num-4", "track-4", "step-4"]));
    // The lit step by its numeral (r7 C16); down the area no rule between two rows is coloured.
    expect([1, 2, 3, 4].map((i) => (els(d).find((e) => e.name === `num-${i}`) as TextEl).paragraphs[0].runs[0].color)).toEqual(["muted", "accent1", "muted", "muted"]);
    expect((els(d).find((e) => e.name === "track-2") as ShapeEl).stroke!.color).not.toBe("accent1");
    const run = ok(d, [{ op: "stepRun", slide: 0, steps: [1, 2].map((i) => ({ focus: [`num-${i}`, `track-${i}`, `step-${i}`] })) }]);
    expect(run.deck.slides).toHaveLength(2);
  });
  it("a row set over its area is said, with how to keep it side by side; columns, or a variant given, say nothing", () => {
    const say = (more: Record<string, string>, component = "process") => notes(ok(deckFor("daylight", "keynote"), [ins(0, component, { title: "네 가지", ...STEPS, ...more })]));
    expect(say({})).toMatch(/its items go down the body area, one a row: .*"variant":"columns"/);
    expect(say({ variant: "columns" })).not.toMatch(/its items go/);
    expect(say({ variant: "rows" })).not.toMatch(/its items go/);
    expect(notes(ok(deckFor("daylight", "keynote"), [ins(0, "process", STEPS)]))).not.toMatch(/its items go/);
  });
  it('variant "columns" keeps the items side by side, recorded for the next replace; "rows" sets a filling row down', () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: "네 가지", ...STEPS, variant: "columns" })]).deck;
    const ys = (x: Deck) => new Set([1, 2, 3, 4].map((i) => els(x).find((e) => e.name === `step-${i}`)!.y)).size;
    expect(ys(d)).toBe(1);
    expect(ys(ok(d, [ins(0, "process", { "step-4": "불 끄고 자기" }, { replace: "process" })]).deck)).toBe(1);
    expect(ys(ok(d, [ins(0, "process", { variant: "rows" }, { replace: "process" })]).deck)).toBe(4);
  });
  it("a page's figures beside its bullets stay a row, and long descriptions keep the columns", () => {
    const d = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "이용", headline: "방문이 늘어남", body: "하나\n둘\n셋" }), ins(0, "metric-grid-2", { "metric-1": "1.4만 명", "label-1": "강좌 신청", "metric-2": "34%", "label-2": "앱 예약" })]).deck;
    expect(new Set(["metric-1", "metric-2"].map((n) => els(d).find((e) => e.name === n)!.y)).size).toBe(1);
  });
  it("a keynote's words at their budget are not told to add a second line", () => {
    const r = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: "산을 지키는 네 가지 약속 이야기", ...STEPS, variant: "columns" }, { y: 190, h: 440 })]);
    expect(notes(r)).toMatch(/at the recipe's budget/);
    expect(notes(r)).not.toMatch(/second line/);
  });
  it("read pages: step names of two lines keep Hangul's line height, tier names and figures with a qualifier are no second head message", () => {
    const p = ok(deckFor("graphite", "review"), [PAGE, ins(0, "process", { "step-1": "두 병동에서 네 주 동안 시범 운영하고 결과 보기", "step-1-body": "두 병동에서 네 주 동안 시범 운영", "step-2": "접수", "step-2-body": "접수" })]);
    expect(lint(p.deck, "display-leading")).toEqual([]);
    const q = ok(deckFor("graphite", "review"), [PAGE, ins(0, "pricing", { "tier-1": "기본", "price-1": "39,000원", "tier-2": "확장", "price-2": "약 52,000원" })]);
    const m = ok(deckFor("graphite", "review"), [PAGE, ins(0, "metric-grid", { "metric-1": "약 6배", "label-1": "속도", "metric-2": "최대 3곳", "label-2": "동시" })]);
    for (const r of [q, m]) expect(lint(r.deck, "weak-hierarchy")).toEqual([]);
  });
  it("comparison on a read page: its titles stay under the head message", () => {
    const r = ok(deckFor("ledger", "report"), [PAGE, ins(0, "comparison", { "left-title": "증설", "left-1": "투자 8억 원", "left-2": "분관 3곳", "right-title": "시간", "right-1": "이용 4%", "right-2": "인건비 1,200만 원" }, { y: 244, h: 388 })]);
    expect(lint(r.deck, "weak-hierarchy")).toEqual([]);
  });
});

describe("r10 m3: an h on a block that shares a report page's body area is drawn, or said with why not", () => {
  const BLOCKS: Record<string, Record<string, string>> = {
    "chart-pair": { "chart-1-title": "채널", "chart-1": "\t비중\n본관\t61\n분관\t22", "chart-2-title": "연령", "chart-2": "\t비중\n10대\t20\n20대\t80", unit: "단위: %" },
    "metric-grid": { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율" },
    process: { "step-1": "듣기", "step-2": "고르기", "step-3": "바꾸기" }, "spec-list": { "key-1": "정원", "value-1": "120석", "key-2": "운항", "value-2": "하루 8회", "key-3": "시간", "value-3": "40분" },
    "table-clean": { table: "편\t정시율\n첫 배\t96%\n막배\t91%" }, comparison: { "left-title": "지금", "left-1": "전화", "left-2": "수기", "right-title": "다음", "right-1": "앱", "right-2": "자동" },
    "timeline-years": { "year-1": "2024", "event-1": "개관", "year-2": "2025", "event-2": "증축" },
  };
  const page = ins(0, "report-page", { title: "채널", headline: "본관 비중이 가장 큽니다", body: "하나\n둘\n셋", source: "자료: 도서관" });
  const drawnH = (g: GroupEl) => { const ps = walk(g.children).map((n) => n.el).filter((e) => e.type !== "group" && e.y < 620 && e.y >= 64); return Math.max(...ps.map((e) => e.y + e.h)) - Math.min(...ps.map((e) => e.y)); };
  for (const [id, t] of Object.entries(BLOCKS))
    it(`${id}: every height from 40 to the whole area`, () => {
      const base = ok(deckFor("ledger", "report"), [page, ins(0, id, t)]).deck;
      for (const h of [40, 100, 150, 200, 240, 280, 388]) {
        const r = ok(base, [ins(0, id, undefined, { replace: id, h })]), got = drawnH(group(r.deck, id)), n = notes(r);
        if (got > h + 1) expect([h, n]).toEqual([h, expect.stringMatching(new RegExp(`h ${h} is (not reached|under)[^;]*${Math.round(got)}px`))]);
        else if (got < 0.9 * h) expect([h, n]).toEqual([h, expect.stringMatching(new RegExp(`h ${h} (is not filled|leaves the bullets)`))]);
        else expect([h, n]).toEqual([h, expect.not.stringMatching(/is not reached|is not filled/)]);
        // The bullets still start under the block and nothing is said twice.
        expect(part(group(r.deck, "report-page"), "body")!.y).toBeGreaterThanOrEqual(group(r.deck, id).y + got);
        expect(n.match(/report page:/g)).toHaveLength(1);
      }
    });
  it("a block that needs more than the bullets leave says so with no h too", () => {
    const r = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "채널", headline: "본관 비중이 가장 큽니다", body: "하나\n둘\n셋\n넷\n다섯\n여섯", source: "자료: 도서관" }), ins(0, "chart-pair", BLOCKS["chart-pair"])]);
    expect(notes(r)).toMatch(/the block needs 242px, more than the \d+px the bullets leave/);
  });
  it("the clamp says the height it draws, not the share it was offered", () => {
    const base = ok(deckFor("ledger", "report"), [page, ins(0, "metric-grid", BLOCKS["metric-grid"])]).deck;
    const r = ok(base, [ins(0, "metric-grid", undefined, { replace: "metric-grid", h: 388 })]);
    expect(notes(r)).toMatch(/h 388 leaves the bullets no room at line height 1.6, so it may take 260px at most/);
    expect(notes(r)).toMatch(new RegExp(`is ${Math.round(drawnH(group(r.deck, "metric-grid")))}px`));
  });
});
