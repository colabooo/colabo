// @vitest-environment happy-dom
// Round 8 fixes (W4c, fix/r5-frictions): what the second review of the round-7 fixes found. Examples from other trades
// (a ferry line, a dental clinic chain, a city library), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type GroupEl, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { mixLine } from "./outline";
import { copyOps } from "../editor/clipboard";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
const tables = (d: Deck, slide = 0) => els(d, slide).filter((e): e is TableEl => e.type === "table");

const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const ROW = "\n밤 배\t80%\t승객 적음";
const SPEC = { "key-1": "첫 배", "value-1": "오전 6시 10분", "key-2": "막배", "value-2": "오후 9시 40분", "key-3": "배차", "value-3": "40분마다" };
const slideTitle = (x: number, y: number, w: number, h: number) => ({ op: "add", slide: 0, element: { type: "text", name: "title", x, y, w, h, paragraphs: [{ runs: [{ text: "세 운항편의 정시율이 모두 목표를 넘었습니다", size: 48 }] }] } });

describe("r8 N1: the slide-title clamp looks at where the title is, and never pushes a block off or squashes it", () => {
  it("a title beside the block (no horizontal overlap) does not move a table or a spec list", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 400, 300), { op: "insertComponent", slide: 0, component: "table-clean", x: 560, y: 64, w: 640, h: 568, text: { table: TABLE } }]);
    expect(notes(t)).not.toMatch(/slide's title/);
    expect(tables(t.deck)[0].y).toBeLessThan(80);
    const s = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 400, 300), { op: "insertComponent", slide: 0, component: "spec-list", x: 560, y: 100, w: 640, text: SPEC }]);
    expect(notes(s)).not.toMatch(/slide's title/);
    expect(Math.min(...els(s.deck).filter((e) => e.type !== "group" && e.name !== "title").map((e) => e.y))).toBeLessThan(120);
  });
  it("a title below the block's y does not move it (r6: the table was drawn at 668–929, off the slide)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 560, 1120, 80), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    expect(notes(t)).not.toMatch(/slide's title/);
    const tb = tables(t.deck)[0];
    expect(tb.y).toBeLessThan(120);
    expect(tb.y + tb.h).toBeLessThanOrEqual(720);
  });
  it("a title above the block that leaves no room for it keeps the given y and says so (y alone)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 540), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    const tb = tables(t.deck)[0];
    expect(tb.y + tb.h).toBeLessThanOrEqual(720);
    expect(tb.y).toBeLessThan(120);
    expect(notes(t)).toMatch(/does not fit under it|no room under it/);
    expect(notes(t)).toMatch(/stays at y 100/);
  });
  it("a title above the block that would squash its box past fitting keeps the box given and says so (y and h)", () => {
    const t = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 440), { op: "insertComponent", slide: 0, component: "table-clean", y: 64, h: 568, text: { table: `${TABLE}${ROW}` } }]);
    const tb = tables(t.deck)[0];
    expect(tb.y + tb.h).toBeLessThanOrEqual(633);
    expect(tb.y).toBeLessThan(80);
    expect(notes(t)).toMatch(/stays at y 64/);
    expect(notes(t)).not.toMatch(/starts at y 5\d\d/);
  });
  it("a title over the block with room under it still moves the block under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 77), { op: "insertComponent", slide: 0, component: "table-clean", y: 100, text: { table: TABLE } }]);
    expect(tables(d.deck)[0].y).toBeGreaterThanOrEqual(141);
    expect(notes(d)).toMatch(/above the end of the slide's title/);
    const b = ok(deckFor("cobalt", "pitch"), [slideTitle(80, 64, 1120, 77), { op: "insertComponent", slide: 0, component: "table-clean", y: 64, h: 568, text: { table: TABLE } }]);
    expect(tables(b.deck)[0].y).toBeGreaterThanOrEqual(141);
    expect(lint(b.deck, "text-overlap")).toEqual([]);
  });
});

describe("r8 N2: a group moved since its record was written replaces where it is now", () => {
  const base = () => ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 100, h: 200, w: 560, text: { table: TABLE } }]).deck;
  const copied = (dx: number, dy: number) => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const c = ok(d, copyOps(d.slides[0], [g], dx, dy));
    return { deck: c.deck, copy: c.created[0] };
  };
  it("a copy pasted 300px lower (copyOps) stays there on its first replace", () => {
    const { deck, copy } = copied(0, 300);
    const before = tables(deck).map((t) => t.y).sort((a, b) => a - b);
    expect(before[1]).toBeGreaterThan(390);
    const r = ok(deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    const t = walk(g.children).map((n) => n.el).find((e) => e.type === "table")!;
    expect(t.y).toBeGreaterThan(390);
    expect(lint(r.deck, "text-overlap")).toEqual([]);
    expect(notes(r)).not.toMatch(/y 100/);
  });
  it("a copy moved right keeps its x, and the note claims no x it did not keep", () => {
    const { deck, copy } = copied(600, 0);
    const r = ok(deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(Math.round(g.x)).toBeGreaterThanOrEqual(670);
    expect(notes(r)).not.toMatch(/x 80\b/);
    expect(notes(r)).toMatch(/x 680/);
  });
  it("a group moved by update and a copy moved after it keep their place too", () => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const m = ok(d, [{ op: "update", target: g.id, props: { y: g.y + 260 } }]).deck;
    const r = ok(m, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBeGreaterThan(350);
    const { deck, copy } = copied(0, 300);
    const cg = deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    const m2 = ok(deck, [{ op: "update", target: copy, props: { x: cg.x + 40 } }]).deck;
    const r2 = ok(m2, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const g2 = r2.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(walk(g2.children).map((n) => n.el).find((e) => e.type === "table")!.y).toBeGreaterThan(390);
  });
  it("a copy of a table whose rows the app grew after the insert (real-layout refit) moves its box with it, and an unmoved one keeps it", () => {
    // The app measures the inserted table with its fonts and grows rows to their text (drawn 202 for a 200 box): the
    // body's height changes after the record was written, its top-left corner does not.
    const d = structuredClone(base()), g = d.slides[0].elements[0] as GroupEl, t = g.children.find((e) => e.type === "table") as TableEl;
    t.rows = [...t.rows.slice(0, -1), t.rows.at(-1)! + 2]; t.h += 2; g.h += 2;
    const same = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(same.deck)[0].y).toBe(100);
    expect(notes(same)).not.toMatch(/moved with the group|no longer the shape/);
    const c = ok(d, copyOps(d.slides[0], [g], 0, 300)), copy = c.created[0];
    const r = ok(c.deck, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: copy, text: { table: `${TABLE}${ROW}` } }]);
    const cg = r.deck.slides[0].elements.find((e) => e.id === copy) as GroupEl;
    expect(walk(cg.children).map((n) => n.el).find((e) => e.type === "table")!.y).toBe(400);
    expect(notes(r)).toMatch(/h 200 \(y 400–600\) \(moved with the group since: where it is now\)/);
  });
  it("an unmoved group still keeps its recorded box (r6: the box as drawn)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 100, h: 532, text: { title: "정시율", table: TABLE } }]).deck;
    const t0 = tables(d)[0];
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBe(t0.y);
    expect(notes(r)).toMatch(/h 463 \(y 169–632\)/);
  });
  it("a record whose group lost a part (no longer the shape it was drawn) gives way to where the block is drawn", () => {
    const d = base(), g = d.slides[0].elements[0] as GroupEl;
    const moved = ok(d, [{ op: "update", target: g.id, props: { y: g.y + 200 } }]).deck;
    // The same deck read back from a file with a record older than "at" (no drawn place): the drawn top wins.
    const legacy = structuredClone(moved);
    const lg = legacy.slides[0].elements[0] as GroupEl;
    lg.component = { ...lg.component!, box: { x: 80, y: 100, w: 560, h: 200 } };
    delete (lg.component as { at?: unknown }).at;
    const r = ok(legacy, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: lg.id, text: { table: `${TABLE}${ROW}` } }]);
    expect(tables(r.deck)[0].y).toBeGreaterThan(290);
  });
});

describe("r8 N3: after a report page re-shares its body, the result describes the block as drawn", () => {
  it("no note about the recorded box it did not use", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", y: 244, h: 388, text: { "metric-1": "38%", "label-1": "a", "metric-2": "2.1만", "label-2": "b", "metric-3": "18만", "label-3": "c" } },
      { op: "insertComponent", slide: 0, component: "report-page", text: { title: "분원별 실적", headline: "세 분원 모두 늘었습니다", body: "강남 +12%\n분당 +9%\n수원 +3%", source: "자료: 진료 집계" } },
    ]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-1": "매출" } }]);
    expect(notes(r)).not.toMatch(/of the 388px box/);
    expect(notes(r)).not.toMatch(/set low in it/);
    expect(notes(r)).toMatch(/share the body area/);
  });
});

describe("r8 N4: a before-after side that changes between a figure and a sentence drops the old note", () => {
  const FIG = { before: "3일\n손으로 맞추던 대사", after: "2시간\n자동 대사" };
  it("figures with notes replaced by sentences: the notes go, and the result says so", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: FIG }]).deck;
    expect(named(d, "before-note")).toBeDefined();
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "before-after", replace: "before-after", text: { before: "일주일 넘게 걸렸습니다", after: "그날 바로 맞춥니다" } }]);
    expect(named(r.deck, "before-note")).toBeUndefined();
    expect(named(r.deck, "after-note")).toBeUndefined();
    expect(notes(r)).toMatch(/"before-note".*figure/);
  });
  it("a figure replaced by a figure keeps its note, and a note given in the call is drawn", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: FIG }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "before-after", replace: "before-after", text: { before: "5일" } }]);
    expect((named(r.deck, "before-note")?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join("")).join("")).toBe("손으로 맞추던 대사");
    const s = ok(d, [{ op: "insertComponent", slide: 0, component: "before-after", replace: "before-after", text: { before: "일주일 넘게 걸렸습니다", "before-note": "월말마다" } }]);
    expect((named(s.deck, "before-note")?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join("")).join("")).toBe("월말마다");
  });
});

describe("r8 N5: a slot given by its own name wins over an alias for it, in either key order, and the result says so", () => {
  const word = (d: Deck, n: string) => (named(d, n)?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join("")).join("\n");
  it("footnote words with source none, and the other way round", () => {
    for (const text of [{ number: "3,000", caption: "한 해 운항 횟수", footnote: "자료: 항만청", source: "none" }, { number: "3,000", caption: "한 해 운항 횟수", source: "none", footnote: "자료: 항만청" }]) {
      const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text }]);
      expect(word(r.deck, "footnote")).toBe("자료: 항만청");
      expect(notes(r)).toMatch(/"footnote" is given by its own name, which wins over "source" \(an older name for "footnote"\): "source":"none" is not used/);
      expect(notes(r)).not.toMatch(/left off "footnote"/);
    }
    for (const text of [{ number: "3,000", caption: "한 해 운항 횟수", footnote: "none", source: "자료: 항만청" }, { number: "3,000", caption: "한 해 운항 횟수", source: "자료: 항만청", footnote: "none" }]) {
      const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text }]);
      expect(named(r.deck, "footnote")).toBeUndefined();
      expect(notes(r)).toMatch(/the words given as "source" are not used/);
    }
  });
  it("a two-line before with before-note: the note given by name is drawn, in either order, and the second line is said not drawn", () => {
    for (const text of [{ before: "3일\n손으로", "before-note": "월말", after: "2시간" }, { "before-note": "월말", before: "3일\n손으로", after: "2시간" }]) {
      const r = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text }]);
      expect(word(r.deck, "before-note")).toBe("월말");
      expect(word(r.deck, "before")).toMatch(/^3일/);
      expect(notes(r)).toMatch(/"before-note" is given by its own name, which wins over the further lines of "before"/);
    }
    const one = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: { before: "3일", "before-note": "월말", after: "2시간" } }]);
    expect(notes(one)).not.toMatch(/own name/);
  });
});

describe("r8 N6: the mix line reads the slide's own content, and names an unclear slide after the close both ways", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["table-clean", { title: "운항편별 정시율", table: TABLE }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  it("page furniture's deck name does not make a Q&A slide the appendix", () => {
    const d = deckOf([...HEAD, ["statement", { claim: "질문 받겠습니다" }]]);
    const m = ok(d, [{ op: "insertComponent", slide: 5, component: "page-furniture", text: { "deck-name": "Backup Ferry Plan 2027", "section-label": "마무리" } }]).deck;
    expect(mixLine(m)).toMatch(/a closing word \(presented, outside the mix\): slide 6/);
    expect(mixLine(m)).not.toMatch(/appendix/);
  });
  it("a centred explainer after the close is not called a closing word outright", () => {
    const m = mixLine(deckOf([...HEAD, ["statement-center", { claim: "추가 설명: 산식" }], ["table-clean", { title: "산식", table: TABLE }]]));
    expect(m).not.toMatch(/a closing word \(presented, outside the mix\): slide 6/);
    expect(m).toMatch(/slide 6/);
    expect(m).toMatch(/closing word or/);
    expect(m).toMatch(/an appendix \(not presented, outside the mix\): slide 7/);
  });
});

describe("r8 extra: bar-compare's sub-names clear of every fill (lint near-align)", () => {
  it("the fills the fuzz found, and 300 fills per recipe with sub-names on 40% of rows", () => {
    const one = { title: "섬 항로 이용객", "name-1": "작년", "value-1": "250명", "bar-1": "100", "name-2": "섬 항로 정기선", "value-2": "0", "bar-2": "99", "name-3": "작년", "value-3": "2배", "bar-3": "100", "sub-3": "B", "name-4": "섬 항로 정기선", "value-4": "-12%", "bar-4": "1", focus: "1", source: "자료: 해운조합 집계" };
    for (const [preset, recipe] of [["cobalt", "pitch"], ["ledger", "report"]]) expect(lint(ok(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "bar-compare", text: one }]).deck, "near-align")).toEqual([]);
    const two = { title: "섬 항로 이용객", "name-1": "B안", "value-1": "250명", "bar-1": "3.5", "name-2": "섬 항로 정기선", "value-2": "-12%", "bar-2": "100", "sub-2": "주말 증편 포함", "name-3": "작년", "value-3": "-12%", "bar-3": "99", source: "자료: 해운조합 집계" };
    expect(lint(ok(deckFor("daylight", "ir"), [{ op: "insertComponent", slide: 0, component: "bar-compare", text: two }]).deck, "near-align")).toEqual([]);
    const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const NAMES = ["작년", "올해", "2세대 모델", "A", "섬 항로 정기선", "첫 배", "막배 연장 운항 시범 노선", "B안"], VALUES = ["40%", "1.2억", "3", "250명", "0", "-12%", "1,284,000원", "9.5시간", "2배"], BARS = ["99", "100", "250", "0", "-5", "1", "40", "1000", "3.5"];
    const found: string[] = [];
    for (const [preset, recipe] of [["cobalt", "pitch"], ["ledger", "report"], ["cobalt", "launch"], ["daylight", "ir"]]) {
      const r = rng(recipe.length * 31337), pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      for (let k = 0; k < 300; k++) {
        const n = 2 + Math.floor(r() * 3), text: Record<string, string> = { title: "섬 항로 이용객" };
        for (let i = 1; i <= n; i++) Object.assign(text, { [`name-${i}`]: pick(NAMES), [`value-${i}`]: pick(VALUES), [`bar-${i}`]: pick(BARS) }, r() < 0.4 ? { [`sub-${i}`]: pick(["정기선", "주말 증편 포함", "B"]) } : {});
        if (r() < 0.3) text.focus = String(1 + Math.floor(r() * n));
        if (r() < 0.3) text.source = "자료: 해운조합 집계";
        const res = applyOps(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "bar-compare", text }]);
        if (res.ok) for (const f of lint(res.deck, "near-align")) found.push(`${recipe} ${JSON.stringify(text)}: ${f.message}`);
      }
    }
    expect(found).toEqual([]);
  }, 30_000);
});

describe("r8 shipped text: the rules these fixes changed are said", () => {
  it("tool text and layouts.md", async () => {
    const { readFileSync } = await import("node:fs");
    const tools = readFileSync("src/ai/tools.ts", "utf8"), layouts = readFileSync("skills/colabo-design/kb/layouts.md", "utf8");
    expect(tools).toMatch(/one beside it or under it does not count/);
    expect(tools).toMatch(/a group moved since, by update or by copy and paste, keeps its box where it is now/);
    expect(tools).toMatch(/a slot given by its own name wins over an older name for it in the same call/);
    expect(tools).toMatch(/a before-after side whose head changes between a figure and a sentence leaves its old note off/);
    expect(layouts).toMatch(/a copy replaces where it is, not over the original/);
    expect(layouts).toMatch(/a replace that turns a side's figure into a sentence, or back, leaves its old note off/);
    expect(layouts).toMatch(/unless it would not fit there: then it keeps the `y` given/);
  });
});

describe("r8 review: a top part removed by hand is not a move, and audit or inquiry words are not thanks", () => {
  it("a table with its title deleted by hand replaces in its recorded box, on the slide", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "운항편별 정시율", table: TABLE } }]).deck;
    const g = d.slides[0].elements[0] as GroupEl, title = g.children.find((e) => e.name === "title")!;
    const m = ok(d, [{ op: "delete", target: title.id }]).deck;
    const r = ok(m, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: g.id, text: { table: `${TABLE}${ROW}` } }]);
    const t = tables(r.deck)[0];
    expect(t.y).toBeGreaterThanOrEqual(240);
    expect(t.y + t.h).toBeLessThanOrEqual(636);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
    expect(notes(r)).not.toMatch(/moved with the group/);
  });
  it("an audit or an inquiry count after the close is not a closing word", () => {
    const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
    const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
    for (const claim of ["내부 감사 결과와 범위", "문의 건수가 두 배로 늘었습니다"]) expect(mixLine(deckOf([...HEAD, ["statement", { claim }]]))).not.toMatch(/a closing word \(presented, outside the mix\): slide 5/);
    expect(mixLine(deckOf([...HEAD, ["statement", { claim: "감사합니다" }]]))).toMatch(/a closing word \(presented, outside the mix\): slide 5/);
  });
});

describe("r8 review 2: a move is read from the parts still there, whatever was deleted, grown or copied", () => {
  const titled = () => ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "운항편별 정시율", table: TABLE } }]).deck;
  const refit = (d: Deck, px: number) => { const g = d.slides[0].elements.at(-1) as GroupEl, t = g.children.find((e) => e.type === "table") as TableEl; t.rows = [...t.rows.slice(0, -1), t.rows.at(-1)! + px]; t.h += px; g.h += px; };
  const dropTitle = (d: Deck, id: string) => { const g = d.slides[0].elements.find((e) => e.id === id) as GroupEl; return ok(d, [{ op: "delete", target: g.children.find((e) => /^title/.test(e.name ?? ""))!.id }]).deck; };
  const replaced = (d: Deck, id: string) => {
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: id, text: { table: `${TABLE}${ROW}` } }]);
    const g = r.deck.slides[0].elements.find((e) => e.id === id) as GroupEl;
    return { r, t: walk(g.children).map((n) => n.el).find((e): e is TableEl => e.type === "table")! };
  };
  for (const px of [2, 6]) it(`title deleted after a ${px}px refit: the table stays in its box`, () => {
    const d = structuredClone(titled()); refit(d, px);
    const id = d.slides[0].elements[0].id, { r, t } = replaced(dropTitle(d, id), id);
    expect(t.y + t.h).toBeLessThanOrEqual(636);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
    expect(notes(r)).not.toMatch(/moved with the group/);
  });
  for (const dy of [16, -100, 60]) it(`title deleted, then copied ${dy}px: the copy's table moves by ${dy} and stays on the slide`, () => {
    const d0 = titled(), id = d0.slides[0].elements[0].id, d = dropTitle(d0, id), g = d.slides[0].elements[0] as GroupEl;
    const t0 = g.children.find((e) => e.type === "table")!.y;
    const c = ok(d, copyOps(d.slides[0], [g], 0, dy)), { r, t } = replaced(c.deck, c.created[0]);
    expect(Math.abs(t.y - (t0 + dy))).toBeLessThanOrEqual(1);
    expect(lint(r.deck, "off-canvas")).toEqual([]);
  });
  it("copied 40px lower, then the copy's title deleted: its table keeps its place", () => {
    const d0 = titled(), g = d0.slides[0].elements[0] as GroupEl, t0 = g.children.find((e) => e.type === "table")!.y;
    const c = ok(d0, copyOps(d0.slides[0], [g], 0, 40)), id = c.created[0], { t } = replaced(dropTitle(c.deck, id), id);
    expect(Math.abs(t.y - (t0 + 40))).toBeLessThanOrEqual(1);
  });
  it("a copy moved +20 whose table shrank by 20 is read as moved", () => {
    const base = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", x: 80, y: 100, h: 200, w: 560, text: { table: TABLE } }]).deck;
    const g = base.slides[0].elements[0] as GroupEl, c = ok(base, copyOps(base.slides[0], [g], 0, 20)), id = c.created[0];
    const d = structuredClone(c.deck); const cg = d.slides[0].elements.find((e) => e.id === id) as GroupEl, ct = cg.children.find((e) => e.type === "table") as TableEl;
    ct.rows = [...ct.rows.slice(0, -1), ct.rows.at(-1)! - 20]; ct.h -= 20; cg.h -= 20;
    const { t } = replaced(d, id);
    expect(t.y).toBeGreaterThanOrEqual(119);
  });
  it("a bad parts list in a saved record is dropped on load, the rest kept", async () => {
    const { recordOf } = await import("./model");
    expect(recordOf({ id: "table-clean", options: {}, box: { y: 100 }, at: { x: 1, y: 2, w: 3, h: 4, parts: [["table", 1, 2], "x", ["text", 1, 2, 3]] } })?.at?.parts).toEqual([["text", 1, 2, 3]]);
  });
});

describe("r8 review 2: thanks and Q&A words, not audit, inquiry or question-list words", () => {
  const deckOf = (kinds: [string, Record<string, string>][]) => ok(deckFor("cobalt", "pitch"), kinds.flatMap(([c, text], i) => [...(i ? [{ op: "addSlide", index: i }] : []), { op: "insertComponent", slide: i, component: c, text }])).deck;
  const HEAD: [string, Record<string, string>][] = [["cover", { title: "섬마을 항로 개편" }], ["statement", { claim: "아침 첫 배가 가장 붐빕니다" }], ["hero-stat", { number: "3,000", caption: "한 해 운항 횟수" }], ["closing", { message: "새 시간표 시행을 승인해 주십시오" }]];
  const word = (claim: string) => /a closing word \(presented, outside the mix\): slide 5/.test(mixLine(deckOf([...HEAD, ["statement", { claim }]])));
  it.each(["감사드립니다", "경청해 주셔서 감사", "문의 주세요", "문의: ferry@example.com", "궁금한 점을 물어보세요", "Q&A", "Q & A", "Thanks!", "Questions?"])("%s is a closing word", (c) => expect(word(c)).toBe(true));
  it.each(["질문지 응답률 분석", "고객 문의는 30% 줄었습니다", "문의하신 내용", "감사해야 할 지표", "Thanksgiving 수요 분석", "Question 3: 산식", "내부 감사 결과와 범위"])("%s is not", (c) => expect(word(c)).toBe(false));
});
