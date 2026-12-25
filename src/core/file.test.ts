import { describe, it, expect } from "vitest";
import { strToU8, zipSync } from "fflate";
import { newDeck } from "./model";
import { applyOps } from "./ops";
import { getAsset } from "./assets";
import { decodeDeck, encodeDeck } from "./file";

describe("encodeDeck/decodeDeck", () => {
  it("round-trips a new deck", async () => {
    const deck = newDeck();
    expect(decodeDeck(encodeDeck(deck, getAsset)).deck).toEqual(deck);
  });

  it("round-trips a deck with text and shape elements", async () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "Hello", bold: true }] }] } },
      { op: "add", slide: 0, element: { type: "shape", geometry: "ellipse" } },
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(decodeDeck(encodeDeck(r.deck, getAsset)).deck).toEqual(r.deck);
  });

  it("round-trips a line's arrowheads, and a rect that carries one opens", async () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "shape", geometry: "line", w: 200, h: 0, arrow: "both" } },
      { op: "add", slide: 0, element: { type: "shape", geometry: "rect", arrow: "end" } },
    ]);
    if (!r.ok) throw new Error(r.message);
    const back = decodeDeck(encodeDeck(r.deck, getAsset)).deck;
    expect(back).toEqual(r.deck);
    expect(back.slides[0].elements.map((e) => e.type === "shape" && e.arrow)).toEqual(["both", "end"]);
    // add gives a line no fill (it draws none), a rect its accent fill as before.
    expect(back.slides[0].elements.map((e) => e.type === "shape" && e.fill)).toEqual([undefined, "accent1"]);
  });

  it("rejects garbage bytes", async () => {
    expect(() => decodeDeck(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/not a \.colabo file/);
  });

  it("rejects a zip without deck.json", async () => {
    expect(() => decodeDeck(zipSync({ "other.txt": strToU8("hi") }))).toThrow(/not a \.colabo file: deck\.json missing/);
  });

  it("rejects a deck.json that fails the schema", async () => {
    const bytes = zipSync({ "deck.json": strToU8(JSON.stringify({ version: 2, slides: [] })) });
    expect(() => decodeDeck(bytes)).toThrow(/invalid deck/);
  });
});

describe("decodeDeck compatibility", () => {
  it("fills animations and transition for decks saved before they existed", async () => {
    const old = newDeck();
    const raw = { ...old, slides: old.slides.map(({ animations: _a, transition: _t, ...s }) => s) };
    const decoded = decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck;
    expect(decoded.slides[0]).toMatchObject({ animations: [], transition: { effect: "none", duration: 0 } });
  });

  it("round-trips animations and transitions", async () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "t" } },
      { op: "setAnimations", slide: 0, animations: [{ target: "t", kind: "entrance", effect: "fly" }] },
      { op: "setTransition", slide: 0, transition: { effect: "push" } },
    ]);
    if (!r.ok) throw new Error(r.message);
    expect(decodeDeck(encodeDeck(r.deck, getAsset)).deck).toEqual(r.deck);
  });

  it("rejects a file with an invalid effect for its kind", async () => {
    const d = newDeck();
    const bad = {
      ...d,
      slides: [{ ...d.slides[0], animations: [{ id: "a", target: "e", kind: "entrance", effect: "spin", trigger: "onClick", delay: 0, duration: 1 }] }],
    };
    expect(() => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(bad)) }))).toThrow(/invalid deck: slides.0.animations.0: effect 'spin' is not valid for kind 'entrance'/);
  });

  it("rejects a file whose animation targets an element that is not on the slide", async () => {
    const d = newDeck();
    const bad = {
      ...d,
      slides: [{ ...d.slides[0], animations: [{ id: "a_1", target: "e_gone", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 1 }] }],
    };
    expect(() => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(bad)) }))).toThrow(
      "invalid deck: slides.0.animations.0.target: animation 'a_1' targets 'e_gone', which is not on this slide",
    );
  });
  it("opens an older deck with a rotated table or chart unrotated, as PowerPoint shows it", async () => {
    const deck = newDeck();
    const raw = JSON.parse(JSON.stringify(deck));
    raw.slides[0].elements = [
      { id: "t", name: "t", type: "table", x: 0, y: 0, w: 100, h: 40, rotation: 30, columns: [100], rows: [40], cells: [[{ paragraphs: [] }]] },
      { id: "g", name: "g", type: "group", x: 0, y: 0, w: 100, h: 100, children: [{ id: "c", name: "c", type: "chart", x: 0, y: 0, w: 100, h: 100, rotation: 45, kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }] }] },
      { id: "s", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10, rotation: 20 },
    ];
    const d = decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck;
    const [t, g, s] = d.slides[0].elements as any[];
    expect(t.rotation).toBeUndefined();
    expect(g.children[0].rotation).toBeUndefined();
    expect(s.rotation).toBe(20);
  });
});
