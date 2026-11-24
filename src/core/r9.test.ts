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

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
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
    expect(notes(r)).toMatch(/"size":"280" is the most it may take and is not reached: drawn at \d+px, (the largest the deck's scale sets a hero at|as large as "2019년" fits)/);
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
