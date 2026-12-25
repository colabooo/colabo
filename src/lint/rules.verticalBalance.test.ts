// vertical-balance as one rule in kb, the balance table and lint (round r3 lint fixes). Numbers are written out here
// from rules.json on purpose (no constant imported): layout.balance.min 70 (% of 720 = y 504) for every talk and show
// recipe, 77 for read decks.
import { describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { covers, num } from "../kb";
import { lintDeck } from "./rules";

const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}, para: Partial<Paragraph> = {}): Paragraph => ({ ...para, runs: [{ text, ...run }] });
const text = (name: string, x: number, y: number, w: number, h: number, ps: Paragraph[], extra: object = {}): Element => ({ id: name, name, type: "text", x, y, w, h, paragraphs: ps, ...extra }) as Element;
type SlideIn = Element[];
const deckOf = (recipe: Deck["recipe"] | undefined, ...slides: SlideIn[]): Deck => {
  const d = newDeck();
  d.recipe = recipe;
  d.slides = slides.map((els, i) => ({ ...newSlide(), id: `s${i + 1}`, elements: els }));
  return d;
};
const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);

describe("r3 A9: vertical-balance is one rule in kb, table and lint", () => {
  it("rules.json names every recipe (numbers.md showed – for pitch while lint held pitch to 70%)", () => {
    for (const r of ["keynote", "launch", "pitch", "editorial", "lesson"]) expect([covers("layout.balance.min", r), num("layout.balance.min", r)], r).toEqual([true, 70]);
    for (const r of ["report", "ir", "review"]) expect(num("layout.balance.min", r), r).toBe(77);
  });
  it("a pitch slide whose content ends at 67% is flagged, one ending at 71% is not", () => {
    // Title at y 64 and three texts; the last ends at 480 (66.7% of 720) or 512 (71.1%).
    const slide = (end: number) => [text("title", 80, 64, 1120, 72, [p("개선의 출발점은 정시율", { size: 48 })]), ...[0, 1, 2].map((i) => text(`label-${i + 1}`, 80 + i * 380, 300, 340, end - 300, [p("정시 배송률", { size: 32 })]))];
    const cover = [text("t", 80, 300, 1120, 120, [p("표지", { size: 96 })])];
    expect(only(deckOf("pitch", cover, slide(480)), "vertical-balance")).toHaveLength(1);
    expect(only(deckOf("pitch", cover, slide(512)), "vertical-balance")).toEqual([]);
  });
});
