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
