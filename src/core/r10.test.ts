// @vitest-environment happy-dom
// Round 10 fixes (W5b, fix/r6-frictions): what the review of W5 met. Examples from other trades (a hospital booking
// system, a city library, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { DeckSchema, newDeck, slotOf, type Deck, type Element, type GroupEl, type ImageEl, type ShapeEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset, putAsset } from "./assets";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const failure = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); return r.ok ? "" : r.message; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;
const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const sizeOf = (e: Element | undefined) => Math.max(...(e?.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));
const lint = (d: Deck, rule: string) => lintDeck(d).filter((f) => f.rule === rule);
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });

describe("r10 M1: a bad slot never blocks a deck from opening", () => {
  // One element of every type at the top level, and the same inside a group inside a group.
  const each = (): Record<string, unknown>[] => [
    { type: "text", paragraphs: [{ runs: [{ text: "예약" }] }] },
    { type: "shape", geometry: "rect" },
    { type: "image", fit: "cover" },
    { type: "table", columns: [100], rows: [40], cells: [[{ paragraphs: [{ runs: [{ text: "x" }] }] }]], w: 100, h: 40 },
    { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }] },
  ];
  const rawDeck = (slot: unknown) => {
    let k = 0;
    const el = (e: Record<string, unknown>) => ({ x: 0, y: 0, w: 100, h: 40, ...e, id: `e${++k}`, name: `part-${k}`, slot });
    const g = (children: unknown[]) => el({ type: "group", children });
    return { ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [...each().map(el), g([...each().map(el), g(each().map(el))])] }] };
  };
  const open = (raw: unknown) => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck;
  for (const bad of ["", "  ", 5, 0, null, true, ["x"], {}, { a: 1 }])
    it(`${JSON.stringify(bad)} is dropped on every element type, nested too, and the part reads by its name`, () => {
      const d = open(rawDeck(bad)), all = els(d);
      expect(all).toHaveLength(17);
      expect(new Set(all.map((e) => e.type)).size).toBe(6);
      expect(all.every((e) => e.slot === undefined && slotOf(e) === e.name)).toBe(true);
      // What is saved again has no slot left.
      expect(JSON.stringify(d)).not.toContain('"slot"');
    });
  it("a slot that is a name is kept through a save", () => {
    const d = open(rawDeck("metric-1"));
    expect(els(decodeDeck(encodeDeck(d, getAsset)).deck).every((e) => e.slot === "metric-1")).toBe(true);
  });
  it("a deck without slots reads as it was (no key is added)", () => {
    const { slot: _s, ...e } = rawDeck("x").slides[0].elements[0] as Record<string, unknown>;
    const d = open({ ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [e] }] });
    expect("slot" in d.slides[0].elements[0]).toBe(false);
  });
  it("an op still cannot write one that is no name", () => {
    for (const slot of ["", 5, null]) expect(failure(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "t", slot } }])).toMatch(/slot/);
  });
  it("a file of a later version, or with a part this build does not know, says a newer Colabo made it", () => {
    expect(() => open({ ...newDeck(), version: 2 })).toThrow(/invalid deck: .*newer Colabo \(file version 2; this one reads version 1\)/);
    const raw = rawDeck("x") as unknown as { slides: { elements: Record<string, unknown>[] }[] };
    raw.slides[0].elements[0].glow = 1;
    expect(() => open(raw)).toThrow(/invalid deck: slides\.0\.elements\.0: Unrecognized key: "glow".*newer Colabo/);
    expect(() => open({ ...newDeck(), version: "1" })).toThrow(/invalid deck: version/);
  });
  it("DeckSchema alone takes it too (recovery, undo)", () => expect(DeckSchema.safeParse(rawDeck("")).success).toBe(true));
});

describe("r10 M2: after a part deleted by hand, a replace never pairs an item's words with another item's", () => {
  // Every slot's words name the item they belong to (its number), so a pairing can be read back.
  const value = (id: string, slot: string, i: number): string => /^metric-/.test(slot) ? `${i}${i}%` : /^year-/.test(slot) ? `202${i}` : /^price-/.test(slot) ? `${i}${i},000원` : /^num(ber)?-/.test(slot) ? `0${i}` : id === "feature-matrix" && /^mark-/.test(slot) ? "●" : `항목 ${i}`;
  const CASES: Record<string, string[]> = {
    "metric-grid": ["metric", "label"], "metric-grid-2": ["metric", "label"], "metric-grid-4": ["metric", "label"], process: ["step", "step-#-body"], "timeline-years": ["year", "event"],
    "spec-list": ["key", "value"], comparison: ["left", "right"], pricing: ["tier", "price", "includes"], "label-list": ["item", "item-#-body"], agenda: ["item"], "team-list": ["name", "credential"], "image-grid": ["caption", "sub"],
  };
  const COUNT: Record<string, number> = { "metric-grid-2": 2, "metric-grid-4": 4 };
  const slotName = (f: string, i: number) => (f.includes("#") ? f.replace("#", String(i)) : `${f}-${i}`);
  const words = (id: string) => ({ ...Object.fromEntries(Array.from({ length: COUNT[id] ?? 3 }, (_, k) => CASES[id].map((f) => [slotName(f, k + 1), value(id, slotName(f, k + 1), k + 1)])).flat()), ...(id === "label-list" && { heading: "묶음" }) });
  const bare = (e: Element): Element => { const { slot: _s, ...x } = e; return (x.type === "group" ? { ...x, children: x.children.map(bare) } : x) as Element; };
  /** The item each number's words belong to, wrong where one number holds words of two items. */
  const mixed = (g: GroupEl, id: string) => {
    const at = new Map<string, Set<string>>();
    for (const { el } of walk(g.children)) {
      const s = slotOf(el), f = CASES[id].find((x) => new RegExp(`^${x.includes("#") ? x.replace("#", "[0-9]+") : `${x}-[0-9]+`}$`).test(s)), t = textOf(el);
      if (f && t.trim()) { const n = /\d+/.exec(s)![0]; at.set(n, (at.get(n) ?? new Set()).add(/\d/.exec(f === "year" ? t.slice(3) : t)![0])); }
    }
    return [...at].filter(([, v]) => v.size > 1).map(([n, v]) => `${n}: ${[...v]}`);
  };
  const deckOf = (id: string, old: boolean, recipe: string) => {
    const d = structuredClone(ok(deckFor("forest", recipe), [...(old ? [ins(0, id, words(id), { x: 80, y: 60, w: 540 })] : []), ins(0, id, words(id), old ? { x: 640, y: 60, w: 540 } : {})]).deck);
    if (old) d.slides[0].elements = d.slides[0].elements.map(bare);
    return d;
  };
  for (const id of Object.keys(CASES)) for (const recipe of ["pitch", "report"]) for (const old of [false, true])
    it(`${id} (${recipe}${old ? ", a renamed copy in an older deck" : ""}): every part and every pair of parts deleted in turn`, () => {
      const d0 = deckOf(id, old, recipe), name = d0.slides[0].elements.at(-1)!.name, g0 = group(d0, name);
      const ids = walk(g0.children).map((n) => n.el).filter((e) => e.type === "text").map((e) => e.id);
      const sets = [[], ...ids.map((x) => [x]), ...ids.flatMap((x, i) => ids.slice(i + 1).map((y) => [x, y]))];
      const bad: string[] = [];
      for (const gone of sets) {
        const d = gone.length ? ok(d0, gone.map((target) => ({ op: "delete", slide: 0, target }))).deck : d0;
        const r = applyOps(d, [ins(0, id, undefined, { replace: name })]);
        if (!r.ok) { if (!gone.length) bad.push(`whole: ${r.message}`); continue; }
        if (!gone.length) expect(els(r.deck).filter((e) => /^항목|%$/.test(textOf(e))).length).toBe(els(d0).filter((e) => /^항목|%$/.test(textOf(e))).length);
        const m = mixed(group(r.deck, name), id);
        if (m.length) bad.push(`${gone.map((x) => g0.children.find((e) => e.id === x)?.name ?? x).join("+") || "none"} → ${m.join("; ")}`);
      }
      expect(bad).toEqual([]);
    }, 60000);
  const M3 = { title: "세 지표", "metric-1": "82%", "label-1": "예약 이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율", source: "자료: 병원 집계" };
  it("metric-grid with its first figure deleted: the replace fails and says what is missing, as it did", () => {
    let d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M3)]).deck;
    d = ok(d, [{ op: "delete", slide: 0, target: "metric-1" }]).deck;
    const m = failure(d, [ins(0, "metric-grid", undefined, { replace: "metric-grid" })]);
    expect(m).toMatch(/component 'metric-grid' needs 'metric-1' filled/);
    expect(m).toMatch(/"metric-1" .*deleted|deleted .*"metric-1"/);
    // With its words given again, every figure stays with its label.
    const g = group(ok(d, [ins(0, "metric-grid", { "metric-1": "85%" }, { replace: "metric-grid" })]).deck, "metric-grid");
    expect([1, 2, 3].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))])).toEqual([["85%", "예약 이행률"], ["24분", "평균 대기"], ["3.1배", "회전율"]]);
  });
  it("process with its first step deleted fails; with the whole first item deleted too", () => {
    const P = { "step-1": "듣기", "step-1-body": "열 지점 면담", "step-2": "고르기", "step-2-body": "두 안 비교", "step-3": "바꾸기", "step-3-body": "한 지점 시범" };
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", P)]).deck;
    for (const gone of [["step-1"], ["num-1", "step-1", "step-1-body", "track-1"]])
      expect(failure(ok(d, gone.map((target) => ({ op: "delete", slide: 0, target }))).deck, [ins(0, "process", undefined, { replace: "process" })])).toMatch(/needs 'step-1' filled/);
  });
  it("a second group of this build (its parts record their slots) with its first figure deleted fails too", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M3, { x: 80, y: 80, w: 540 }), ins(0, "metric-grid", M3, { x: 660, y: 80, w: 540 })]).deck;
    const gone = part(group(d, "metric-grid-2"), "metric-1")!;
    expect(failure(ok(d, [{ op: "delete", slide: 0, target: gone.id }]).deck, [ins(0, "metric-grid", undefined, { replace: "metric-grid-2" })])).toMatch(/needs 'metric-1' filled/);
  });
  it("an older deck's renamed copy is read whole: labels only under some figures, in the original or in the copy", () => {
    const { "label-3": _l, ...two } = M3, B = { "metric-1": "91%", "label-1": "도입 뒤 이행률", "metric-2": "15분", "label-2": "도입 뒤 대기", "metric-3": "3.9배", "label-3": "도입 뒤 회전" };
    const read = (first: Record<string, string>, second: Record<string, string>) => {
      const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", first, { x: 80, y: 80, w: 540 }), ins(0, "metric-grid", second, { x: 660, y: 80, w: 540 })]).deck);
      d.slides[0].elements = d.slides[0].elements.map(bare);
      const r = ok(d, [ins(0, "metric-grid", { "metric-2": "12분" }, { replace: "metric-grid-2" })]), g = group(r.deck, "metric-grid-2");
      return { n: notes(r), got: [1, 2, 3].map((i) => [textOf(part(g, `metric-${i}`)), textOf(part(g, `label-${i}`))]) };
    };
    const a = read(two, B);
    expect(a.got).toEqual([["91%", "도입 뒤 이행률"], ["12분", "도입 뒤 대기"], ["3.9배", "도입 뒤 회전"]]);
    expect(a.n).toMatch(/"metric-4" is "metric-1"/);
    const { "label-1": _b, ...late } = B, b = read(M3, late);
    expect(b.got.map(([m]) => m)).toEqual(["91%", "12분", "3.9배"]);
    expect(b.got.slice(1).map(([, l]) => l)).toEqual(["도입 뒤 대기", "도입 뒤 회전"]);
  });
});
