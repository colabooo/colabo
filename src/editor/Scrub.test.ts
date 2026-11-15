import { beforeEach, describe, expect, it } from "vitest";
import { newDeck, type Element } from "../core/model";
import { startScrub, type SetNum } from "./Scrub";
import { commit, getState, redo, setDeck, undo } from "./store";

const setX: SetNum = (el, f) => ({ x: Math.round(f(el.x)) });
const el = (id: string) => getState().deck.slides[0].elements.find((e) => e.id === id)!;
let a: Element, b: Element;

beforeEach(() => {
  setDeck(newDeck(), null);
  const r = commit([
    { op: "add", slide: 0, element: { type: "shape", x: 100 } },
    { op: "add", slide: 0, element: { type: "shape", x: 300 } },
  ]);
  if (!r.ok) throw new Error(r.message);
  [a, b] = r.created.map(el);
  setDeck(getState().deck, null); // start with an empty history
});

describe("scrub", () => {
  it("adds the distance so far to the start values, not to the previous preview", () => {
    const g = startScrub([a, b], setX);
    g.move(1, false);
    g.move(1, false);
    expect([el(a.id).x, el(b.id).x]).toEqual([102, 302]);
    g.move(0, false); // a repeated event at the same spot changes nothing
    expect(el(a.id).x).toBe(102);
    g.move(-5, false); // reversal
    expect(el(a.id).x).toBe(97);
    g.move(1, true); // Shift: 10 per px
    expect(el(a.id).x).toBe(107);
    expect(getState().dragging).toEqual([a.id, b.id]);
    g.end();
    expect(getState().dragging).toEqual([]);
    expect(getState().history.past).toHaveLength(1);
    undo();
    expect(el(a.id).x).toBe(100);
    redo();
    expect(el(a.id).x).toBe(107);
  });

  it("records nothing until the value changes", () => {
    const g = startScrub([a], setX);
    g.move(0.3, false);
    g.end();
    expect(getState().history.past).toHaveLength(0);
    expect(el(a.id).x).toBe(100);
  });

  it("Esc with nothing else committed restores the start deck and leaves no undo step", () => {
    const d0 = getState().deck;
    const g = startScrub([a], setX);
    g.move(5, false);
    g.move(5, false);
    g.cancel();
    expect(getState().deck).toBe(d0);
    expect(getState().history.past).toHaveLength(0);
    expect(getState().dragging).toEqual([]);
    expect(getState().dirty).toBe(false);
  });

  it("Esc after another commit mid-scrub keeps that commit and undo never shows the scrub values", () => {
    const g = startScrub([a], setX);
    g.move(5, false);
    commit([{ op: "update", target: b.id, props: { y: 7 } }]); // e.g. the AI, on another element
    g.move(5, false);
    g.cancel();
    expect(el(a.id).x).toBe(100);
    expect(el(b.id).y).toBe(7);
    expect(getState().history.past).toHaveLength(1); // the other commit's step only
    undo();
    expect([el(a.id).x, el(b.id).y]).toEqual([100, 64]);
    expect(getState().history.past).toHaveLength(0);
    redo();
    expect([el(a.id).x, el(b.id).y]).toEqual([100, 7]);
  });

  it("Esc restores absent props as absent", () => {
    const setStroke: SetNum = (e, f) => ({ stroke: { color: "text", width: Math.max(0, f(e.type === "shape" ? (e.stroke?.width ?? 0) : 0)) } });
    const g = startScrub([a], setStroke);
    g.move(3, false);
    commit([{ op: "update", target: b.id, props: { y: 7 } }]);
    g.cancel();
    expect("stroke" in el(a.id)).toBe(false);
  });
});
