// @vitest-environment happy-dom
// The outline's mix and pace lines: how slides are classed, the close and what comes after it, closing words read as
// what a line says, a line's leading item marker. Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers
// are the friction logs' and the reviews'. Examples from r5 on are from other trades (a clinic network, a ferry line, a
// city library, a hospital), never the test briefs; r4's follow its testers' decks (a keynote on light pollution, a
// quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import { ok, deckFor, ins } from "./fixtures/deck";
import { wordCount } from "../lint/rules";
import { mixLine } from "./outline";

const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const HERO = { number: "3,000", caption: "한 해 운항 횟수" };

describe("r4 A2: the pace line of a short deck", () => {
  it("one slide reads in seconds, not 0.5–0.5 minutes; a long deck in minutes", async () => {
    const { paceLine } = await import("./outline");
    const one = deckFor("noir", "keynote");
    expect(paceLine(one, [15, 30])).toBe("1 slide; at 15–30 s a slide about 15–30 seconds");
    const many = ok(one, Array.from({ length: 9 }, () => ({ op: "addSlide" }))).deck;
    expect(paceLine(many, [15, 30])).toBe("10 slides; at 15–30 s a slide about 2.5–5 minutes");
  });
});

describe("r4 A10/B16: the mix classes twins alike and a report page by its body", () => {
  it("keynote: feature-name is a breather as section is; hero-stat evidence as metric-grid", async () => {
    const { mixLine } = await import("./outline");
    const d = ok(deckFor("night", "keynote"), [...Array.from({ length: 5 }, () => ({ op: "addSlide" })),
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "사라지는 밤" } },
      { op: "insertComponent", slide: 1, component: "feature-name", text: { kicker: "첫 번째 이야기", name: "밝아진 밤" } },
      { op: "insertComponent", slide: 2, component: "hero-stat", text: { number: "83%", caption: "빛공해 하늘 아래 사는 인구" } },
      { op: "insertComponent", slide: 3, component: "statement-center", text: { claim: "별은 그대로인데\n눈에서 사라집니다" } },
      { op: "insertComponent", slide: 4, component: "metric-grid", text: { "metric-1": "250개", "label-1": "지금", "metric-2": "100개", "label-2": "18년 뒤" } },
      { op: "insertComponent", slide: 5, component: "closing-line", text: { line: "불 하나 끄고" } }]).deck;
    expect(mixLine(d)).toBe("Mix of 4 slides (cover and close aside, step runs once; ±0.15 is fine): statement 0.25 (aim 0.45): statement-center; evidence 0.50 (aim 0.3): hero-stat, metric-grid; breather 0.25 (aim 0.25): feature-name");
  });
  it("report: a page with a metric grid is the metric grid; with a table slot a table; prose alone report-page", async () => {
    const { mixLine } = await import("./outline");
    const page = (slide: number, text: Record<string, string>) => ({ op: "insertComponent", slide, component: "report-page", text: { title: "핵심 실적", headline: "매출 12.7% 증가", ...text } });
    const d = ok(deckFor("ledger", "report"), [...Array.from({ length: 4 }, () => ({ op: "addSlide" })),
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "3분기 실적" } }, page(1, {}),
      { op: "insertComponent", slide: 1, component: "metric-grid", text: { "metric-1": "148.2억", "label-1": "매출", "metric-2": "11.9억", "label-2": "영업이익" } },
      page(2, { table: "항목\t실적\n매출\t148.2" }), page(3, { body: "첫째\n둘째" }), { op: "insertComponent", slide: 4, component: "closing", text: { message: "결정해 주십시오" } }]).deck;
    expect(mixLine(d)).toContain("evidence 1.00 (aim 0.8): metric-grid, report-page table, report-page");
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

describe("r7 finding 10: the mix line's close", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const COVER: [string, Record<string, string>] = ["cover", { title: "섬마을 항로 개편" }];
  const ST: [string, Record<string, string>] = ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }];
  const TB: [string, Record<string, string>] = ["table-clean", { title: "운항편별 정시율", table: TABLE }];
  const HS: [string, Record<string, string>] = ["hero-stat", HERO];
  const CL: [string, Record<string, string>] = ["closing", { message: "새 시간표 시행을 승인해 주십시오" }];
  it("a close made by a replace into a statement's group is the close", () => {
    const d = deckOf([COVER, ST, TB, HS, ST, TB]);
    const r = ok(d, [{ op: "insertComponent", slide: 4, component: "closing", replace: "statement", text: { message: "새 시간표 시행을 승인해 주십시오" } }]).deck;
    expect(r.slides[4].elements[0].name).toBe("statement");
    expect(mixLine(r)).toMatch(/^Mix of 3 slides/);
    expect(mixLine(r)).toMatch(/an appendix \(not presented, outside the mix\): slide 6$/);
  });
  it("a close on slide 2 does not empty the line", () => {
    const m = mixLine(deckOf([COVER, CL, TB, TB, TB, TB]));
    expect(m).not.toBe("");
    expect(m).toMatch(/slide 2/);
    expect(m).toMatch(/3, 4, 5, 6/);
  });
  it("a thanks / Q&A slide after the close is not called an appendix", () => {
    const m = mixLine(deckOf([COVER, ST, TB, HS, CL, ["statement", { claim: "감사합니다", support: "Q&A" }]]));
    expect(m).not.toMatch(/appendix/);
    expect(m).toMatch(/slide 6/);
  });
  it("an earlier closing slide is not counted as evidence", () => {
    const m = mixLine(deckOf([COVER, ST, CL, TB, HS, ["closing-line", { line: "고맙습니다" }]]));
    expect(m).toMatch(/^Mix of 3 slides/);
    expect(m).toMatch(/evidence 0\.67 \(aim [\d.]+\): table-clean, hero-stat;/);
    expect(m).toMatch(/an earlier closing slide \(outside the mix; the close is the last one, slide 6\): slide 3/);
  });
});

describe("r8 N6: the mix line reads the slide's own content, and names an unclear slide after the close both ways", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["table-clean", { title: "운항편별 정시율", table: TABLE }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  it("page furniture's deck name does not make a Q&A slide the appendix", () => {
    const d = deckOf([...HEAD, ["statement", { claim: "질문 받겠습니다" }]]);
    const m = ok(d, [{ op: "insertComponent", slide: 5, component: "page-furniture", text: { "deck-name": "Backup Ferry Plan 2027", "section-label": "마무리" } }]).deck;
    expect(mixLine(m)).toMatch(/a closing word \(presented, outside the mix\): slide 6/);
    expect(mixLine(m)).not.toMatch(/appendix/);
  });
  it("a centred explainer after the close is not called a closing word outright", () => {
    const m = mixLine(deckOf([...HEAD, ["statement-center", { claim: "추가 설명: 산식" }], ["table-clean", { title: "산식", table: TABLE }]]));
    expect(m).not.toMatch(/a closing word \(presented, outside the mix\): slide 6/);
    expect(m).toMatch(/slide 6/);
    expect(m).toMatch(/closing word or/);
    expect(m).toMatch(/an appendix \(not presented, outside the mix\): slide 7/);
  });
});

describe("r8 review 2: thanks and Q&A words, not audit, inquiry or question-list words", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  const word = (claim: string) => /a closing word \(presented, outside the mix\): slide 5/.test(mixLine(deckOf([...HEAD, ["statement", { claim }]])));
  it.each(["감사드립니다", "경청해 주셔서 감사", "문의 주세요", "문의: ferry@example.com", "궁금한 점을 물어보세요", "Q&A", "Q & A", "Thanks!", "Questions?"])("%s is a closing word", (c) => expect(word(c)).toBe(true));
  it.each(["질문지 응답률 분석", "고객 문의는 30% 줄었습니다", "문의하신 내용", "감사해야 할 지표", "Thanksgiving 수요 분석", "Question 3: 산식", "내부 감사 결과와 범위"])("%s is not", (c) => expect(word(c)).toBe(false));
});

describe("r9 7b: closing words are read as what a line says", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), ins(i, c, text)])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  const word = (claim: string) => /a closing word \(presented, outside the mix\): slide 5/.test(mixLine(deckOf([...HEAD, ["statement", { claim }]])));
  it.each(["2026년 내부 감사", "Q&A 412건 분석", "고객이 궁금해한 점 다섯 가지", "질문 12개의 응답률", "Thanks to three partners, sales doubled", "Questions about billing fell 30%", "물어보는 고객이 늘었다"])("%s is not", (c) => expect(word(c)).toBe(false));
  it.each(["들어 주셔서 감사합니다", "감사의 말", "질문 있으신가요?", "질문과 답변", "궁금하신 점은 언제든 물어봐 주세요", "Q&A 시간", "Thank you", "Thanks for listening", "Any questions?", "We welcome your questions"])("%s is a closing word", (c) => expect(word(c)).toBe(true));
});
