// @vitest-environment happy-dom
// update on text: new words in the element's own style, and scaleText with a new width (round r1 B5, A23, C10).
// Expected values are worked by hand.
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type TextEl } from "./core/model";
import { applyOps } from "./core/ops";
import { walk } from "./core/tree";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`); return r.deck; };
const fails = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (r.ok) throw new Error("expected a failure"); return r.message; };
const find = (d: Deck, name: string) => walk(d.slides[0].elements).find((n) => n.el.name === name)!.el as TextEl;

describe("update text: new words in the element's own style (round r1 B5, A23)", () => {
  const styled = (first: string) => ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "headline", x: 80, y: 132, w: 1120, h: 72, paragraphs: [
    { align: "left", lineHeight: 1.4, runs: [{ text: first, size: 24, weight: 700, color: "accent1" }] },
    { lineHeight: 1.6, list: "bullet", runs: [{ text: "second", size: 18, color: "muted" }] }] } }]);
  it("line i takes paragraph i's style, lines past the end the last one's", () => {
    const d = ok(styled("이전 문장"), [{ op: "update", target: "headline", props: { text: "새 문장\n둘째 줄\n셋째 줄" } }]);
    expect(find(d, "headline").paragraphs).toEqual([
      { align: "left", lineHeight: 1.4, runs: [{ text: "새 문장", size: 24, weight: 700, color: "accent1" }] },
      { lineHeight: 1.6, list: "bullet", runs: [{ text: "둘째 줄", size: 18, color: "muted" }] },
      { lineHeight: 1.6, list: "bullet", runs: [{ text: "셋째 줄", size: 18, color: "muted" }] },
    ]);
  });
  it("Latin turning Korean takes the Korean line height of its role (1.4 → 1.55); Korean stays as it was", () => {
    const d = ok(styled("Old line"), [{ op: "update", target: "headline", props: { text: "새 문장" } }]);
    expect(find(d, "headline").paragraphs[0].lineHeight).toBe(1.55);
    expect(find(ok(styled("이전"), [{ op: "update", target: "headline", props: { text: "새 문장" } }]), "headline").paragraphs[0].lineHeight).toBe(1.4);
  });
  it("given runs set only what they change", () => {
    const d = ok(styled("이전"), [{ op: "update", target: "headline", props: { text: [{ runs: [{ text: "회색으로", color: "text" }] }] } }]);
    expect(find(d, "headline").paragraphs).toEqual([{ align: "left", lineHeight: 1.4, runs: [{ text: "회색으로", size: 24, weight: 700, color: "text" }] }]);
  });
  it("a number slot sets its unit at half size again, from text or from a lone run (round r1 C13)", () => {
    const grid = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "87%", "label-1": "a", "metric-2": "3곳", "label-2": "b" } }]);
    const big = find(grid, "metric-1").paragraphs[0].runs[0].size!;
    const runs = (d: Deck, n: string) => find(d, n).paragraphs[0].runs.map((r) => [r.text, r.size, r.color]);
    expect(runs(ok(grid, [{ op: "update", target: "metric-2", props: { text: "12만 개" } }]), "metric-2")).toEqual([["12", big, undefined], ["만 개", big / 2, undefined]]);
    expect(runs(ok(grid, [{ op: "update", target: "metric-2", props: { text: [{ runs: [{ text: "40%", color: "text" }] }] } }]), "metric-2")).toEqual([["40", big, "text"], ["%", big / 2, "text"]]);
    // insertComponent given runs to recolour a number keeps the half-size unit too.
    const ins = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": [{ runs: [{ text: "87%", color: "text" }] }], "label-1": "a", "metric-2": "3곳", "label-2": "b" } }]);
    expect(runs(ins, "metric-1")).toEqual([["87", big, "text"], ["%", big / 2, "text"]]);
  });
  it("style lays fields over every run and paragraph and leaves the rest; list null ends a list", () => {
    const d = ok(styled("이전"), [{ op: "update", target: "headline", props: { style: { color: "text", list: null } } }]);
    expect(find(d, "headline").paragraphs).toEqual([
      { align: "left", lineHeight: 1.4, runs: [{ text: "이전", size: 24, weight: 700, color: "text" }] },
      { lineHeight: 1.6, runs: [{ text: "second", size: 18, color: "text" }] },
    ]);
    expect(find(ok(styled("이전"), [{ op: "update", target: "headline", props: { style: { list: "number", align: "center" } } }]), "headline").paragraphs.map((p) => [p.list, p.align])).toEqual([["number", "center"], ["number", "center"]]);
    expect(fails(styled("이전"), [{ op: "update", target: "headline", props: { style: { colour: "text" } } }])).toMatch(/style/);
    expect(fails(ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "img" } }]), [{ op: "update", target: "img", props: { text: "x" } }])).toMatch(/text and style apply to text and shapes/);
  });
});

describe("update scaleText: a new width scales the type with the box (round r1 C10)", () => {
  const box = () => ok(newDeck(), [{ op: "add", slide: 0, element: { type: "group", name: "agenda", children: [
    { type: "text", name: "item-1", x: 80, y: 200, w: 1120, h: 40, paragraphs: [{ runs: [{ text: "하나", size: 36 }, { text: "둘" }] }] }] } }]);
  it("1120 → 560 halves the type (36 → 18; an unsized run from 24 → 12) and the height (40 → 20)", () => {
    const d = ok(box(), [{ op: "update", target: "agenda", props: { x: 500, w: 560, scaleText: true } }]);
    const t = find(d, "item-1");
    expect([t.x, t.w, t.h, t.paragraphs[0].runs.map((r) => r.size)]).toEqual([500, 560, 20, [18, 12]]);
    // Without it the type stays.
    expect(find(ok(box(), [{ op: "update", target: "agenda", props: { w: 560 } }]), "item-1").paragraphs[0].runs[0].size).toBe(36);
  });
  it("needs a new w, and true", () => {
    expect(fails(box(), [{ op: "update", target: "agenda", props: { x: 10, scaleText: true } }])).toMatch(/scaleText needs a new w/);
    expect(fails(box(), [{ op: "update", target: "agenda", props: { w: 10, scaleText: 1 } }])).toMatch(/scaleText must be true/);
  });
});
