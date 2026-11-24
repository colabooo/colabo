// @vitest-environment happy-dom
// Round 10 fixes (W5b, fix/r6-frictions): what the review of W5 met. Examples from other trades (a hospital booking
// system, a city library, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { DeckSchema, newDeck, slotOf, type Deck, type Element, type GroupEl, type ImageEl, type ShapeEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset, putAsset } from "./assets";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const failure = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); return r.ok ? "" : r.message; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const sizeOf = (e: Element | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });

describe("r10 M1: a bad slot never blocks a deck from opening", () => {
  // One element of every type at the top level, and the same inside a group inside a group.
  const each = (): Record<string, unknown>[] => [
    { type: "text", paragraphs: [{ runs: [{ text: "예약" }] }] },
    { type: "shape", geometry: "rect" },
    { type: "image", fit: "cover" },
    { type: "table", columns: [100], rows: [40], cells: [[{ paragraphs: [{ runs: [{ text: "x" }] }] }]], w: 100, h: 40 },
    { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }] },
  ];
  const rawDeck = (slot: unknown) => {
    let k = 0;
    const el = (e: Record<string, unknown>) => ({ x: 0, y: 0, w: 100, h: 40, ...e, id: `e${++k}`, name: `part-${k}`, slot });
    const g = (children: unknown[]) => el({ type: "group", children });
    return { ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [...each().map(el), g([...each().map(el), g(each().map(el))])] }] };
  };
  const open = (raw: unknown) => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck;
  for (const bad of ["", "  ", 5, 0, null, true, ["x"], {}, { a: 1 }])
    it(`${JSON.stringify(bad)} is dropped on every element type, nested too, and the part reads by its name`, () => {
      const d = open(rawDeck(bad)), all = els(d);
      expect(all).toHaveLength(17);
      expect(new Set(all.map((e) => e.type)).size).toBe(6);
      expect(all.every((e) => e.slot === undefined && slotOf(e) === e.name)).toBe(true);
      // What is saved again has no slot left.
      expect(JSON.stringify(d)).not.toContain('"slot"');
    });
  it("a slot that is a name is kept through a save", () => {
    const d = open(rawDeck("metric-1"));
    expect(els(decodeDeck(encodeDeck(d, getAsset)).deck).every((e) => e.slot === "metric-1")).toBe(true);
  });
  it("a deck without slots reads as it was (no key is added)", () => {
    const { slot: _s, ...e } = rawDeck("x").slides[0].elements[0] as Record<string, unknown>;
    const d = open({ ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [e] }] });
    expect("slot" in d.slides[0].elements[0]).toBe(false);
  });
  it("an op still cannot write one that is no name", () => {
    for (const slot of ["", 5, null]) expect(failure(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "t", slot } }])).toMatch(/slot/);
  });
  it("a file of a later version, or with a part this build does not know, says a newer Colabo made it", () => {
    expect(() => open({ ...newDeck(), version: 2 })).toThrow(/invalid deck: .*newer Colabo \(file version 2; this one reads version 1\)/);
    const raw = rawDeck("x") as unknown as { slides: { elements: Record<string, unknown>[] }[] };
    raw.slides[0].elements[0].glow = 1;
    expect(() => open(raw)).toThrow(/invalid deck: slides\.0\.elements\.0: Unrecognized key: "glow".*newer Colabo/);
    expect(() => open({ ...newDeck(), version: "1" })).toThrow(/invalid deck: version/);
  });
  it("DeckSchema alone takes it too (recovery, undo)", () => expect(DeckSchema.safeParse(rawDeck("")).success).toBe(true));
});
