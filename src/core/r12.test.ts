// @vitest-environment happy-dom
// Round 12 fixes (W6b): what the review of fix/r7-frictions found. Examples from other trades (a city library, a hospital
// front desk), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { getComponent } from "./components";
import { copyOps } from "../editor/clipboard";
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
