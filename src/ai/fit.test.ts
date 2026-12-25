import { describe, expect, it } from "vitest";
import { newDeck, type Slide, type TextEl } from "../core/model";
import { walk } from "../core/tree";
import { applyOps } from "../core/ops";
import { prepareBatch } from "./batch";
import { fitInsert, prepareFitOps, type Measure } from "./fit";

// A fake layout: a text overflows while its first run is larger than `max[name]`; lines per `lines[name]`.
const fake = (max: Record<string, number>, lines: (name: string, size: number) => number = () => 1): Measure & { calls: number } => {
  const m = (async (slide: Slide, _t: unknown, ids: string[]) => {
    m.calls++;
    const els = walk(slide.elements).map((n) => n.el).filter((el) => ids.includes(el.id)) as TextEl[];
    const sz = (el: TextEl) => el.paragraphs[0].runs[0].size ?? 24;
    return { overflow: new Set(els.filter((el) => max[el.name] !== undefined && sz(el) > max[el.name]).map((el) => el.id)), lines: new Map(els.map((el) => [el.id, lines(el.name, sz(el))])) };
  }) as Measure & { calls: number };
  m.calls = 0;
  return m;
};
const op = { op: "insertComponent", slide: 0, component: "process", text: { "step-1": "가설", "step-2": "두 안 시험", "step-3": "결과" } };

it("leaves an insert that fits as given, measured once", async () => {
  const m = fake({});
  const r = await fitInsert(newDeck(), op, m);
  expect(r.op).toEqual(op);
  expect(r.notes).toEqual([]);
  expect(m.calls).toBe(1);
});

it("steps the overflowing family down until it fits, the same for the same input", async () => {
  const r = await fitInsert(newDeck(), op, fake({ "step-2": 30 }));
  expect(r.op.fit["step-#"]).toBeGreaterThan(0);
  expect(r.notes).toEqual([]);
  expect((await fitInsert(newDeck(), op, fake({ "step-2": 30 }))).op).toEqual(r.op);
});

it("names a slot that overflows even at the smallest size", async () => {
  const r = await fitInsert(newDeck(), op, fake({ "step-2": 1 }));
  expect(r.op.fit["step-#"]).toBe(6);
  expect(r.notes).toEqual(['slot "step-2" still overflows its box at the smallest size; shorten its text']);
});

it("keeps the unsqueezed insert when stepping does not even out a row", async () => {
  const r = await fitInsert(newDeck(), op, fake({}, (name) => (name === "step-2" ? 2 : 1)));
  expect(r.op.fit).toBeUndefined();
});

it("takes a step that evens out a row", async () => {
  // Step names sit in the title role (56, 48, 44): "두 안 시험" wraps above 48 here, so two steps mend the row. (With
  // descriptions the row already fills half the room, so the names do not grow into the statement role, r1b.)
  const described = { ...op, text: { ...op.text, "step-1-body": "가설을 세웁니다", "step-2-body": "두 안을 나란히 시험합니다", "step-3-body": "결과를 함께 봅니다" } };
  const r = await fitInsert(newDeck(), described, fake({}, (name, size) => (name === "step-2" && size > 48 ? 2 : 1)));
  expect(r.op.fit["step-#"]).toBeGreaterThan(0);
});

it("leaves the estimate when the text cannot be measured", async () => {
  const r = await fitInsert(newDeck(), op, async () => null);
  expect(r.op).toEqual(op);
  expect(r.notes[0]).toMatch(/not measured/);
});

it("prepares a batch with fitted ops; other ops untouched", async () => {
  // step-2 fits once stepped down (an insert that never fits is skipped: the describe below).
  const deck = newDeck(), batch = [{ op: "addSlide" }, { ...op, slide: 1 }];
  const r = await prepareFitOps(deck, prepareBatch(deck, batch).steps, fake({ "step-2": 30 }));
  expect(r.steps[0].op).toEqual({ op: "addSlide" });
  expect((r.steps[1].op as any).fit).toBeDefined();
  expect([r.notes, r.unfit, r.steps[1].skip]).toEqual([[], [], undefined]);
});

it("steps display text whose last line is one Korean word down when that mends it", async () => {
  const claim = { op: "insertComponent", slide: 0, component: "statement", text: { claim: "매출이 두 배가 됐습니다" } };
  const m: Measure = async (slide, _t, ids) => {
    const els = walk(slide.elements).map((n) => n.el).filter((el) => ids.includes(el.id)) as TextEl[];
    return { overflow: new Set(), lines: new Map(), orphans: new Set(els.filter((el) => el.name === "claim" && (el.paragraphs[0].runs[0].size ?? 24) > 80).map((el) => el.id)) };
  };
  expect((await fitInsert(newDeck(), claim, m)).op.fit).toEqual({ claim: 1 });
});

// r3 A1: an 18px line at line height 1.45 (26.1px) in a 24px box overflowed whatever its text; the note then said to
// shorten it. A single line too tall for its box is the box's: the note names the height one line needs (ceil 26.1 = 27).
it("tells a box too short for one line from text too long", async () => {
  const { lineTaller } = await import("./fit");
  const line = (h: number, lineHeight = 1.45) => ({ id: "e", name: "source", type: "text", x: 80, y: 664, w: 960, h, paragraphs: [{ lineHeight, runs: [{ text: "자료: 루트온 가격 정책", size: 18 }] }] }) as TextEl;
  expect(lineTaller(line(24))).toBe(27);
  expect(lineTaller(line(28))).toBeUndefined();
  expect(lineTaller(line(25))).toBe(27); // 26.1 > 25 + 1: the measure calls it overflowing
  expect(lineTaller(line(26))).toBeUndefined(); // within the measure's 1px slack
  expect(lineTaller({ ...line(24), paragraphs: [...line(24).paragraphs, ...line(24).paragraphs] })).toBeUndefined(); // two lines: the text's
});

// r3 A1: the note fitInsert gives for a slot that overflows on one line in a box too short for it. label-list's four
// described points in a keynote close up their rows past the room (a known limit): each description's box is 24px for a
// 28px line at 1.55 (43.4 → 44). The measure reports the overflow on one line; the note says the box, not the text.
it("names the box, not the text, when a one-line slot overflows a box shorter than its line", async () => {
  const d = applyOps(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }]);
  if (!d.ok) throw new Error(d.message);
  const list = { op: "insertComponent", slide: 0, component: "label-list", text: { heading: "아침 배차를 20분으로", ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`item-${i}`, "주문 데이터 연동"], [`item-${i}-body`, "기존 WMS에서 API로 연결"]])) } };
  const r = await fitInsert(d.deck, list, fake({ "item-1-body": 1 }));
  expect(r.notes[0]).toMatch(/^slot "item-1-body" overflows its box on one line: the box is shorter than one line of its type \(44px\), so shortening the text will not help/);
});

// Legacy sweep (keynote deck, slides 16–17): an insert whose text still did not fit after every step down was drawn
// with a note while a plain-* layout refused it. Every built-in now refuses it in prepareFitOps: skipped, its line in
// `unfit` (the fit notes), its slide in `empty`, and an op that needs a name it would have made in `after`.
describe("prepareFitOps refuses a built-in insert whose text still does not fit", () => {
  const keynote = () => { const d = applyOps(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }]); if (!d.ok) throw new Error(d.message); return d.deck; };
  // label-list's four described points in a keynote: each description's box is 24px for a 28px line at 1.55 (43.4 → 44).
  const list = { op: "insertComponent", slide: 0, component: "label-list", text: { heading: "아침 배차를 20분으로", ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`item-${i}`, "주문 데이터 연동"], [`item-${i}-body`, "기존 WMS에서 API로 연결"]])) } };
  it("label-list (keynote, four described items): a box shorter than one line, skipped with the box's note and no update to send", async () => {
    const deck = keynote(), batch = [list, { op: "update", target: "item-1-body", props: { h: 44 } }];
    const r = await prepareFitOps(deck, prepareBatch(deck, batch).steps, fake({ "item-1-body": 1 }));
    expect(r.steps.map((s) => s.skip)).toEqual([true, true]);
    expect(r.unfit).toEqual(['op[0] slide 1: insertComponent "label-list": slot "item-1-body" overflows its box on one line: the box is shorter than one line of its type (44px), so shortening the text will not help; give the layout fewer or shorter items so it has room']);
    expect([r.after, r.empty, r.notes]).toEqual([[1], [0], []]);
  });
  it("process: a slot that still overflows at the smallest size, skipped; the ops around it go ahead", async () => {
    const deck = newDeck(), batch = [{ op: "addSlide" }, { ...op, slide: 1 }];
    const r = await prepareFitOps(deck, prepareBatch(deck, batch).steps, fake({ "step-2": 1 }));
    expect(r.steps.map((s) => !!s.skip)).toEqual([false, true]);
    expect(r.unfit).toEqual(['op[1] slide 2: insertComponent "process": slot "step-2" still overflows its box at the smallest size; shorten its text']);
    expect(r.empty).toEqual([1]);
  });
  it("callout set at y 600: its panel (263 tall: to 863), heading (600 + 32, 141 tall: to 773) and body (from 789) end off the slide, skipped", async () => {
    const deck = newDeck(), batch = [{ op: "insertComponent", slide: 0, component: "callout", text: { heading: "짧은 제목", body: "설명" }, y: 600 }];
    const r = await prepareFitOps(deck, prepareBatch(deck, batch).steps, fake({}));
    expect(r.steps[0].skip).toBe(true);
    expect(r.unfit).toEqual([`op[0] slide 1: insertComponent "callout": ${["panel", "heading", "body"].map((s) => `slot "${s}" lies outside the slide (0..1280 × 0..720); give the layout fewer or shorter items so it has room`).join("; ")}`]);
  });
  it("bento (keynote, the legacy sweep's slide 16): its last tile's panel ends at y 571 + 151 = 722, off the slide, skipped", async () => {
    const T = "아침 배차 2시간을 20분으로 줄입니다", B = "기존 WMS에서 API로 연결";
    const bento = { op: "insertComponent", slide: 0, component: "bento", text: { "hero-title": T, "hero-body": "팀장 두 분이 매일 아침 엑셀로 배차를 짜는 시간", "tile-1-title": "주문 데이터 연동", "tile-1-body": B, "tile-2-title": "자동 배차·경로", "tile-2-body": B, "tile-3-title": "기사 앱 전송", "tile-3-body": B, "tile-4-title": "실시간 관제", "tile-4-body": B, title: T } };
    const deck = keynote(), r = await prepareFitOps(deck, prepareBatch(deck, [bento]).steps, fake({}));
    expect(r.steps[0].skip).toBe(true);
    expect(r.unfit).toEqual(['op[0] slide 1: insertComponent "bento": slot "tile-4" lies outside the slide (0..1280 × 0..720); give the layout fewer or shorter items so it has room']);
  });
  it("text not measured (fonts not ready) is not a refusal", async () => {
    const deck = keynote(), r = await prepareFitOps(deck, prepareBatch(deck, [list]).steps, async () => null);
    expect([r.steps[0].skip, r.unfit]).toEqual([undefined, []]);
    expect(r.notes[0]).toMatch(/^op\[0\] insertComponent "label-list": text not measured/);
  });
  it("a replace whose new text does not fit is skipped: the slide keeps the layout it had", async () => {
    const d = applyOps(keynote(), [{ ...list, text: { heading: "아침 배차", "item-1": "연동", "item-2": "배차" } }]);
    if (!d.ok) throw new Error(d.message);
    const r = await prepareFitOps(d.deck, prepareBatch(d.deck, [{ ...list, replace: "label-list" }]).steps, fake({ "item-1-body": 1 }));
    expect(r.steps[0].skip).toBe(true);
    expect(r.unfit).toHaveLength(1);
  });
});
