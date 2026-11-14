import { describe, expect, it } from "vitest";
import { newDeck, type Deck } from "./model";
import { emptyHistory, push, redo, undo } from "./history";

const deck = (n: number): Deck => ({ ...newDeck(), slides: [{ id: `s_${n}`, background: "bg", elements: [], notes: "" }] });

describe("history", () => {
  it("round trips push → undo → redo", () => {
    const a = deck(1), b = deck(2);
    const h = push(emptyHistory(), a);
    const u = undo(h, b)!;
    expect(u.deck).toBe(a);
    expect(u.h).toEqual({ past: [], future: [b] });
    const r = redo(u.h, a)!;
    expect(r.deck).toBe(b);
    expect(r.h).toEqual({ past: [a], future: [] });
  });

  it("returns null when nothing to undo or redo", () => {
    expect(undo(emptyHistory(), deck(1))).toBeNull();
    expect(redo(emptyHistory(), deck(1))).toBeNull();
  });

  it("clears future on push", () => {
    const u = undo(push(emptyHistory(), deck(1)), deck(2))!;
    expect(u.h.future).toHaveLength(1);
    expect(push(u.h, deck(3)).future).toEqual([]);
  });

  it("does not mutate input", () => {
    const h = push(emptyHistory(), deck(1));
    push(h, deck(2));
    undo(h, deck(3));
    expect(h.past).toHaveLength(1);
    expect(h.future).toHaveLength(0);
  });

  it("caps past at 100, dropping the oldest", () => {
    let h = emptyHistory();
    const decks = Array.from({ length: 101 }, (_, i) => deck(i));
    for (const d of decks) h = push(h, d);
    expect(h.past).toHaveLength(100);
    expect(h.past[0]).toBe(decks[1]);
    expect(h.past[99]).toBe(decks[100]);
  });
});
