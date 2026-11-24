// @vitest-environment happy-dom
// Round 7 fixes (W4b, fix/r5-frictions): what the review of the round-6 fixes found. Examples from other trades (a ferry
// line, a dental clinic chain, a city library), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { mixLine } from "./outline";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const group = (d: Deck, slide = 0, i = 0) => d.slides[slide].elements[i] as GroupEl;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const textOf = (e: TextEl | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const top = (e: TextEl | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
/** Every slot a note says was left off is not drawn. */
const leftOffTrue = (d: Deck, n: string, slide = 0) => {
  const said = [...n.matchAll(/left off ((?:"[^"]+"(?:, )?)+)/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  for (const s of said) expect(named(d, s, slide), `"${s}" said left off but drawn`).toBeUndefined();
  return said;
};

const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const HERO = { number: "3,000", caption: "한 해 운항 횟수" };
const CMP = { "left-title": "① 순차 확대", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "left-3": "예산 나눠 집행", "right-title": "② 동시 확대", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가", "right-3": "예산 한 번에" };

describe("r7 finding 1: \"none\" follows a slot's aliases, and an alias's words clear a recorded none", () => {
  it("source:none on a hero-stat leaves its footnote off and says so truthfully", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { ...HERO, source: "자료: 항만청" } }]).deck;
    expect(textOf(named(d, "footnote"))).toBe("자료: 항만청");
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { source: "none" } }]);
    expect(named(r.deck, "footnote")).toBeUndefined();
    expect(leftOffTrue(r.deck, notes(r))).toContain("footnote");
    expect(notes(r)).not.toMatch(/keeping[^;]*"footnote"/);
    expect(group(r.deck).component?.options).toEqual({ footnote: "none" });
  });
  it("credit:none on image-full leaves its label off", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "아침 첫 배가 떠나는 부두", credit: "사진: 항만 사진팀" } }]).deck;
    expect(named(d, "label")).toBeDefined();
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "image-full", replace: "image-full", text: { credit: "none" } }]);
    expect(named(r.deck, "label")).toBeUndefined();
    expect(leftOffTrue(r.deck, notes(r))).toContain("label");
  });
  it("left-body:none on a comparison leaves every left row off, or fails; it never claims a removal it did not make", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "comparison", text: CMP }]).deck;
    const r = applyOps(d, [{ op: "insertComponent", slide: 0, component: "comparison", replace: "comparison", text: { "left-body": "none" } }]);
    if (r.ok) { for (const s of ["left-1", "left-2", "left-3"]) expect(named(r.deck, s)).toBeUndefined(); leftOffTrue(r.deck, notes(r)); }
    else expect(r.message).toMatch(/left-1/);
    const r3 = ok(d, [{ op: "insertComponent", slide: 0, component: "comparison", replace: "comparison", text: { "left-body": "분기마다 한 곳\n인력 그대로" } }]);
    expect(named(r3.deck, "left-3")).toBeUndefined();
    expect(textOf(named(r3.deck, "left-2"))).toBe("인력 그대로");
  });
  it("words given through an alias bring back a slot an earlier call left off (footnote, before-note, left-3)", () => {
    const h = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "hero-stat", text: { ...HERO, footnote: "자료: 항만청" } },
      { op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { footnote: "none" } },
    ]).deck;
    const h2 = ok(h, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { source: "자료: 해운조합 집계" } }]);
    expect(textOf(named(h2.deck, "footnote"))).toBe("자료: 해운조합 집계");
    expect(notes(h2)).not.toMatch(/left off/);
    expect(group(h2.deck).component?.options.footnote).toBeUndefined();
    expect(lint(h2.deck, "missing-source")).toEqual([]);

    const BA = { title: "재고 대사에 드는 시간", before: "3일", "before-note": "손으로 맞추던 대사", after: "1시간", "after-note": "자동 대사" };
    const b = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "before-after", text: BA },
      { op: "insertComponent", slide: 0, component: "before-after", replace: "before-after", text: { "before-note": "none" } },
    ]).deck;
    expect(named(b, "before-note")).toBeUndefined();
    const b2 = ok(b, [{ op: "insertComponent", slide: 0, component: "before-after", replace: "before-after", text: { before: "4일\n손으로 맞추던 재고 대사" } }]).deck;
    expect(textOf(named(b2, "before-note"))).toBe("손으로 맞추던 재고 대사");
    expect(textOf(named(b2, "before"))).toBe("4일");

    const c = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "comparison", text: CMP },
      { op: "insertComponent", slide: 0, component: "comparison", replace: "comparison", text: { "left-3": "none" } },
    ]).deck;
    expect(named(c, "left-3")).toBeUndefined();
    const c2 = ok(c, [{ op: "insertComponent", slide: 0, component: "comparison", replace: "comparison", text: { "left-body": "가\n나\n다" } }]).deck;
    expect(textOf(named(c2, "left-3"))).toBe("다");
  });
});

describe("r7 finding 13: \"none\" on a slot the layout does not have is refused", () => {
  it("bogus:none gives the usual no-such-slot error", () => {
    const r = applyOps(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { ...HERO, bogus: "none" } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/has no text slot 'bogus'/);
  });
});

describe("r7 finding 2: a replace of a block that shares a report page's body area shares it again", () => {
  it("the grid stays over the bullets, with no overlap", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", y: 244, h: 388, text: { "metric-1": "38%", "label-1": "a", "metric-2": "2.1만", "label-2": "b", "metric-3": "18만", "label-3": "c" } },
      { op: "insertComponent", slide: 0, component: "report-page", text: { title: "분원별 실적", headline: "세 분원 모두 늘었습니다", body: "강남 +12%\n분당 +9%\n수원 +3%", source: "자료: 진료 집계" } },
    ]).deck;
    const body0 = named(d, "body")!;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-1": "매출" } }]);
    const grid = r.deck.slides[0].elements.find((e) => e.name === "metric-grid") as GroupEl, body = named(r.deck, "body")!;
    const gridEnd = Math.max(...walk(grid.children).map((n) => n.el).filter((e) => e.type !== "group" && e.y < 620).map((e) => e.y + e.h));
    expect(gridEnd).toBeLessThanOrEqual(body.y);
    expect(body.y).toBe(body0.y);
    expect(lint(r.deck, "text-overlap")).toEqual([]);
    expect(notes(r)).not.toMatch(/its box kept from its earlier calls/);
  });
});

describe("r7 finding 3: a replace lands where the first call drew the block", () => {
  it("a table given y 100 h 532 under its title keeps 169–632 on a replace that adds a row, and never runs into the foot band", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 100, h: 532, text: { title: "정시율", table: TABLE } }]).deck;
    const t0 = els(d).find((e) => e.type === "table")!;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { table: `${TABLE}\n밤 배\t80%\t적음` } }]);
    const t = els(r.deck).find((e) => e.type === "table")!;
    expect(t.y).toBe(t0.y);
    expect(t.y + t.h).toBeLessThanOrEqual(632);
    expect(notes(r)).not.toMatch(/y \d+–(6[4-9]\d|7\d\d)\)/);
  });
  it("a box past the body area's end is said", () => {
    const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 440, text: { table: TABLE } }]);
    expect(notes(r)).toMatch(/past the body area's end \(y 632\)/);
  });
});

describe("r7 finding 4: y without h under a title never starts above the title's end", () => {
  const blockTop = (d: Deck) => Math.min(...els(d).filter((e) => e.type !== "group" && e.name !== "title" && e.y < 620).map((e) => e.y));
  const titleEnd = (d: Deck) => { const t = named(d, "title")!; return t.y + t.h; };
  it("table-clean, spec-list (two-line title) and chart-pair", () => {
    const t = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 120, text: { title: "세 운항편의 정시율이 모두 목표를 넘었습니다", table: TABLE } }]);
    expect(blockTop(t.deck)).toBeGreaterThanOrEqual(titleEnd(t.deck));
    expect(lint(t.deck, "text-overlap")).toEqual([]);
    expect(notes(t)).toMatch(/is above the end of its title/);
    const s = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "spec-list", y: 170, text: { title: "섬마을 세 항로의 새 시간표가 정시 출항률과 대기 시간을 함께 바꿉니다", "key-1": "첫 배", "value-1": "오전 6시 10분", "key-2": "막배", "value-2": "오후 9시 40분", "key-3": "배차", "value-3": "40분마다" } }]).deck;
    expect(blockTop(s)).toBeGreaterThanOrEqual(titleEnd(s));
    expect(lint(s, "text-overlap")).toEqual([]);
    const c = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", y: 120, text: { title: "두 항로의 이용객", "chart-1": "구분\t값\n봄\t3\n여름\t5", "chart-2": "구분\t값\n봄\t4\n여름\t6" } }]).deck;
    expect(blockTop(c)).toBeGreaterThanOrEqual(titleEnd(c));
  });
  it("a block with no title of its own given y over the slide's title starts under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 77, paragraphs: [{ runs: [{ text: "세 운항편의 정시율", size: 56 }] }] } },
      { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } },
    ]);
    const t = els(d.deck).find((e) => e.type === "table")!;
    expect(t.y).toBeGreaterThanOrEqual(141);
    expect(notes(d)).toMatch(/above the end of the slide's title/);
  });
});

describe("r7 finding 5: a before-after's sentence side does not set the figures' size", () => {
  it("one figure and one sentence record no figure role; a later figure pair draws as a fresh one", () => {
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: { title: "부도율", before: "12%", after: "4%" } }]).deck;
    const r = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "before-after", text: { title: "재고 대사", before: "3일", after: "실시간" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "before-after", text: { title: "부도율", before: "12%", after: "4%" } },
    ]);
    expect(top(named(r.deck, "after", 1))).toBe(top(named(fresh, "after")));
    expect(notes(r)).not.toMatch(/held at/);
    expect(lint(r.deck, "role-size")).toEqual([]);
  });
});

describe("r7 finding 6: bar-compare's own layout gives no near-align finding", () => {
  // A small seeded generator: the same fills on every run.
  const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const NAMES = ["작년", "올해", "2세대 모델", "A", "섬 항로 정기선", "첫 배", "막배 연장 운항 시범 노선", "B안"];
  const VALUES = ["40%", "1.2억", "3", "250명", "0", "-12%", "1,284,000원", "9.5시간", "2배"];
  const BARS = ["99", "100", "250", "0", "-5", "1", "40", "1000", "3.5"];
  for (const [preset, recipe] of [["cobalt", "pitch"], ["daylight", "keynote"], ["ledger", "report"]]) {
    it(`${recipe}: 150 fills, no near-align`, () => {
      const r = rng(recipe.length * 7919), pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      const found: string[] = [];
      let drawn = 0;
      for (let k = 0; k < 150; k++) {
        const n = 2 + Math.floor(r() * 3), text: Record<string, string> = { title: "섬 항로 이용객" };
        for (let i = 1; i <= n; i++) Object.assign(text, { [`name-${i}`]: pick(NAMES), [`value-${i}`]: pick(VALUES), [`bar-${i}`]: pick(BARS) }, r() < 0.2 ? { [`sub-${i}`]: "정기선" } : {});
        if (r() < 0.3) text.focus = String(1 + Math.floor(r() * n));
        if (r() < 0.3) text.source = "자료: 해운조합 집계";
        const res = applyOps(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "bar-compare", text }]);
        if (!res.ok) continue;
        drawn++;
        for (const f of lint(res.deck, "near-align")) found.push(`${JSON.stringify(text)}: ${f.message}`);
      }
      expect(found).toEqual([]);
      expect(drawn).toBeGreaterThan(120);
    });
  }
  it("the review's fill: values clear of their fills", () => {
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "bar-compare", text: { title: "섬 항로 이용객", "name-1": "작년", "value-1": "40%", "bar-1": "99", "name-2": "2세대 모델", "value-2": "1.2억", "bar-2": "100", "name-3": "작년", "value-3": "40%", "bar-3": "250" } }]).deck;
    expect(lint(d, "near-align")).toEqual([]);
  });
});

describe("r7 finding 7: a resize updates the recorded width", () => {
  const G = { "metric-1": "96%", "label-1": "아침 첫 배", "metric-2": "88%", "label-2": "오후 배" };
  it("update w without scaleText: the replace keeps the new width", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", w: 560, text: G }, { op: "update", target: "metric-grid", slide: 0, props: { x: 80, w: 1120 } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-2": "오후 배(물때)" } }]);
    expect(group(r.deck).w).toBeGreaterThan(1000);
    expect(notes(r)).not.toMatch(/w 560/);
  });
  it("scaleText back to the design's width leaves no width in the record, so the deck hold applies again", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: G },
      { op: "update", target: "metric-grid", slide: 0, props: { w: 560, scaleText: true } },
    ]).deck;
    const w = group(d).w * 2;
    const back = ok(d, [{ op: "update", target: "metric-grid", slide: 0, props: { w, scaleText: true } }]).deck;
    expect(group(back).component?.box?.w).toBeUndefined();
    expect(group(back).component?.scale).toBeUndefined();
  });
});

describe("r7 finding 8: a metric-grid-4 drawing three numbers shares the three-across role", () => {
  it("held at the deck's three-number size and compared by lint", () => {
    const r = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "142.5억", "label-1": "매출", "metric-2": "2.1만", "label-2": "환자", "metric-3": "18.3만", "label-3": "객단가" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid-4", text: { "metric-1": "38%", "label-1": "분당", "metric-2": "12%", "label-2": "강남", "metric-3": "9%", "label-3": "수원" } },
    ]);
    expect(top(named(r.deck, "metric-1", 1))).toBe(top(named(r.deck, "metric-1", 0)));
    expect(notes(r)).toMatch(/held at/);
  });
});

describe("r7 finding 9: comparison's rows step up no further than the drawn title allows", () => {
  it("a long title stepped down keeps the rows a focal step under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "comparison", text: { title: "섬마을 세 항로가 올해 모두 정시 출항률 목표를 넘겼고 평균 대기 시간도 줄어 내년에는 항로를 두 개 더 열 계획입니다", "left-title": "① 순차", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "right-title": "② 동시", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가" } }]).deck;
    expect(top(named(d, "left-1"))).toBeLessThanOrEqual(24);
  });
});

describe("r7 finding 10: the mix line's close", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const COVER: [string, Record<string, string>] = ["cover", { title: "섬마을 항로 개편" }];
  const ST: [string, Record<string, string>] = ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }];
  const TB: [string, Record<string, string>] = ["table-clean", { title: "운항편별 정시율", table: TABLE }];
  const HS: [string, Record<string, string>] = ["hero-stat", HERO];
  const CL: [string, Record<string, string>] = ["closing", { message: "새 시간표 시행을 승인해 주십시오" }];
  it("a close made by a replace into a statement's group is the close", () => {
    const d = deckOf([COVER, ST, TB, HS, ST, TB]);
    const r = ok(d, [{ op: "insertComponent", slide: 4, component: "closing", replace: "statement", text: { message: "새 시간표 시행을 승인해 주십시오" } }]).deck;
    expect(r.slides[4].elements[0].name).toBe("statement");
    expect(mixLine(r)).toMatch(/^Mix of 3 slides/);
    expect(mixLine(r)).toMatch(/an appendix \(not presented, outside the mix\): slide 6$/);
  });
  it("a close on slide 2 does not empty the line", () => {
    const m = mixLine(deckOf([COVER, CL, TB, TB, TB, TB]));
    expect(m).not.toBe("");
    expect(m).toMatch(/slide 2/);
    expect(m).toMatch(/3, 4, 5, 6/);
  });
  it("a thanks / Q&A slide after the close is not called an appendix", () => {
    const m = mixLine(deckOf([COVER, ST, TB, HS, CL, ["statement", { claim: "감사합니다", support: "Q&A" }]]));
    expect(m).not.toMatch(/appendix/);
    expect(m).toMatch(/slide 6/);
  });
  it("an earlier closing slide is not counted as evidence", () => {
    const m = mixLine(deckOf([COVER, ST, CL, TB, HS, ["closing-line", { line: "고맙습니다" }]]));
    expect(m).toMatch(/^Mix of 3 slides/);
    expect(m).toMatch(/evidence 0\.67 \(aim [\d.]+\): table-clean, hero-stat;/);
    expect(m).toMatch(/an earlier closing slide \(outside the mix; the close is the last one, slide 6\): slide 3/);
  });
});

describe("r7 finding 11: w with y and h keeps the box", () => {
  it("a narrow table given the body area starts at its box's top", () => {
    const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, w: 560, text: { title: "정시율", table: TABLE } }]);
    const t = els(r.deck).find((e) => e.type === "table")!;
    expect(t.y).toBe(244);
    expect(t.y + t.h).toBeLessThanOrEqual(633);
  });
  it("after update w + scaleText, a replace's note gives the top it draws at", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "정시율", table: TABLE } },
      { op: "update", target: "table-clean", slide: 0, props: { w: 560, scaleText: true } },
    ]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { title: "운항편별 정시율" } }]);
    const t = els(r.deck).find((e) => e.type === "table")!;
    const said = /starts at y (\d+)/.exec(notes(r))?.[1] ?? /\(y (\d+)–\d+\)/.exec(notes(r))?.[1];
    expect(said).toBeDefined();
    expect(Math.abs(t.y - Number(said))).toBeLessThanOrEqual(1);
  });
});

describe("r7 finding 12: the insertComponent tool text", () => {
  it("no longer says short text is centred under the title, and says what none does plainly", async () => {
    const { readFileSync } = await import("node:fs");
    const tools = readFileSync("src/ai/tools.ts", "utf8");
    expect(tools).not.toMatch(/centred under the title/);
    expect(tools).not.toMatch(/stays off through later replaces — the way to add a slot/);
  });
});

describe("r7 extra: a before-after set as sentences gives no near-align of its own", () => {
  it("the arrow sits on the heads' top when the panel's middle is a few px off it", () => {
    const found: string[] = [];
    for (const [p, r] of [["cobalt", "pitch"], ["daylight", "keynote"], ["ledger", "report"]]) for (const [b, a] of [["3일", "실시간"], ["예전엔 손으로 맞췄습니다", "지금은 자동입니다"], ["12%", "4%"]]) {
      const d = ok(deckFor(p, r), [{ op: "insertComponent", slide: 0, component: "before-after", text: { title: "재고 대사", before: b, after: a } }]).deck;
      found.push(...lint(d, "near-align").map((f) => `${p} ${b}/${a}: ${f.message}`));
    }
    expect(found).toEqual([]);
  });
});
