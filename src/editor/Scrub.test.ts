import { beforeEach, describe, expect, it } from "vitest";
import { newDeck, type Element } from "../core/model";
import { startScrub, type SetNum } from "./Scrub";
import { commit, getState, redo, setDeck, setSlide, undo } from "./store";

const setX: SetNum = (el, f) => ({ x: Math.round(f(el.x)) });
const el = (id: string) => getState().deck.slides[0].elements.find((e) => e.id === id);
const shownX = (id: string) => (getState().preview?.[id]?.x as number | undefined) ?? el(id)!.x;
let a: Element, b: Element;

beforeEach(() => {
  setDeck(newDeck(), null);
  const r = commit([
    { op: "add", slide: 0, element: { type: "shape", x: 100 } },
    { op: "add", slide: 0, element: { type: "shape", x: 300 } },
  ]);
  if (!r.ok) throw new Error(r.message);
  [a, b] = r.created.map((id) => el(id)!);
  setDeck(getState().deck, null); // start with an empty history
});

describe("scrub", () => {
  it("previews start value + distance (several moves, reversal, Shift) without touching the deck", () => {
    const d0 = getState().deck;
    const g = startScrub([a, b], setX);
    g.move(1, false);
    g.move(1, false);
    expect([shownX(a.id), shownX(b.id)]).toEqual([102, 302]);
    g.move(0, false); // a repeated event at the same spot changes nothing
    expect(shownX(a.id)).toBe(102);
    g.move(-5, false); // reversal
    expect(shownX(a.id)).toBe(97);
    g.move(1, true); // Shift: 10 per px
    expect(shownX(a.id)).toBe(107);
    expect(getState().dragging).toEqual([a.id, b.id]);
    expect(getState().deck).toBe(d0);
    expect(getState().history.past).toHaveLength(0);
  });

  it("release commits the final values as exactly one undo step", () => {
    const g = startScrub([a, b], setX);
    g.move(4, false);
    g.move(3, false);
    g.end();
    expect([el(a.id)!.x, el(b.id)!.x]).toEqual([107, 307]);
    expect(getState().history.past).toHaveLength(1);
    expect(getState().preview).toBeNull();
    expect(getState().dragging).toEqual([]);
    undo();
    expect(el(a.id)!.x).toBe(100);
    redo();
    expect(el(a.id)!.x).toBe(107);
  });

  it("records nothing until the value changes", () => {
    const g = startScrub([a], setX);
    g.move(0.3, false);
    g.end();
    expect(getState().history.past).toHaveLength(0);
    expect(getState().dirty).toBe(false);
  });

  it("Esc changes neither the deck nor the history", () => {
    const d0 = getState().deck;
    const g = startScrub([a], setX);
    g.move(5, false);
    g.cancel();
    expect(getState().deck).toBe(d0);
    expect(getState().history.past).toHaveLength(0);
    expect(getState().preview).toBeNull();
    expect(getState().dragging).toEqual([]);
  });

  it("an edit made before the first move survives Esc", () => {
    const g = startScrub([a], setX);
    commit([{ op: "update", target: b.id, props: { y: 7 } }]);
    g.cancel();
    expect(el(b.id)!.y).toBe(7);
    expect(getState().history.past).toHaveLength(1);
  });

  it("Undo / Redo pressed mid-scrub do not bring scrub values back", () => {
    commit([{ op: "update", target: b.id, props: { y: 7 } }]);
    const g = startScrub([a], setX);
    g.move(5, false);
    undo();
    redo();
    undo();
    g.cancel();
    expect(el(a.id)!.x).toBe(100);
    expect(el(b.id)!.y).toBe(64);
    redo();
    expect([el(a.id)!.x, el(b.id)!.y]).toEqual([100, 7]);
    for (const d of [...getState().history.past, ...getState().history.future]) expect(d.slides[0].elements[0].x).toBe(100);
  });

  it("a target deleted mid-scrub is left out of the release commit", () => {
    const g = startScrub([a, b], setX);
    g.move(5, false);
    commit([{ op: "delete", target: b.id }]); // the user via the menu; the AI is refused on dragged ids
    g.end();
    expect(el(a.id)!.x).toBe(105);
    expect(el(b.id)).toBeUndefined();
    expect(getState().history.past).toHaveLength(2);
  });

  it("commits nothing when every target is gone", () => {
    const g = startScrub([a], setX);
    g.move(5, false);
    commit([{ op: "delete", target: a.id }]);
    g.end();
    expect(getState().history.past).toHaveLength(1);
    expect(getState().preview).toBeNull();
  });

  for (const [what, change] of [
    ["setSlide", () => (commit([{ op: "addSlide" }]), setSlide(1))],
    ["setDeck", () => setDeck(getState().deck, null)],
  ] as const)
    it(`aborts when ${what} clears the preview mid-scrub`, () => {
      const g = startScrub([a], setX);
      g.move(5, false);
      change();
      const deck = getState().deck;
      const steps = getState().history.past.length;
      expect(getState().dragging).toEqual([]);
      expect(g.move(5, false)).toBe(false);
      expect(getState().preview).toBeNull();
      g.end();
      expect(getState().deck).toBe(deck);
      expect(getState().history.past).toHaveLength(steps);
      expect(getState().dragging).toEqual([]);
    });
});
