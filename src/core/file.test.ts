import { describe, it, expect } from "vitest";
import { strToU8, zipSync } from "fflate";
import { newDeck } from "./model";
import { applyOps } from "./ops";
import { decodeDeck, encodeDeck } from "./file";

describe("encodeDeck/decodeDeck", () => {
  it("round-trips a new deck", () => {
    const deck = newDeck();
    expect(decodeDeck(encodeDeck(deck))).toEqual(deck);
  });

  it("round-trips a deck with text and shape elements", () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "Hello", bold: true }] }] } },
      { op: "add", slide: 0, element: { type: "shape", geometry: "ellipse" } },
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(decodeDeck(encodeDeck(r.deck))).toEqual(r.deck);
  });

  it("rejects garbage bytes", () => {
    expect(() => decodeDeck(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/not a \.colabo file/);
  });

  it("rejects a zip without deck.json", () => {
    expect(() => decodeDeck(zipSync({ "other.txt": strToU8("hi") }))).toThrow(/not a \.colabo file: deck\.json missing/);
  });

  it("rejects a deck.json that fails the schema", () => {
    const bytes = zipSync({ "deck.json": strToU8(JSON.stringify({ version: 2, slides: [] })) });
    expect(() => decodeDeck(bytes)).toThrow(/invalid deck/);
  });
});

describe("decodeDeck compatibility", () => {
  it("fills animations and transition for decks saved before they existed", () => {
    const old = newDeck();
    const raw = { ...old, slides: old.slides.map(({ animations: _a, transition: _t, ...s }) => s) };
    const decoded = decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) }));
    expect(decoded.slides[0]).toMatchObject({ animations: [], transition: { effect: "none", duration: 0 } });
  });

  it("round-trips animations and transitions", () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "t" } },
      { op: "setAnimations", slide: 0, animations: [{ target: "t", kind: "entrance", effect: "fly" }] },
      { op: "setTransition", slide: 0, transition: { effect: "push" } },
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(decodeDeck(encodeDeck(r.deck))).toEqual(r.deck);
  });

  it("rejects a file with an invalid effect for its kind", () => {
    const d = newDeck();
    const bad = {
      ...d,
      slides: [{ ...d.slides[0], animations: [{ id: "a", target: "e", kind: "entrance", effect: "spin", trigger: "onClick", delay: 0, duration: 1 }] }],
    };
    expect(() => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(bad)) }))).toThrow(/invalid deck: slides.0.animations.0: effect 'spin' is not valid for kind 'entrance'/);
  });

  it("rejects a file whose animation targets an element that is not on the slide", () => {
    const d = newDeck();
    const bad = {
      ...d,
      slides: [{ ...d.slides[0], animations: [{ id: "a_1", target: "e_gone", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 1 }] }],
    };
    expect(() => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(bad)) }))).toThrow(
      "invalid deck: slides.0.animations.0.target: animation 'a_1' targets 'e_gone', which is not on this slide",
    );
  });
});
