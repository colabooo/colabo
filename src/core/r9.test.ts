// @vitest-environment happy-dom
// Round 9 fixes (W5, fix/r6-frictions): what the sixth blind-deck round's testers met. Examples from other trades (a
// hospital booking system, a city library, a mountain park, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { copyOps } from "../editor/clipboard";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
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
