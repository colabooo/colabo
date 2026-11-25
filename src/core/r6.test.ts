// @vitest-environment happy-dom
// Round 6 fixes (W4, fix/r5-frictions): what the round-5 blind decks and the re-review found. Examples from other
// trades (a city library, a dental clinic chain, a ferry line), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { BUILTIN_COMPONENTS, imageSlotsOf, slotsOf } from "./components";
import { decodeDeck, encodeDeck } from "./file";
import { lintDeck } from "../lint/rules";
import { scaleOf } from "../kb";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const group = (d: Deck, slide = 0, i = 0) => d.slides[slide].elements[i] as GroupEl;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const runs = (d: Deck, slide = 0) => els(d, slide).flatMap((e) => (e.paragraphs ?? []).flatMap((p) => p.runs));
const bottom = (d: Deck, slide = 0) => Math.max(...els(d, slide).filter((e) => e.type !== "group" && e.y < 640).map((e) => e.y + e.h));

const EXHIBIT = { "exhibit-label": "그림 3", title: "치료 대기 시간이 분원 세 곳 모두에서 줄었습니다", "chart-title": "분원별 평균 대기 시간", chart: "분원\t작년\t올해\n강남\t32\t21\n분당\t28\t19\n일산\t35\t24", source: "자료: 치과 그룹 예약 집계(2026년 9월)" };
const TABLE = "운항편\t정시율\t비고\n아침 첫 배\t96%\t날씨 영향 적음\n오후 배\t88%\t물때 영향\n저녁 배\t91%\t승객 많음";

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

describe("r6 item 5: sizes", () => {
  const top = (e: Element | undefined) => Math.max(...(e as TextEl).paragraphs.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.size ?? 0)));
  const BA = (b: string, a: string) => ({ title: "예약 부도율이 줄었습니다", before: b, "before-label": "예약 알림 전", after: a, "after-label": "예약 알림 후", source: "자료: 치과 그룹 예약 집계" });
  it("before-after takes size, is held at the deck's size for its figures, and lint compares them (C11)", () => {
    const one = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: { ...BA("12%", "4%"), size: "96" } }]).deck;
    expect(top(named(one, "before"))).toBe(96);
    expect(top(named(one, "after"))).toBe(96);
    // A wide figure on one slide, a short one on the next: the second is held at the first's size and the note says so.
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "before-after", text: BA("3시간 10분", "45분") }]).deck;
    const first = top(named(d, "before"));
    const r = ok(d, [{ op: "addSlide", index: 1 }, { op: "insertComponent", slide: 1, component: "before-after", text: BA("12%", "4%") }]);
    expect(top(named(r.deck, "after", 1))).toBe(first);
    expect(notes(r)).toMatch(/held at \d+px, its size on slide 1/);
    // set apart by hand, lint sees it
    const apart = ok(d, [{ op: "addSlide", index: 1 }, { op: "insertComponent", slide: 1, component: "before-after", text: { ...BA("12%", "4%"), size: "160" } }]).deck;
    expect(top(named(apart, "after", 1))).toBeGreaterThan(first);
    expect(lintDeck(apart).filter((f) => f.rule === "role-size").map((f) => f.message).join("\n")).toMatch(/before-after "before\/after"/);
  });
  it("the role-size advice for a title names no size option (C5): a title steps down to fit its words", () => {
    const G = (title: string) => ({ title, "metric-1": "96%", "label-1": "정시 출항", "metric-2": "3.1회", "label-2": "하루 왕복", "metric-3": "18분", "label-3": "평균 대기" });
    const r = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: G("세 항로 모두 정시 출항") },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid", text: G("섬마을 세 항로가 올해 모두 정시 출항률 목표를 넘겼고 대기 시간도 줄었습니다, 내년에는 항로를 두 개 더 엽니다") },
    ]);
    // The title's own part of the line (its numbers, set smaller under a two-line title, take "size").
    const n = (notes(r).split("\n").find((l) => /"title" \d+px, but/.test(l)) ?? "").split('; "metric-#"')[0];
    expect(n).toMatch(/the title steps down to fit its words \(it has no size option\): shorten it/);
    expect(n).not.toMatch(/"size":/);
    const lint = lintDeck(r.deck).filter((f) => f.rule === "role-size" && /"title"/.test(f.message)).map((f) => f.message).join("\n");
    expect(lint).not.toMatch(/"size":/);
  });
  it("a four-number row is its own role (B4): it neither holds nor is held by a summary's three figures", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "38.4억", "label-1": "매출", "metric-2": "2.1만", "label-2": "환자", "metric-3": "18.3만", "label-3": "객단가" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "metric-grid-4", text: { "metric-1": "142.5억", "label-1": "분당", "metric-2": "110.9억", "label-2": "강남", "metric-3": "78.4억", "label-3": "수원", "metric-4": "55.1억", "label-4": "일산" } },
    ]);
    expect(top(named(d.deck, "metric-1"))).toBeGreaterThan(top(named(d.deck, "metric-1", 1)));
    expect(lintDeck(d.deck).filter((f) => f.rule === "role-size")).toEqual([]);
    expect(notes(d)).not.toMatch(/re-run the others/);
  });
});

export { type Element };

describe("r6 item 4: a titled block hangs from a rhythm under its title and grows into the body area", () => {
  const block = (d: Deck) => { const p = els(d).filter((e) => e.type !== "group" && e.name !== "title" && !/^(source|page-number|section-label|deck-name)$/.test(e.name)); return { top: Math.min(...p.map((e) => e.y)), bottom: Math.max(...p.map((e) => e.y + e.h)) }; };
  const titleEnd = (d: Deck) => { const t = named(d, "title")!; return t.y + t.h; };
  const GRID = { title: "세 분원의 진료 실적이 모두 올랐습니다", "metric-1": "92%", "label-1": "예약 이행률\n평일 기준", "metric-2": "3.4만", "label-2": "월 진료 건수\n세 분원 합계", "metric-3": "18분", "label-3": "평균 대기\n주말 기준", source: "자료: 치과 그룹 집계" };
  it("a metric grid under its title starts within a rhythm of it, not centred low under an empty band (C1, C8)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: GRID }]).deck;
    const b = block(d);
    expect(b.top - titleEnd(d)).toBeLessThanOrEqual(130);
    expect(b.bottom).toBeGreaterThanOrEqual(504);
  });
  it("a titled table with no h fills the body area as one given it does (C10 shape, no box)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { title: "세 운항편의 정시율", table: TABLE } }]).deck;
    expect(block(d).bottom).toBeGreaterThan(600);
    expect(block(d).top - titleEnd(d)).toBeLessThanOrEqual(80);
  });
  it("a comparison given the body area hangs from its top instead of floating centred (B14)", () => {
    const CMP = { title: "두 가지 확대안", "left-title": "① 순차 확대", "left-1": "분기마다 한 곳", "left-2": "인력 그대로", "right-title": "② 동시 확대", "right-1": "한 번에 세 곳", "right-2": "인력 2명 추가", recommend: "1" };
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "comparison", y: 244, h: 388, text: CMP }]).deck;
    const b = block(d);
    // From the box's top (its panel may start 24px over its title row), or lowered just to end on the balance line (555).
    expect(b.top <= 244 || Math.abs(b.bottom - 555) <= 8).toBe(true);
    expect(b.bottom).toBeGreaterThanOrEqual(554);
  });
  it("a process re-run with y and h re-fits into the box (A6), its numerals counters beside the names (A26)", () => {
    const P = { title: "주민이 할 수 있는 세 가지", "step-1": "예약 앱 받기", "step-1-body": "가입은 회원증으로", "step-2": "시간대 고르기", "step-2-body": "두 시간 단위 예약", "step-3": "안 쓰면 취소", "step-3-body": "다른 주민에게 돌아갑니다" };
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: P }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "process", replace: "process", y: 244, h: 388, text: {} }]).deck;
    const b = block(r);
    expect(b.top).toBe(244);
    expect(b.bottom).toBeLessThanOrEqual(632);
    const num = named(r, "num-1")!.paragraphs[0].runs[0].size!, name = named(r, "step-1")!.paragraphs[0].runs[0].size!;
    expect(num).toBeLessThanOrEqual(1.6 * name);
  });
});

describe("r6 item 7: one head band per deck", () => {
  const band = (d: Deck, slide: number) => ["section-label", "deck-name"].map((n) => { const e = named(d, n, slide)!; const r = e.paragraphs[0].runs[0]; return { n, x: e.x, y: e.y, w: e.w, h: e.h, weight: r.weight, color: r.color, size: r.size, align: e.paragraphs[0].align }; });
  it("page-furniture draws the head band report-page draws (B5): same places, weights and colours", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "report-page", text: { title: "분원별 실적", headline: "세 분원 모두 늘었습니다", body: "강남 +12%\n분당 +9%", "section-label": "01 실적", "deck-name": "치과 그룹 3분기 리뷰", source: "자료: 진료 집계" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "chart-pair", text: { "chart-1": "구분\t값\n강남\t3\n분당\t5", "chart-2": "구분\t값\n초진\t4\n재진\t6" } },
      { op: "insertComponent", slide: 1, component: "page-furniture", text: { "section-label": "01 실적", "deck-name": "치과 그룹 3분기 리뷰" } },
    ]).deck;
    expect(band(d, 1)).toEqual(band(d, 0));
  });
});

describe("r6 item 6: shipped text and the mix agree with the app", () => {
  it("an appendix after the close is outside the mix, and the close is the closing slide (C12)", async () => {
    const { mixLine } = await import("./outline");
    const d = ok(deckFor("cobalt", "pitch"), [
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "섬마을 항로 개편" } },
      ...[1, 2, 3, 4].map((i) => ({ op: "addSlide", index: i })),
      { op: "insertComponent", slide: 1, component: "statement", text: { claim: "아침 첫 배가 가장 붐빕니다" } },
      { op: "insertComponent", slide: 2, component: "table-clean", text: { title: "운항편별 정시율", table: TABLE } },
      { op: "insertComponent", slide: 3, component: "closing", text: { message: "새 시간표 시행을 승인해 주십시오" } },
      { op: "insertComponent", slide: 4, component: "table-clean", text: { title: "부록: 계산 근거", table: TABLE } },
    ]).deck;
    const m = mixLine(d);
    expect(m).toMatch(/^Mix of 2 slides/);
    expect(m).toMatch(/evidence 0\.50 \(aim 0\.5\): table-clean;/);
    expect(m).not.toMatch(/closing/);
    expect(m).toMatch(/after the close, an appendix \(not presented, outside the mix\): slide 5/);
  });
  it("the skill's example source line for a figure the user cites passes lint missing-source (A3)", async () => {
    const { readFileSync } = await import("node:fs");
    const skill = readFileSync("skills/colabo-deck/SKILL.md", "utf8");
    const line = /as its source line, starting with "자료:"[^(]*\("([^"]+)"/.exec(skill)?.[1];
    expect(line).toBeDefined();
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "40%", caption: "잠이 부족한 성인", footnote: line! } }]).deck;
    expect(lintDeck(d).filter((f) => f.rule === "missing-source")).toEqual([]);
  });
  it("pitch.md says its layouts-by-beat table is the investor sequence's (C2); keynote opens a one-background deck's sections on the inverted panel (A1)", async () => {
    const { readFileSync } = await import("node:fs");
    const pitch = readFileSync("skills/colabo-deck/kb/recipes/pitch.md", "utf8");
    expect(pitch).toMatch(/## Layouts by beat \(an investor deck\)\nThis table is the investor sequence's\. A proposal to one customer takes the layouts its own beats list above/);
    const { RECIPES } = await import("./recipes");
    const k = RECIPES.find((r) => r.id === "keynote")!;
    expect(k.beats.find((b) => b.id === "section-open")!.layouts).toContain("section-panel");
    expect(JSON.stringify(k)).not.toMatch(/with surface for section openers/);
    // and on daylight the panel is the text colour, not a near-bg surface
    const d = ok(deckFor("daylight", "keynote"), [{ op: "insertComponent", slide: 0, component: "section-panel", text: { number: "02", title: "밤을 되찾는 법" } }]).deck;
    expect((named(d, "panel") as unknown as { fill: string }).fill).toBe("text");
    expect(lintDeck(d).filter((f) => f.rule === "weak-hierarchy")).toEqual([]);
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
