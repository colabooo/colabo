// @vitest-environment happy-dom
// Holding sizes across a deck: every role at its smallest in one op, holdSizes in one pass, one figure leading, a size
// image-full does not reach. Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction
// logs' and the reviews'. Examples are from other trades (a clinic network, a ferry line, a city library, a hospital),
// never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps, holdPlan } from "./ops";
import { walk } from "./tree";
import { ok, notes, lint, ins } from "./fixtures/deck";
import { prepareFitOps } from "../ai/fit";
import { prepareBatch } from "../ai/batch";

const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const sizeOf = (e: Element) => Math.max(...(e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.size ?? 0)));

describe("r11 item 7: every role at its smallest in one op (A9, C11)", () => {
  const claims = ["접수는 짧게\n진료는 길게", "창구에서 환자가 기다리는 시간을\n열 명이 다시 나눠 씁니다"];
  // Larger first, so nothing holds the first at the second's size.
  const deck = () => ok(deckFor("forest", "pitch"), [
    ins(0, "statement-center", { claim: claims[0] }), { op: "addSlide" }, ins(1, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루" }), { op: "addSlide" }, ins(2, "statement-center", { claim: claims[1], size: "64" }), { op: "addSlide" }, ins(3, "hero-stat", { number: "1,240억 원", caption: "한 해 진료비", size: "128" }),
  ]).deck;

  it("re-runs what is larger at the smallest, and lint role-size has nothing left to say; the result names them", () => {
    const d = deck();
    expect(lint(d, "role-size").length).toBeGreaterThanOrEqual(2);
    const r = ok(d, [{ op: "holdSizes" }]);
    expect(lint(r.deck, "role-size")).toEqual([]);
    expect(notes(r)).toMatch(/holdSizes: held statement "claim" at 64px on slide 1 \(its size on slide 3\); hero-stat "number" at \d+px on slide 2 \(its size on slide 4\)/);
    // Untouched: the tightest slides, and the words of those re-run.
    for (const i of [2, 3]) expect(JSON.stringify(r.deck.slides[i])).toBe(JSON.stringify(d.slides[i]));
    expect(part(group(r.deck, "statement-center"), "claim").paragraphs.map((p) => p.runs.map((x) => x.text).join(""))).toEqual(claims[0].split("\n"));
    // Once even, it changes nothing and says so.
    const again = ok(r.deck, [{ op: "holdSizes" }]);
    expect(JSON.stringify(again.deck.slides)).toBe(JSON.stringify(r.deck.slides));
    expect(notes(again)).toContain("one size already");
  });

  it("components limits it; an unknown one fails; a step run's slide is named, not changed", () => {
    const d = deck(), r = ok(d, [{ op: "holdSizes", components: ["hero-stat"] }]);
    expect(JSON.stringify(r.deck.slides[0])).toBe(JSON.stringify(d.slides[0]));
    expect(JSON.stringify(r.deck.slides[1])).not.toBe(JSON.stringify(d.slides[1]));
    expect(applyOps(d, [{ op: "holdSizes", components: ["hero"] }]).ok).toBe(false);
    const M = (n: string) => ({ "metric-1": n, "label-1": "환자", "metric-2": "62곳", "label-2": "병원" });
    const run = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", M("14년")), { op: "stepRun", slide: 0, steps: [{ focus: ["metric-1"] }, { focus: ["metric-2"] }] }, { op: "addSlide" }, ins(2, "metric-grid", { ...M("1,240억 원"), size: "72" })]).deck;
    const s = ok(run, [{ op: "holdSizes" }]);
    expect(JSON.stringify(s.deck.slides)).toBe(JSON.stringify(run.slides));
    expect(notes(s)).toContain("a step run's first slide");
  });

  it("through the app each re-run is measured as an insert is, and the plan is one line of the result", async () => {
    const d = deck(), seen: string[] = [];
    const r = await prepareFitOps(d, prepareBatch(d, [{ op: "holdSizes" }]).steps, async (_s, _t, ids) => { seen.push(...ids); return { overflow: new Set(), lines: new Map() }; });
    expect(r.steps.map((s) => (s.op as { op: string }).op)).toEqual(["insertComponent", "insertComponent"]);
    expect(seen.length).toBeGreaterThan(0);
    expect(r.steps[0].notes![0]).toMatch(/^holdSizes: held/);
    const done = ok(d, r.steps.map((s) => s.op)).deck;
    expect(lint(done, "role-size")).toEqual([]);
  });
});

describe("r12 m6: holdSizes is one pass", () => {
  it("one drawn smaller than it was held at holds the others too, and the note says the sizes drawn", () => {
    const d = ok(deckFor("ink", "launch"), [{ op: "addSlide" }, ins(0, "metric-grid-2", { title: "지표 제목입니다", "metric-1": "3배", "label-1": "작년보다 늘어난 회전율의 평균값", "metric-2": "1,234,567", "label-2": "이행률" }), ins(1, "metric-grid", { title: "지표 제목입니다", "metric-1": "약 6배", "label-1": "대기\n오전 기준", "metric-2": "0.8%", "label-2": "평균 대기 시간", size: "200", variant: "columns" }, { h: 260, y: 260 })]).deck;
    const r = ok(d, [{ op: "holdSizes" }]), size = (i: number, name: string) => sizeOf(part(group(r.deck, name, i), "metric-1"));
    expect(holdPlan(r.deck).ops).toEqual([]);
    expect(size(0, "metric-grid-2")).toBe(size(1, "metric-grid"));
    expect(notes(r)).toContain(`metric-grid "metric-#" at ${size(0, "metric-grid-2")}px on slide`);
    expect(lint(r.deck, "role-size")).toEqual([]);
  });
  it("as the app fits it, too: one step a layout", async () => {
    const d = ok(deckFor("ink", "launch"), [{ op: "addSlide" }, ins(0, "metric-grid-2", { title: "지표 제목입니다", "metric-1": "3배", "label-1": "작년보다 늘어난 회전율의 평균값", "metric-2": "1,234,567", "label-2": "이행률" }), ins(1, "metric-grid", { title: "지표 제목입니다", "metric-1": "약 6배", "label-1": "대기\n오전 기준", "metric-2": "0.8%", "label-2": "평균 대기 시간", size: "200", variant: "columns" }, { h: 260, y: 260 })]).deck;
    const { steps } = await prepareFitOps(d, prepareBatch(d, [{ op: "holdSizes" }]).steps, async () => ({ overflow: new Set<string>(), lines: new Map<string, number>() }));
    expect(new Set(steps.map((s) => (s.op as { replace: string }).replace)).size).toBe(steps.length);
    expect(holdPlan(ok(d, steps.map((s) => s.op)).deck).ops).toEqual([]);
    expect(steps[0].notes![0]).toMatch(/^holdSizes: held metric-grid "metric-#" at \d+px on slide/);
  });
  it("a cap under a layout's smallest is kept to", () => {
    const four = (size: string, variant?: string) => ok(deckFor("ink", "pitch"), [ins(0, "metric-grid-4", { ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`metric-${i}`, "82%"], [`label-${i}`, "이행률"]])), size, ...(variant && { variant }) })]).deck;
    for (const v of [undefined, "lead"]) expect(Math.max(...[1, 2, 3, 4].map((i) => sizeOf(part(group(four("48", v), "metric-grid-4"), `metric-${i}`)))), v).toBe(48);
  });
});

describe("r12 m7, m8: one figure leading", () => {
  const lead = (recipe: string, n: number, figs: string[], labels: string[]) => ok(deckFor("daylight", recipe), [ins(0, n === 4 ? "metric-grid-4" : "metric-grid", { variant: "lead", ...Object.fromEntries(Array.from({ length: n }, (_, i) => [[`metric-${i + 1}`, figs[i % figs.length]], [`label-${i + 1}`, labels[i % labels.length]]]).flat()), ...(recipe === "report" && { title: "창구 실적" }) })]).deck;
  it("raises no near-align, on any recipe, with any figures and labels", () => {
    const said: string[] = [];
    for (const recipe of ["keynote", "launch", "pitch", "report", "ir", "review", "editorial", "lesson"]) for (const n of [2, 3, 4]) for (const figs of [["82%"], ["1,234억", "24분", "9.8억", "12"], ["4.6"]]) for (const labels of [["이행률"], ["평균 대기\n오전 기준", "올해"], ["창구 앞에서 기다린 시간의 평균값", "지점"], ["Share of visits kept"]])
      for (const f of lint(lead(recipe, n, figs, labels), "near-align")) said.push(`${recipe} ${n} ${figs} ${labels}: ${f.message}`);
    expect(said).toEqual([]);
  });
  it("a long label under the leading figure leaves the others' figures their size", () => {
    const rest = (l: string) => [2, 3, 4].map((i) => sizeOf(part(group(lead("pitch", 4, ["1,234억", "24분", "9.8억", "12"], [l, "평균 대기", "올해", "지점"]), "metric-grid-4"), `metric-${i}`)));
    expect(rest("Average share of bookings honoured per branch since the new system")).toEqual(rest("이행률"));
    expect(rest("이행률")[0]).toBeGreaterThanOrEqual(56);
  });
});

describe("r12 m10: image-full says a size it does not reach", () => {
  const cap = "강변관 열람실의 아침, 문을 열기 전 사서가 자리를 정리하는 긴 설명";
  it("with the size drawn and why; one it reaches says nothing", () => {
    expect(notes(ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: cap, size: "80" })]))).toMatch(/"size":"80" is the most it may take and is not reached: drawn at \d+px, as large as "강변관/);
    expect(notes(ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: "아침 열람실", size: "44" })]))).not.toContain("not reached");
  });
});
