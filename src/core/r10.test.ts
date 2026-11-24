// @vitest-environment happy-dom
// Round 10 fixes (W5b, fix/r6-frictions): what the review of W5 met. Examples from other trades (a hospital booking
// system, a city library, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { DeckSchema, newDeck, slotOf, type Deck, type Element, type GroupEl, type ImageEl, type ShapeEl, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck } from "./file";
import { getAsset, putAsset } from "./assets";
import { dropUserComponent, putUserComponent } from "./components";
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
    expect(m).toMatch(/"metric-grid" has no "metric-1" left, deleted by hand/);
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

describe("r10 m1: a crop update sets the app's own scrim again, and only that", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const photo = async () => { const id = await putAsset(PX); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => (k % 8 < 4 ? "#f4f4f4ff" : "#202020ff")), spread: undefined, texture: undefined }); return id; };
  type Grad = { kind: "linear"; angle: number; stops: { color: string; pos: number; alpha: number }[] };
  const scrim = (d: Deck) => els(d).find((e) => slotOf(e) === "scrim") as Omit<ShapeEl, "fill"> & { fill: Grad };
  const crop = (d: Deck, c: Record<string, number>) => ok(d, [{ op: "update", slide: 0, target: "image", props: { crop: { l: 0, r: 0, t: 0, b: 0, ...c } } }]);
  const tune = (d: Deck, f: (fill: Grad) => unknown) => ok(d, [{ op: "update", slide: 0, target: "scrim", props: { fill: f(scrim(d).fill) } }]).deck;
  const made = async () => ok(deckFor("daylight", "keynote"), [ins(0, "statement-center", { claim: "천천히 걸으면\n더 많이 보인다" }, { images: { image: await photo() } })]).deck;
  const plain = (d: Deck): Deck => { const c = structuredClone(d); for (const e of c.slides[0].elements) if (e.type === "group") delete (e.component as { scrim?: unknown } | undefined)?.scrim; return c; };
  const HANDS: [string, (f: Grad) => unknown][] = [
    ["every alpha darker", (f) => ({ ...f, stops: f.stops.map((s) => ({ ...s, alpha: 0.85 })) })],
    ["a hundredth off", (f) => ({ ...f, stops: f.stops.map((s, i) => (i ? s : { ...s, alpha: Math.round((s.alpha + 0.01) * 100) / 100 })) })],
    ["a stop moved", (f) => ({ ...f, stops: f.stops.map((s, i) => (i === 1 ? { ...s, pos: 0.4 } : s)) })],
  ];
  for (const [what, f] of HANDS) for (const old of [false, true])
    it(`a scrim tuned by hand stays (${what}${old ? ", a deck from before the record" : ""}), and nothing is said of it`, async () => {
      const d = tune(old ? plain(await made()) : await made(), f), mine = structuredClone(scrim(d).fill);
      const r = crop(d, { r: 0.5, b: 0.5 });
      expect(scrim(r.deck).fill).toEqual(mine);
      expect(notes(r)).not.toMatch(/scrim/);
      // The same after another crop, and after a save.
      expect(scrim(crop(decodeDeck(encodeDeck(r.deck, getAsset)).deck, { l: 0.5, b: 0.5 }).deck).fill).toEqual(mine);
    });
  for (const old of [false, true])
    it(`the app's own is set again at every crop${old ? " (a deck from before the record)" : ""}, also after its group moved or was resized, or was saved`, async () => {
      const d = old ? plain(await made()) : await made(), fresh = async (c: Record<string, number>) => JSON.stringify(scrim(crop(await made(), c).deck).fill);
      const a = crop(d, { r: 0.5, b: 0.5 });
      expect(notes(a)).toMatch(/the scrim over it is set again/);
      expect(JSON.stringify(scrim(a.deck).fill)).toBe(await fresh({ r: 0.5, b: 0.5 }));
      const b = crop(decodeDeck(encodeDeck(a.deck, getAsset)).deck, { l: 0.5, b: 0.5 });
      expect(notes(b)).toMatch(/the scrim over it is set again/);
      expect(JSON.stringify(scrim(b.deck).fill)).not.toBe(JSON.stringify(scrim(a.deck).fill));
      const g = b.deck.slides[0].elements[0], moved = ok(b.deck, [{ op: "update", slide: 0, target: g.id, props: { x: g.x + 1 } }]).deck;
      expect(notes(crop(moved, { r: 0.5, b: 0.5 }))).toMatch(/the scrim over it is set again/);
    });
  it("put back to the app's own by a replace, it follows the crop again", async () => {
    const d = ok(tune(await made(), HANDS[0][1]), [ins(0, "statement-center", undefined, { replace: "statement-center" })]).deck;
    expect(notes(crop(d, { r: 0.5, b: 0.5 }))).toMatch(/the scrim over it is set again/);
  });
  it("a record with a scrim that is no gradient loads without it", async () => {
    const raw = JSON.parse(JSON.stringify(await made()));
    raw.slides[0].elements[0].component.scrim = { kind: "linear", stops: 3 };
    const p = DeckSchema.parse(raw).slides[0].elements[0] as GroupEl;
    expect(p.component!.id).toBe("statement-center");
    expect(p.component!.scrim).toBeUndefined();
  });
});

describe("r10 m2: a variant is one the layout has, and one it cannot draw is said", () => {
  const P = { "step-1": "듣기", "step-2": "고르기", "step-3": "바꾸기" }, M = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율" };
  const T = { "year-1": "2024", "event-1": "개관", "year-2": "2025", "event-2": "증축", "year-3": "2026", "event-3": "야간 개방" }, M4 = { ...M, "metric-4": "12곳", "label-4": "분관" };
  const LAYOUTS = [["process", P], ["metric-grid", M], ["metric-grid-4", M4], ["timeline-years", T]] as const;
  const leads = (g: GroupEl) => walk(g.children).map((n) => n.el).filter((e) => /^(metric|step|year)-[0-9]+$/.test(slotOf(e)));
  const across = (g: GroupEl) => { const ys = leads(g).map((e) => e.y); return Math.max(...ys) - Math.min(...ys) <= 8; };
  it("an unknown variant fails and names the ones there are, on an insert and a replace", () => {
    for (const [id, t] of LAYOUTS) expect(failure(deckFor("forest", "pitch"), [ins(0, id, { ...t, variant: "grid" })])).toMatch(new RegExp(`component '${id}' has no variant 'grid'; variants: columns, rows`));
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", P)]).deck;
    for (const v of ["inset", "row", "열"]) expect(failure(d, [ins(0, "process", { variant: v }, { replace: "process" })])).toMatch(/has no variant/);
    expect(failure(deckFor("forest", "pitch"), [ins(0, "split-image", { title: "능선", variant: "columns" })])).toMatch(/component 'split-image' has no variant 'columns'; variants: inset, bleed/);
    for (const v of ["rows", "Columns", " rows ", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "process", { ...P, title: "세 단계", variant: v })])).toBe("");
    for (const v of ["inset", "bleed", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "split-image", { title: "능선", variant: v })])).toBe("");
  });
  for (const [id, t] of LAYOUTS) for (const recipe of ["pitch", "keynote", "report"])
    it(`${id} in ${recipe}: asked for rows or columns it draws them or says why not, in every box`, () => {
      for (const [title, geo] of [["", {}], ["", { y: 400, h: 200 }], ["", { y: 480, h: 130 }], ["", { y: 300, h: 300 }], ["한 줄 제목", {}]] as const) for (const v of ["rows", "columns"]) {
        const r = ok(deckFor("forest", recipe), [ins(0, id, { ...t, variant: v, ...(title && { title }) }, geo)]), said = notes(r).includes(`"variant":"${v}" is not drawn`);
        expect([v, title, geo, said]).toEqual([v, title, geo, across(group(r.deck, id)) !== (v === "columns")]);
        if (said && v === "rows") expect(notes(r)).toMatch(/give it a "title"|larger h/);
      }
    });
  it("a kept variant that is not drawn is said at the replace too, and one that is drawn is not", () => {
    const d = ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, variant: "rows" })]).deck;
    expect(notes(ok(d, [ins(0, "process", undefined, { replace: "process" })]))).toMatch(/"variant":"rows" is not drawn/);
    const r = ok(d, [ins(0, "process", { title: "세 단계" }, { replace: "process" })]);
    expect(notes(r)).not.toMatch(/is not drawn/);
    expect(across(group(r.deck, "process"))).toBe(false);
  });
  it("rows asked for are drawn wherever they fit, also where the columns would fill as much of the box", () => {
    for (const h of [300, 340, 388]) expect(across(group(ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, "step-1-body": "열 지점 면담", "step-2-body": "두 안 비교", "step-3-body": "한 지점 시범", variant: "rows" }, { y: 220, h })]).deck, "process"))).toBe(false);
  });
  it("four figures whose labels are too long for one row draw 2 × 2, and columns asked for are said", () => {
    const long = Object.fromEntries(Object.entries(M4).map(([k, v]) => [k, /^label/.test(k) ? `${v} 한 해 동안 모든 분관을 합친 값\n지난해 같은 기간과 견준 것\n세 번째 줄` : v]));
    const r = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid-4", { ...long, title: "네 지표", variant: "columns" })]);
    expect(across(group(r.deck, "metric-grid-4"))).toBe(false);
    expect(notes(r)).toMatch(/"variant":"columns" is not drawn.*labels/);
  });
  it("a timeline with a now marker keeps its columns and says so", () => {
    expect(notes(ok(deckFor("forest", "pitch"), [ins(0, "timeline-years", { ...T, title: "세 해", now: "지금", variant: "rows" })]))).toMatch(/"variant":"rows" is not drawn.*now marker/);
  });
  it("a deck that recorded a variant the layout does not have: the replace drops it and says so", () => {
    const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "process", { ...P, title: "세 단계" })]).deck);
    group(d, "process").component!.options.variant = "grid";
    const r = ok(d, [ins(0, "process", undefined, { replace: "process" })]);
    expect(notes(r)).toMatch(/dropped: variant grid \(it has no such variant\)/);
    expect(group(r.deck, "process").component!.options).not.toHaveProperty("variant");
  });
  it("on a report page that shares its area with bullets, rows that do not fit there are said", () => {
    const base = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "이행", headline: "이행률이 올랐습니다", body: "하나\n둘\n셋\n넷", source: "자료: 병원 집계" })]).deck;
    const r = ok(base, [ins(0, "metric-grid", { ...M, variant: "rows" })]);
    expect(notes(r).includes('"variant":"rows" is not drawn')).toBe(across(group(r.deck, "metric-grid")));
  });
});

describe("r10 m3: an h on a block that shares a report page's body area is drawn, or said with why not", () => {
  const BLOCKS: Record<string, Record<string, string>> = {
    "chart-pair": { "chart-1-title": "채널", "chart-1": "\t비중\n본관\t61\n분관\t22", "chart-2-title": "연령", "chart-2": "\t비중\n10대\t20\n20대\t80", unit: "단위: %" },
    "metric-grid": { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "평균 대기", "metric-3": "3.1배", "label-3": "회전율" },
    process: { "step-1": "듣기", "step-2": "고르기", "step-3": "바꾸기" }, "spec-list": { "key-1": "정원", "value-1": "120석", "key-2": "운항", "value-2": "하루 8회", "key-3": "시간", "value-3": "40분" },
    "table-clean": { table: "편\t정시율\n첫 배\t96%\n막배\t91%" }, comparison: { "left-title": "지금", "left-1": "전화", "left-2": "수기", "right-title": "다음", "right-1": "앱", "right-2": "자동" },
    "timeline-years": { "year-1": "2024", "event-1": "개관", "year-2": "2025", "event-2": "증축" },
  };
  const page = ins(0, "report-page", { title: "채널", headline: "본관 비중이 가장 큽니다", body: "하나\n둘\n셋", source: "자료: 도서관" });
  const drawnH = (g: GroupEl) => { const ps = walk(g.children).map((n) => n.el).filter((e) => e.type !== "group" && e.y < 620 && e.y >= 64); return Math.max(...ps.map((e) => e.y + e.h)) - Math.min(...ps.map((e) => e.y)); };
  for (const [id, t] of Object.entries(BLOCKS))
    it(`${id}: every height from 40 to the whole area`, () => {
      const base = ok(deckFor("ledger", "report"), [page, ins(0, id, t)]).deck;
      for (const h of [40, 100, 150, 200, 240, 280, 388]) {
        const r = ok(base, [ins(0, id, undefined, { replace: id, h })]), got = drawnH(group(r.deck, id)), n = notes(r);
        if (got > h + 1) expect([h, n]).toEqual([h, expect.stringMatching(new RegExp(`h ${h} is (not reached|under)[^;]*${Math.round(got)}px`))]);
        else if (got < 0.9 * h) expect([h, n]).toEqual([h, expect.stringMatching(new RegExp(`h ${h} (is not filled|leaves the bullets)`))]);
        else expect([h, n]).toEqual([h, expect.not.stringMatching(/is not reached|is not filled/)]);
        // The bullets still start under the block and nothing is said twice.
        expect(part(group(r.deck, "report-page"), "body")!.y).toBeGreaterThanOrEqual(group(r.deck, id).y + got);
        expect(n.match(/report page:/g)).toHaveLength(1);
      }
    });
  it("a block that needs more than the bullets leave says so with no h too", () => {
    const r = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "채널", headline: "본관 비중이 가장 큽니다", body: "하나\n둘\n셋\n넷\n다섯\n여섯", source: "자료: 도서관" }), ins(0, "chart-pair", BLOCKS["chart-pair"])]);
    expect(notes(r)).toMatch(/the block needs 242px, more than the \d+px the bullets leave/);
  });
  it("the clamp says the height it draws, not the share it was offered", () => {
    const base = ok(deckFor("ledger", "report"), [page, ins(0, "metric-grid", BLOCKS["metric-grid"])]).deck;
    const r = ok(base, [ins(0, "metric-grid", undefined, { replace: "metric-grid", h: 388 })]);
    expect(notes(r)).toMatch(/h 388 leaves the bullets no room at line height 1.6, so it may take 264px at most/);
    expect(notes(r)).toMatch(new RegExp(`is ${Math.round(drawnH(group(r.deck, "metric-grid")))}px`));
  });
});

describe("r10 m4: a cover's label left off as the same words as its meta row comes back when they differ", () => {
  const ORG = "한빛 도서관", C = { label: ORG, title: "2026 이용 리뷰", "meta-left": ORG, "meta-right": "2026.11" };
  const made = (id = "cover", recipe = "report") => ok(deckFor("ledger", recipe), [ins(0, id, C)]).deck;
  const drawn = (d: Deck) => els(d).filter((e) => textOf(e) === ORG).map((e) => slotOf(e));
  for (const recipe of ["report", "pitch"]) it(`${recipe}: a new meta row draws the label again`, () => {
    const d = made("cover", recipe);
    expect(drawn(d)).toEqual(["meta-left"]);
    const r = ok(d, [ins(0, "cover", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]);
    expect(drawn(r.deck)).toEqual(["label"]);
    expect(notes(r)).toMatch(/keeping[^;]*"label"/);
  });
  it("after re-runs that change nothing, a save, and a meta row edited or deleted by hand", () => {
    let d = made();
    for (let i = 0; i < 2; i++) { const r = ok(d, [ins(0, "cover", undefined, { replace: "cover" })]); expect(drawn(r.deck)).toEqual(["meta-left"]); expect(notes(r)).toMatch(/drawn once/); d = decodeDeck(encodeDeck(r.deck, getAsset)).deck; }
    const edited = ok(d, [{ op: "update", slide: 0, target: "meta-left", props: { text: "기획팀 김하늘" } }, ins(0, "cover", { title: "2026 이용 리뷰와 계획" }, { replace: "cover" })]).deck;
    expect(drawn(edited)).toEqual(["label"]);
    expect(drawn(ok(d, [{ op: "delete", slide: 0, target: "meta-left" }, ins(0, "cover", undefined, { replace: "cover" })]).deck)).toEqual(["label"]);
    expect(drawn(ok(d, [ins(0, "cover", { "meta-left": "none" }, { replace: "cover" })]).deck)).toEqual(["label"]);
  });
  it("a label drawn again is the deck's own words from then on: edited or deleted by hand it stays so", () => {
    const d = ok(made(), [ins(0, "cover", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]).deck;
    expect(group(d, "cover").component!.options).not.toHaveProperty("label");
    expect(drawn(ok(d, [{ op: "delete", slide: 0, target: "label" }, ins(0, "cover", undefined, { replace: "cover" })]).deck)).toEqual([]);
    const own = ok(d, [{ op: "update", slide: 0, target: "label", props: { text: "정기 보고" } }, ins(0, "cover", undefined, { replace: "cover" })]).deck;
    expect(els(own).some((e) => textOf(e) === "정기 보고")).toBe(true);
    expect(drawn(own)).toEqual([]);
  });
  it("a label given in the call, or turned off, wins over the one left off", () => {
    expect(drawn(ok(made(), [ins(0, "cover", { label: "정기 보고", "meta-left": "기획팀" }, { replace: "cover" })]).deck)).toEqual([]);
    const off = ok(made(), [ins(0, "cover", { label: "none" }, { replace: "cover" })]).deck;
    expect(drawn(ok(off, [ins(0, "cover", { "meta-left": "기획팀" }, { replace: "cover" })]).deck)).toEqual([]);
  });
  it("replaced by the other cover, the words come along", () => {
    const d = ok(made(), [ins(0, "cover-image", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]).deck;
    expect(drawn(d)).toEqual(["label"]);
    expect(drawn(ok(made(), [ins(0, "cover-image", undefined, { replace: "cover" })]).deck)).toEqual(["meta-left"]);
  });
});

describe("r10 m5: sizes across one deck", () => {
  const P = { "step-1": "듣기", "step-2": "묶기", "step-3": "고르기", "step-4": "바꾸기" }, ONE = "네 단계로 바꿉니다", TWO = "예약 방법을 바꾸는 네 단계를 지점마다 한 달씩\n돌아가며 해 봅니다";
  const two = (recipe: string, a: Record<string, string>, b: Record<string, string>, id = "process") => ok(deckFor("daylight", recipe), [ins(0, id, a), { op: "addSlide" }, ins(1, id, b)]).deck;
  const kept = (d: Deck, s: number, v: string) => ok(d, [ins(s, "process", { variant: v }, { replace: "process" })]).deck;
  for (const recipe of ["keynote", "pitch"]) it(`${recipe}: steps in rows on one slide and in columns on the next are said, with the variant that makes them one`, () => {
    const d = two(recipe, { title: ONE, ...P }, { title: TWO, ...P });
    expect(sizeOf(part(group(d, "process", 0), "num-1"))).toBeLessThan(0.9 * sizeOf(part(group(d, "process", 1), "num-1")));
    const f = lint(d, "role-size");
    expect(f).toHaveLength(1);
    expect(f[0].message).toMatch(/process.*side by side.*rows|process.*rows.*side by side/);
    expect(f[0].message).toMatch(/"variant":"(rows|columns)"/);
    // Either remedy it names works.
    expect(lint(kept(d, 0, "columns"), "role-size")).toEqual([]);
    const r = applyOps(d, [ins(1, "process", { variant: "rows" }, { replace: "process" })]);
    if (r.ok && !notes(r).includes("is not drawn")) expect(lint(r.deck, "role-size")).toEqual([]);
  });
  it("one arrangement, a step run's copies and a group at another width are not compared", () => {
    expect(lint(two("keynote", { title: ONE, ...P }, { title: ONE, ...P }), "role-size")).toEqual([]);
    expect(lint(two("keynote", { title: TWO, ...P }, { title: TWO, ...P }), "role-size")).toEqual([]);
    const narrow = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: ONE, ...P }), { op: "addSlide" }, ins(1, "process", P, { w: 700 })]).deck;
    expect(lint(narrow, "role-size")).toEqual([]);
    const run = ok(deckFor("daylight", "keynote"), [ins(0, "process", { title: ONE, ...P }), { op: "stepRun", slide: 0, steps: [{ focus: ["step-1"] }, { focus: ["step-2"] }] }]).deck;
    expect(lint(run, "role-size")).toEqual([]);
  });
  const PRICES = (p: string[], more: Record<string, string> = {}) => ({ title: "예약 시스템 요금을 한 달 단위로 냅니다", ...Object.fromEntries(p.flatMap((v, i) => [[`tier-${i + 1}`, ["기본", "표준", "확장"][i]], [`price-${i + 1}`, v], [`includes-${i + 1}`, "예약 관리\n문자 안내"]])), ...more });
  it("a period before a price is a qualifier, set small as 약 is, in the layout and in lint", () => {
    for (const q of ["월", "연", "매월", "매년", "주", "월간", "연간", "from"]) {
      const g = group(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES([`${q} 39,000원`, `${q} 52,000원`]))]).deck, "pricing");
      const runs = part(g, "price-1")!.paragraphs[0].runs;
      expect([q, runs.map((r) => r.text.trim())]).toEqual([q, [q, "39,000", "원"]]);
      expect(runs[0].size! * 2).toBe(runs[1].size);
    }
    const plain = (t: string) => sizeOf(part(group(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES([t, t, t]))]).deck, "pricing"), "price-1"));
    expect(plain("월 39,000원")).toBeGreaterThanOrEqual(56);
    // A date is not one.
    const d = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: "3월", caption: "개관" })]).deck;
    expect(part(d.slides[0].elements[0] as GroupEl, "number")!.paragraphs[0].runs.map((r) => r.text)).toEqual(["3", "월"]);
  });
  for (const p of [["약 52,000원", "월 39,000원", "월 99,000원"], ["1,250,000원", "약 2,400,000원", "문의"], ["최대 52,000원", "연 39,000원", "매월 9,900원"], ["$12", "$24", "$99"], ["52,000원", "39,000원", "99,000원"]])
    it(`${p.join(" / ")}: prices at or under the title's size are said by the insert, and only those`, () => {
      for (const recipe of ["pitch", "keynote", "editorial", "report"]) {
        const r = ok(deckFor("forest", recipe), [ins(0, "pricing", PRICES(p))]), g = group(r.deck, "pricing");
        const low = Math.max(...[1, 2, 3].map((i) => sizeOf(part(g, `price-${i}`)))) <= sizeOf(part(g, "title"));
        expect([recipe, /the prices (stop|are) at \d+px/.test(notes(r))]).toEqual([recipe, low]);
        if (low) expect(notes(r)).toMatch(/weak-hierarchy/);
        expect(lint(r.deck, "display-leading")).toEqual([]);
        if (recipe !== "report" && lint(r.deck, "weak-hierarchy").some((f) => /price/.test(f.message))) expect(low).toBe(true);
      }
    });
  it("the slide's own title counts too, and a size given that small is the agent's choice, said without the remedy for long prices", () => {
    const { title: _t, ...rest } = PRICES(["1,250,000원", "약 2,400,000원", "980,000원"]);
    const r = ok(deckFor("forest", "pitch"), [{ op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 80, paragraphs: [{ runs: [{ text: "요금은 한 달 단위입니다", size: 56 }] }] } }, ins(0, "pricing", rest)]);
    expect(notes(r)).toMatch(/the prices stop at \d+px/);
    const s = ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES(["$12", "$24", "$99"], { size: "48" }))]);
    expect(notes(s)).toMatch(/the prices are at 48px, as "size" caps them/);
    const h = ok(ok(deckFor("forest", "pitch"), [ins(0, "pricing", PRICES(["약 52,000원", "월 39,000원", "월 99,000원"])), { op: "addSlide" }]).deck, [ins(1, "pricing", PRICES(["$12", "$24", "$99"]))]);
    expect(notes(h)).toMatch(/the prices are at 56px, held at their size on slide 1.*shorten the longest price there/);
  });
  it("a size that is no number of px fails and says what it takes", () => {
    const M = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기" };
    for (const size of ["abc", "0", "-5", "8", "", "96px", "Infinity", "1/2"]) {
      const m = failure(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size })]);
      expect([size, m]).toEqual([size, expect.stringMatching(/"size" is a number of px, 12 or more/)]);
    }
    for (const size of ["96", " 96 ", "72.5", "none"]) expect(failure(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size })])).toBe("");
    const d = structuredClone(ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { ...M, size: "96" })]).deck);
    for (const size of ["abc", "0"]) { group(d, "metric-grid").component!.options.size = size; const r = ok(d, [ins(0, "metric-grid", undefined, { replace: "metric-grid" })]); expect(notes(r)).toContain(`dropped: size ${size} (it is no size)`); expect(group(r.deck, "metric-grid").component!.options).not.toHaveProperty("size"); }
  });
});

describe("r10 m6: an error counts slides as results do: the number from 1, the id, the index an op takes", () => {
  const deck = () => ok(deckFor("forest", "pitch"), [{ op: "addSlide" }, { op: "addSlide" }, ins(2, "statement", { claim: "한 문장" }), { op: "add", slide: 1, element: { type: "text", name: "note" } }]).deck;
  const says = (op: unknown, i: number, d = deck()) => { const m = failure(d, [op]); expect([op, m]).toEqual([op, expect.stringContaining(`slide ${i + 1} [${d.slides[i].id}] index ${i}`)]); };
  it("stepRun, add to a parent, a replace on another slide, setAnimations (there, and where it is)", () => {
    says({ op: "stepRun", slide: 2, steps: [{ focus: ["nope"] }] }, 2);
    says({ op: "add", slide: 2, parent: "nope", element: { type: "text" } }, 2);
    says(ins(1, "statement", { claim: "x" }, { replace: "claim" }), 1, ok(deck(), [{ op: "add", slide: 1, element: { type: "group", name: "box", children: [{ type: "text", name: "claim" }] } }]).deck);
    const d = deck(), anim = { op: "setAnimations", slide: 2, animations: [{ target: "note", kind: "entrance", effect: "fade" }] };
    says(anim, 2, d);
    says(anim, 1, d);
    says({ op: "setAnimations", slide: 0, animations: [{ target: "ghost", kind: "entrance", effect: "fade" }] }, 0);
    const run = ok(deck(), [{ op: "stepRun", slide: 2, steps: [{ focus: ["claim"] }, { focus: ["claim"] }] }]).deck;
    says({ op: "stepRun", slide: 3, steps: [{ focus: ["claim"] }] }, 3, run);
    says({ op: "stepRun", slide: 3, steps: [{ focus: ["claim"] }] }, 2, run);
  });
  it("no error message of the core or the bridge names a slide by its index alone", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/core/ops.ts", "src/ai/bridge.ts", "src/ai/seen.ts", "src/ai/player.ts", "src/ai/images.ts", "src/ai/fit.ts"])
      expect([f, readFileSync(f, "utf8").split("\n").filter((l) => /slide \$\{(?:si|op\.slide|hit\.slideIndex|deck\.slides\.indexOf\([a-z0-9]+\))\}/.test(l))]).toEqual([f, []]);
  });
});

describe("r10 m7: exhibit's head band holds its own parts apart", () => {
  const E = { title: "분관 예약이 본관보다 빨리 늘었습니다", "chart-title": "분기별 예약", unit: "건", chart: "\t본관\n1분기\t900\n2분기\t1000", source: "자료: 도서관 집계" };
  const LONG = "02 이용 현황과 다음 분기 계획, 그리고 지점별 예약 이행률의 변화", DECK = "한빛 도서관 2026 이용 현황 리뷰 및 내년 계획";
  const band = (text: Record<string, string>) => { const d = ok(deckFor("ledger", "report"), [ins(0, "exhibit", { ...E, ...text })]).deck, g = group(d, "exhibit"); return { d, sec: part(g, "section-label"), fig: part(g, "exhibit-label")!, deck: part(g, "deck-name") }; };
  for (const sec of ["", "02 이용", "02 이용 현황과 다음 분기 계획", LONG, `${LONG} ${LONG}`]) for (const deck of ["", "이용 리뷰", DECK]) for (const fig of ["", "그림 12", "그림 12. 부록의 표 3을 다시 그림"])
    it(`section ${sec.length}, deck name ${deck.length}, figure label ${fig.length} characters`, () => {
      const b = band({ ...(sec && { "section-label": sec }), ...(deck && { "deck-name": deck }), ...(fig && { "exhibit-label": fig }) });
      expect(lint(b.d, "text-overlap")).toEqual([]);
      const parts = [b.sec, b.fig, b.deck].filter((e): e is TextEl => !!e);
      for (let i = 1; i < parts.length; i++) expect(parts[i].x - (parts[i - 1].x + parts[i - 1].w)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...parts.map((e) => e.x + e.w))).toBeLessThanOrEqual(1200);
      // The figure label has room for its words (14px bold Hangul is about 14px a character), and starts by the section's.
      expect(b.fig.w).toBeGreaterThanOrEqual(Math.min(400, (fig || "그림 1").length * 10));
    });
  it("a section label a report page holds on one line has the room here too, and a short one keeps the figure label beside it", () => {
    // Measured in the app: 354px of ink (the width it had was capped at 360). The figure label follows it, not 160px on.
    const a = band({ "section-label": LONG, "deck-name": DECK });
    expect(a.sec!.w).toBeGreaterThan(366);
    expect(a.fig.x).toBeLessThan(80 + 354 + 24 + 60);
    expect(band({ "section-label": `${LONG}, 지점 별첨`, "deck-name": DECK }).sec!.w).toBeGreaterThan(440);
    const b = band({ "section-label": "02 이용", "deck-name": DECK });
    expect(b.fig.x).toBeLessThan(170);
    // Measured in the app: at 41px it wrapped. A number before words is no figure with a unit at half size.
    expect(b.sec!.w).toBeGreaterThanOrEqual(52);
    const w = (t: string) => band({ "section-label": t }).sec!.w;
    expect(w("02 이용 현황") - w("가나 이용 현황")).toBeGreaterThan(-20);
    expect(w("02 이용 현황")).toBeGreaterThan(84);
    // Latin is drawn in the label's mono face, which is wider.
    expect(band({ "section-label": "Section 2. Use of the branches, next quarter" }).sec!.w).toBeGreaterThan(340);
  });
});

describe("r10 m8: a filled table is drawn and exported on the slide", () => {
  const made = (x: number, w: number, fillRow = 1) => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "table", name: "t", x, y: 200, w, h: 120, columns: [w / 2, w / 2], rows: [40, 40, 40], cells: [["편", "정시율"], ["첫 배", "96%"], ["막배", "91%"]].map((r) => r.map((t) => ({ paragraphs: [{ runs: [{ text: t }] }] }))), rules: { top: { color: "text", width: 2 }, rows: { color: "muted", width: 1 } } } }]).deck;
    return ok(d, [0, 1].map((col) => ({ op: "updateCell", slide: 0, target: "t", row: fillRow, col, props: { fill: "surface" } }))).deck.slides[0].elements[0] as TableEl;
  };
  for (const [x, w] of [[0, 1280], [0, 600], [5, 600], [80, 1120], [680, 600], [675, 600], [-20, 600], [700, 600]])
    it(`x ${x}, w ${w}: the fill stops at the slide's edges`, async () => {
      const { tableOutset, drawnColumns } = await import("./table"), t = made(x, w), o = tableOutset(t);
      const p = t.padding ?? 8, inside = x >= 0 && x + w <= 1280;
      expect(o).toEqual({ l: Math.max(0, Math.min(p, x)), r: Math.max(0, Math.min(p, 1280 - x - w)) });
      if (inside) { expect(t.x - o.l).toBeGreaterThanOrEqual(0); expect(t.x + t.w + o.r).toBeLessThanOrEqual(1280); }
      expect(drawnColumns(t).reduce((a, b) => a + b, 0)).toBeCloseTo(t.w + o.l + o.r);
      if (inside) {
        const { tableXml } = await import("../export/pptx/table"), x = tableXml(t, 2, "t", newDeck().theme, 1);
        expect(x).toContain(`<a:off x="${(t.x - o.l) * 9525}" y="${t.y * 9525}"/><a:ext cx="${(t.w + o.l + o.r) * 9525}"`);
        expect(x).not.toMatch(/<a:off x="-/);
      }
    });
});

describe("r10: what the new failures must not catch", () => {
  it("a re-run that turns every word off by name is not one that lost them", () => {
    const d = ok(deckFor("ledger", "report"), [ins(0, "page-furniture", { "section-label": "02 이용", "deck-name": "이용 리뷰" })]).deck;
    const r = ok(d, [ins(0, "page-furniture", { "section-label": "none", "deck-name": "none" }, { replace: "page-furniture" })]);
    expect(els(r.deck).filter((e) => e.type === "text").map((e) => slotOf(e))).toEqual(["page-number"]);
  });
  it("a component of the user's own whose parts are named variant and size takes words there", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "group", name: "card", children: ["variant", "size"].map((name, i) => ({ type: "text", name, x: 80, y: 80 + 60 * i, w: 300, h: 40, paragraphs: [{ runs: [{ text: name }] }] })) } }]).deck;
    const r = ok(d, [{ op: "saveComponent", slide: 0, target: "card", name: "Card" }]), c = r.saved![0];
    putUserComponent(c);
    try {
      const g = ok(r.deck, [{ op: "addSlide" }, ins(1, c.id, { variant: "왕복", size: "대형" })]).deck.slides[1].elements[0];
      expect(walk([g]).map((n) => textOf(n.el)).filter(Boolean)).toEqual(["왕복", "대형"]);
    } finally { dropUserComponent(c.id); }
  });
  it("a duration of years and months is no qualifier", () => {
    for (const t of ["1년 2개월", "1일 3시간"]) {
      const g = ok(deckFor("forest", "pitch"), [ins(0, "hero-stat", { number: t, caption: "준비" })]).deck.slides[0].elements[0] as GroupEl;
      const runs = part(g, "number")!.paragraphs[0].runs;
      expect([t, runs[0].size === Math.max(...runs.map((r) => r.size!))]).toEqual([t, true]);
    }
  });
});
