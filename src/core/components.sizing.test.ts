// Component sizing in talk and show decks, each case worked by hand from the kb (type-scale.json, written out here on
// purpose, no constant imported): a short row grows until it fills 0.6 of the 448px room under the title, stopping at
// the first size that does; reading floors hold in shown decks; one role at one size across slides; row layouts under a
// title; charts on a stage or a TV. Expected values are worked out in the comments (caption: show and talk 16–18px,
// read 14, Hangul line height 1.45). Titles keep their round ids (r3 B12, …).
import { describe, expect, it } from "vitest";
import { KB_RECIPES } from "../kb";
import { newDeck, type Element, type TextEl, type Deck } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { els, named } from "./fixtures/deck";

const insert = (recipe: string, component: string, text: Record<string, string>) => {
  const d = applyOps(newDeck(), [{ op: "setTheme", preset: KB_RECIPES.find((r) => r.id === recipe)!.themes[0], recipe }]);
  if (!d.ok) throw new Error(d.message);
  const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component, text }]);
  if (!r.ok) throw new Error(r.message);
  return walk(r.deck.slides[0].elements).map((x) => x.el);
};
const size = (els: Element[], name: string) => Math.max(...(els.find((e) => e.name === name) as TextEl).paragraphs[0].runs.map((r) => r.size ?? 0));
const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]);
const run = (e: Element | undefined) => (e as TextEl).paragraphs[0].runs[0];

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

describe("r3 A6: focus-list without a figure starts at the margin when it reaches across", () => {
  it("tester A's four lines (keynote): x 80, not 216; a short list stays optically centred", () => {
    const items = { "item-1": "아래로만 비추는 갓 씌운 등", "item-2": "따뜻한 색, 3000K 이하", "item-3": "필요한 만큼만 밝게", "item-4": "필요한 시간에만 켜기", focus: "1" };
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "focus-list", text: items }]);
    for (const i of [1, 2, 3, 4]) expect(named(d, `item-${i}`)!.x).toBe(80);
    // "주문 연동" … at the statement size end near x 600 from the margin, short of 55% of 1280 (704): centred on the slide.
    const short = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "focus-list", text: { "item-1": "주문 데이터 연동", "item-2": "자동 배차·경로", "item-3": "기사 앱 전송", "item-4": "실시간 관제" } }]);
    expect(named(short, "item-1")!.x).toBeGreaterThan(80);
  });
});

describe("r3 A10: team-list takes the six people layouts.md documents", () => {
  it("name-4..6 insert (two rows of three), no longer 'has no text slot'", () => {
    const text = Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((i) => [[`name-${i}`, `이름 ${i} · 역할`], [`credential-${i}`, "물류 스타트업 7년"]]));
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "team-list", text }]);
    const ys = [1, 2, 3, 4, 5, 6].map((i) => named(d, `name-${i}`)!.y);
    expect(new Set(ys.slice(0, 3)).size).toBe(1);
    expect(ys[3]).toBeGreaterThan(ys[0]);
  });
});

describe("r3 B11: a content title over a row of parallel items is a legitimate structure (lint)", () => {
  const steps = { "step-1": "바깥 등 살피기", "step-2": "안 쓰는 불 끄기", "step-3": "눈부신 등 알리기" };
  const titled = (size: number) => ({ op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 72, paragraphs: [{ lineHeight: 1.3, runs: [{ text: "우리 동네에서", size, font: "heading" }] }] } });
  const hierarchy = (d: Deck) => lintDeck(d).filter((w) => /^(weak-hierarchy|focal-size)$/.test(w.rule)).map((w) => `${d.slides.findIndex((s) => s.id === w.slide) + 1}: ${w.rule} ${w.message.slice(0, 60)}`);
  for (const size of [52, 32]) it(`keynote: a ${size}px title over a process and its step run raises nothing`, () => {
    // Tester A: 52px over 48px names drew "1.08×" on the step slides (the other steps dimmed, so the lit one stood alone),
    // 32px "1.5×" the other way round. Three steps are one row: its lit step is not a level under the title.
    const d = ok(deckFor("night", "keynote"), [{ op: "addSlide" }, titled(size), { op: "insertComponent", slide: 0, component: "process", text: steps }, { op: "addSlide" }]);
    const run = ok(d, [{ op: "stepRun", slide: 0, steps: [1, 2, 3].map((i) => ({ focus: [`num-${i}`, `track-${i}`, `step-${i}`] })) }]);
    // The run dims the other steps on every slide (opacity at most emphasis.dimOpacity.max).
    expect(walk(run.slides[1].elements).find((n) => n.el.name === "step-1")!.el.opacity).toBeLessThan(0.5);
    expect(hierarchy(run)).toEqual([]);
  });
  it("with no title the same row raises nothing either (it already passed; now for the same reason)", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "addSlide" }, { op: "insertComponent", slide: 0, component: "process", text: steps }, { op: "addSlide" }]);
    expect(hierarchy(d)).toEqual([]);
  });
});

describe("r3 B11: row layouts take their own title and fill the stage below it", () => {
  it("keynote process with a title: title 52px at y 64, numerals at most 1.6× the names, the row reaching the balance line", () => {
    // Title: show Hangul title role 44–52, one line → 52 × 1.3 = 67.6 → 68 + 4 = 72 tall. Names 48 on one line in 352px;
    // their numerals round(48 × 1.5 / 8) × 8 = 72. r5 W4 (A26): numerals grown to the display role's largest (120)
    // outweighed the three actions, so they stay counters (at most 1.6× the names); r6 (A21–24): the row filled too little
    // of the stage, so the steps go down it, the last past the balance line (y 504).
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "우리 동네에서", "step-1": "바깥 등 살피기", "step-2": "안 쓰는 불 끄기", "step-3": "눈부신 등 알리기" } }]);
    const t = named(d, "title")!;
    expect([t.y, t.h, run(t).size]).toEqual([64, 72, 52]);
    expect(run(named(d, "num-1")).size).toBeLessThanOrEqual(1.6 * run(named(d, "step-1")).size!);
    const step = named(d, "step-3")!;
    expect(step.y + step.h).toBeGreaterThanOrEqual(504);
    expect(named(d, "num-1")!.y).toBeGreaterThanOrEqual(64 + 72 + 32);
  });
  for (const c of ["metric-grid", "timeline-years", "focus-list"]) it(`${c} draws the title it is given at y 64 and its block under it`, () => {
    const text: Record<string, Record<string, string>> = {
      "metric-grid": { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "주행", "metric-3": "1.1억 원", "label-3": "유류비" },
      "timeline-years": { "year-1": "1–2주", "event-1": "연동", "year-2": "3–6주", "event-2": "파일럿", "year-3": "7–8주", "event-3": "평가" },
      "focus-list": { "item-1": "아래로만 비추는 갓 씌운 등", "item-2": "따뜻한 색, 3000K 이하", "item-3": "필요한 만큼만 밝게" },
    };
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: c, text: { title: "개선의 출발점은 정시율·주행거리·유류비", ...text[c] } }]);
    const t = named(d, "title")!;
    expect(t.y).toBe(64);
    const rest = els(d).filter((e) => e.type !== "group" && e.name !== "title" && e.name !== "source");
    expect(Math.min(...rest.map((e) => e.y))).toBeGreaterThanOrEqual(t.y + t.h);
  });
});

describe("r3 B12: one role at one size across slides", () => {
  const C5 = { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "차량당 하루 평균 주행", "metric-3": "1.1억 원", "label-3": "월 유류비 (약)" };
  const C12 = { "metric-1": "12명", "label-1": "물류 스타트업 출신 팀", "metric-2": "31곳", "label-2": "고객사", "metric-3": "94%", "label-3": "재계약률" };
  const deck3 = (size?: string) => ok(deckFor("cobalt", "pitch"), [{ op: "addSlide" }, { op: "addSlide" },
    { op: "insertComponent", slide: 0, component: "metric-grid", text: C5 },
    { op: "insertComponent", slide: 1, component: "metric-grid", text: { ...C12, ...(size && { size }) } },
    { op: "insertComponent", slide: 2, component: "metric-grid-2", text: { "metric-1": "87%", "label-1": "지금", "metric-2": "94%", "label-2": "도입 후", ...(size && { size }) } }]);
  const sizes = (d: Deck) => [0, 1, 2].map((i) => run(named(d, "metric-1", i)).size);
  it("tester C's grids set their numbers as large as each allows; lint warns (not info) and names the tightest size", () => {
    // r5 C5: a later insert is held at the size the role has in the deck; a size above what fits lets each set its own.
    const d = deck3("999"), [a, b] = sizes(d) as number[];
    expect(b).toBeGreaterThan(a * 1.1);
    const w = lintDeck(d).filter((x) => x.rule === "role-size");
    // r5 B14: one finding on each slide that is off (2 and 3), none on slide 1.
    expect(w.map((x) => d.slides.findIndex((s) => s.id === x.slide))).toEqual([1, 2]);
    expect(w[0].message).toMatch(new RegExp(`^metric-grid "metric-#" is ${b}px here and ${a}px on slide 1.*hold it at one size \\(the tightest is ${a}px, slide 1\\): re-run it with "size":"${a}"`));
  });
  it("size caps the numbers: the same deck held at the tightest slide's size reads as one, and lint is quiet", () => {
    const a = sizes(deck3())[0]!, d = deck3(String(a));
    expect(sizes(d)).toEqual([a, a, a]);
    expect(lintDeck(d).filter((x) => x.rule === "role-size")).toEqual([]);
  });
  it("size caps hero-stat's number and a statement's claim", () => {
    const h = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "30%", caption: "버려지는 조명", size: "160" } }]);
    expect(run(named(h, "number")).size).toBe(160);
    const s = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "불을 끄면\n하늘이 돌아온다", size: "64" } }]);
    expect(run(named(s, "claim")).size).toBe(64);
  });
});

describe("r3 B14: statement-center's accent, and where statements centre", () => {
  const claim = "다른 공해와 달리\n불을 끄면 하늘이 돌아온다";
  const colours = (d: Deck) => named(d, "claim")!.paragraphs.map((p) => p.runs[0].color ?? "text");
  it("default: the second line in the accent; accent 0 none, accent 1 the first", () => {
    const at = (accent?: string) => colours(ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim, ...(accent !== undefined && { accent }) } }]));
    expect(at()).toEqual(["text", "accent1"]);
    expect(at("0")).toEqual(["text", "text"]);
    expect(at("none")).toEqual(["text", "text"]);
    expect(at("1")).toEqual(["accent1", "text"]);
  });
  it("a short statement is centred in a pitch deck too (the skill now says so), a long one left", () => {
    const d = (c: string) => named(ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "statement", text: { claim: c } }]), "claim")!.paragraphs[0].align;
    expect(d("차량 64대가 하루 3,200건을 배송합니다")).toBe("center");
    expect(d("팀장 두 분이 매일 아침 엑셀로 두 시간씩 배차를 짜고 늦은 배송은 전화로 따로 알립니다") ?? "left").toBe("left");
  });
});

describe("r3 B13: charts on a stage or a TV", () => {
  const chart = (d: Deck) => els(d).find((e) => e.type === "chart") as import("./model").ChartEl;
  it("C16 (pitch): two bars read at 28px (r7 C10: a step over the talk reading floor), both labelled, no unlabelled grid", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { chart: "구분\t정시 배송률\n지금\t87\n도입 후 (예상)\t94", takeaway: "고객 3곳 평균 개선 폭 +7%p를 적용한 예상치", source: "자료: 한결리빙 물류팀 제공" } }]);
    const c = chart(d);
    expect([c.fontSize, c.labels, c.axis]).toEqual([28, true, "none"]);
  });
  it("A11 (keynote): three bars all labelled at 36px (r7 C10: a step over the show reading floor); an added chart of six keeps the recipe's focus labels", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { chart: "시점\t밝기\n지금\t1\n8년 뒤\t2\n16년 뒤\t4", takeaway: "8년이면 두 배" } }]);
    expect([chart(d).fontSize, chart(d).labels, chart(d).axis]).toEqual([36, true, "none"]);
    const six = ok(deckFor("night", "keynote"), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a", "b", "c", "d", "e", "f"], series: [{ name: "x", values: [1, 2, 3, 4, 5, 6] }] } }]);
    expect([chart(six).labels, chart(six).fontSize]).toEqual(["focus", 28]);
  });
  it("lint chart-axis agrees: a labelled few-bar pitch chart without a grid raises nothing", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["지금", "도입 후"], series: [{ name: "정시율", values: [87, 94] }] } }]);
    expect(chart(d).axis).toBe("none");
    expect(lintDeck(d).filter((w) => w.rule === "chart-axis")).toEqual([]);
  });
});
