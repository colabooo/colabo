// @vitest-environment happy-dom
// The comparison layouts (bar-compare, before-after, comparison): bars and values, sides that switch between a figure
// and a sentence, how far rows step up, and no near-align finding of their own. Titles keep their round and item ids
// (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from r5 on are from other trades
// (a clinic network, a ferry line, a city library, a hospital), never the test briefs; r4's follow its testers' decks
// (a keynote on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import type { Element, TextEl } from "./model";
import { applyOps } from "./ops";
import { ok, deckFor, els, named, notes, lint } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { textLines } from "./components";
import { runAdvances } from "../fonts/registry";

const runs = (e: Element | undefined) => (e as TextEl).paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim());
const top = (e: TextEl | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));

describe("r4 C7: bar-compare bars are not pills, the lit bar is in its value's accent, the rows start under the title", () => {
  const text = { title: "매일 아침 배차, 2시간에서 20분으로", "name-1": "지금", "sub-1": "팀장 2명, 엑셀", "value-1": "2시간", "bar-1": "120", "name-2": "루트온 도입 후", "sub-2": "예상", "value-2": "20분", "bar-2": "20", focus: "2", source: "추정: 고객사 3곳 평균" };
  for (const [preset, recipe] of [["cobalt", "pitch"], ["night", "keynote"], ["ledger", "report"]] as const) it(recipe, () => {
    const d = ok(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "bar-compare", text }]).deck;
    for (const e of els(d).filter((x) => /^(fill|track)-\d$/.test(x.name))) expect((e as { radius?: number }).radius ?? 0, e.name).toBeLessThanOrEqual(2);
    const fill = els(d).find((e) => e.name === "fill-2") as { fill?: string };
    expect([fill.fill, runs(named(d, "value-2"))[0].color]).toEqual(["accent1", "accent1"]);
    const title = named(d, "title")!;
    expect(named(d, "name-1")!.y - (title.y + title.h)).toBeLessThanOrEqual(80);
    expect(lintDeck(d).filter((w) => w.rule === "vertical-balance" || w.rule === "accent-uses")).toEqual([]);
  });
});

describe("r6 extra: bar-compare puts a value at its bar's end (A13)", () => {
  it("a 40% bar's value ends near its bar, the longest bar's at the row's end", () => {
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "bar-compare", text: { title: "섬 항로 이용객", "name-1": "작년", "value-1": "250명", "bar-1": "250", "name-2": "올해", "value-2": "100명", "bar-2": "100", focus: "2" } }]).deck;
    const v1 = named(d, "value-1")!, v2 = named(d, "value-2")!, f2 = els(d).find((e) => e.name === "fill-2")!;
    expect(v1.x + v1.w).toBe(1200);
    expect(v2.x + v2.w).toBeLessThan(1000);
    expect(v2.x + v2.w).toBeGreaterThanOrEqual(f2.x + f2.w);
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

describe("r7 finding 9: comparison's rows step up no further than the drawn title allows", () => {
  it("a long title stepped down keeps the rows a focal step under it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "comparison", text: { title: "섬마을 세 항로가 올해 모두 정시 출항률 목표를 넘겼고 평균 대기 시간도 줄어 내년에는 항로를 두 개 더 열 계획입니다", "left-title": "① 순차", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "right-title": "② 동시", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가" } }]).deck;
    expect(top(named(d, "left-1"))).toBeLessThanOrEqual(24);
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

describe("bar-compare: a name wraps only when it cannot fit on one line (legacy sweep, pitch-latin slide 37)", () => {
  // The measuring pass (ai/fit.ts) sends a family whose box holds more lines than its text a looser estimate, fit −1
  // (15% narrower), when that leaves fewer such boxes. A name's row is as tall as its value (72px × 1.2 = 87px: two lines
  // of a 32px name), so a one-line name looked loose; at fit −1 its box came out 15% narrower than the name and it
  // wrapped ("Connect / orders" in a 216px box, the name ~231px), which mended the "loose" box. The name column is the
  // widest name's one-line width at the size it is set, whatever the estimate.
  const text = { title: "Dispatch in twenty minutes", "name-1": "Connect orders", "sub-1": "Field report", "value-1": "38%", "name-2": "Plan routes", "sub-2": "Field report", "value-2": "$4.2M", "name-3": "Send to drivers", "sub-3": "Field report", "value-3": "12×", "name-4": "Track live", "sub-4": "Field report", "value-4": "+7pp", source: "Source: fleet records, October 2026" };
  for (const fit of [undefined, { "name-#": -1 }]) it(`pitch, fit ${JSON.stringify(fit)}: every name on one line in its box, the sub-names after the widest`, () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "bar-compare", text, ...(fit && { fit }) }]).deck;
    for (const i of [1, 2, 3, 4]) {
      const e = named(d, `name-${i}`)!, r = runs(e)[0];
      expect(textLines(r.text, r.size!, e.w, () => runAdvances({ ...r }, d.theme)), e.name).toBe(1);
      expect(named(d, `sub-${i}`)!.x, `sub-${i}`).toBeGreaterThanOrEqual(80 + Math.max(...[1, 2, 3, 4].map((j) => named(d, `name-${j}`)!.w)));
    }
  });
});
