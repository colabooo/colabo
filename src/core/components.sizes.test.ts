// @vitest-environment happy-dom
// Type sizes a component draws: a unit and a qualifier beside a figure, the size a display slot took, a hand-added
// text's style, a read-deck summary, held sizes across a deck, and the boxes a squeezed row lays out in. Titles keep
// their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from r5
// on are from other trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs; r4's
// follow its testers' decks (a keynote on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import { slotOf, type Deck, type Element, type TextEl, type GroupEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, deckFor, els, named, notes, lint, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { textLines } from "./components";
import { runAdvances } from "../fonts/registry";

const runs = (e: Element | undefined) => (e as TextEl).paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim());
const top = (e: TextEl | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
const boxOf = (es: Element[]) => ({ top: Math.min(...es.map((e) => e.y)), bottom: Math.max(...es.map((e) => e.y + e.h)) });
const sizeOf = (e: Element | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const failure = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); return r.ok ? "" : r.message; };
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;

describe("r4 B8/B11/C1: a replace keeps a number's unit at half size", () => {
  // C's metric grid: "87%", "142km", "1.1억 원" (number at full size, unit at half).
  const grid = { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "차량 1대 하루 평균 주행", "metric-3": "1.1억 원", "label-3": "월 유류비", source: "자료: 한결리빙 제공 현황" };
  const ratio = (e: Element | undefined) => { const r = runs(e), top = Math.max(...r.map((x) => x.size!)); return r.map((x) => [x.text, Math.round((x.size! / top) * 100) / 100]); };
  for (const text of [{}, { size: "96" }, { size: "96", focus: "3" }, { "label-1": "정시율" }]) it(`metric-grid replaced with ${JSON.stringify(text)}`, () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: grid }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text }]).deck;
    for (const m of ["metric-1", "metric-2", "metric-3"]) expect(ratio(named(r, m)), m).toEqual(ratio(named(d, m)));
    expect(ratio(named(r, "metric-3"))).toEqual([["1.1", 1], ["억 원", 0.5]]);
  });
  it("a replace that re-lights (focus) takes the old focus colour off: one number in the accent", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...grid, focus: "1" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { focus: "3" } }]).deck;
    const lit = ["metric-1", "metric-2", "metric-3"].filter((m) => runs(named(r, m)).some((x) => x.color === "accent1"));
    expect(lit).toEqual(["metric-3"]);
  });
  it("hero-stat and before-after keep theirs too", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "1,500만 원", caption: "한결리빙 월 유류비 예상 절감액" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { size: "120" } }]).deck;
    expect(runs(named(r, "number")).map((x) => x.size)).toEqual([120, 60]);
  });
});

describe("r4 C5: a short qualifier before a figure is set like the unit", () => {
  it("약 6배: 약 and 배 at half the number's size, one paragraph (one baseline)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "약 6배", caption: "월 예상 유류비 절감액은 월 사용료의 약 6배" } }]).deck;
    const n = named(d, "number")!, r = runs(n);
    expect(n.paragraphs).toHaveLength(1);
    expect(r.map((x) => x.text.trim())).toEqual(["약", "6", "배"]);
    expect([r[0].size! / r[1].size!, r[2].size! / r[1].size!]).toEqual([0.5, 0.5]);
  });
  for (const [v, parts] of [["최대 3곳", ["최대", "3", "곳"]], ["up to 40%", ["up to", "40", "%"]], ["평균 2.5시간", ["평균", "2.5", "시간"]], ["38%", ["38", "%"]], ["$4.2M", ["$4.2", "M"]], ["약 30", ["약", "30"]]] as const)
    it(`${v}`, () => {
      const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": v, "label-1": "a", "metric-2": "2곳", "label-2": "b" } }]).deck;
      expect(runs(named(d, "metric-1")).map((x) => x.text.trim())).toEqual(parts);
    });
  it("lint takes no ko-orphan on a number slot's figure", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "약 6배", caption: "월 사용료의 6배" } }]).deck;
    const id = named(d, "number")!.id, cap = named(d, "caption")!.id;
    const ws = lintDeck(d, { orphans: () => [id, cap] }).filter((w) => w.rule === "ko-orphan");
    expect(ws.map((w) => w.element)).toEqual([cap]);
  });
});

describe("r4 B3: a kpi-verdict's verdict is its head message", () => {
  it("no text-density 'without a head message' on a filled verdict; still on a report page without a headline", () => {
    const words = "매출 성장은 매장 순증 5곳과 객단가 6.6% 상승에서 나왔고 방문객은 1.4% 줄었으며 원재료비는 늘었지만 인건비와 임차료가 줄었습니다";
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출 추이", verdict: "3분기 매출 148.2억 원, 최근 5개 분기 중 최대", chart: "분기\t매출\n25년 3Q\t131.5\n26년 3Q\t148.2", note: `${words}\n${words}`, source: "자료: 회사 내부 집계" } }]).deck;
    expect(lintDeck(d).filter((w) => /without a head message/.test(w.message))).toEqual([]);
    const p = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", name: "body", x: 80, y: 244, w: 1120, h: 300, paragraphs: [{ runs: [{ text: `${words} ${words} ${words}` }] }] } }]).deck;
    expect(lintDeck(p).filter((w) => /without a head message/.test(w.message))).toHaveLength(1);
  });
});

describe("r4 B4/B7/B15: kpi-verdict's note column", () => {
  const note = "세 항목 합계 71.5%(전년 71.8%)\n4분기 목표: 원재료비율 33%대\n수단: 버터 연간 계약 전환";
  it("the note is a 368px column of bullets beside a 704px chart, its block centred on the chart's height, its lines opened", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "비용 구조", verdict: "원재료비율 34.2%로 1.4%p 상승", unit: "단위: 매출 대비 %", chart: "항목\t비율\n원재료비\t34.2\n인건비\t27.5", note } }]).deck;
    const n = named(d, "note")!, c = els(d).find((e) => e.type === "chart")!;
    expect([n.x, n.w, c.w]).toEqual([832, 368, 704]);
    expect(n.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    expect(Math.abs(n.y + n.h / 2 - (c.y + c.h / 2))).toBeLessThanOrEqual(8);
    // Three one-line bullets: their spacing opens to its cap (line height 2) rather than leaving them packed at the top.
    expect(n.paragraphs.map((p) => p.lineHeight)).toEqual([2, 2, 2]);
  });
  it("U+2028 breaks a line inside one bullet (one paragraph, one marker)", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { verdict: "매출 +12.7%", chart: "분기\t매출\n2Q\t141\n3Q\t148.2", note: "전년 동기 대비 +16.7억 원 (+12.7%)\n2개 분기 연속 증가" } }]).deck;
    const n = named(d, "note")!;
    expect(n.paragraphs).toHaveLength(2);
    expect(n.paragraphs[0].runs.map((r) => r.text).join("")).toBe("전년 동기 대비 +16.7억 원\n(+12.7%)");
  });
});

describe("r4 B1/B14/B17: a read-deck summary carries figures and bullets on one page", () => {
  const head = { "section-label": "요약", title: "3분기 요약", headline: "매출 12.7%, 영업이익 29.3% 늘어 영업이익률 8.0%", source: "자료: 회사 내부 집계(2026년 3분기)" };
  const bullets = "성장 요인: 매장 순증 5곳, 객단가 6.6% 상승\n과제: 원재료비율 1.4%p 상승, 경기 북부 2개점 적자\n결정 요청: 인천 2곳 출점 승인, 의정부역점 폐점 기준 합의";
  const grid = { "metric-1": "148.2억 원", "label-1": "매출\n전년 131.5억 원, +12.7%", "metric-2": "11.9억 원", "label-2": "영업이익\n전년 9.2억 원, +29.3%", "metric-3": "8.0%", "label-3": "영업이익률\n전년 7.0%, +1.0%p", focus: "2" };
  const check = (d: Deck) => {
    const all = els(d), body = named(d, "body")!, block = all.filter((e) => /^(rule|metric|label)-\d$/.test(e.name));
    const top = Math.min(...block.map((e) => e.y)), end = Math.max(...block.map((e) => e.y + e.h));
    expect(top).toBe(244);
    expect(body.y).toBeGreaterThanOrEqual(end + 16);
    expect(body.y + body.h).toBeLessThanOrEqual(632);
    expect(body.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    // No rule under the head message beside the grid's own rules; nothing lint finds about balance, overlap or rules.
    expect(all.filter((e) => e.name === "rule")).toEqual([]);
    expect(lintDeck(d).filter((w) => /^(vertical-balance|text-overlap|double-rule|text-overflow|accent-uses)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
    // The re-lay keeps the number the call lit (focus 2), and only that one.
    expect(["metric-1", "metric-2", "metric-3"].filter((m) => runs(named(d, m)).some((r) => r.color === "accent1"))).toEqual(["metric-2"]);
    return { body, end };
  };
  it("page with bullets first, then the metric grid (no y, no h)", () => {
    check(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } }, { op: "insertComponent", slide: 0, component: "metric-grid", text: grid }]).deck);
  });
  it("the metric grid first (the page without a body), then the page's bullets by replace", () => {
    const r = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: head }, { op: "insertComponent", slide: 0, component: "metric-grid", text: grid },
      { op: "insertComponent", slide: 0, component: "report-page", replace: "report-page", text: { body: bullets } }]);
    check(r.deck);
    expect(r.notes?.join(" ")).toMatch(/share the body area/);
    // The grid keeps its words and units through the re-lay.
    expect(runs(named(r.deck, "metric-1")).map((x) => x.text)).toEqual(["148.2", "억 원"]);
  });
  it("a chart added with no y or h shares the area the same way", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } },
      { op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["2Q", "3Q"], series: [{ name: "매출", values: [141, 148.2] }] } }]).deck;
    const c = els(d).find((e) => e.type === "chart")!, body = named(d, "body")!;
    expect([c.x, c.y, c.w]).toEqual([80, 244, 1120]);
    expect(body.y).toBeGreaterThanOrEqual(c.y + c.h + 16);
  });
  it("a chart-pair inserted on a page with bullets under a two-line head message shares the area, clear of the head", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "채널·카테고리별 매출", headline: "매출의 61%가 매장 내 판매, 앱 주문 비중은 26%로 확대\n빵이 46%를 차지, 가을 '밤 식빵'은 6주간 31만 개 판매", body: "앱 주문 비중 18% → 26%(+8%p)\n밤 식빵: 가을 시즌 라인, 6주간 31만 개 판매" } },
      { op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "채널별 매출 비중", "chart-1": "채널\t비중\n매장 내\t61%\n포장\t22%", "chart-2-title": "카테고리별 매출 비중", "chart-2": "카테고리\t비중\n빵\t46%\n음료\t34%", "focus-1": "none", "focus-2": "빵" } }]).deck;
    const head = named(d, "headline")!, t = named(d, "chart-1-title")!, body = named(d, "body")!, chart = els(d).find((e) => e.name === "chart-1")!;
    expect(t.y).toBeGreaterThanOrEqual(head.y + head.h + 24);
    expect(body.y).toBeGreaterThanOrEqual(chart.y + chart.h + 16);
    expect(lintDeck(d).filter((w) => /^(text-overlap|accent-uses|vertical-balance)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
  });
  it("a bullets-only body opens its line spacing toward its room (to 1.8 at most)", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } }]).deck;
    expect(named(d, "body")!.paragraphs[0].lineHeight).toBe(1.8);
    const long = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: Array(12).fill("성장 요인: 매장 순증 5곳, 객단가 6.6% 상승").join("\n") } }]).deck;
    expect(named(long, "body")!.paragraphs[0].lineHeight).toBe(1.6);
  });
  it("lint's advice for a page that stops high names the pattern", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: head }, { op: "insertComponent", slide: 0, component: "metric-grid-2", y: 244, h: 200, text: { "metric-1": "2개점", "label-1": "적자 지속 매장", "metric-2": "+18%", "label-2": "버터 단가" } }]).deck;
    expect(lintDeck(d).find((w) => w.rule === "vertical-balance")?.message).toMatch(/report page's bullets .*share the body area/);
  });
});

describe("r4 C9: process on a meeting-room TV", () => {
  it("step descriptions at the supporting line's floor (28px in a pitch deck), the row filling the room under the title", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "주문부터 배송 완료까지\n루트온이 하는 일", "step-1": "주문 수신", "step-1-body": "기존 WMS와 API 연동", "step-2": "자동 배차", "step-2-body": "3분 안에 차량·경로 생성", "step-3": "기사 앱", "step-3-body": "차량별 배송 순서 전달", "step-4": "실시간 관제", "step-4-body": "위치 확인, 지연 알림", focus: "2" } }]).deck;
    expect(runs(named(d, "step-1-body"))[0].size!).toBeGreaterThanOrEqual(28);
    expect(lintDeck(d).filter((w) => /^(vertical-balance|small-text|text-overlap|off-canvas)$/.test(w.rule))).toEqual([]);
    const b = named(d, "step-1-body")!;
    expect(b.y + b.h).toBeGreaterThanOrEqual(560);
  });
});

describe("r4 C2: the insert result says the size its display slot took, and another size of the same role", () => {
  it("a second metric grid whose numbers set larger than the first: the note gives the size to pass", () => {
    const g = (a: string, b: string) => ({ "metric-1": a, "label-1": "정시율", "metric-2": b, "label-2": "주행" });
    const first = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...g("3,200건", "1,284억 원"), "metric-3": "64대", "label-3": "차량" } }]);
    const size1 = Math.max(...runs(named(first.deck, "metric-1")).map((r) => r.size!));
    // The ordinary size a slot was drawn at, the role nowhere else in the deck, is not said.
    expect(first.notes?.join(" ") ?? "").not.toContain(`"metric-#" ${size1}px`);
    // r5 C5: without size the second is held at the first's size, and the note says so; a size above it sets its own.
    const held = ok(first.deck, [{ op: "addSlide" }, { op: "insertComponent", slide: 1, component: "metric-grid", text: g("2곳", "64대") }]);
    expect(Math.max(...runs(named(held.deck, "metric-1", 1)).map((r) => r.size!))).toBe(size1);
    expect(held.notes?.join(" ")).toContain(`held at ${size1}px, its size on slide 1`);
    const second = ok(first.deck, [{ op: "addSlide" }, { op: "insertComponent", slide: 1, component: "metric-grid", text: { ...g("2곳", "64대"), size: "999" } }]);
    const size2 = Math.max(...runs(named(second.deck, "metric-1", 1)).map((r) => r.size!));
    expect(size2).toBeGreaterThan(size1);
    expect(second.notes?.join(" ")).toContain(`"metric-#" ${size2}px, but ${size1}px on slide 1: one role, one size — pass "size":"${size1}" here`);
  });
});

describe("r4 B13: a hand-added text takes the recipe's style for its role", () => {
  it("bullets in a report deck: the body role's size, line height 1.6, bullets; a source at caption size, muted", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", name: "notes", role: "bullets", x: 80, y: 488, w: 1120, h: 140, paragraphs: [{ runs: [{ text: "성장 요인: 매장 순증 5곳" }] }, { runs: [{ text: "과제: 원재료비율 상승", bold: true }] }] } },
      { op: "add", slide: 0, element: { type: "text", name: "credit", role: "source", x: 80, y: 664, w: 960, h: 28, paragraphs: [{ runs: [{ text: "자료: 회사 내부 집계" }] }] } }]).deck;
    const b = named(d, "notes")!, s = named(d, "credit")!;
    expect(b.paragraphs.map((p) => [p.list, p.lineHeight, p.runs[0].size])).toEqual([["bullet", 1.6, 20], ["bullet", 1.6, 20]]);
    expect(b.paragraphs[1].runs[0].bold).toBe(true);
    expect([s.paragraphs[0].lineHeight, s.paragraphs[0].runs[0].size, s.paragraphs[0].runs[0].color]).toEqual([1.45, 14, "muted"]);
    expect("role" in b).toBe(false);
  });
  it("an unknown role, or a role on a shape, fails and lists the roles", () => {
    const r = applyOps(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", role: "hero" } }]);
    expect(r.ok ? "" : r.message).toMatch(/role is one of title, lead, body/);
  });
});

describe("renders after r4: a squeezed row's boxes follow its smaller type", () => {
  // The measuring pass squeezed the descriptions once: the build set them at 28px with its 15% wider estimate (three
  // lines each), then the slot stepped to 25px, where each takes two lines. The boxes stayed three 28px lines tall and
  // left a blank band under the row.
  const steps = { title: "세 단계", "step-1": "연결", "step-1-body": "주문 시스템과 GPS를 연결합니다 (API 키 하나, 설치 30분)", "step-2": "배차", "step-2-body": "주문마다 가장 가까운 차량에 자동 배정, 기사 앱으로 알림", "step-3": "보고", "step-3-body": "매주 월요일 오전 9시에 비용·정시율·연료 사용량 요약 메일" };
  it("process descriptions: each box holds the lines its text takes at the size it was set in", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", fit: { "step-#-body": 1 }, text: steps }]).deck;
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: steps }]).deck;
    for (const k of [1, 2, 3]) {
      const b = named(d, `step-${k}-body`)!, r = b.paragraphs[0].runs[0], lh = b.paragraphs[0].lineHeight!;
      const lines = textLines(steps[`step-${k}-body` as keyof typeof steps], r.size!, b.w, (s) => runAdvances({ ...r, size: s }, d.theme));
      // Squeezed under the size the build sets unsqueezed (r5 W4: under a title the row grows into the body area, so
      // that size is no longer the 28px this was written against).
      expect(r.size).toBeLessThan(named(fresh, `step-${k}-body`)!.paragraphs[0].runs[0].size!);
      expect(b.h, `step-${k}-body`).toBe(Math.ceil(lines * r.size! * lh) + 4);
    }
  });
});

describe("renders after r4: kpi-verdict's note box holds the lines its bullets lay out in", () => {
  // Each bullet fits a line of the 338px a bullet sets its text in (368 less the 30px hanging indent); counted at 94% of
  // the column less 24px (322px), each took two, and the box was laid out for six lines of three.
  it("three one-line bullets: a three-line box", () => {
    const note = "원재료 값은 지난 분기보다 두 배로 늘었다\n객단가가 처음으로 전체의 20%를 넘었다\n배송 매출이 작년보다 크게 두 배로 늘었다";
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출", verdict: "3분기 매출 18억 원", chart: "분기\t매출\n1Q\t14\n2Q\t15\n3Q\t18", note } }]).deck;
    const n = named(d, "note")!, r = n.paragraphs[0].runs[0];
    expect(n.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    for (const p of n.paragraphs) expect(textLines(p.runs.map((x) => x.text).join(""), r.size!, n.w - 30, (s) => runAdvances({ ...r, size: s }, d.theme))).toBe(1);
    expect(n.h).toBe(Math.ceil(3 * r.size! * n.paragraphs[0].lineHeight!) + 4);
  });
});

describe("r6 item 5: sizes", () => {
  const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
  const BA = (b: string, a: string) => ({ title: "예약 부도율이 줄었습니다", before: b, "before-label": "예약 알림 전", after: a, "after-label": "예약 알림 후", source: "자료: 치과 그룹 예약 집계" });
  it("before-after takes size, is held at the deck's size for its figures, and lint compares them (C11)", () => {
    const one = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: { ...BA("12%", "4%"), size: "96" } }]).deck;
    expect(top(named(one, "before"))).toBe(96);
    expect(top(named(one, "after"))).toBe(96);
    // A wide figure on one slide, a short one on the next: the second is held at the first's size and the note says so.
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: BA("3시간 10분", "45분") }]).deck;
    const first = top(named(d, "before"));
    const r = ok(d, [{ op: "addSlide", index: 1 }, { op: "insertComponent", slide: 1, component: "before-after", text: BA("12%", "4%") }]);
    expect(top(named(r.deck, "after", 1))).toBe(first);
    expect(notes(r)).toMatch(/held at \d+px, its size on slide 1/);
    // set apart by hand, lint sees it
    const apart = ok(d, [{ op: "addSlide", index: 1 }, { op: "insertComponent", slide: 1, component: "before-after", text: { ...BA("12%", "4%"), size: "160" } }]).deck;
    expect(top(named(apart, "after", 1))).toBeGreaterThan(first);
    expect(lintDeck(apart).filter((f) => f.rule === "role-size").map((f) => f.message).join("\n")).toMatch(/before-after "before\/after"/);
  });
  it("the role-size advice for a title names no size option (C5): a title steps down to fit its words", () => {
    const G = (title: string) => ({ title, "metric-1": "96%", "label-1": "정시 출항", "metric-2": "3.1회", "label-2": "하루 왕복", "metric-3": "18분", "label-3": "평균 대기" });
    const r = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: G("세 항로 모두 정시 출항") },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid", text: G("섬마을 세 항로가 올해 모두 정시 출항률 목표를 넘겼고 대기 시간도 줄었습니다, 내년에는 항로를 두 개 더 엽니다") },
    ]);
    // The title's own part of the line (its numbers, set smaller under a two-line title, take "size").
    const n = (notes(r).split("\n").find((l) => /"title" \d+px, but/.test(l)) ?? "").split('; "metric-#"')[0];
    expect(n).toMatch(/the title steps down to fit its words \(it has no size option\): shorten it/);
    expect(n).not.toMatch(/"size":/);
    const lint = lintDeck(r.deck).filter((f) => f.rule === "role-size" && /"title"/.test(f.message)).map((f) => f.message).join("\n");
    expect(lint).not.toMatch(/"size":/);
  });
  it("a four-number row is its own role (B4): it neither holds nor is held by a summary's three figures", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "38.4억", "label-1": "매출", "metric-2": "2.1만", "label-2": "환자", "metric-3": "18.3만", "label-3": "객단가" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid-4", text: { "metric-1": "142.5억", "label-1": "분당", "metric-2": "110.9억", "label-2": "강남", "metric-3": "78.4억", "label-3": "수원", "metric-4": "55.1억", "label-4": "일산" } },
    ]);
    expect(top(named(d.deck, "metric-1"))).toBeGreaterThan(top(named(d.deck, "metric-1", 1)));
    expect(lintDeck(d.deck).filter((f) => f.rule === "role-size")).toEqual([]);
    expect(notes(d)).not.toMatch(/re-run the others/);
  });
});

describe("r7 finding 8: a metric-grid-4 drawing three numbers shares the three-across role", () => {
  it("held at the deck's three-number size and compared by lint", () => {
    const r = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "142.5억", "label-1": "매출", "metric-2": "2.1만", "label-2": "환자", "metric-3": "18.3만", "label-3": "객단가" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid-4", text: { "metric-1": "38%", "label-1": "분당", "metric-2": "12%", "label-2": "강남", "metric-3": "9%", "label-3": "수원" } },
    ]);
    expect(top(named(r.deck, "metric-1", 1))).toBe(top(named(r.deck, "metric-1", 0)));
    expect(notes(r)).toMatch(/held at/);
  });
});

describe("r9 5: sizes", () => {
  const PRICES = { title: "구축비 300만 원, 진료실당 월 12,000원입니다", "tier-1": "시범", "price-1": "0원", "includes-1": "진료실 8곳, 4주", "tier-2": "월 계약", "price-2": "28.8만 원", "includes-2": "24곳 × 월 12,000원", "tier-3": "연 계약", "price-3": "25.9만 원", "includes-3": "월 환산, 10% 할인", recommended: "1", source: "자료: 가격 정책" };
  it("pricing: the prices out-size the title, take `size`, are one role across slides and fill the body area", () => {
    const r = ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES)]), price = sizeOf(els(r.deck).find((e) => e.name === "price-2"));
    expect(price).toBeGreaterThan(sizeOf(els(r.deck).find((e) => e.name === "title")));
    expect(lint(r.deck, "weak-hierarchy")).toEqual([]);
    const b = boxOf(els(r.deck).filter((e) => /^(frame|rule|tier|includes)-/.test(e.name)));
    expect(b.bottom).toBeGreaterThanOrEqual(504);
    const two = ok(r.deck, [{ op: "addSlide", index: 1 }, ins(1, "pricing", { ...PRICES, "price-2": "1,288만 원", size: "64" })]);
    expect(sizeOf(els(two.deck, 1).find((e) => e.name === "price-2"))).toBeLessThanOrEqual(64);
    expect(lint(two.deck, "role-size").some((f) => /pricing "price-#"/.test(f.message))).toBe(true);
    const held = ok(two.deck, [{ op: "addSlide", index: 2 }, ins(2, "pricing", PRICES)]);
    expect(sizeOf(els(held.deck, 2).find((e) => e.name === "price-2"))).toBeLessThanOrEqual(64);
  });
  it("pricing: a price with a qualifier is drawn at the prices' size, its qualifier and unit at half", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "pricing", { "tier-1": "기본", "price-1": "39,000원", "tier-2": "확장", "price-2": "약 52,000원" })]).deck;
    const runs = els(d).find((e) => e.name === "price-2")!.paragraphs![0].runs, big = sizeOf(els(d).find((e) => e.name === "price-1"));
    expect(runs.map((r) => [r.text.trim(), r.size])).toEqual([["약", big / 2], ["52,000", big], ["원", big / 2]]);
    expect(big).toBeGreaterThanOrEqual(80);
  });
  it("a claim is one role in statement and statement-center; a long one set left is its own", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "statement-center", { claim: "아침 배정 2시간이 20분으로\n줄어드는 시범을 승인해 주십시오" }), { op: "addSlide", index: 1 }]).deck;
    const first = sizeOf(els(d).find((e) => e.name === "claim"));
    const r = ok(d, [ins(1, "statement", { claim: "예약 310건을\n매일 손으로" })]);
    expect(sizeOf(els(r.deck, 1).find((e) => e.name === "claim"))).toBe(first);
    const free = ok(d, [ins(1, "statement", { claim: "예약 310건을\n매일 손으로", size: "88" })]);
    expect(lint(free.deck, "role-size").map((f) => f.message).join()).toMatch(/statement "claim" is \d+px here and/);
    const long = ok(d, [ins(1, "statement", { claim: "예약 310건을 접수대 두 곳에서 매일 아침 손으로 나누는 데 두 시간이 걸리고, 그동안 전화는 받지 못한다고 합니다" })]);
    expect(lint(long.deck, "role-size")).toEqual([]);
    expect(notes(long)).not.toMatch(/held at/);
  });
});

describe("r10 m5: sizes across one deck", () => {
  const P = { "step-1": "듣기", "step-2": "묶기", "step-3": "고르기", "step-4": "바꾸기" }, ONE = "네 단계로 바꿉니다", TWO = "예약 방법을 바꾸는 네 단계를 지점마다 한 달씩\n돌아가며 해 봅니다";
  const two = (recipe: string, a: Record<string, string>, b: Record<string, string>, id = "process") => ok(deckFor("daylight", recipe), [ins(0, id, a), { op: "addSlide" }, ins(1, id, b)]).deck;
  const kept = (d: Deck, s: number, v: string) => ok(d, [ins(s, "process", { variant: v }, { replace: "process" })]).deck;
  for (const recipe of ["keynote", "pitch"]) it(`${recipe}: steps in rows on one slide and in columns on the next are said, with the variant that makes them one`, () => {
    const d = two(recipe, { title: ONE, ...P }, { title: TWO, ...P });
    expect(sizeOf(part(group(d, "process", 0), "num-1"))).toBeLessThan(0.9 * sizeOf(part(group(d, "process", 1), "num-1")));
    const f = lint(d, "role-size");
    expect(f).toHaveLength(1);
    expect(f[0].message).toMatch(/process.*side by side.*rows|process.*rows.*side by side/);
    expect(f[0].message).toMatch(/"variant":"(rows|columns)"/);
    // Either remedy it names works.
    expect(lint(kept(d, 0, "columns"), "role-size")).toEqual([]);
    const r = applyOps(d, [ins(1, "process", { variant: "rows" }, { replace: "process" })]);
    if (r.ok && !notes(r).includes("is not drawn")) expect(lint(r.deck, "role-size")).toEqual([]);
  });
  it("one arrangement, a step run's copies and a group at another width are not compared", () => {
    expect(lint(two("keynote", { title: ONE, ...P }, { title: ONE, ...P }), "role-size")).toEqual([]);
    expect(lint(two("keynote", { title: TWO, ...P }, { title: TWO, ...P }), "role-size")).toEqual([]);
    const narrow = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: ONE, ...P }), { op: "addSlide" }, ins(1, "process", P, { w: 700 })]).deck;
    expect(lint(narrow, "role-size")).toEqual([]);
    const run = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: ONE, ...P }), { op: "stepRun", slide: 0, steps: [{ focus: ["step-1"] }, { focus: ["step-2"] }] }]).deck;
    expect(lint(run, "role-size")).toEqual([]);
  });
  const PRICES = (p: string[], more: Record<string, string> = {}) => ({ title: "예약 시스템 요금을 한 달 단위로 냅니다", ...Object.fromEntries(p.flatMap((v, i) => [[`tier-${i + 1}`, ["기본", "표준", "확장"][i]], [`price-${i + 1}`, v], [`includes-${i + 1}`, "예약 관리\n문자 안내"]])), ...more });
  it("a period before a price is a qualifier, set small as 약 is, in the layout and in lint", () => {
    for (const q of ["월", "연", "매월", "매년", "주", "월간", "연간", "from"]) {
      const g = group(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES([`${q} 39,000원`, `${q} 52,000원`]))]).deck, "pricing");
      const runs = part(g, "price-1")!.paragraphs[0].runs;
      expect([q, runs.map((r) => r.text.trim())]).toEqual([q, [q, "39,000", "원"]]);
      expect(runs[0].size! * 2).toBe(runs[1].size);
    }
    const plain = (t: string) => sizeOf(part(group(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES([t, t, t]))]).deck, "pricing"), "price-1"));
    expect(plain("월 39,000원")).toBeGreaterThanOrEqual(56);
    // A date is not one.
    const d = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: "3월", caption: "개관" })]).deck;
    expect(part(d.slides[0].elements[0] as GroupEl, "number")!.paragraphs[0].runs.map((r) => r.text)).toEqual(["3", "월"]);
  });
  for (const p of [["약 52,000원", "월 39,000원", "월 99,000원"], ["1,250,000원", "약 2,400,000원", "문의"], ["최대 52,000원", "연 39,000원", "매월 9,900원"], ["$12", "$24", "$99"], ["52,000원", "39,000원", "99,000원"]])
    it(`${p.join(" / ")}: prices at or under the title's size are said by the insert, and only those`, () => {
      for (const recipe of ["pitch", "keynote", "editorial", "report"]) {
        const r = ok(deckFor("forest", recipe), [ins(0, "pricing", PRICES(p))]), g = group(r.deck, "pricing");
        const low = Math.max(...[1, 2, 3].map((i) => sizeOf(part(g, `price-${i}`)))) <= sizeOf(part(g, "title"));
        expect([recipe, /the prices (stop|are) at \d+px/.test(notes(r))]).toEqual([recipe, low]);
        if (low) expect(notes(r)).toMatch(/weak-hierarchy/);
        expect(lint(r.deck, "display-leading")).toEqual([]);
        if (recipe !== "report" && lint(r.deck, "weak-hierarchy").some((f) => /price/.test(f.message))) expect(low).toBe(true);
      }
    });
  it("the slide's own title counts too, and a size given that small is the agent's choice, said without the remedy for long prices", () => {
    const { title: _t, ...rest } = PRICES(["1,250,000원", "약 2,400,000원", "980,000원"]);
    const r = ok(deckFor("forest", "pitch"), [{ op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 80, paragraphs: [{ runs: [{ text: "요금은 한 달 단위입니다", size: 56 }] }] } }, ins(0, "pricing", rest)]);
    expect(notes(r)).toMatch(/the prices stop at \d+px/);
    const s = ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES(["$12", "$24", "$99"], { size: "48" }))]);
    expect(notes(s)).toMatch(/the prices are at 48px, as "size" caps them/);
    const h = ok(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES(["약 152,000원", "월 39,000원", "월 99,000원"])), { op: "addSlide" }]).deck, [ins(1, "pricing", PRICES(["$12", "$24", "$99"]))]);
    expect(notes(h)).toMatch(/the prices are at 56px, held at their size on slide 1.*shorten the longest price there/);
  });
  it("a size that is no number of px fails and says what it takes", () => {
    const M = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기" };
    for (const size of ["abc", "0", "-5", "8", "", "96px", "Infinity", "1/2"]) {
      const m = failure(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size })]);
      expect([size, m]).toEqual([size, expect.stringMatching(/"size" is a number of px, 12 or more/)]);
    }
    for (const size of ["96", " 96 ", "72.5", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size })])).toBe("");
    const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size: "96" })]).deck);
    for (const size of ["abc", "0"]) { group(d, "metric-grid").component!.options.size = size; const r = ok(d, [ins(0, "metric-grid", undefined, { replace: "metric-grid" })]); expect(notes(r)).toContain(`dropped: size ${size} (it is no size)`); expect(group(r.deck, "metric-grid").component!.options).not.toHaveProperty("size"); }
  });
});
