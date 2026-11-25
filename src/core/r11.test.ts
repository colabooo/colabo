// @vitest-environment happy-dom
// Round 11 fixes (W6, fix/r7-frictions): what the round-7 decks met. Examples from other trades (a hospital booking
// system, a city library, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset } from "./assets";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });

const PAGE = { "section-label": "2. 이용 현황", title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계, 2025년 결산" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };

describe("r11 item 2: a report page's blocks keep their parts and their hand edits", () => {
  const shared = () => ok(deckFor("ink", "report"), [ins(0, "report-page", PAGE), ins(0, "chart-pair", PAIR), { op: "update", target: "chart-1", props: { axis: "full", fontSize: 22 } }, { op: "update", target: "chart-2", props: { axis: "full", max: 40 } }]).deck;
  const look = (d: Deck, name: string) => { const c = part<ChartEl>(group(d, "chart-pair"), name); return [c.axis ?? "full", c.fontSize, c.max]; };
  const ids = (g: GroupEl) => walk(g.children).map(({ el }) => `${slotOf(el)} ${el.id}`);

  it("something else inserted on the page, and deleted again, leaves the others exactly as they were", () => {
    const d = shared(), before = JSON.stringify(d.slides[0]);
    for (const op of [ins(0, "hero-stat", { number: "42%", caption: "대출이 는 관" }), ins(0, "statement-center", { claim: "책은 짧게\n읽기는 길게" }), ins(0, "process", { "step-1": "고르기", "step-2": "빌리기" }, { x: 80, y: 300, w: 400 })]) {
      const r = ok(d, [op]), id = r.created[0];
      expect(JSON.stringify(r.deck.slides[0].elements.filter((e) => e.id !== id)), op.component).toBe(JSON.stringify(d.slides[0].elements));
      expect(JSON.stringify(ok(r.deck, [{ op: "delete", target: id }]).deck.slides[0])).toBe(before);
    }
  });

  it("the page's own bullets changed re-lay the block with its ids and its charts as set by hand", () => {
    const d = shared(), was = ids(group(d, "chart-pair"));
    const d2 = ok(d, [ins(0, "report-page", { body: `${PAGE.body}\n서부관은 개관 첫해라 비교할 해가 없다` }, { replace: "report-page" })]).deck;
    expect(ids(group(d2, "chart-pair"))).toEqual(was);
    expect(look(d2, "chart-1").slice(0, 2)).toEqual(["full", 22]);
    expect(look(d2, "chart-2")).toEqual(["full", 18, 40]);
    // An older deck's group, with no record of how it was drawn, keeps them on the page's re-lay too.
    const old = structuredClone(d);
    delete group(old, "chart-pair").component!.look;
    const d3 = ok(old, [ins(0, "report-page", { body: PAGE.body }, { replace: "report-page" })]).deck;
    expect(look(d3, "chart-2")).toEqual(["full", 18, 40]);
  });

  it("an empty replace keeps the parts' ids and what was set by hand on a chart, says so, and the drawn looks are not taken for hand ones", () => {
    const d = decodeDeck(encodeDeck(shared(), getAsset)).deck, r = ok(d, [ins(0, "chart-pair", undefined, { replace: "chart-pair" })]);
    expect(ids(group(r.deck, "chart-pair"))).toEqual(ids(group(d, "chart-pair")));
    expect(look(r.deck, "chart-2")).toEqual(["full", 18, 40]);
    expect(notes(r)).toContain('"chart-2" keeps the axis, max set on it by hand');
    // Again: the record is still of what the app drew.
    const r2 = ok(r.deck, [ins(0, "chart-pair", undefined, { replace: "chart-pair" })]);
    expect(look(r2.deck, "chart-2")).toEqual(["full", 18, 40]);
    // Nothing set by hand: the recipe's look is drawn again, also after the recipe changed.
    const plain = ok(deckFor("ink", "report"), [ins(0, "chart-focus", { takeaway: "강변관이 이끈다", chart: PAIR["chart-1"] })]).deck;
    const fresh = ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { takeaway: "강변관이 이끈다", chart: PAIR["chart-1"] })]).deck;
    const moved = ok(plain, [{ op: "setTheme", preset: "forest", recipe: "pitch" }, ins(0, "chart-focus", undefined, { replace: "chart-focus" })]);
    const c = part<ChartEl>(group(moved.deck, "chart-focus"), "chart"), f = part<ChartEl>(group(fresh, "chart-focus"), "chart");
    expect([c.axis, c.fontSize, c.labels]).toEqual([f.axis, f.fontSize, f.labels]);
    expect(notes(moved)).not.toContain("by hand");
  });

  it("new rows take the axis and text size set by hand, not the old scale", () => {
    const r = ok(shared(), [ins(0, "chart-pair", { "chart-2": "관\t방문\n강변\t90\n중앙\t75\n북부\t60" }, { replace: "chart-pair" })]);
    const c = part<ChartEl>(group(r.deck, "chart-pair"), "chart-2");
    expect(c.axis).toBeUndefined(); // full
    expect(c.max).toBeGreaterThanOrEqual(90);
  });

  it("a replaced group keeps its animations", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: "42%", caption: "예약한 환자" }), { op: "setAnimations", slide: 0, animations: [{ target: "hero-stat", kind: "entrance", effect: "fade", trigger: "onClick" }] }]).deck;
    expect(ok(d, [ins(0, "hero-stat", { caption: "앱으로 예약한 환자" }, { replace: "hero-stat" })]).deck.slides[0].animations).toEqual(d.slides[0].animations);
  });
});
