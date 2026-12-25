// @vitest-environment happy-dom
// Charts of several series and the lit one: which series is lit, a unit drawn at one length across two charts, the
// unlit chart's tone, value labels on every series, the note on a focus, labels as wide as the font's figures. Titles
// keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from
// r5 on are from other trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs; r4's
// follow its testers' decks (a keynote on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import { resolveColor, slotOf, type Deck, type Element, type TextEl, type ChartEl, type GroupEl } from "./model";
import { walk } from "./tree";
import { ok, deckFor, els, notes, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { chartPaint, valueLabelShown, touchingLabels } from "./chart";

const group = (d: Deck, name: string) => d.slides[0].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };

describe("r4 B6: a chart of several series lights a series", () => {
  const chart = "항목\t2025년 3분기\t2026년 3분기\n원재료비\t32.8\t34.2\n인건비\t28.9\t27.5\n임차료\t10.1\t9.8";
  const chartOf = (d: Deck) => els(d).find((e) => e.type === "chart") as Extract<Element, { type: "chart" }>;
  it("by default the last series (the current period), in the accent; no category lit", () => {
    const c = chartOf(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { verdict: "원재료비율 1.4%p 상승", chart } }]).deck);
    expect(c.highlight).toEqual(["2026년 3분기"]);
    expect(c.series.map((s) => s.color ?? null)).toEqual([null, "accent1"]);
  });
  it("focus names a series; a category still lights a category", () => {
    const by = (focus: string) => chartOf(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { takeaway: "원재료비만 올랐습니다", chart, focus } }]).deck);
    expect(by("2025년 3분기").highlight).toEqual(["2025년 3분기"]);
    expect(by("원재료비").highlight).toEqual(["원재료비"]);
    expect(by("none").highlight).toEqual([]);
  });
});

describe("r4 B12: two charts on one page draw a unit at one length", () => {
  const channel = "채널\t비중\n매장 내 (61%)\t61\n포장 (22%)\t22\n배달 (11%)\t11\n기업 케이터링 (6%)\t6";
  const category = "카테고리\t비중\n빵\t46\n음료\t34\n케이크·디저트\t15\n기타\t5";
  it("chart-pair: one scale, one label room, equal pixels per unit; lint clean", async () => {
    const { pxPerUnit } = await import("./chart");
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "채널·카테고리별 매출", headline: "매출의 61%가 매장 내 판매, 빵이 46%를 차지" } },
      { op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "채널별 매출 비중 (%)", "chart-1": channel, "chart-2-title": "카테고리별 매출 비중 (%)", "chart-2": category, "focus-1": "매장 내 (61%)", source: "자료: 회사 내부 집계" } }]).deck;
    const [a, b] = els(d).filter((e) => e.type === "chart") as Extract<Element, { type: "chart" }>[];
    expect([a.min, a.max, a.labelWidth]).toEqual([b.min, b.max, b.labelWidth]);
    expect(pxPerUnit(a)).toBeCloseTo(pxPerUnit(b), 6);
    expect(a.y).toBeGreaterThanOrEqual(244);
    expect(lintDeck(d).filter((w) => /^(chart-scale|accent-uses|text-overlap|vertical-balance|off-canvas)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
  });
  it("lint chart-scale compares what is drawn: the same max with plots of different length is flagged", () => {
    const chart = (name: string, x: number, tsv: string) => { const [, ...rows] = tsv.split("\n").map((r) => r.split("\t")); return { type: "chart", name, kind: "bar", horizontal: true, x, y: 300, w: 544, h: 260, max: 70, categories: rows.map((r) => r[0]), series: [{ name: "비중", values: rows.map((r) => Number(r[1])) }], format: { suffix: "%" } }; };
    const d = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: chart("channel", 80, channel) }, { op: "add", slide: 0, element: chart("category", 656, category) }]).deck;
    expect(lintDeck(d).find((w) => w.rule === "chart-scale")?.message).toMatch(/draw a unit at .* chart-pair/);
  });
});

describe("renders after r4: chart-pair's unlit chart in the tone the lit one's other bars recede to", () => {
  // The second chart, with no focus, was drawn in the muted text colour: darker than the first chart's dimmed bars.
  it("every bar of the unlit chart is painted as the lit chart's dimmed bars", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "지연 건수", "chart-1": "권역\t건수\n강남\t42\n송파\t31\n마포\t18", "focus-1": "강남", "chart-2-title": "유류비 비중", "chart-2": "권역\t비중\n강남\t34\n송파\t28\n마포\t22" } }]).deck;
    const [c1, c2] = ["chart-1", "chart-2"].map((n) => els(d).find((e) => e.name === n) as ChartEl);
    const paint = (c: ChartEl) => c.categories.map((_, i) => resolveColor(d.theme, chartPaint(c, d.theme)[0].fill(i)));
    const dimmed = paint(c1).slice(1);
    expect(new Set(dimmed).size).toBe(1);
    expect(paint(c2)).toEqual(c2.categories.map(() => dimmed[0]));
  });
  it("on a dark theme the unlit chart is the lit one's context: no contrast warning, as for its dimmed bars", () => {
    const d = ok(deckFor("noir", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1": "권역\t건수\n강남\t42\n송파\t31", "focus-1": "강남", "chart-2": "권역\t비중\n강남\t34\n송파\t28" } }]).deck;
    expect(lintDeck(d).filter((w) => w.rule === "contrast")).toEqual([]);
  });
});

describe("renders after r4: kpi-verdict with two series labels both, as the recipe's value labels say", () => {
  // rules.json chart.valueLabels: all = every point, ends = first, last and highlighted. With a prior and a current
  // year only the current (highlighted) series was labelled, so the year-on-year change could not be read off the bars.
  const kpi = (recipe: string) => {
    const d = ok(deckFor("ledger", recipe), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출", verdict: "3분기 매출 18억 원", chart: "분기\t2025\t2026\n1Q\t14\t15\n2Q\t15\t16\n3Q\t16\t18", note: "신규 매장이 매출을 이끌었다" } }]).deck;
    const c = els(d).find((e) => e.type === "chart") as ChartEl;
    return c.series.map((_, j) => c.categories.map((_, i) => valueLabelShown(c, j, i)));
  };
  it("report (all): every bar of both years", () => expect(kpi("report")).toEqual([[true, true, true], [true, true, true]]));
  it("ir (ends): both years at the first and last quarter, the highlighted current year throughout", () => expect(kpi("ir")).toEqual([[true, false, true], [true, true, true]]));
});

describe("r13 n1: the note on a focus is what is lit", () => {
  const chart = { "chart-focus": { takeaway: "늘었다" }, exhibit: { title: "대출이 늘었다" }, "kpi-verdict": { verdict: "대출이 늘었다" } };
  const DATA = "해\t건\n2024\t12\n2025\t19";
  it.each(Object.entries(chart))("%s: a number that lights a bar, by its name or its place, is no miss, and is recorded", (c, text) => {
    for (const [focus, lit] of [["2025", "2025"], ["2024", "2024"], ["1", "2024"], ["2", "2025"]]) {
      const r = ok(deckFor("ink", "report"), [ins(0, c, { ...text, chart: DATA, focus })]), g = group(r.deck, c);
      expect(part<ChartEl>(g, "chart").highlight, focus).toEqual([lit]);
      expect(notes(r), focus).not.toMatch(/names no/);
      expect(g.component!.options.focus).toBe(focus);
      const again = ok(r.deck, [ins(0, c, {}, { replace: c })]);
      expect(part<ChartEl>(group(again.deck, c), "chart").highlight, focus).toEqual([lit]);
      expect(notes(again), focus).not.toContain("dropped");
    }
    for (const focus of ["9", "2031", "없음"]) {
      const r = ok(deckFor("ink", "report"), [ins(0, c, { ...text, chart: DATA, focus })]);
      expect(part<ChartEl>(group(r.deck, c), "chart").highlight ?? []).toEqual([]);
      expect(notes(r)).toContain(`"focus":"${focus}" names nothing here, so nothing is lit by it (a row's number, 1–2, or a category's name: 2024, 2025)`);
    }
  });
  it("a pair's focus-1 and focus-2, a series by its name", () => {
    const r = ok(deckFor("ink", "report"), [ins(0, "chart-pair", { ...PAIR, "focus-1": "2", "focus-2": "8" })]);
    expect(notes(r)).not.toContain('"focus-1"');
    expect(notes(r)).toContain(`"focus-2":"8" names nothing here`);
    const s = ok(deckFor("ink", "report"), [ins(0, "exhibit", { title: "늘었다", chart: "관\t작년\t올해\n강변\t1\t2", focus: "작년" })]);
    expect(notes(s)).not.toMatch(/names no/);
    expect(notes(ok(deckFor("ink", "report"), [ins(0, "exhibit", { title: "늘었다", chart: "관\t작년\t올해\n강변\t1\t2", focus: "재작년" })]))).toContain("a category's or a series' name: 강변, 작년, 올해");
  });
  it("an item there is not: no claim that none is lit, for the layout lights its own", () => {
    const G = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", "metric-3": "3배", "label-3": "회전" };
    for (const focus of ["9", "이행률"]) {
      const r = ok(deckFor("ink", "report"), [ins(0, "metric-grid", { ...G, focus })]);
      expect(notes(r)).toContain(`"focus":"${focus}" names no item here (it takes an item's number: 1–3); what is lit, if anything, is the layout's choice`);
      expect(notes(r)).not.toContain("nothing is lit");
    }
    for (const focus of ["1", "3", "0", "none"]) expect(notes(ok(deckFor("ink", "report"), [ins(0, "metric-grid", { ...G, focus })])), focus).not.toMatch(/names no/);
    const cmp = (recommend: string) => notes(ok(deckFor("ink", "report"), [ins(0, "comparison", { "left-title": "지금", "left-1": "손으로", "right-title": "바꾼 뒤", "right-1": "자동", recommend })]));
    expect(cmp("2")).not.toMatch(/names no/);
    expect(cmp("3")).toContain('"recommend":"3" names no item here (it takes an item\'s number: 1, 2)');
  });
});

describe("r13 n3: labels are as wide as the font's own figures", () => {
  const chart = (w: number, v = 1234567) => {
    const d = ok(deckFor("ink", "report"), [{ op: "add", slide: 0, element: { type: "chart", name: "c", kind: "bar", x: 80, y: 120, w, h: 480, categories: Array.from({ length: 12 }, (_, i) => i + 1 + "월"), series: [{ name: "a", values: Array.from({ length: 12 }, (_, i) => v + i * 1000) }], labels: "all" } }]).deck;
    return touchingLabels(d.slides[0].elements[0] as ChartEl, d.theme);
  };
  it("twelve of nine figures 10px apart do not touch; 70px narrower they do", () => {
    expect(chart(1120)).toBeUndefined();
    expect(chart(960)).toMatchObject({ by: "label" });
    // Wide figures are no narrower than they are: 4s and 0s.
    expect(chart(1040, 4040400)).toMatchObject({ by: "label" });
  });
});

describe("r13 n6: the unit line is every series'", () => {
  const unit = (head: string) => { const r = ok(deckFor("ink", "report"), [ins(0, "chart-focus", { takeaway: "늘었다", chart: `해\t${head}\n2024\t${head.split("\t").map(() => 12).join("\t")}\n2025\t${head.split("\t").map(() => 19).join("\t")}` })]); return (part(group(r.deck, "chart-focus"), "unit")?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join("")).join(); };
  it("one heading with a unit and one without draws none", () => {
    expect(unit("올해(억 원)\t작년")).toBe("");
    expect(unit("작년\t올해(억 원)")).toBe("");
    expect(unit("올해(억 원)\t작년(연결)")).toBe("");
    expect(unit("올해(억 원)\t작년(억 원)")).toBe("단위: 억 원");
  });
  it.each([["매출(€ bn)", "단위: € bn"], ["단가(원/kg)", "단위: 원/kg"], ["단가(원/㎡)", "단위: 원/㎡"]])("%s: %s", (h, line) => expect(unit(h)).toBe(line));
  it.each(["무게(kg)", "속도(km/h)", "전력(kWh)", "금액(USD)", "금액(bn)"])("%s, which unit-missing does not know either: no line", (h) => expect(unit(h)).toBe(""));
});
