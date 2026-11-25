// @vitest-environment happy-dom
// Round 12 fixes (W6b): what the review of fix/r7-frictions found. Examples from other trades (a city library, a hospital
// front desk), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TableEl, type TextEl } from "./model";
import { applyOps, holdPlan } from "./ops";
import { walk } from "./tree";
import { getComponent } from "./components";
import { getAsset, putAsset } from "./assets";
import { fitOps } from "./fit";
import { copyOps } from "../editor/clipboard";
import { barFill, cartesianLayout, chartFont, endLabelW, labelValue, touchingLabels } from "./chart";
import { familyAdvances } from "../fonts/registry";
import { chartXml } from "../export/pptx/chart";
import { lintDeck } from "../lint/rules";
import { prepareFitOps } from "../ai/fit";
import { prepareBatch } from "../ai/batch";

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

const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A wide photo whose cells are `cell(k)`. */
async function photo(cell: (k: number) => string, n = 0) { const id = await putAsset(new Uint8Array([...PX, ...Array(n).fill(0)])); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => cell(k)), spread: undefined, texture: undefined }); return id; }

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
  it("a bracket of any length is read at once", () => {
    const t = performance.now();
    for (const b of ["1" + "0".repeat(58), "1" + ",000".repeat(17), "a ".repeat(5000), "건/".repeat(5000)]) expect(unit(cf(`해\t값(% of 명 ${b})\n2024\t12\n2025\t19`).deck)).toBe("");
    expect(performance.now() - t).toBeLessThan(2000);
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

describe("r12 m6: holdSizes is one pass", () => {
  it("one drawn smaller than it was held at holds the others too, and the note says the sizes drawn", () => {
    const d = ok(deckFor("ink", "launch"), [{ op: "addSlide" }, ins(0, "metric-grid-2", { title: "지표 제목입니다", "metric-1": "3배", "label-1": "작년보다 늘어난 회전율의 평균값", "metric-2": "1,234,567", "label-2": "이행률" }), ins(1, "metric-grid", { title: "지표 제목입니다", "metric-1": "약 6배", "label-1": "대기\n오전 기준", "metric-2": "0.8%", "label-2": "평균 대기 시간", size: "200", variant: "columns" }, { h: 260, y: 260 })]).deck;
    const r = ok(d, [{ op: "holdSizes" }]), size = (i: number, name: string) => sizeOf(part(group(r.deck, name, i), "metric-1"));
    expect(holdPlan(r.deck).ops).toEqual([]);
    expect(size(0, "metric-grid-2")).toBe(size(1, "metric-grid"));
    expect(notes(r)).toContain(`metric-grid "metric-#" at ${size(0, "metric-grid-2")}px on slide`);
    expect(lint(r.deck, "role-size")).toEqual([]);
  });
  it("as the app fits it, too: one step a layout", async () => {
    const d = ok(deckFor("ink", "launch"), [{ op: "addSlide" }, ins(0, "metric-grid-2", { title: "지표 제목입니다", "metric-1": "3배", "label-1": "작년보다 늘어난 회전율의 평균값", "metric-2": "1,234,567", "label-2": "이행률" }), ins(1, "metric-grid", { title: "지표 제목입니다", "metric-1": "약 6배", "label-1": "대기\n오전 기준", "metric-2": "0.8%", "label-2": "평균 대기 시간", size: "200", variant: "columns" }, { h: 260, y: 260 })]).deck;
    const { steps } = await prepareFitOps(d, prepareBatch(d, [{ op: "holdSizes" }]).steps, async () => ({ overflow: new Set<string>(), lines: new Map<string, number>() }));
    expect(new Set(steps.map((s) => (s.op as { replace: string }).replace)).size).toBe(steps.length);
    expect(holdPlan(ok(d, steps.map((s) => s.op)).deck).ops).toEqual([]);
    expect(steps[0].notes![0]).toMatch(/^holdSizes: held metric-grid "metric-#" at \d+px on slide/);
  });
  it("a cap under a layout's smallest is kept to", () => {
    const four = (size: string, variant?: string) => ok(deckFor("ink", "pitch"), [ins(0, "metric-grid-4", { ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`metric-${i}`, "82%"], [`label-${i}`, "이행률"]])), size, ...(variant && { variant }) })]).deck;
    for (const v of [undefined, "lead"]) expect(Math.max(...[1, 2, 3, 4].map((i) => sizeOf(part(group(four("48", v), "metric-grid-4"), `metric-${i}`)))), v).toBe(48);
  });
});

describe("r12 m7, m8: one figure leading", () => {
  const lead = (recipe: string, n: number, figs: string[], labels: string[]) => ok(deckFor("daylight", recipe), [ins(0, n === 4 ? "metric-grid-4" : "metric-grid", { variant: "lead", ...Object.fromEntries(Array.from({ length: n }, (_, i) => [[`metric-${i + 1}`, figs[i % figs.length]], [`label-${i + 1}`, labels[i % labels.length]]]).flat()), ...(recipe === "report" && { title: "창구 실적" }) })]).deck;
  it("raises no near-align, on any recipe, with any figures and labels", () => {
    const said: string[] = [];
    for (const recipe of ["keynote", "launch", "pitch", "report", "ir", "review", "editorial", "lesson"]) for (const n of [2, 3, 4]) for (const figs of [["82%"], ["1,234억", "24분", "9.8억", "12"], ["4.6"]]) for (const labels of [["이행률"], ["평균 대기\n오전 기준", "올해"], ["창구 앞에서 기다린 시간의 평균값", "지점"], ["Share of visits kept"]])
      for (const f of lint(lead(recipe, n, figs, labels), "near-align")) said.push(`${recipe} ${n} ${figs} ${labels}: ${f.message}`);
    expect(said).toEqual([]);
  });
  it("a long label under the leading figure leaves the others' figures their size", () => {
    const rest = (l: string) => [2, 3, 4].map((i) => sizeOf(part(group(lead("pitch", 4, ["1,234억", "24분", "9.8억", "12"], [l, "평균 대기", "올해", "지점"]), "metric-grid-4"), `metric-${i}`)));
    expect(rest("Average share of bookings honoured per branch since the new system")).toEqual(rest("이행률"));
    expect(rest("이행률")[0]).toBeGreaterThanOrEqual(56);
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

describe("r12 m10: image-full says a size it does not reach", () => {
  const cap = "강변관 열람실의 아침, 문을 열기 전 사서가 자리를 정리하는 긴 설명";
  it("with the size drawn and why; one it reaches says nothing", () => {
    expect(notes(ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: cap, size: "80" })]))).toMatch(/"size":"80" is the most it may take and is not reached: drawn at \d+px, as large as "강변관/);
    expect(notes(ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: "아침 열람실", size: "44" })]))).not.toContain("not reached");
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

describe("r12: a chart whose categories are numbers (years) keeps its lit bar", () => {
  const made = (focus?: string) => ok(deckFor("ink", "pitch"), [ins(0, "chart-focus", { takeaway: "늘었다", chart: "해\t건\n2024\t12\n2025\t19", ...(focus && { focus }) })]).deck;
  const lit = (d: Deck) => part<ChartEl>(group(d, "chart-focus"), "chart").highlight;
  const again = (d: Deck, text: Record<string, string> = {}) => ok(d, [ins(0, "chart-focus", text, { replace: "chart-focus" })]).deck;
  it.each([[undefined, "2025"], ["2024", "2024"], ["1", "2024"], ["2", "2025"]])("focus %s lights %s, through an empty replace and new rows", (focus, want) => {
    const d = made(focus);
    for (const x of [d, again(d), again(again(d)), again(d, { chart: "해\t건\n2024\t13\n2025\t20" })]) expect(lit(x)).toEqual([want]);
  });
  it("a number past the rows lights none, as before", () => expect(lit(made("7"))).toEqual([]));
  it("a photo in its own words' side removed: muted words are muted again", async () => {
    const T = { claim: "천천히 걸으면\n더 많이 보인다", support: "강변길은 물때를 따라 바뀝니다" };
    const d = ok(deckFor("daylight", "keynote"), [{ ...ins(0, "statement-center", T), images: { image: await photo(() => "#f2f2f2ff", 9) } }]).deck;
    const support = (x: Deck) => part(group(x, "statement-center"), "support").paragraphs[0].runs[0].color;
    expect(support(d)).toBe("text");
    expect(support(ok(d, [{ ...ins(0, "statement-center", {}, { replace: "statement-center" }), images: { image: "none" } }]).deck)).toBe("muted");
  });
});
