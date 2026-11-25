// @vitest-environment happy-dom
// Round 9 fixes (W5, fix/r6-frictions): what the sixth blind-deck round's testers met. Examples from other trades (a
// hospital booking system, a city library, a mountain park, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type ImageEl, type ShapeEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { copyOps } from "../editor/clipboard";
import { getAsset, putAsset } from "./assets";
import { lintDeck } from "../lint/rules";
import { mixLine } from "./outline";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const boxOf = (es: Element[]) => ({ top: Math.min(...es.map((e) => e.y)), bottom: Math.max(...es.map((e) => e.y + e.h)) });
const sizeOf = (e: Element | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });

describe("r9 7a: the second group of one layout on a slide re-runs (its parts were renamed when it was placed)", () => {
  const A = { "metric-1": "82%", "label-1": "예약 이행률", "metric-2": "24분", "label-2": "평균 대기", focus: "2", source: "자료: 병원 집계" };
  const B = { "metric-1": "91%", "label-1": "도입 뒤 이행률", "metric-2": "15분", "label-2": "도입 뒤 대기", focus: "2" };
  const two = () => ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A, { x: 80, y: 80, w: 1120 }), ins(0, "metric-grid", B, { x: 80, y: 380, w: 1120 })]).deck;
  it("a replace of the second group with part of its text keeps the rest, the option and its place", () => {
    const d = two(), before = group(d, "metric-grid-2");
    const n = ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]).deck, g = group(n, "metric-grid-2");
    expect([1, 2].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))])).toEqual([["91%", "도입 뒤 이행률"], ["12분", "도입 뒤 대기"]]);
    expect(part(g, "metric-2")!.paragraphs[0].runs[0].color).toBe("accent1");
    expect(g.component!.options.focus).toBe("2");
    expect(Math.abs(g.y - before.y)).toBeLessThanOrEqual(1);
    expect(textOf(part(group(n, "metric-grid"), "metric-2"))).toBe("24분");
  });
  it("replaced again, its slots are still its own", () => {
    const d = ok(two(), [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" }), ins(0, "metric-grid", { "label-1": "새 이행률" }, { replace: "metric-grid-2" })]).deck;
    const g = group(d, "metric-grid-2");
    expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2"))]).toEqual(["91%", "새 이행률", "12분"]);
  });
  it("a copy pasted on the same slide re-runs, and a copy of a copy", () => {
    let d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A, { x: 80, y: 80, w: 1120 })]).deck;
    for (const [i, from] of [[0, "metric-grid"], [1, "metric-grid-2"]] as const) {
      d = ok(d, copyOps(d.slides[0], [group(d, from)], 0, 150)).deck;
      const name = ["metric-grid-2", "metric-grid-3"][i];
      const r = ok(d, [ins(0, "metric-grid", { "metric-1": "77%" }, { replace: name })]);
      const g = group(r.deck, name);
      expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2"))]).toEqual(["77%", "예약 이행률", "24분"]);
    }
  });
  it("a group added by hand with taken names keeps its slots; a plain group's parts record none", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", A)]).deck;
    const { id: _i, ...g } = group(d, "metric-grid");
    const n = ok(d, [{ op: "add", slide: 0, element: { ...g, name: "second" } }, { op: "add", slide: 0, element: { type: "group", name: "plain", children: [{ type: "text", name: "metric-1", paragraphs: [{ runs: [{ text: "x" }] }] }] } }]).deck;
    expect(textOf(part(group(n, "second"), "metric-1"))).toBe("82%");
    expect(walk(group(n, "plain").children).every((x) => x.el.slot === undefined)).toBe(true);
  });
  it("a table and a photo in a second group carry too; its source stays in the foot band", () => {
    const T = "운항편\t정시율\n첫 배\t96%\n막배\t91%";
    const d = ok(deckFor("forest", "pitch"), [ins(0, "table-clean", { table: T, source: "자료: 선사 집계" }, { x: 80, y: 80, w: 500 }), ins(0, "table-clean", { table: T, source: "자료: 선사 추정" }, { x: 640, y: 80, w: 500 })]).deck;
    const n = ok(d, [ins(0, "table-clean", { "table-emphasis": "2" }, { replace: "table-clean-2" })]).deck, g = group(n, "table-clean-2");
    expect(walk(g.children).some(({ el }) => el.type === "table" && el.rows.length === 3 && el.emphasisColumn?.index === 1)).toBe(true);
    expect(part(g, "source")!.y).toBeGreaterThanOrEqual(660);
  });
  it("a second group or a pasted copy from a deck saved before slots were recorded", () => {
    const bare = (e: Element): Element => { const { slot: _s, ...x } = e; return (x.type === "group" ? { ...x, children: x.children.map(bare) } : x) as Element; };
    const d = structuredClone(two());
    d.slides[0].elements = d.slides[0].elements.map(bare);
    const g = group(ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]).deck, "metric-grid-2");
    expect([textOf(part(g, "metric-1")), textOf(part(g, "label-1")), textOf(part(g, "metric-2")), textOf(part(g, "label-2"))]).toEqual(["91%", "도입 뒤 이행률", "12분", "도입 뒤 대기"]);
    const T2 = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "statement-center", { claim: "한 문장", support: "받침" }), ins(0, "statement-center", { claim: "두 번째", support: "둘째 받침" })]).deck);
    T2.slides[0].elements = T2.slides[0].elements.map(bare);
    const s = group(ok(T2, [ins(0, "statement-center", { claim: "바뀐 문장" }, { replace: "statement-center-2" })]).deck, "statement-center-2");
    expect([textOf(part(s, "claim")), textOf(part(s, "support"))]).toEqual(["바뀐 문장", "둘째 받침"]);
  });
  it("update cannot set slot", () => {
    const d = two(), r = applyOps(d, [{ op: "update", slide: 0, target: "label-1", props: { slot: "metric-1" } }]);
    expect(r.ok).toBe(false);
  });
  it("its display sizes are compared as the first group's are (roleSizes read renamed names)", async () => {
    const { roleSizes } = await import("./components");
    const d = ok(deckFor("forest", "pitch"), [ins(0, "statement-center", { claim: "한 문장" }), ins(0, "statement-center", { claim: "두 번째" })]).deck;
    for (const g of d.slides[0].elements) expect([...roleSizes(g).keys()]).toHaveLength(1);
    expect(els(d).filter((e) => e.slot === "claim")).toHaveLength(1);
  });
});

describe("r9 3a: a replace of a chart's data keeps the lit bar, or says it could not", () => {
  const ROWS = (a = "문학") => `자료\t비중\n${a}\t58%\n아동\t22%\n실용\t14%\n정기간행물\t6%`;
  const PAIR = { "chart-1": ROWS(), "chart-2": "연령\t비중\n성인\t71%\n청소년\t18%\n아동\t11%", unit: "단위: %" };
  const page = (more: Record<string, string> = {}) => ins(0, "report-page", { title: "자료별 대출", headline: "대출의 58%가 문학에서 나옴", source: "자료: 도서관 집계", ...more });
  const chart = (d: Deck, slot = "chart-1") => walk(d.slides[0].elements).map((n) => n.el).find((e) => slotOf(e) === slot) as ChartEl;
  it("B's case: lit by focus-1 on a page shared with bullets, the bullets taken off, then new rows with longer labels", () => {
    let d = ok(deckFor("ledger", "report"), [page({ body: "문학 16.8만 권\n아동 6.4만 권" }), ins(0, "chart-pair", { ...PAIR, "focus-1": "1" })]).deck;
    expect(group(d, "chart-pair").component!.options["focus-1"]).toBe("1");
    d = ok(d, [ins(0, "report-page", { body: "none" }, { replace: "report-page" })]).deck;
    const r = ok(d, [ins(0, "chart-pair", { "chart-1": ROWS("문학 16.8만 권") }, { replace: "chart-pair", y: 244, h: 388 })]);
    expect(chart(r.deck).highlight).toEqual(["문학 16.8만 권"]);
    expect(notes(r)).toMatch(/"focus-1"/);
    expect(chart(r.deck, "chart-2").highlight ?? []).toEqual([]);
  });
  it("a focus named by its label follows the label to another row, and by its place when the label changed", () => {
    const d = ok(deckFor("ledger", "report"), [page(), ins(0, "chart-pair", { ...PAIR, "focus-1": "아동" })]).deck;
    const moved = ok(d, [ins(0, "chart-pair", { "chart-1": "자료\t비중\n아동\t40%\n문학\t35%\n실용\t25%" }, { replace: "chart-pair" })]);
    expect(chart(moved.deck).highlight).toEqual(["아동"]);
    const renamed = ok(d, [ins(0, "chart-pair", { "chart-1": ROWS().replace("아동", "어린이") }, { replace: "chart-pair" })]);
    expect(chart(renamed.deck).highlight).toEqual(["어린이"]);
    expect(notes(renamed)).toMatch(/focus-1 stays on row 2 \("어린이"\), as "아동" was before/);
  });
  it("one the new rows do not have is said, and the default is lit", () => {
    const d = ok(deckFor("ledger", "report"), [page(), ins(0, "chart-pair", { ...PAIR, "focus-1": "아동" })]).deck;
    const r = ok(d, [ins(0, "chart-pair", { "chart-1": "자료\t비중\n문학\t60%\n실용\t40%" }, { replace: "chart-pair" })]);
    expect(notes(r)).toMatch(/focus-1 "아동" is not in the new rows/);
    expect(chart(r.deck).highlight).toEqual(["실용"]);
  });
  it("a highlight changed by hand (update) is the one kept; none stays none; the default stays the default and is not said", () => {
    const base = (more = {}) => ok(deckFor("ledger", "report"), [ins(0, "kpi-verdict", { "metric-label": "방문", verdict: "3분기 방문 41.2만 명", unit: "단위: 만 명", chart: "분기\t방문\n1Q\t35.1\n2Q\t39.4\n3Q\t41.2", source: "자료: 집계", ...more })]).deck;
    const replace = (d: Deck) => ok(d, [ins(0, "kpi-verdict", { chart: "분기\t방문\n2Q\t39.4\n3Q\t41.2\n4Q\t43.0" }, { replace: "kpi-verdict" })]);
    const by = ok(base({ focus: "3" }), [{ op: "update", slide: 0, target: "chart", props: { highlight: ["2Q"] } }]).deck;
    expect(chart(replace(by).deck, "chart").highlight).toEqual(["2Q"]);
    expect(chart(replace(base({ focus: "none" })).deck, "chart").highlight ?? []).toEqual([]);
    const def = replace(base());
    expect(chart(def.deck, "chart").highlight).toEqual(["4Q"]);
    expect(notes(def)).not.toMatch(/focus/);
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

describe("r9 3d: a crop changed under a photo layout's words sets its scrim again", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  // A wide photo, its left half light and its right half dark.
  async function photo() { const id = await putAsset(PX); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => (k % 8 < 4 ? "#f4f4f4ff" : "#202020ff")), spread: undefined, texture: undefined }); return id; }
  const made = async () => { const id = await photo(); return ok(deckFor("daylight", "keynote"), [ins(0, "statement-center", { claim: "천천히 걸으면\n더 많이 보인다" }, { images: { image: id } })]).deck; };
  const scrim = (d: Deck) => els(d).find((e) => e.name === "scrim") as ShapeEl & { fill: { stops: { color: string; alpha: number }[] } };
  const peak = (d: Deck) => Math.max(...scrim(d).fill.stops.map((s) => s.alpha));
  const crop = (d: Deck, c: object) => ok(d, [{ op: "update", slide: 0, target: "image", props: { crop: c } }]);
  it("a light part, then a dark part: the scrim follows, the result says so, and lint has nothing on its contrast", async () => {
    const d = await made();
    const light = crop(d, { l: 0, r: 0.5, t: 0, b: 0.5 }), dark = crop(d, { l: 0.5, r: 0, t: 0.5, b: 0 });
    expect(JSON.stringify(scrim(light.deck).fill)).not.toBe(JSON.stringify(scrim(dark.deck).fill));
    for (const r of [light, dark]) {
      expect(notes(r)).toMatch(/the scrim over it is set again/);
      expect(lint(r.deck, "text-on-image").filter((f) => /:1/.test(f.message))).toEqual([]);
      expect(peak(r.deck)).toBeLessThan(0.6);
    }
  });
  it("words already light on a dark photo stay light; the stops alone are set again", async () => {
    const dark = crop(await made(), { l: 0.5, r: 0, t: 0.5, b: 0 }).deck;
    expect(scrim(dark).fill.stops[0].color).toBe("text");
    const light = crop(dark, { l: 0, r: 0.5, t: 0, b: 0.5 });
    expect(scrim(light.deck).fill.stops[0].color).toBe("text");
    expect(lint(light.deck, "text-on-image").filter((f) => /:1/.test(f.message))).toEqual([]);
  });
  it("a scrim changed by hand, and a photo in another layout, are left alone", async () => {
    const d = ok(await made(), [{ op: "update", slide: 0, target: "scrim", props: { fill: "#00000080" } }]).deck;
    const r = crop(d, { l: 0, r: 0.5, t: 0, b: 0.5 });
    expect((scrim(r.deck) as ShapeEl).fill).toBe("#00000080");
    expect(notes(r)).not.toMatch(/scrim/);
    const s = ok(deckFor("daylight", "keynote"), [ins(0, "split-image", { title: "능선" }, { images: { image: await photo() } })]).deck;
    expect(notes(ok(s, [{ op: "update", slide: 0, target: "image", props: { crop: { l: 0, r: 0.2, t: 0, b: 0 } } }]))).not.toMatch(/scrim/);
    expect((els(s).find((e) => e.name === "image") as ImageEl).assetId).toBeTruthy();
  });
});

describe("r9 7c: a layout that places itself stays where its copy was put", () => {
  const FOUR = { "metric-1": "82%", "label-1": "예약 이행률은 세 병원의 평균으로 계산했습니다", "metric-2": "24분", "label-2": "평균 대기 시간은 점심 시간대에 가장 깁니다", "metric-3": "310시간", "label-3": "빈 진료 시간은 한 달을 기준으로 더했습니다", "metric-4": "8곳", "label-4": "진료실은 외래 병동만 세었습니다" };
  it("a grid copied 600px sideways, with and without a box", () => {
    for (const more of [{ w: 520, y: 100, h: 300 }, { w: 520 }]) {
      const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", FOUR, more)]).deck, g = group(d, "metric-grid-4");
      const c = ok(d, copyOps(d.slides[0], [g], 600, 0)).deck, name = c.slides[0].elements.at(-1)!.name;
      const r = ok(c, [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: name })]), n = group(r.deck, name);
      expect(Math.abs(n.x - (g.x + 600)), JSON.stringify(more)).toBeLessThanOrEqual(2);
      expect(textOf(part(n, "metric-2"))).toBe("22분");
    }
  });
  it("one moved by update, once and again, and a copy moved by update", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", FOUR, { w: 520 })]).deck, g = group(d, "metric-grid-4");
    const move = (x: Deck, name: string, dx: number, dy: number) => { const e = group(x, name); return ok(x, [{ op: "update", slide: 0, target: name, props: { x: e.x + dx, y: e.y + dy } }]).deck; };
    const re = (x: Deck, name: string) => group(ok(x, [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: name })]).deck, name);
    const a = re(move(d, "metric-grid-4", 600, 0), "metric-grid-4");
    expect([Math.abs(a.x - g.x - 600) <= 2, Math.abs(a.y - g.y) <= 2]).toEqual([true, true]);
    const b = re(move(move(d, "metric-grid-4", 500, 0), "metric-grid-4", 100, 24), "metric-grid-4");
    expect([Math.abs(b.x - g.x - 600) <= 2, Math.abs(b.y - g.y - 24) <= 2]).toEqual([true, true]);
    const c = ok(d, copyOps(d.slides[0], [g], 400, 0)).deck, name = c.slides[0].elements.at(-1)!.name, n = re(move(c, name, 200, 0), name);
    expect(Math.abs(n.x - g.x - 600)).toBeLessThanOrEqual(2);
    // Replaced, it stays there at the next replace too.
    const twice = ok(move(d, "metric-grid-4", 600, 0), [ins(0, "metric-grid-4", { "metric-2": "22분" }, { replace: "metric-grid-4" })]).deck;
    expect(Math.abs(re(twice, "metric-grid-4").x - g.x - 600)).toBeLessThanOrEqual(2);
  });
  it("one nobody moved is centred again as before", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기" })]).deck, g = group(d, "metric-grid");
    const r = ok(d, [ins(0, "metric-grid", { "metric-2": "22분" }, { replace: "metric-grid" })]);
    expect([group(r.deck, "metric-grid").x, group(r.deck, "metric-grid").y]).toEqual([g.x, g.y]);
    expect(notes(r)).not.toMatch(/moved/);
  });
});

describe("r9 7b: a group whose parts were all replaced by hand is not read as moved from one coincidence", () => {
  it("three parts recorded, none left but one new text of an old one's width: no jump", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "spec-list", { "key-1": "첫 배", "value-1": "오전 6시" }, { y: 100, h: 200 })]).deck;
    const g = group(d, "spec-list"), v = part(g, "value-1")!;
    const names = walk(g.children).map((n) => n.el.name);
    const n = ok(d, [{ op: "add", slide: 0, parent: "spec-list", element: { type: "text", name: "by-hand", x: v.x, y: v.y + 260, w: v.w, h: 40, paragraphs: [{ runs: [{ text: "손으로 쓴 줄" }] }] } }, ...names.map((target) => ({ op: "delete", slide: 0, target }))]).deck;
    const r = ok(n, [ins(0, "spec-list", { "key-1": "첫 배", "value-1": "오전 6시" }, { replace: "spec-list" })]);
    expect(notes(r)).not.toMatch(/moved with the group since/);
  });
});

describe("r9 7b: closing words are read as what a line says", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), ins(i, c, text)])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  const word = (claim: string) => /a closing word \(presented, outside the mix\): slide 5/.test(mixLine(deckOf([...HEAD, ["statement", { claim }]])));
  it.each(["2026년 내부 감사", "Q&A 412건 분석", "고객이 궁금해한 점 다섯 가지", "질문 12개의 응답률", "Thanks to three partners, sales doubled", "Questions about billing fell 30%", "물어보는 고객이 늘었다"])("%s is not", (c) => expect(word(c)).toBe(false));
  it.each(["들어 주셔서 감사합니다", "감사의 말", "질문 있으신가요?", "질문과 답변", "궁금하신 점은 언제든 물어봐 주세요", "Q&A 시간", "Thank you", "Thanks for listening", "Any questions?", "We welcome your questions"])("%s is a closing word", (c) => expect(word(c)).toBe(true));
});

describe("r9 more: exhibit carries a read deck's section label (B10)", () => {
  const X = { title: "분관 개관이 방문 증가의 대부분을 만들었음(+4.4만 명)", "chart-title": "분관별 방문 증가", unit: "만 명", chart: "분관\t증가\n본관\t0.9\n동부\t2.6", source: "자료: 집계" };
  it("at the report page's place, the figure label after it, one page number; without one as before", () => {
    const page = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "이용", headline: "방문이 늘어남", "section-label": "01 실적", "deck-name": "3분기 리뷰" })]).deck;
    const d = ok(deckFor("ledger", "report"), [ins(0, "exhibit", { ...X, "section-label": "01 실적", "deck-name": "3분기 리뷰" })]).deck;
    const at = (x: Deck, n: string) => { const e = els(x).find((k) => k.name === n)!; return [e.x, e.y]; };
    for (const n of ["section-label", "deck-name", "page-number"]) expect(at(d, n), n).toEqual(at(page, n));
    const s = els(d).find((e) => e.name === "section-label")!, l = els(d).find((e) => e.name === "exhibit-label")!;
    expect(l.x).toBeGreaterThanOrEqual(s.x + s.w + 16);
    expect(els(d).filter((e) => e.name === "page-number")).toHaveLength(1);
    expect(lint(d, "furniture-mismatch")).toEqual([]);
    const none = ok(deckFor("ledger", "report"), [ins(0, "exhibit", X)]).deck;
    expect(els(none).map((e) => e.name)).not.toContain("section-label");
    expect(at(none, "exhibit-label")[0]).toBe(80);
  });
});

describe("r9 more: page furniture on a section's pages in one op (C5)", () => {
  const deck = () => ok(deckFor("forest", "pitch"), [{ op: "addSlide" }, { op: "addSlide" }, { op: "addSlide" }]).deck;
  it("puts the same one on each slide named, once, with its live number; a slide that has one is left and said", () => {
    const d = ok(deck(), [ins(2, "page-furniture", { "section-label": "손으로" })]).deck;
    const r = ok(d, [ins(1, "page-furniture", { "section-label": "01 오늘" }, { slides: [1, 2, d.slides[3].id] })]);
    expect(r.deck.slides.map((s) => s.elements.length)).toEqual([0, 1, 1, 1]);
    expect([1, 3].map((i) => textOf(els(r.deck, i).find((e) => e.name === "section-label")))).toEqual(["01 오늘", "01 오늘"]);
    expect([1, 3].map((i) => textOf(els(r.deck, i).find((e) => e.name === "page-number")))).toEqual(["2", "4"]);
    expect(textOf(els(r.deck, 2).find((e) => e.name === "section-label"))).toBe("손으로");
    expect(notes(r)).toMatch(/slide 3 \(index 2\) has one already/);
    expect(r.created).toHaveLength(2);
  });
  it("is for furniture only, and an unknown slide fails the whole op", () => {
    expect(applyOps(deck(), [ins(0, "statement", { claim: "한 문장" }, { slides: [1] })]).ok).toBe(false);
    const d = deck();
    expect(applyOps(d, [ins(0, "page-furniture", { "section-label": "x" }, { slides: [9] })]).ok).toBe(false);
  });
});

describe("r9 6f: a cover says who presents it once", () => {
  const cover = (label: string, meta: string) => ok(deckFor("ledger", "report"), [ins(0, "cover", { label, title: "3분기 운영 리뷰", "meta-left": meta, "meta-right": "2026년 11월" })]);
  it("the same words in the label and the meta row are drawn once, and the result says what each is for", () => {
    const r = cover("한빛도서관", "한빛도서관");
    expect(els(r.deck).filter((e) => textOf(e) === "한빛도서관").map((e) => e.name)).toEqual(["meta-left"]);
    expect(notes(r)).toMatch(/drawn once, in the meta row/);
  });
  it("different words are both drawn", () => {
    const r = cover("운영위원회 사전 자료", "한빛도서관");
    expect(els(r.deck).map((e) => e.name)).toContain("label");
    expect(notes(r)).not.toMatch(/drawn once/);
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

describe("r9 6: component defects", () => {
  it("image-full: the credit on one line at its own width, the caption the rest, never over each other", () => {
    for (const caption of ["새벽 능선에서 본 은하수", "새벽 능선에서 본 은하수와 계곡 아래 마을의 불빛이 만나는 자리, 여름"]) {
      const d = ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption, credit: "사진: 미국 국립공원관리청(NPS), 퍼블릭 도메인" })]).deck;
      const c = els(d).find((e) => e.name === "caption")!, l = els(d).find((e) => e.name === "label")!;
      expect(l.w).toBeGreaterThan(340);
      expect(c.x + c.w).toBeLessThanOrEqual(l.x - 24);
      expect(l.x + l.w).toBe(1200);
    }
    const none = ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: "능선" })]).deck;
    expect(els(none).find((e) => e.name === "caption")!.w).toBe(1120);
  });
  it("metric labels: the first line names the number alike, with one line or two", () => {
    const look = (label: string) => { const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { "metric-1": "82%", "label-1": label, "metric-2": "24분", "label-2": label })]).deck; const r = els(d).find((e) => e.name === "label-1")!.paragraphs![0].runs[0]; return [r.color, r.weight]; };
    expect(look("예약 이행률")).toEqual(look("예약 이행률\n100건 중 18건 취소"));
    expect(look("예약 이행률")).toEqual(["text", 600]);
  });
  it("kpi-verdict: the unit line and chart start under the head, not at a fixed y", () => {
    const at = (verdict: string) => { const d = ok(deckFor("ledger", "report"), [ins(0, "kpi-verdict", { "metric-label": "방문", verdict, unit: "단위: 만 명", chart: "분기\t방문\n1Q\t35.1\n2Q\t39.4" })]).deck; const v = els(d).find((e) => e.name === "verdict")!, u = els(d).find((e) => e.name === "unit")!; return { gap: u.y - (v.y + v.h), end: ((c) => c.y + c.h)(els(d).find((e) => e.name === "chart")!) }; };
    for (const v of ["3분기 방문 41.2만 명", "3분기 방문 41.2만 명, 최근 5개 분기 중 최대이며 분관 두 곳의 개관이 늘어난 방문의 대부분을 만들었고 본관은 지난해와 비슷한 수준을 지킴"]) {
      expect(at(v).gap).toBeGreaterThanOrEqual(24);
      expect(at(v).gap).toBeLessThanOrEqual(40);
      expect(at(v).end).toBe(640);
    }
  });
});
