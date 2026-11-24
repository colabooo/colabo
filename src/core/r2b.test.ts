// Round r2, tester B (a quarterly results review, recipe report, theme ledger): read pages that fill the page, the
// report page's details, hierarchy under the head message. Expected values are worked out by hand in the comments from
// type-scale.json (read: lead Hangul 24–28 at line height 1.4 → 1.55 for Hangul (KO_LINE), body Hangul 18–20 at 1.6,
// hero 64–96) and rules.json (layout.balance.min report 77).
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const report = () => ok(newDeck(), [{ op: "setTheme", preset: "ledger", recipe: "report" }]);
const els = (d: Deck) => walk(d.slides[0].elements).map((n) => n.el);
const named = (d: Deck, name: string) => els(d).find((e) => e.name === name)!;
const page = (more: Record<string, string> = {}) => ({ op: "insertComponent", slide: 0, component: "report-page", text: { "section-label": "과제와 4분기 계획", title: "4분기 계획", headline: "크리스마스 케이크 예약 4.2만 개, 신규 3개점이 목표", source: "자료: 모루 베이커리 4분기 계획", ...more } });
const SPEC = { "key-1": "케이크 예약", "value-1": "4.2만 개 목표", "key-2": "신규 출점", "value-2": "3개점", "key-3": "원재료비율", "value-3": "33%대로 낮춤", "key-4": "의정부역점", "value-4": "12월 말 판단" };
const rows = (d: Deck) => ["top-rule", "rule-1", "rule-2", "rule-3", "rule-4"].map((n) => named(d, n).y);

describe("r2 B11/B18: h lays a row layout out over a height", () => {
  it("spec-list with h 388 from y 244: four rows 86 apart, centred; values 24px at weight 500", () => {
    // Values on one line in the read lead role's smallest (24), Hangul line height 1.4 → 1.55: 24 × 1.55 = 37.2 → 38;
    // a row is 66 (38 + 28). Spread: 388 / 4 = 97, over the cap 38 + 2 × 1 × 24 = 86: pitch 86, 4 × 86 = 344; the
    // 44 left centred on the 8px grid: floor(22 / 8) × 8 = 16 → y 260.
    const d = ok(report(), [{ op: "insertComponent", slide: 0, component: "spec-list", y: 244, h: 388, text: SPEC }]);
    expect(rows(d)).toEqual([260, 346, 432, 518, 604]);
    const v = named(d, "value-1") as TextEl;
    expect([v.h, v.paragraphs[0].runs[0].size, v.paragraphs[0].runs[0].weight]).toEqual([86, 24, 500]);
  });
  it("the cap: rows stop at their size of air above and below, the block centred in what is left", () => {
    // h 300: 300 / 4 = 75, under the cap 86: pitch 75, 4 × 75 = 300, no offset.
    expect(rows(ok(report(), [{ op: "insertComponent", slide: 0, component: "spec-list", y: 244, h: 300, text: SPEC }]))).toEqual([244, 319, 394, 469, 544]);
    // h 600: 600 / 4 = 150 is past the cap 86, so 86 a row, 344 in all; (600 − 344) / 2 = 128 → top 244 + 128 = 372.
    const d = ok(report(), [{ op: "insertComponent", slide: 0, component: "spec-list", y: 244, h: 600, text: SPEC }]);
    expect(rows(d)).toEqual([372, 458, 544, 630, 716]);
  });
  it("on a report page whose body was left out, the natural call (x 80, y 244) fills the body area to y 632", () => {
    const d = ok(report(), [page(), { op: "insertComponent", slide: 0, component: "spec-list", x: 80, y: 244, text: SPEC }]);
    expect(rows(d)).toEqual([260, 346, 432, 518, 604]);
    // No rule under the head message: the list's top rule is the page's.
    expect(els(d).some((e) => e.name === "rule")).toBe(false);
  });
  it("comparison: rows open up, each column title stays 12px over its rule (B11's stretched group opened 45px)", () => {
    // r5 B11: rows of one line held to their row air filled two thirds of the box; they now step their type up the body
    // and lead roles while each keeps to two lines and the block fits, then open up as before.
    const d = ok(report(), [{ op: "insertComponent", slide: 0, component: "comparison", y: 244, h: 388, text: { "left-title": "① 인천 출점 승인", "left-1": "투자 11억 원", "left-2": "인천 5개점", "left-3": "손익분기 7.5개월", "right-title": "② 폐점 기준 합의", "right-1": "경기 북부 적자", "right-2": "12월 말 판단", "right-3": "지표와 기준선" } }]);
    const t = named(d, "left-title"), rule = named(d, "left-rule");
    expect(rule.y - (t.y + t.h)).toBe(12);
    const rows = ["left-1", "left-2", "left-3"].map((n) => named(d, n));
    expect(Math.max(...rows[0]!.paragraphs![0].runs.map((r) => r.size ?? 0))).toBeGreaterThan(20);
    expect(rows[2].y + rows[2].h - t.y).toBeGreaterThanOrEqual(0.8 * 388);
    expect(t.y).toBeGreaterThanOrEqual(244);
    expect(rows[2].y + rows[2].h).toBeLessThanOrEqual(632);
    // Hairlines halfway in the 16px between rows.
    expect(["left-rule-1", "left-rule-2"].map((n, i) => named(d, n).y - (rows[i].y + rows[i].h))).toEqual([8, 8]);
  });
  it("a report page's table slot opens its rows to the body area's end (y 632), at most 88px a row", () => {
    // Six rows: (388 − 48) / 5 = 68 a body row → 48 + 5 × 68 = 388. Three rows: 340 / 2 = 170, capped at 88.
    const six = ok(report(), [page({ table: "구분\t전기\t당기\n매출\t131.5\t148.2\n매장\t42\t47\n객단가\t9,240\t9,850\n방문객\t418\t412\n기존점\t–\t+4.1%" })]);
    expect((named(six, "table") as TableEl).rows).toEqual([48, 68, 68, 68, 68, 68]);
    const three = ok(report(), [page({ table: "구분\t전기\t당기\n매출\t131.5\t148.2\n매장\t42\t47" })]);
    expect((named(three, "table") as TableEl).rows).toEqual([48, 88, 88]);
  });
  it("a read deck's numbers stay in its scale (B10: 160px), and h is refused where it lays nothing out", () => {
    // read hero 64–96: two numbers that fit at 160 take 96.
    const d = ok(report(), [{ op: "insertComponent", slide: 0, component: "metric-grid-2", text: { "metric-1": "31만 개", "label-1": "판매량", "metric-2": "26%", "label-2": "앱 주문 비중" } }]);
    expect((named(d, "metric-1") as TextEl).paragraphs[0].runs[0].size).toBe(96);
    const r = applyOps(report(), [{ op: "insertComponent", slide: 0, component: "quote", h: 300, text: { "quote-text": "말" } }]);
    expect(r.ok).toBe(false);
  });
});

describe("r2 B3/B4/B8/B15: report-page details", () => {
  it("several body lines are 개조식 bullets at the body role (a typed marker goes); one line stays prose", () => {
    const d = ok(report(), [page({ body: "· 성장 동력: 신규 매장 5개 순증\n과제: 원재료비율 +1.4%p\n결정 요청 두 건" })]);
    const b = named(d, "body") as TextEl;
    expect(b.paragraphs.map((p) => [p.list, p.runs[0].text, p.runs[0].size])).toEqual([["bullet", "성장 동력: 신규 매장 5개 순증", 20], ["bullet", "과제: 원재료비율 +1.4%p", 20], ["bullet", "결정 요청 두 건", 20]]);
    const one = named(ok(report(), [page({ body: "매출과 이익이 모두 늘었습니다." })]), "body") as TextEl;
    expect(one.paragraphs.map((p) => p.list)).toEqual([undefined]);
  });
  it("the table slot takes its options at insert: the framed column, widths and alignment", () => {
    // Widths 2:1:1 of 1120: 560, 280, 280.
    const t = named(ok(report(), [page({ table: "구분\t전기\t당기\n매출\t131.5\t148.2", "table-emphasis": "3", "table-columns": "2,1,1", "table-align": "l,r,r" })]), "table") as TableEl;
    expect([t.emphasisColumn, t.columns, t.columnAlign]).toEqual([{ index: 2 }, [560, 280, 280], ["left", "right", "right"]]);
  });
  it("an optional deck name in the head band, clear of the section label; page-furniture on top is flagged", () => {
    const d = ok(report(), [{ op: "addSlide" }, { op: "addSlide" }, { ...page({ "deck-name": "3분기 실적 리뷰" }), slide: 1 }]);
    const s1 = d.slides[1].elements, all = walk(s1).map((n) => n.el), dn = all.find((e) => e.name === "deck-name")!, sl = all.find((e) => e.name === "section-label")!;
    expect([dn.x, dn.y, dn.x + dn.w]).toEqual([860, 30, 1200]);
    expect(sl.x + sl.w).toBeLessThanOrEqual(dn.x);
    const twice = ok(d, [{ op: "insertComponent", slide: 1, component: "page-furniture", text: { "section-label": "실적" } }]);
    expect(lintDeck(twice).filter((w) => w.rule === "furniture-mismatch" && w.slide === d.slides[1].id).map((w) => w.message)[0]).toMatch(/twice .*delete the page-furniture group/);
  });
});

describe("r2 B17, B18: lint on read pages", () => {
  const deckWith = (...e: Element[]) => { const d = report(); return { ...d, slides: [d.slides[0], { ...d.slides[0], id: "s2", elements: e }, d.slides[0]] }; };
  const t = (name: string, y: number, h: number, size: number, more: object = {}, text = "크리스마스 케이크 예약 4.2만 개 목표") => ({ id: name, name, type: "text", x: 80, y, w: 1120, h, paragraphs: [{ runs: [{ text, size, ...more }] }] }) as Element;
  // With 22 more words: not a sparse cover-like page (lint takes 20 words or fewer, no chart, as one).
  const head = [t("title", 60, 56, 40, { font: "heading" }, "4분기 계획"), t("headline", 132, 48, 28, { weight: 700 }, "케이크 예약 4.2만 개가 목표"), t("intro", 190, 40, 18, {}, "가 ".repeat(22).trim())];
  const hits = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule && w.slide === "s2");
  it("weak-hierarchy: a row as large and as heavy as the head message (28px, 700) is flagged; 24px at 500 is not", () => {
    expect(hits(deckWith(...head, t("value-1", 300, 300, 28, { weight: 700 })), "weak-hierarchy").map((w) => w.element)).toEqual(["value-1"]);
    expect(hits(deckWith(...head, t("value-1", 300, 300, 24, { weight: 500 })), "weak-hierarchy")).toEqual([]);
  });
  it("vertical-balance: a read page ends at 77% (y 554.4); a tall box counts by its lines; the remedy is named", () => {
    // A block (a box, e.g. a table) ending at 536: under 554.4 (B10's two numbers). Ending at 560: passes.
    const box = (h: number) => ({ id: "b", name: "b", type: "shape", geometry: "rect", fill: "surface", x: 80, y: 300, w: 1120, h }) as Element;
    const at536 = hits(deckWith(...head, box(236)), "vertical-balance").filter((w) => /content ends/.test(w.message));
    expect(at536[0]?.message).toMatch(/content ends at y=536 .*report page.s bullets.*share the body area.*"h":388.*merge this page/);
    expect(hits(deckWith(...head, box(260)), "vertical-balance").filter((w) => /content ends/.test(w.message))).toEqual([]);
    // Three short lines in a box to y 632 (B3): 3 × 20 × 1.2 = 72 → ink ends at 300 + 72 = 372, far above 554.
    const ps = ["첫째", "둘째", "셋째"].map((x) => ({ runs: [{ text: x, size: 20 }] }));
    expect(hits(deckWith(...head, { ...t("b", 300, 332, 20), paragraphs: ps } as Element), "vertical-balance").filter((w) => /content ends at y=372/.test(w.message))).toHaveLength(1);
  });
});

describe("r2: more edges of the fill and the read-page lint", () => {
  it("under a two-line head message the body area starts 36px under it", () => {
    // A head message that wraps: its box ends past 208, so the area starts at its end + 36, past 244.
    const long = "크리스마스 케이크 예약 4.2만 개, 신규 3개점, 원재료비율 33%대가 목표이며 의정부역점 폐점 판단 기준을 함께 정해야 함";
    const d = ok(report(), [page({ headline: long }), { op: "insertComponent", slide: 0, component: "spec-list", text: SPEC }]);
    const head = named(d, "headline");
    const top = Math.ceil(head.y + head.h) + 36;
    expect(top).toBeGreaterThan(244);
    // Four rows in 632 − top: the pitch is floor((632 − top) / 4) up to the cap 86, the rest centred on the 8px grid.
    const p = Math.min(86, Math.floor((632 - top) / 4)), off = Math.floor((632 - top - 4 * p) / 2 / 8) * 8;
    expect(rows(d)).toEqual([0, 1, 2, 3, 4].map((i) => top + off + i * p));
  });
  it("a report page whose body is filled hands no box over: the list keeps its own rows", () => {
    // Rows of their own height: 66 each (see above), not 97.
    const d = ok(report(), [page({ body: "첫째 줄" }), { op: "insertComponent", slide: 0, component: "spec-list", y: 300, text: SPEC }]);
    const r = rows(d);
    expect(r[1] - r[0]).toBe(66);
  });
  it("table-columns keep the table's width (1120 / 3: 373, 373, 374), table-align any mix", () => {
    const t = named(ok(report(), [page({ table: "구분\t전기\t당기\n매출\t131.5\t148.2", "table-columns": "1,1,1", "table-align": "c,l,r" })]), "table") as TableEl;
    expect([t.columns, t.columnAlign]).toEqual([[373, 373, 374], ["center", "left", "right"]]);
  });
  it("a closing in a read deck keeps the 70% rule (closings are not filled pages)", () => {
    // A closing group from y 64 whose block ends at y 530: past 70% (504), short of the read pages' 77% (554.4); 24 words
    // (not a sparse cover), starting at the top (not a block centred on purpose).
    const d = report(), t = (name: string, y: number, h: number, size: number, text: string) => ({ id: name, name, type: "text", x: 80, y, w: 1120, h, verticalAlign: "middle", paragraphs: [{ runs: [{ text, size }] }] }) as Element;
    const closing = { id: "g", name: "closing", type: "group", x: 80, y: 200, w: 1120, h: 330, children: [t("message", 64, 120, 56, "다음 주 경영회의에서 두 가지를 결정해 주십시오"), t("step-1", 340, 190, 24, "인천 추가 출점 두 곳 승인과 의정부역점 폐점 판단 기준 합의를 다음 주 회의에서 함께 결정해 주시기를 요청드리며 자료는 사전에 공유합니다")] } as Element;
    const dd = { ...d, slides: [d.slides[0], { ...d.slides[0], id: "s2", elements: [closing] }, d.slides[0]] };
    expect(lintDeck(dd).filter((w) => w.rule === "vertical-balance" && w.slide === "s2")).toEqual([]);
    // The same block under another name is a content page and stops short of 77%.
    const page2 = { ...dd, slides: [d.slides[0], { ...d.slides[0], id: "s2", elements: [{ ...closing, name: "block" } as Element] }, d.slides[0]] };
    expect(lintDeck(page2).filter((w) => w.rule === "vertical-balance" && w.slide === "s2" && /content ends at y=530/.test(w.message))).toHaveLength(1);
  });
  it("weak-hierarchy spares a lighter row at the head's size and a key figure", () => {
    const d = report(), t = (name: string, y: number, size: number, weight: number, text: string) => ({ id: name, name, type: "text", x: 80, y, w: 1120, h: 60, paragraphs: [{ runs: [{ text, size, weight }] }] }) as Element;
    const s = { ...d.slides[0], id: "s2", elements: [t("title", 60, 40, 700, "4분기 계획"), t("headline", 132, 28, 700, "케이크 예약 4.2만 개가 목표"), t("row", 300, 28, 400, "크리스마스 케이크 예약 목표"), t("metric-1", 400, 96, 700, "148.2억")] };
    const dd = { ...d, slides: [d.slides[0], s, d.slides[0]] };
    expect(lintDeck(dd).filter((w) => w.rule === "weak-hierarchy" && w.slide === "s2")).toEqual([]);
  });
});
