// @vitest-environment happy-dom
// A replace (insertComponent over a placed component): what it keeps and carries, "none" that leaves a slot off and
// stays off, where the replaced block lands, holds it says, and the record it leaves. Titles keep their round and item
// ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from r5 on are from other
// trades (a clinic network, a ferry line, a city library, a hospital), never the test briefs; r4's follow its testers'
// decks (a keynote on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import type { Deck, Element, TextEl, GroupEl, TableEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, deckFor, els, named, notes, lint } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { BUILTIN_COMPONENTS, imageSlotsOf, slotsOf } from "./components";
import { decodeDeck, encodeDeck } from "./file";
import { scaleOf } from "../kb";

const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
const colours = (d: Deck, re: RegExp, slide = 0) => els(d, slide).filter((e) => re.test(e.name)).map((e) => `${e.name}:${(e as TextEl).paragraphs?.[0]?.runs[0]?.color}`).sort();
const GRID = { "metric-1": "1,250", "label-1": "Visits a day", "metric-2": "4,800", "label-2": "Tests a week", "metric-3": "9,600", "label-3": "Calls a month" };
const STEPS = { "step-1": "Book", "step-2": "See", "step-3": "Follow up" };
const AGENDA = { "item-1": "Where we are", "item-2": "What we change", "item-3": "What it costs" };
const group = (d: Deck, slide = 0, i = 0) => d.slides[slide].elements[i] as GroupEl;
const runs = (d: Deck, slide = 0) => els(d, slide).flatMap((e) => (e.paragraphs ?? []).flatMap((p) => p.runs));
const bottom = (d: Deck, slide = 0) => Math.max(...els(d, slide).filter((e) => e.type !== "group" && e.y < 640).map((e) => e.y + e.h));
const EXHIBIT = { "exhibit-label": "그림 3", title: "치료 대기 시간이 분원 세 곳 모두에서 줄었습니다", "chart-title": "분원별 평균 대기 시간", chart: "분원\t작년\t올해\n강남\t32\t21\n분당\t28\t19\n일산\t35\t24", source: "자료: 치과 그룹 예약 집계(2026년 9월)" };
const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";
const textOf = (e: TextEl | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
/** Every slot a note says was left off is not drawn. */
const leftOffTrue = (d: Deck, n: string, slide = 0) => {
  const said = [...n.matchAll(/left off ((?:"[^"]+"(?:, )?)+)/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  for (const s of said) expect(named(d, s, slide), `"${s}" said left off but drawn`).toBeUndefined();
  return said;
};
const HERO = { number: "3,000", caption: "한 해 운항 횟수" };
const CMP = { "left-title": "① 순차 확대", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "left-3": "예산 나눠 집행", "right-title": "② 동시 확대", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가", "right-3": "예산 한 번에" };

describe("r4 A9: \"none\" leaves a placed slot off in one replace", () => {
  it("process: the step bodies go, the steps stay", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "오늘부터 할 일", "step-1": "등은 아래로", "step-1-body": "갓을 씌운다", "step-2": "빈 곳은 끄기", "step-2-body": "타이머", "step-3": "별 세어 보기", "step-3-body": "한 달에 한 번" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "process", replace: "process", text: { "step-1-body": "none", "step-2-body": "none", "step-3-body": "none" } }]);
    expect(els(r.deck).filter((e) => /^step-\d-body$/.test(e.name))).toEqual([]);
    expect(els(r.deck).filter((e) => /^step-\d$/.test(e.name))).toHaveLength(3);
    expect(r.notes?.join(" ")).toMatch(/left off "step-1-body"/);
  });
  it("a value slot keeps reading \"none\" as its value (focus none lights nothing)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "주문 수신", "step-2": "자동 배차", focus: "none" } }]).deck;
    expect(els(d).filter((e) => e.type === "shape" && e.stroke?.color === "accent1")).toEqual([]);
  });
});

describe("r5 review 1: a replace carries options only into the same component", () => {
  it("metric-grid at size 80 replaced by hero-stat draws the hero-stat's own size, and says the options did not carry", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID, size: "80" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "metric-grid", text: { number: "3", caption: "New clinics this year" } }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3", caption: "New clinics this year" } }]).deck;
    expect(top(named(r.deck, "number"))).toBe(top(named(fresh, "number")));
    expect(top(named(r.deck, "number"))).toBeGreaterThan(80);
    expect(notes(r)).not.toMatch(/options kept/);
    expect(notes(r)).toMatch(/size 80\) were "metric-grid"'s and do not carry into "hero-stat"/);
  });
  it("process with focus 2 replaced by agenda lights what a fresh agenda lights", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { ...STEPS, focus: "2" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "agenda", replace: "process", text: AGENDA }]).deck;
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "agenda", text: AGENDA }]).deck;
    expect(colours(r, /^(item|number)-\d$/)).toEqual(colours(fresh, /^(item|number)-\d$/));
  });
});

describe("r5 review 2: a replace never pins a size the call did not ask for", () => {
  it("a long number drawn small, replaced by a short one, takes the short one's size", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "1,234,567,890", caption: "Tickets sold on the ferry line" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { number: "3" } }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3", caption: "Tickets sold on the ferry line" } }]).deck;
    expect(top(named(d, "number"))).toBeLessThan(top(named(fresh, "number")));
    expect(top(named(r.deck, "number"))).toBe(top(named(fresh, "number")));
    expect(notes(r)).not.toMatch(/options kept/);
  });
  it("a size the call gave is kept by a later replace that leaves it out (recorded on the group, saved with the deck)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3,000", caption: "Crossings a year", size: "120" } }]).deck;
    expect((d.slides[0].elements[0] as GroupEl).component).toMatchObject({ id: "hero-stat", options: { size: "120" } });
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { caption: "Crossings a year on the new line" } }]);
    expect(top(named(r.deck, "number"))).toBe(120);
    expect(notes(r)).toMatch(/options kept from its earlier calls: size 120/);
  });
});

describe("r5 review 3: every hold is said, and a narrow box does not set the deck's size", () => {
  it("a later grid of one- and two-digit figures is held and the result says so; lint sees such figures", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: GRID }, { op: "addSlide" }]).deck;
    const held = top(named(d, "metric-1"));
    const small = { "metric-1": "14", "label-1": "Clinics", "metric-2": "38", "label-2": "Nurses hired", "metric-3": "5", "label-3": "Evening sites" };
    const r = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: small }]);
    expect(top(named(r.deck, "metric-1", 1))).toBe(held);
    expect(notes(r)).toMatch(new RegExp(`held at ${held}px, its size on slide 1`));
    // Set larger on purpose, lint names it on that slide.
    const big = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: { ...small, size: "999" } }]).deck;
    expect(top(named(big, "metric-1", 1))).toBeGreaterThan(held * 1.1);
    expect(lintDeck(big).filter((w) => w.rule === "role-size").map((w) => w.slide)).toEqual([big.slides[1].id]);
  });
  it("a grid placed narrow (w 400) neither holds a full-width one nor is held against it", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", w: 400, text: GRID }, { op: "addSlide" }]).deck;
    expect((d.slides[0].elements[0] as GroupEl).component?.scale).toBeLessThan(1);
    const few = { "metric-1": "3", "label-1": "New clinics", "metric-2": "5", "label-2": "Evening sites" };
    const r = ok(d, [{ op: "insertComponent", slide: 1, component: "metric-grid", text: few }]);
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: few }]).deck;
    expect(top(named(r.deck, "metric-1", 1))).toBe(top(named(fresh, "metric-1")));
    expect(notes(r)).not.toMatch(/held at/);
    expect(lintDeck(r.deck).filter((w) => w.rule === "role-size")).toEqual([]);
  });
});

describe("r5 review 5: a kept option the new content cannot take is not claimed", () => {
  it("table-emphasis 4, replaced with a two-column table: dropped and said, not 'kept'", () => {
    const five = "Site\tQ1\tQ2\tQ3\tQ4\nNorth\t12\t14\t15\t17\nSouth\t9\t10\t12\t13";
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { table: five, "table-emphasis": "4" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { table: "Site\tVisits\nNorth\t412\nSouth\t388" } }]);
    const t = els(r.deck).find((e) => e.type === "table") as TableEl;
    expect(t.emphasisColumn).toBeUndefined();
    expect(notes(r)).not.toMatch(/options kept[^;]*table-emphasis/);
    expect(notes(r)).toContain("dropped: table-emphasis 4 (the new table has 2 columns)");
    expect((r.deck.slides[0].elements[0] as GroupEl).component?.options).toEqual({});
  });
});

describe("r6 item 1: \"none\" stays off and the result never claims a removal it did not do", () => {
  it("exhibit-label none on a replace (B8) is not drawn — not even the layout's own sample label — and a later replace keeps it off", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "exhibit", text: EXHIBIT }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "exhibit", replace: "exhibit", text: { "exhibit-label": "none" } }]);
    expect(named(r.deck, "exhibit-label")).toBeUndefined();
    expect(notes(r)).toMatch(/left off "exhibit-label"/);
    const again = ok(r.deck, [{ op: "insertComponent", slide: 0, component: "exhibit", replace: "exhibit", text: { title: "대기 시간이 세 분원 모두 줄었습니다" } }]).deck;
    expect(named(again, "exhibit-label")).toBeUndefined();
    // and on a first insert
    const fresh = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "exhibit", text: { ...EXHIBIT, "exhibit-label": "none" } }]).deck;
    expect(named(fresh, "exhibit-label")).toBeUndefined();
  });
  it("gradient none on a replace (A10) clears the name's gradient, as a fresh insert with none draws it", () => {
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "feature-name", text: { kicker: "둘", name: "조용한 바다", gradient: "hero" } }]).deck;
    expect(runs(d).some((r) => String(r.color).startsWith("gradient."))).toBe(true);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "feature-name", replace: "feature-name", text: { gradient: "none" } }]).deck;
    expect(runs(r).some((x) => String(x.color).startsWith("gradient."))).toBe(false);
    expect(lintDeck(r).filter((f) => f.rule === "gradient-use")).toEqual([]);
  });
  it("a recorded page-number none stays off through a later replace", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "page-furniture", text: { "section-label": "02 진료 실적", "page-number": "none" } }]).deck;
    expect(named(d, "page-number")).toBeUndefined();
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "page-furniture", replace: "page-furniture", text: { "section-label": "03 다음 분기" } }]).deck;
    expect(named(r, "page-number")).toBeUndefined();
  });
  // Every built-in, every optional text slot it draws: "none" on a replace leaves it off and a further replace keeps it off.
  const VALUE = /^(focus(-\d)?|current|accent|recommend|recommended|size|gradient|variant|now-at|anchor|bar-\d+|spec-\d+-at|table-(emphasis|columns|align)|page-number)$/;
  const sample = (c: string, slot: string): string | undefined => {
    if (VALUE.test(slot)) return undefined;
    if (slot === "table") return TABLE;
    if (/^chart(-\d)?$/.test(slot)) return "구분\t값\n봄\t3\n여름\t5\n가을\t4";
    if (/^(metric-\d|number|price-\d|figure|value-\d)$/.test(slot) || (c === "before-after" && /^(before|after)$/.test(slot))) return "12%";
    if (/^(year|date)-\d$/.test(slot)) return "2027";
    if (/^(num|number)-\d$/.test(slot)) return "01";
    if (/^mark-\d-\d$/.test(slot)) return "●";
    return /^(title|claim|message|line|takeaway|verdict|headline)$/.test(slot) ? "배가 제시간에 떠납니다" : "아침 첫 배";
  };
  for (const c of BUILTIN_COMPONENTS) {
    it(`${c.id}: every optional text slot set to "none" on a replace stays off`, () => {
      const base = deckFor("cobalt", "pitch"), sc = scaleOf(base.recipe);
      const images = new Set(imageSlotsOf(c, sc));
      const text = Object.fromEntries(slotsOf(c, sc).filter((s) => !images.has(s)).flatMap((s) => { const v = sample(c.id, s); return v === undefined ? [] : [[s, v]]; }));
      const r0 = applyOps(base, [{ op: "insertComponent", slide: 0, component: c.id, text }]);
      if (!r0.ok) return; // a combination the layout refuses (its limits) is not this test's
      const g0 = group(r0.deck);
      const drawn = new Set(walk(g0.children).map((n) => n.el.name));
      for (const slot of Object.keys(text).filter((s) => drawn.has(s) && !(c.required ?? []).includes(s) && s !== "title" || (s === "title" && !(c.required ?? []).includes(s) && drawn.has(s)))) {
        const r = applyOps(r0.deck, [{ op: "insertComponent", slide: 0, component: c.id, replace: g0.id, text: { [slot]: "none" } }]);
        if (!r.ok) continue;
        expect(walk(group(r.deck).children).some((n) => n.el.name === slot), `${c.id} ${slot}`).toBe(false);
        const again = applyOps(r.deck, [{ op: "insertComponent", slide: 0, component: c.id, replace: g0.id, text: {} }]);
        if (again.ok) expect(walk(group(again.deck).children).some((n) => n.el.name === slot), `${c.id} ${slot} after a second replace`).toBe(false);
      }
    });
  }
});

describe("r6 item 2: a replace keeps the box its earlier calls gave", () => {
  it("a table given the body area keeps it when a replace changes only its title (B11, C10)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", y: 244, h: 388, text: { title: "세 운항편의 정시율", table: TABLE } }]).deck;
    const end = bottom(d);
    expect(end).toBeGreaterThan(600);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "table-clean", replace: "table-clean", text: { title: "아침 첫 배가 가장 정확합니다" } }]);
    expect(bottom(r.deck)).toBe(end);
    expect(notes(r)).toMatch(/its box kept from its earlier calls: h 388/);
    expect(group(r.deck).component?.box).toEqual({ y: 244, h: 388 });
  });
  it("a group placed narrow (w) keeps its width and scale through a replace that gives no w", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", w: 560, text: { "metric-1": "96%", "label-1": "아침 첫 배", "metric-2": "88%", "label-2": "오후 배" } }]).deck;
    const w0 = group(d).w, s0 = group(d).component?.scale;
    expect(s0).toBeCloseTo(0.5, 2);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-2": "오후 배(물때)" } }]).deck;
    expect(group(r).w).toBeCloseTo(w0, 0);
    expect(group(r).component?.scale).toBeCloseTo(s0!, 2);
  });
});

describe("r6 item 3: the record stays right", () => {
  const GRID = (a: string) => ({ "metric-1": a, "label-1": "예약 이행률", "metric-2": "41%", "label-2": "재방문", "metric-3": "5.1×", "label-3": "회전" });
  it("(a) a group narrowed later with update w + scaleText records its scale and does not set the deck's size", () => {
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID("15곳"), title: "올해 분원 실적" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid", text: { ...GRID("12곳"), title: "작년 분원 실적" } },
      { op: "update", target: "metric-grid", slide: 1, props: { w: 560, scaleText: true } },
    ]).deck;
    expect(group(d, 1).component?.scale).toBeCloseTo(0.5, 2);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "label-2": "재방문율" } }]);
    expect(notes(r)).not.toMatch(/held at|its size on slide 2|on slide 2/);
    expect(lintDeck(r.deck).filter((f) => f.rule === "role-size")).toEqual([]);
  });
  it("(b) a recorded focus whose slot was left off is dropped, not noted as kept", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...GRID("15곳"), focus: "3" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { "metric-3": "none" } }]);
    expect(notes(r)).not.toMatch(/options kept from its earlier calls: focus 3/);
    expect(notes(r)).toMatch(/dropped: focus 3/);
    expect(group(r.deck).component?.options.focus).toBeUndefined();
  });
  it("(c) a bad record value never blocks the file: it is read as text or dropped", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "3,000", caption: "한 해 운항 횟수", size: "120" } }]).deck;
    const bad = structuredClone(d) as unknown as { slides: { elements: Record<string, unknown>[] }[] };
    (bad.slides[0].elements[0].component as Record<string, unknown>) = { id: "hero-stat", options: { size: 120, focus: { x: 1 }, tag: true }, scale: -2, box: { h: "tall", y: 200 } };
    const bytes = encodeDeck(bad as unknown as Deck, () => undefined);
    const back = decodeDeck(bytes).deck;
    expect((back.slides[0].elements[0] as GroupEl).component).toEqual({ id: "hero-stat", options: { size: "120", tag: "true" }, box: { y: 200 } });
    (bad.slides[0].elements[0].component as unknown) = "hero-stat";
    expect((decodeDeck(encodeDeck(bad as unknown as Deck, () => undefined)).deck.slides[0].elements[0] as GroupEl).component).toBeUndefined();
  });
  it("(d) update cannot write the record", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: GRID("15곳") }]).deck;
    const r = applyOps(d, [{ op: "update", target: "metric-grid", slide: 0, props: { component: { id: "hero-stat", options: { size: "40" } } } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/'component' is the app's record/);
  });
});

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
