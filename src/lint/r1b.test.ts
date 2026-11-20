// Round r1b lint: reading floors in shown and talk decks (a kicker, a supporting line, a label that explains a number),
// the focal ratio meeting those floors, the head band, a theme's tinted neutrals, number slots on one line. Each rule at
// its threshold from both sides. Values from rules.json, written out here on purpose (no constant is imported):
// type.body.min keynote 28, pitch 22; type.kicker.min keynote 28, pitch 22; type.support.min keynote 36, pitch 28;
// type.focalRatio.min keynote 2.5; color.accentHues.max editorial 1; ko.lineHeight.min statement band (56–71px) 1.3.
import { describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { applyOps } from "../core/ops";
import { lintDeck } from "./rules";

const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}, para: Partial<Paragraph> = {}): Paragraph => ({ ...para, runs: [{ text, ...run }] });
const text = (name: string, x: number, y: number, w: number, h: number, ps: Paragraph[], extra: object = {}): Element => ({ id: name, name, type: "text", x, y, w, h, paragraphs: ps, ...extra }) as Element;
const group = (name: string, children: Element[]): Element => ({ id: `g-${name}`, name, type: "group", x: 0, y: 0, w: 1280, h: 720, children }) as Element;
const rect = (name: string, x: number, y: number, w: number, h: number, extra: object = {}): Element => ({ id: name, name, type: "shape", geometry: "rect", x, y, w, h, ...extra }) as Element;
const deckOf = (recipe: Deck["recipe"] | undefined, ...slides: Element[][]): Deck => {
  const d = newDeck();
  d.slides = slides.map((elements, i) => ({ ...newSlide(), id: `s${i + 1}`, elements }));
  return recipe ? { ...d, recipe } : d;
};
const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);
const title = text("title", 80, 64, 1120, 80, [p("밤의 한반도", { size: 64 })]);

describe("small-text: reading floors by what a text is (kb readingFloor)", () => {
  it("a kicker (a label over a heading) reads at type.kicker.min: keynote 28, pitch 22", () => {
    const k = (recipe: Deck["recipe"], size: number) => only(deckOf(recipe, [title, text("label", 80, 200, 600, 40, [p("시민 과학 강연", { size })])]), "small-text");
    expect(k("keynote", 27)[0]?.message).toMatch(/^"label" is 27px; a keynote deck sets a kicker or label the audience reads at 28px or more \(type.kicker.min\)/);
    expect(k("keynote", 28)).toEqual([]);
    expect(k("pitch", 21)).toHaveLength(1);
    expect(k("pitch", 22)).toEqual([]);
  });
  it("a statement's supporting line (the lead role) reads at type.support.min: keynote 36, pitch 28", () => {
    const s = (recipe: Deck["recipe"], size: number) => only(deckOf(recipe, [group("statement-center", [
      text("claim", 120, 200, 1040, 120, [p("밤에도 환하면", { size: 80 })]), text("support", 120, 400, 1040, 60, [p("빛이 멜라토닌 분비를 줄입니다", { size })])])]), "small-text");
    expect(s("keynote", 35)[0]?.message).toMatch(/^"support" is 35px; a keynote deck sets a supporting line \(under a statement or a number\) at 36px or more \(type.support.min\)/);
    expect(s("keynote", 36)).toEqual([]);
    expect(s("pitch", 27)).toHaveLength(1);
    expect(s("pitch", 28)).toEqual([]);
  });
  it("a label that explains a number (metric-grid's label-N) is read text at type.body.min, not a small label", () => {
    const m = (size: number) => only(deckOf("pitch", [title, group("metric-grid", [
      text("metric-1", 80, 300, 341, 120, [p("87%", { size: 112 })]), text("label-1", 80, 440, 341, 40, [p("정시 배송률", { size })])])]), "small-text");
    expect(m(21)[0]?.message).toMatch(/^"label-1" is 21px; a pitch deck sets text the audience reads \(a label that explains a number included\) at 22px or more/);
    expect(m(22)).toEqual([]);
  });
  it("the head band (y + h ≤ 64) is furniture: a section tracker's names at 14px pass; the same name reaching y 65 is read", () => {
    const t = (y: number, h: number) => only(deckOf("pitch", [title, group("agenda-tracker", [text("item-1", 80, y, 208, h, [p("현황", { size: 14 })])])]), "small-text");
    expect(t(30, 34)).toEqual([]); // ends at 64
    expect(t(30, 35)).toHaveLength(1); // ends at 65
  });
});

describe("weak-hierarchy: the focal ratio gives way to the reading floor", () => {
  const slide = (support: number) => deckOf("keynote", [group("statement-center", [
    text("claim", 120, 200, 1040, 120, [p("밤에도 환하면", { size: 80 })]), text("support", 120, 400, 1040, 60, [p("빛이 멜라토닌 분비를 줄입니다", { size: support })])])]);
  it("80 over a 36px supporting line (2.22×, under 2.5) passes: 36 is its floor; over 40 (2×) it fails", () => {
    expect(only(slide(36), "weak-hierarchy")).toEqual([]);
    expect(only(slide(40), "weak-hierarchy")[0]?.message).toMatch(/"claim" is 80px and the next text 40px \(2×\)/);
  });
});

describe("accent-hues: a theme's tinted neutrals are not accents", () => {
  const paper = (extra: Element[]) => {
    const r = applyOps(newDeck(), [{ op: "setTheme", preset: "paper", recipe: "editorial" }]);
    if (!r.ok) throw new Error(r.message);
    return { ...r.deck, slides: [{ ...r.deck.slides[0], elements: [title, rect("panel", 80, 200, 600, 300, { fill: "surface" }), text("word", 80, 520, 400, 40, [p("하나", { size: 28, color: "accent1" })]), ...extra] }] } as Deck;
  };
  it("paper's surface (#e9e1d2) with its accent is one hue; a second hex hue is two", () => {
    expect(only(paper([]), "accent-hues")).toEqual([]);
    expect(only(paper([rect("blue", 700, 200, 100, 100, { fill: "#5980a6" })]), "accent-hues")[0]?.message).toMatch(/uses 2 accent hues/);
  });
});

describe("display-leading: a figure in a value or price slot is one line", () => {
  // At 64px (the statement band, floor 1.3) a box 100px wide: "250개" estimates (3 × 0.55 + 0.95) × 64 = 166px, so it
  // would count as wrapping at line height 1.2.
  const v = (name: string, t: string) => only(deckOf("keynote", [group("bar-compare", [text(name, 80, 300, 100, 80, [p(t, { size: 64 }, { lineHeight: 1.2 })])])]), "display-leading");
  it("value-N and price-N holding a figure pass; the same slot holding words is checked", () => {
    expect(v("value-1", "250개")).toEqual([]);
    expect(v("price-1", "249.6만 원")).toEqual([]);
    expect(v("value-1", "훨씬 많이")).toHaveLength(1);
    expect(v("note", "250개")).toHaveLength(1);
  });
});
