// @vitest-environment happy-dom
// Chart value labels and what a chart keeps: labels that clear their bars (app and PPTX alike), the grid, a pie's
// receded rest, the unit line, what is set on a chart by hand and what is the app's, a lit bar with number categories.
// Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'.
// Examples are from other trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { walk } from "./tree";
import { ok, notes, lint, ins } from "./fixtures/deck";
import { getAsset, putAsset } from "./assets";
import { barFill, cartesianLayout, chartColors, receded, sliceLabelColor, touchingLabels, chartFont, endLabelW, labelValue } from "./chart";
import { presetTheme, THEME_IDS } from "./themes";
import { chartXml } from "../export/pptx/chart";
import { familyAdvances } from "../fonts/registry";

const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const PAGE = { "section-label": "2. 이용 현황", title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };
const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A wide photo whose cells are `cell(k)`. */
async function photo(cell: (k: number) => string, n = 0) { const id = await putAsset(new Uint8Array([...PX, ...Array(n).fill(0)])); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => cell(k)), spread: undefined, texture: undefined }); return id; }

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
