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
