// Round r1b component sizing, each case worked by hand from the kb (type-scale.json, written out here on purpose):
// a short row grows until it fills 0.6 of the 448px room under the title (half of it in ink), stopping at the first size
// that does; reading floors hold in shown decks; read decks keep their dense scale.
import { describe, expect, it } from "vitest";
import { KB_RECIPES } from "../kb";
import { newDeck, type Element, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { getAsset, putAsset } from "./assets";
import { lintDeck } from "../lint/rules";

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
  it("the same steps in a report deck stay at the read lead role's smallest, 24px: read decks do not grow", () => {
    // r2 B17: under a report page's head message (lead role, 24–28 at 700), the steps take the lead role's 24 at 600
    // (they were the title role's 40, louder than the head message).
    expect(size(insert("report", "process", { "step-1": "진단", "step-2": "시범", "step-3": "확대" }), "step-1")).toBe(24);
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

describe("a photo behind text: the scrim shades only as much as, and where, the words need", () => {
  // A 1 × 1 PNG whose 8 × 8 colour grid each case sets (as lint's tests do), so the photo's brightness is known.
  let id = "";
  const photo = async (cell: string) => {
    id ||= await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    getAsset(id)!.grid = Array(64).fill(cell);
    return id;
  };
  const scrimOn = async (recipe: string, preset: string, cell: string) => {
    const d = applyOps(newDeck(), [{ op: "setTheme", preset, recipe }]);
    if (!d.ok) throw new Error(d.message);
    const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "밤에도 환하면\n잠이 얕아집니다", support: "빛이 멜라토닌 분비를 줄입니다" }, images: { image: await photo(cell) } }]);
    if (!r.ok) throw new Error(r.message);
    const els = walk(r.deck.slides[0].elements).map((x) => x.el), scrim = els.find((e) => e.name === "scrim") as { fill: { stops: { alpha: number; color: string }[] } };
    const colours = els.flatMap((e) => (e.type === "text" ? e.paragraphs.flatMap((p) => p.runs.map((u) => u.color ?? "text")) : []));
    return { alphas: scrim.fill.stops.map((s) => s.alpha), scrim: scrim.fill.stops[0].color, colours, lint: lintDeck(r.deck).filter((w) => w.rule === "text-on-image" || w.rule === "contrast") };
  };
  it("night (text #f3f3f0 on bg #050506): over a dark photo (#14161a) the text already clears 3:1, so the scrim is clear", async () => {
    // contrast(#f3f3f0, #14161a) ≈ 16:1 ≥ 3 × 1.05 everywhere: every point needs alpha 0.
    const { alphas, lint } = await scrimOn("keynote", "night", "#14161aff");
    expect(alphas).toEqual([0, 0, 0]);
    expect(lint).toEqual([]);
  });
  it("night over a bright photo (#e8e8e8): the words flip to the dark side instead of fogging the photo (r2)", async () => {
    // Its own way, #f3f3f0 on #e8e8e8 is about 1.1:1 and needs the #050506 scrim at about 0.62 (over FLIP_AT 0.25).
    // Flipped, #050506 on #e8e8e8 is about 16:1 bare: no scrim at all. The payoff's accent1 #5ec8f2 is 1.6:1 there and
    // accent2 #e9e9e4 1:1, both past any scrim in #f3f3f0; accent3 #6a6c70 is a grey, no mark (round r7 A14): the payoff takes the words' colour.
    const r = await scrimOn("keynote", "night", "#e8e8e8ff");
    expect(r.alphas).toEqual([0, 0, 0]);
    expect(r.scrim).toBe("text");
    expect(r.colours).toEqual(["bg", "bg", "bg"]);
    expect(r.lint).toEqual([]);
  });
  it("daylight (text #121214): a bright photo needs nothing; on a dark one (#14161a) the words go light, bare", async () => {
    expect((await scrimOn("launch", "daylight", "#e8e8e8ff")).alphas).toEqual([0, 0, 0]);
    // #f4f4f1 on #14161a is about 16:1. The payoff's accent1 #0a62c2 (L 0.120) is 2.9:1 on #14161a (L 0.0078), under
    // 3 × 1.05, and a scrim in #121214 only darkens what is behind it: it never passes. accent2 #2b2b2e is 1.4:1;
    // accent3 #7c7d82 is a grey, fainter than the line it answers (round r7 A14): the payoff takes the words' colour.
    const dark = await scrimOn("launch", "daylight", "#14161aff");
    expect(dark.alphas).toEqual([0, 0, 0]);
    expect(dark.colours).toEqual(["bg", "bg", "bg"]);
    expect(dark.lint).toEqual([]);
  });
});

describe("the measuring pass never squeezes reading text under its floor (kb readingFloor)", () => {
  // Squeezed six steps (the most), a slot's size is estimated 1.9× wider and then steps through 90 / 80 / 70% of itself:
  // a comparison row at the body role's 22–24 would go to 15–17. In a pitch deck it stays at type.body.min.pitch, 22; a
  // deck without a recipe keeps the old behaviour and goes under it.
  const squeezed = (recipe: string | undefined) => {
    const d = recipe ? applyOps(newDeck(), [{ op: "setTheme", preset: "cobalt", recipe }]) : { ok: true as const, deck: newDeck() };
    if (!d.ok) throw new Error("setup");
    const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component: "comparison", fit: { "left-#": 6 }, text: { "left-title": "자체 구축", "left-1": "6개월", "left-2": "수억 원", "right-title": "루트온", "right-1": "2주", "right-2": "500만 원" } }]);
    if (!r.ok) throw new Error(r.message);
    return size(walk(r.deck.slides[0].elements).map((x) => x.el), "left-1");
  };
  it("pitch: 22; no recipe: under 22", () => {
    expect(squeezed("pitch")).toBe(22);
    expect(squeezed(undefined)).toBeLessThan(22);
  });
});

describe("the scrim when contrast does not grow with it (r1b, in-app daylight × night-city photo)", () => {
  // daylight accent #0a62c2 on a dark cell #0e0f1d is 3.2:1 bare (passes 3:1); the dark text above it needs the light
  // scrim at ~0.73, where the accent drops to 2.9:1. The scrim must be dense enough that every run passes at it.
  it("an accent payoff over a dark part of the photo still clears 3:1 once the scrim is set for the dark text", async () => {
    const id = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    getAsset(id)!.grid = Array(64).fill("#0e0f1dff");
    const d = applyOps(newDeck(), [{ op: "setTheme", preset: "daylight", recipe: "launch" }]);
    if (!d.ok) throw new Error(d.message);
    const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "밤에도 환하면\n잠이 얕아집니다" }, images: { image: id } }]);
    if (!r.ok) throw new Error(r.message);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image")).toEqual([]);
  });
});
