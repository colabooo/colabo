// @vitest-environment happy-dom
// Round 12 fixes (W6b): what the review of fix/r7-frictions found. Examples from other trades (a city library, a hospital
// front desk), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { getComponent } from "./components";
import { copyOps } from "../editor/clipboard";
import { barFill, cartesianLayout, chartFont, endLabelW, labelValue, touchingLabels } from "./chart";
import { familyAdvances } from "../fonts/registry";
import { chartXml } from "../export/pptx/chart";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const sizeOf = (e: Element) => Math.max(...(e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);

const PAGE = { "section-label": "2. 이용 현황", title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };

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

describe("r12 M4: a value label clears the bar beside it, or lint says so", () => {
  const A = [30, 37, 33, 40, 36, 32, 39, 35], B = [33.1, 40.1, 36.1, 32.1, 39.1, 35.1, 31.1, 38.1];
  const chart = (a: number[], b: number[], more: object = {}) => {
    const d = ok(deckFor("daylight", "report"), [{ op: "add", slide: 0, element: { type: "chart", name: "c", kind: "bar", x: 80, y: 120, w: 1120, h: 480, categories: a.map((_, i) => `관${i}`), series: [{ name: "올해", values: a }, { name: "작년", values: b }], labels: "all", format: { decimals: 1, suffix: "%" }, ...more } }]).deck;
    return { d, c: d.slides[0].elements[0] as ChartEl };
  };
  const fillOf = ({ d, c }: ReturnType<typeof chart>) => barFill(c, cartesianLayout(c, d.theme), d.theme);

  it("bars 3 to 8 points apart widen until each label stands over its own bar, in the PPTX alike", () => {
    const x = chart(A, B), L = cartesianLayout(x.c, x.d.theme), fill = fillOf(x);
    expect((L.band * fill) / 2).toBeGreaterThanOrEqual(5 * chartFont(x.c) * 0.5);
    expect(fill).toBeGreaterThan(0.6);
    expect(touchingLabels(x.c, x.d.theme)).toBeUndefined();
    expect(lint(x.d, "text-overlap")).toEqual([]);
    expect(chartXml(x.c, x.d.theme, 1)).toContain(`<c:gapWidth val="${Math.round(((1 - fill) / (fill / 2)) * 100)}"/>`);
  });
  it("a label wider than the widest bar beside a taller one is said; beside a shorter one it has the room", () => {
    const more = { w: 620, format: { decimals: 2, suffix: "%" } }, said = lint(chart(A, B, more).d, "text-overlap").map((f) => f.message);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/the value label "30\.00%" \(by "관0"\) runs into the taller bar beside it, with the bars as wide as they go; .*fewer decimals/);
    expect(touchingLabels(chart([30], [60], { w: 90 }).c)).toMatchObject({ label: "30.0%", by: "bar" });
    expect(touchingLabels(chart([60], [30], { w: 90 }).c)).toMatchObject({ label: "30.0%", by: "bar" });
    expect(touchingLabels(chart([30], [30.1], { w: 400 }).c)).toBeUndefined();
  });
  it("a negative bar's label, under it, clears the longer bar beside it too; bars that need no more room keep theirs", () => {
    expect(touchingLabels(chart([-30], [-60], { w: 90 }).c)).toMatchObject({ label: "−30.0%", by: "bar" });
    expect(fillOf(chart([30, 37], [33, 40]))).toBe(0.6);
    expect(fillOf(chart(A, B, { labels: "focus", highlight: ["관7"] }))).toBeLessThanOrEqual(0.9);
  });
  it("no drawn label lies over a bar where lint is quiet", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 200; t++) {
      const n = 2 + Math.floor(rnd() * 11), vals = () => Array.from({ length: n }, () => Math.round(rnd() * 900 - (t % 3 ? 0 : 300)) / 10);
      const x = chart(vals(), vals(), { w: 400 + rnd() * 720, h: 200 + rnd() * 300, format: { decimals: t % 2, suffix: t % 5 ? "%" : "만 명" } }), { c, d } = x;
      if (lint(d, "text-overlap").length) continue;
      const L = cartesianLayout(c, d.theme), w = (L.band * fillOf(x)) / 2, F = chartFont(c);
      const rects = c.categories.flatMap((_, i) => c.series.map((s, j) => ({ i, j, x0: L.mid(i) + (j - 1) * w, x1: L.mid(i) + j * w, y0: Math.min(L.origin, L.pos(s.values[i])), y1: Math.max(L.origin, L.pos(s.values[i])), v: s.values[i] })));
      for (const p of rects) for (const q of rects) if (p !== q) {
        const tw = endLabelW(labelValue(c, p.v), F, familyAdvances(d.theme.fonts.body)), cx = (p.x0 + p.x1) / 2, cy = p.v < 0 ? p.y1 + 0.75 * F : p.y0 - 0.75 * F;
        const over = Math.min(cx + tw / 2, q.x1) - Math.max(cx - tw / 2, q.x0), tall = Math.min(cy + 0.35 * F, q.y1) - Math.max(cy - 0.35 * F, q.y0);
        expect(over > 0.01 && tall > 0.01, `${t}: ${labelValue(c, p.v)} over bar ${q.i}/${q.j}`).toBe(false);
      }
    }
  });
});

describe("r12 M2: the unit line is a real unit, its header's, and the user's to take off", () => {
  const cf = (chart: string, recipe = "pitch", more: Record<string, string> = {}) => ok(deckFor("ink", recipe), [ins(0, "chart-focus", { takeaway: "두 해 이어 늘었다", chart, ...more })]);
  const unit = (d: Deck) => textOf(part(group(d, "chart-focus"), "unit"));
  const again = (d: Deck, text: Record<string, string> = {}) => ok(d, [ins(0, "chart-focus", text, { replace: "chart-focus" })]);
  const NOT = ["매출(연결)", "이용자(누적)", "Visitors (2025)", "응답(n=312)", "매출 (전년 대비)", "Revenue (estimated)", "2025(예상)", "대출(강변관)", "금액(2025년 1분기)", "비용(조명)", "비용(조건)", "개화(만개)", "좌석(만석)", "인원(인원)", "이용(건수)", "매출(억 원, 연결)", "Trips (hours, median)"];
  const REAL: [string, string][] = [["처리(건/일)", "단위: 건/일"], ["금액(억 원)", "단위: 억 원"], ["대출(만 권)", "단위: 만 권"], ["매출(백만 원)", "단위: 백만 원"], ["이용(천명)", "단위: 천명"], ["대기(분)", "단위: 분"], ["환자(명/10만 명)", "단위: 명/10만 명"], ["이용(단위: 천 명)", "단위: 천 명"], ["매출(1,000원)", "단위: 1,000원"]];
  const LATIN: [string, string][] = [["Share (%)", "Unit: %"], ["Revenue ($ millions)", "Unit: $ millions"], ["Waiting (minutes per day)", "Unit: minutes per day"], ["Answers (% of patients)", "Unit: % of patients"]];

  it.each(NOT)("%s: no line", (h) => { for (const recipe of ["pitch", "report"]) expect(unit(cf(`해\t${h}\n2024\t12\n2025\t19`, recipe).deck)).toBe(""); });
  it.each([...REAL, ...LATIN])("%s: %s, and the result says so", (h, line) => {
    const r = cf(`${line.startsWith("단위") ? "해" : "Year"}\t${h}\n2024\t12\n2025\t19`, "report");
    expect(unit(r.deck)).toBe(line);
    expect(notes(r)).toContain(`the unit line ("${line}") is the series header's`);
    expect(lint(r.deck, "unit-missing")).toEqual([]);
  });
  it("unit-missing speaks where a bracket is no unit, as it did; series of two units take no line", () => {
    for (const h of ["매출(연결)", "이용자(누적)", "Visitors (2025)", "응답(n=312)", "매출 (전년 대비)", "Revenue (estimated)", "2025(예상)", "대출(강변관)"])
      expect(lint(cf(`해\t${h}\n2024\t12\n2025\t19`, "report").deck, "unit-missing"), h).toHaveLength(1);
    expect(unit(cf("해\t처리(건/일)\t금액(억 원)\n2024\t12\t3\n2025\t19\t4", "report").deck)).toBe("");
    expect(unit(cf("해\t올해(건)\t작년(건)\n2024\t12\t3\n2025\t19\t4", "report").deck)).toBe("단위: 건");
  });
  it("a new chart takes its own header's unit, or none; also after its group was moved", () => {
    const d = cf("해\t처리(건/일)\n2024\t120\n2025\t190").deck, moved = ok(d, [{ op: "update", target: "chart-focus", props: { x: 100 } }]).deck;
    for (const from of [d, moved]) {
      expect(unit(again(from).deck)).toBe("단위: 건/일");
      const won = again(from, { chart: "해\t금액(억 원)\n2024\t12\n2025\t19" }).deck;
      expect(unit(won)).toBe("단위: 억 원");
      const none = again(won, { chart: "해\t금액\n2024\t12\n2025\t19" }).deck;
      expect(unit(none)).toBe("");
      expect(unit(again(none, { chart: "해\t처리(건/일)\n2024\t12\n2025\t19" }).deck)).toBe("단위: 건/일");
    }
  });
  it("words given or written by hand stay; a line deleted, emptied or left off stays off and leaves no gap", () => {
    const d = cf("해\t처리(건/일)\n2024\t120\n2025\t190").deck, id = part(group(d, "chart-focus"), "unit").id, rows = { chart: "해\t금액(억 원)\n2024\t12\n2025\t19" };
    const hand = ok(d, [{ op: "update", target: id, props: { text: "하루에 들어온 건수" } }]).deck;
    expect(unit(again(hand, rows).deck)).toBe("하루에 들어온 건수");
    expect(unit(again(cf("해\t처리\n2024\t120\n2025\t190", "pitch", { unit: "단위: 건" }).deck, rows).deck)).toBe("단위: 건");
    const gone = ok(d, [{ op: "delete", target: id }]).deck, empty = ok(d, [{ op: "update", target: id, props: { text: "" } }]).deck, off = cf("해\t처리(건/일)\n2024\t120\n2025\t190", "pitch", { unit: "none" }).deck;
    for (const from of [gone, empty, off]) {
      const once = again(from).deck, twice = again(again(once, rows).deck).deck;
      expect([unit(once), unit(twice)]).toEqual(["", ""]);
      expect(unit(again(twice, { unit: "단위: 억 원" }).deck)).toBe("단위: 억 원");
    }
    expect(part<ChartEl>(group(off, "chart-focus"), "chart").h).toBe(part<ChartEl>(group(cf("해\t처리\n2024\t120\n2025\t190").deck, "chart-focus"), "chart").h);
  });
});

describe("r12 m1, m2, m5: what is set on a chart by hand, and what is the app's", () => {
  const shared = (more: unknown[] = []) => ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE), ins(0, "chart-pair", PAIR), ...more]).deck;
  const relay = (d: Deck) => ok(d, [ins(0, "report-page", { body: `${PAGE.body}\n셋` }, { replace: "report-page" })]);
  const chart = (d: Deck, name = "chart-1") => part<ChartEl>(group(d, "chart-pair"), name);

  it("m1: an older deck's own minimal axis goes to none on the page's re-lay, an axis it set by hand stays", () => {
    const older = (axis: "minimal" | "full") => {
      const d = structuredClone(shared());
      for (const n of ["chart-1", "chart-2"]) chart(d, n).axis = axis;
      delete group(d, "chart-pair").component!.look;
      return d;
    };
    const d = relay(older("minimal")).deck, r = ok(d, [ins(0, "chart-pair", {}, { replace: "chart-pair" })]);
    expect([chart(d).axis, chart(r.deck).axis]).toEqual(["none", "none"]);
    expect(notes(r)).not.toContain("by hand");
    expect(lint(d, "chart-axis")).toEqual([]);
    expect(chart(relay(older("full")).deck).axis ?? "full").toBe("full");
  });
  it.each([{ horizontal: false }, { labelWidth: 260 }, { opacity: 0.5 }, { min: 0.5 }] as Record<string, unknown>[])("m2: %j set by hand stays through a re-lay and an empty replace", (props) => {
    const k = Object.keys(props)[0] as keyof ChartEl, d = relay(shared([{ op: "update", target: "chart-1", props }])).deck;
    expect(chart(d)[k]).toBe(props[k]);
    const r = ok(d, [ins(0, "chart-pair", {}, { replace: "chart-pair" })]);
    expect(chart(r.deck)[k]).toBe(props[k]);
    expect(notes(r)).toContain(`"chart-1" keeps the ${k} set on it by hand`);
    expect(chart(r.deck, "chart-2")[k]).toBe(chart(relay(shared()).deck, "chart-2")[k]);
  });
  it("m2: what is not kept is said: a width and a kind on a re-lay, the data's own under new rows", () => {
    expect(notes(relay(shared([{ op: "update", target: "chart-1", props: { w: 400 } }])))).toContain('the width set on "chart-1" by hand is laid out again, not kept');
    const line = shared([{ op: "update", target: "chart-1", props: { horizontal: null, kind: "line" } }]);
    expect(notes(relay(line))).toContain('the kind set on "chart-1" by hand');
    const d = shared([{ op: "update", target: "chart-1", props: { labelWidth: 260, opacity: 0.5 } }]);
    const r = ok(d, [ins(0, "chart-pair", { "chart-1": "관\t대출\n강변\t15\n중앙\t11" }, { replace: "chart-pair" })]);
    expect(chart(r.deck).opacity).toBe(0.5);
    expect(notes(r)).toContain('the labelWidth set on "chart-1" by hand is laid out again, not kept');
    // Nothing set by hand: nothing said, also after the group was moved or resized.
    for (const more of [[], [{ op: "update", target: "chart-pair", props: { x: 60 } }], [{ op: "update", target: "chart-pair", props: { w: 900 } }]]) expect(notes(ok(shared(more), [ins(0, "chart-pair", {}, { replace: "chart-pair" })])), JSON.stringify(more)).not.toContain("by hand");
  });
  it("m2: a hand edit is still known after the group was moved", () => {
    const d = shared([{ op: "update", target: "chart-1", props: { axis: "full" } }, { op: "update", target: "chart-pair", props: { x: 60 } }]);
    expect(chart(ok(d, [ins(0, "chart-pair", {}, { replace: "chart-pair" })]).deck).axis ?? "full").toBe("full");
  });
  it("m5: a scale ended at the longest bar ends at the longest of the new data; one set by hand stays", () => {
    const d = ok(deckFor("ink", "pitch"), [ins(0, "chart-focus", { takeaway: "늘었다", chart: "해\t건\n2024\t120\n2025\t190" })]).deck, of = (x: Deck) => part<ChartEl>(group(x, "chart-focus"), "chart");
    const set = (x: Deck, values: number[], more: object = {}) => ok(x, [{ op: "update", target: of(x).id, props: { series: [{ name: "건", values, color: "accent1" }], categories: values.map((_, i) => `${2024 + i}`), highlight: [`${2023 + values.length}`], ...more } }]).deck;
    expect(of(d).max).toBe(190);
    expect(of(set(d, [12, 19])).max).toBe(19);
    expect(of(set(set(d, [12, 19]), [400, 300])).max).toBe(400);
    expect(of(set(d, [12, 19, 8, 9, 10, 11])).max).toBeUndefined();
    expect(of(set(d, [-2, 19])).max).toBeUndefined();
    expect(of(set(ok(d, [{ op: "update", target: of(d).id, props: { max: 200 } }]).deck, [12, 19])).max).toBe(200);
    expect(of(set(d, [12, 19], { max: 30 })).max).toBe(30);
    const r = ok(set(d, [12, 19]), [ins(0, "chart-focus", {}, { replace: "chart-focus" })]);
    expect(of(r.deck).max).toBe(19);
    expect(notes(r)).not.toContain("by hand");
  });
});
