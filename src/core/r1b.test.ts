// Round r1b component sizing, each case worked by hand from the kb (type-scale.json, written out here on purpose):
// a short row grows until it fills 0.6 of the 448px room under the title (half of it in ink), stopping at the first size
// that does; reading floors hold in shown decks; read decks keep their dense scale.
import { describe, expect, it } from "vitest";
import { KB_RECIPES } from "../kb";
import { newDeck, type Element, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";

const insert = (recipe: string, component: string, text: Record<string, string>) => {
  const d = applyOps(newDeck(), [{ op: "setTheme", preset: KB_RECIPES.find((r) => r.id === recipe)!.themes[0], recipe }]);
  if (!d.ok) throw new Error(d.message);
  const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component, text }]);
  if (!r.ok) throw new Error(r.message);
  return walk(r.deck.slides[0].elements).map((x) => x.el);
};
const size = (els: Element[], name: string) => Math.max(...(els.find((e) => e.name === name) as TextEl).paragraphs[0].runs.map((r) => r.size ?? 0));

describe("a short row grows to carry the slide (FILL 0.6 of 448 = 268.8px)", () => {
  it("process, three two-syllable steps in a pitch deck: the names step into the statement role to 72px", () => {
    // Columns (1120 − 2 × 32) / 3 = 352px; the names fit one line at every size. Block = numH + 40 + titleH, where
    // num = round(name × 1.5 / 8) × 8, numH = round(num × 1.2), titleH = ceil(name × 1.3) + 4 (title role, Hangul):
    // 56 → 106 + 40 + 77 = 223; 64 → 115 + 40 + 88 = 243; 72 → 134 + 40 + 98 = 272 ≥ 268.8: stop at 72 (num 112).
    const els = insert("pitch", "process", { "step-1": "진단", "step-2": "시범", "step-3": "확대" });
    expect(size(els, "step-1")).toBe(72);
    expect(size(els, "num-1")).toBe(112);
  });
  it("the same steps in a report deck keep the title role's 40px: read decks do not grow", () => {
    expect(size(insert("report", "process", { "step-1": "진단", "step-2": "시범", "step-3": "확대" }), "step-1")).toBe(40);
  });
  it("metric-grid-2, two short numbers in a pitch deck: 160 → 176px, labels at the lead role's 32", () => {
    // Columns (1120 − 48) / 2 = 536px. Standard: the widest of 160/144/120/96 that fits, 160; labels one short line, the
    // lead role's 32 (box ceil(32 × 1.55) + 4 = 54). Block 16 + ceil(160 × 1.12) + 12 + 54 = 262 < 268.8; the labels are
    // at their largest, so the numbers take 16px more: 16 + ceil(176 × 1.12) + 12 + 54 = 280 ≥ 268.8. ("87%" at 176 is
    // under 2 × 0.75 × 176 + 88 = 352px of 504.)
    const els = insert("pitch", "metric-grid-2", { "metric-1": "2곳", "label-1": "센터", "metric-2": "87%", "label-2": "정시율" });
    expect(size(els, "metric-1")).toBe(176);
    expect(size(els, "label-1")).toBe(32);
  });
});

describe("reading floors in a keynote (type.support.min 36, type.kicker.min 28)", () => {
  it("a statement's supporting line sits at 36 under an 80px claim (2.22×): the floor wins over the 2.5 ratio", () => {
    const els = insert("keynote", "statement-center", { claim: "밤에도 환하면", support: "빛이 멜라토닌 분비를 줄입니다" });
    expect(size(els, "claim")).toBe(80);
    expect(size(els, "support")).toBe(36);
  });
  it("a hero number's caption takes the lead role under number / 6; a cover's label 32 (the label role's largest)", () => {
    // "9.6%" is Latin: hero 280 → 280 / 6 = 46.7 → 44 (the Hangul lead role: 44, 40, 36); "9곳" Hangul: hero
    // 240 → 40. ("9곳" is Hangul.)
    expect(size(insert("keynote", "hero-stat", { number: "9.6%", caption: "밤하늘이 해마다 밝아지는 정도" }), "caption")).toBe(44);
    expect(size(insert("keynote", "hero-stat", { number: "9곳", caption: "밤하늘이 해마다 밝아지는 곳" }), "caption")).toBe(40);
    expect(size(insert("keynote", "cover", { title: "사라지는 밤", label: "시민 과학 강연" }), "label")).toBe(32);
  });
});
