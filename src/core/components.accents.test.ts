// @vitest-environment happy-dom
// Accents and monotony across a deck: what a layout lights (a process step, a hero number, a chart's focus), the
// accent-hues and blank-slide lint, a theme's own name, a bullet's line break. Titles keep their round and item ids (r4
// B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples are from other trades (a clinic
// network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { walk } from "./tree";
import { ok, notes, lint, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { presetTheme, THEME_IDS, themeName } from "./themes";
import { KB_RECIPES } from "../kb";

const deckFor = (preset: string, recipe: string, more: object = {}) => ok(newDeck(), [{ op: "setTheme", preset, recipe, ...more }]).deck;
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;

describe("r11 item 4: what lint and the layouts missed", () => {
  it("a blank slide is said in the whole deck's lint, not for a dark pause, a one-slide deck or a slide being built (A18)", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "hero-stat", { number: "42%", caption: "정원을 못 채운 배" }), { op: "addSlide" }, { op: "addSlide", background: "text" }, ins(0, "page-furniture", { "section-label": "항로" }, { slides: [1] })]).deck;
    expect(lint(d, "blank-slide").map((f) => f.slide)).toEqual([d.slides[1].id]);
    expect(lintDeck(d, { slides: [d.slides[1].id] }).filter((f) => f.rule === "blank-slide")).toEqual([]);
    expect(lint(newDeck(), "blank-slide")).toEqual([]);
  });

  it("accent-hues names the slide and the element that hold the extra hue, and is filed there (A16)", () => {
    const d = ok(deckFor("daylight", "keynote"), [ins(0, "hero-stat", { number: "42%", caption: "정원을 못 채운 배" }), { op: "addSlide" }, { op: "addSlide" }, { op: "add", slide: 2, element: { type: "shape", name: "lamp", geometry: "ellipse", x: 500, y: 200, w: 200, h: 200, fill: "#b36b00" } }]).deck;
    const [f, ...rest] = lint(d, "accent-hues");
    expect(rest).toEqual([]);
    expect([f.slide, f.element]).toEqual([d.slides[2].id, d.slides[2].elements[0].id]);
    expect(f.message).toMatch(/uses 2 accent hues \(210°, 30°\).*30° is on slide 3 \("lamp"\)$/);
  });

  for (const recipe of ["keynote", "pitch"])
    it(`${recipe}: a focus-list and its title share an axis: centred both, or both at the margin where it reaches across (A8)`, () => {
      const items = { "item-1": "신분증", "item-2": "승선권", "item-3": "멀미약", "item-4": "겉옷", focus: "2" };
      const at = (text: Record<string, string>, n: string) => { const p = part(group(ok(deckFor("daylight", recipe), [ins(0, "focus-list", text)]).deck, "focus-list"), n); return [p.paragraphs[0].align ?? "left", p.x]; };
      for (const t of [items, { ...items, "item-3": "멀미약과 물 한 병" }]) for (const n of [1, 2, 3, 4]) expect(at({ title: "배를 타기 전에", ...t }, `item-${n}`)).toEqual(at({ title: "배를 타기 전에", ...t }, "title"));
      const long = { title: "배를 타기 전에", "item-1": "신분증은 배에 오르기 전에 다시 확인합니다", "item-2": "승선권은 휴대전화에 저장해 둡니다", focus: "1" };
      expect(at(long, "item-1")).toEqual(["left", 80]);
      expect(at(long, "title")).toEqual(["left", 80]);
      expect(at(items, "item-1")[0]).toBe("center");
      // Nothing for lint to ask of either.
      for (const t of [{ title: "배를 타기 전에", ...items }, long]) expect(lint(ok(deckFor("daylight", recipe), [ins(0, "focus-list", t)]).deck, "vertical-balance")).toEqual([]);
    });
});

describe("r11 item 5: the theme's name and a bullet's line break", () => {
  it("a theme with an accent or another token of its own keeps its preset's name, with what is its own (B3, B4)", () => {
    for (const id of THEME_IDS) {
      const t = presetTheme(id);
      expect(themeName(t)).toBe(id);
      expect(themeName({ ...t, colors: { ...t.colors, accent1: "#8A3B12" } }), id).toBe(`${id} with accent1 #8A3B12`);
    }
    const ink = presetTheme("ink");
    expect(themeName({ ...ink, colors: { ...ink.colors, accent1: "#8a3b12", receded: "#a89f93" } })).toBe("ink with accent1 #8a3b12, receded #a89f93");
    expect(themeName(newDeck().theme)).toBeUndefined();
    expect(themeName({ ...ink, fonts: { heading: "Arial", body: "Arial" } })).toBeUndefined();
  });

  it("ko-orphan's advice in a bullet is a break inside it, which keeps one bullet (B12)", () => {
    const note = "방문이 준 관은 공사로 닫았던 북부관 한 곳\n내년 봄 다시 열면 방문이 오를 것";
    const d = ok(deckFor("ink", "report"), [ins(0, "kpi-verdict", { "metric-label": "대출 권수", verdict: "대출은 늘었다", chart: "해\t대출\n2024\t40\n2025\t42", note })]).deck, el = part(group(d, "kpi-verdict"), "note");
    const said = (x: Deck, id: string) => lintDeck(x, { orphans: () => [id] }).filter((f) => f.rule === "ko-orphan").map((f) => f.message).join();
    expect(said(d, el.id)).toContain('"\\u2028" between phrases');
    const broken = ok(d, [ins(0, "kpi-verdict", { note: note.replace("닫았던 ", "닫았던\u2028") }, { replace: "kpi-verdict" })]).deck;
    expect(part(group(broken, "kpi-verdict"), "note").paragraphs).toHaveLength(2);
    // A title's is still a "\n".
    const t = ok(deckFor("ink", "report"), [ins(0, "metric-grid", { title: "한 해의 도서관이 걸어온 길", "metric-1": "42만 권", "label-1": "대출" })]).deck;
    expect(said(t, part(group(t, "metric-grid"), "title").id)).toContain('"\\n" between phrases');
  });
});

describe("r11 item 6: monotony and focus", () => {
  const three = { title: "병원을 아는 팀", "metric-1": "14년", "label-1": "접수 시스템 운영", "metric-2": "62곳", "label-2": "함께한 병원", "metric-3": "9명", "label-3": "전담 인력" };
  const color = (g: GroupEl, n: string) => part(g, n).paragraphs[0].runs[0].color;
  const size = (g: GroupEl, n: string) => Math.max(...part(g, n).paragraphs[0].runs.map((r) => r.size!));
  const uses = (d: Deck) => lint(d, "accent-uses").map((f) => f.message);

  for (const recipe of ["pitch", "report", "keynote"])
    for (const n of [2, 3, 4])
      it(`${recipe}: metric-grid "lead" sets one of ${n} figures large and the others beside it, its own role (C2)`, () => {
        const text = Object.fromEntries(Object.entries({ ...three, "metric-4": "3곳", "label-4": "지사" }).filter(([k]) => !/\d$/.test(k) || Number(k.at(-1)) <= n));
        const id = n === 4 ? "metric-grid-4" : "metric-grid", d = ok(deckFor("forest", recipe), [ins(0, id, { ...text, variant: "lead", focus: "2" })]).deck, g = group(d, id);
        for (const k of [1, 3, 4].filter((x) => x <= n)) { expect(size(g, "metric-2")).toBeGreaterThanOrEqual(1.3 * size(g, `metric-${k}`)); expect(part(g, `metric-${k}`).x).toBe(688); }
        expect([part(g, "metric-2").x, color(g, "metric-2"), color(g, "metric-1")]).toEqual([80, "accent1", undefined]);
        expect(Math.max(...g.children.filter((e) => !/^(source|page-number)/.test(e.name)).map((e) => e.y + e.h))).toBeLessThanOrEqual(633);
        for (const rule of ["sibling-size", "text-overlap", "accent-uses", "vertical-balance"]) expect(lint(d, rule), rule).toEqual([]);
        // Kept by a replace, and it neither holds nor is held by a plain grid's size.
        const again = ok(d, [ins(0, id, { "label-1": "접수 운영" }, { replace: id })]).deck;
        expect(size(group(again, id), "metric-2")).toBe(size(g, "metric-2"));
        const two = ok(d, [{ op: "addSlide" }, ins(1, id, Object.fromEntries(Object.entries(text).filter(([k]) => k !== "title")))]);
        expect(lint(two.deck, "role-size")).toEqual([]);
        expect(notes(two)).not.toContain("held at");
      });

  it("a pitch's team beat has a page for names without photos and for facts only (C2)", () => {
    expect(KB_RECIPES.find((r) => r.id === "pitch")!.beats.find((b) => b.id === "team")!.layouts).toEqual(["team", "team-list", "metric-grid"]);
  });

  it("process lights the step it names by its numeral, across and down, and counts as one accent (C16)", () => {
    const STEPS = { title: "네 단계", "step-1": "진단", "step-2": "설치", "step-3": "시범", "step-4": "확대", focus: "3" };
    for (const variant of ["columns", "rows"]) for (const recipe of ["pitch", "report"]) {
      const d = ok(deckFor("forest", recipe), [ins(0, "process", { ...STEPS, variant })]).deck, g = group(d, "process");
      expect([1, 2, 3, 4].map((k) => color(g, `num-${k}`)), variant).toEqual(["muted", "muted", "accent1", "muted"]);
      expect(uses(d)).toEqual([]);
      const none = group(ok(deckFor("forest", recipe), [ins(0, "process", { ...STEPS, variant, focus: "0" })]).deck, "process");
      expect(color(none, "num-3")).toBe("muted");
    }
  });

  it("a hero number's accent is its author's: \"0\" sets it in the text colour and a replace keeps that (C17)", () => {
    for (const recipe of ["pitch", "keynote", "report"]) {
      const d = ok(deckFor("forest", recipe), [ins(0, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루", accent: "0" })]).deck;
      expect(color(group(d, "hero-stat"), "number")).toBe("text");
      expect(color(group(ok(d, [ins(0, "hero-stat", { number: "9시간" }, { replace: "hero-stat" })]).deck, "hero-stat"), "number")).toBe("text");
      expect(color(group(ok(d, [ins(0, "hero-stat", { accent: "1" }, { replace: "hero-stat" })]).deck, "hero-stat"), "number")).toBe("accent1");
      expect(color(group(ok(deckFor("forest", recipe), [ins(0, "hero-stat", { number: "8시간", caption: "접수에 쓰는 하루" })]).deck, "hero-stat"), "number")).toBe("accent1");
    }
  });

  describe("a report page lights the row it is about (B14)", () => {
    type Table = Extract<Element, { type: "table" }>;
    const T = "관\t목표\t실적\n강변\t13\t14\n중앙\t11\t12\n북부\t10\t9";
    const table = (d: Deck) => walk(d.slides[0].elements).map((n) => n.el).find((e): e is Table => e.type === "table")!;
    const litRows = (d: Deck) => table(d).cells.flatMap((row, r) => (row[0].fill === "surface" && row[0].paragraphs[0].runs[0].color === "accent1" && row.every((c) => c.fill === "surface") ? [r] : []));
    for (const [what, op] of [["table-clean", (focus: object) => ins(0, "table-clean", { table: T, ...focus })], ["report-page", (focus: object) => ins(0, "report-page", { title: "관별", headline: "북부만 목표에 못 미쳤다", table: T, ...focus })]] as const)
      it(`${what}: focus by number or first cell; kept, moved and taken off by a replace`, () => {
        const d = ok(deckFor("ink", "report"), [op({ focus: "북부" })]).deck;
        expect(litRows(d)).toEqual([3]);
        expect(litRows(ok(deckFor("ink", "report"), [op({ focus: "3" })]).deck)).toEqual([3]);
        expect(litRows(ok(d, [ins(0, what, undefined, { replace: what })]).deck)).toEqual([3]);
        expect(litRows(ok(d, [ins(0, what, { focus: "1" }, { replace: what })]).deck)).toEqual([1]);
        const off = ok(d, [ins(0, what, { focus: "none" }, { replace: what })]).deck;
        expect(litRows(off)).toEqual([]);
        expect(JSON.stringify(table(off).cells)).not.toMatch(/surface|accent1/);
        // No row is lit unless one is named: which row a page is about only its author knows.
        expect(litRows(ok(deckFor("ink", "report"), [op({})]).deck)).toEqual([]);
        expect(uses(d)).toEqual([]);
        // A hand-set fill on another row is kept.
        const hand = ok(d, [{ op: "updateCell", target: "table", row: 1, col: 1, props: { fill: "surface" } }, ins(0, what, { focus: "2" }, { replace: what })]).deck;
        expect([table(hand).cells[1][1].fill, litRows(hand)]).toEqual(["surface", [2]]);
      });
    it("a row the new data has not is dropped and said", () => {
      const r = ok(ok(deckFor("ink", "report"), [ins(0, "table-clean", { table: T, focus: "3" })]).deck, [ins(0, "table-clean", { table: "관\t목표\n강변\t13" }, { replace: "table-clean" })]);
      expect(notes(r)).toContain("dropped: focus 3");
      expect(litRows(r.deck)).toEqual([]);
    });
    it("spec-list lights a row's key, comparison its recommended title; neither by default", () => {
      const s = group(ok(deckFor("ink", "report"), [ins(0, "spec-list", { "key-1": "개관", "value-1": "주 6일", "key-2": "자료", "value-2": "신간 70%", focus: "2" })]).deck, "spec-list");
      expect([color(s, "key-1"), color(s, "key-2")]).toEqual(["muted", "accent1"]);
      const plain = group(ok(deckFor("ink", "report"), [ins(0, "spec-list", { "key-1": "개관", "value-1": "주 6일" })]).deck, "spec-list");
      expect(color(plain, "key-1")).toBe("muted");
      const C = { "left-title": "전 관 22시", "left-1": "열두 명", "right-title": "두 관 24시", "right-1": "여덟 명" };
      const g = group(ok(deckFor("ink", "report"), [ins(0, "comparison", { ...C, recommend: "2" })]).deck, "comparison"), panel = part<Element>(g, "right-panel"), rule = part<Element>(g, "right-rule");
      expect([color(g, "left-title"), color(g, "right-title")]).toEqual([undefined, "accent1"]);
      // The panel holds its column's rules (they ran 16px past its right edge).
      expect([rule.x - panel.x, panel.x + panel.w - rule.x - rule.w]).toEqual([24, 24]);
    });
  });

  it("chart-focus with two bars: labels a step larger, the scale ends at the longest bar, the header's unit over it (C10)", () => {
    const CH = { takeaway: "창구가 두 배를 처리합니다", chart: "방식\t처리(건/일)\n전화\t180\n창구\t360" };
    for (const [recipe, z] of [["pitch", 28], ["report", 20], ["keynote", 36]] as const) {
      const g = group(ok(deckFor("forest", recipe), [ins(0, "chart-focus", CH)]).deck, "chart-focus"), c = part<ChartEl>(g, "chart");
      expect([c.fontSize, c.max], recipe).toEqual([z, 360]);
      if (recipe !== "keynote") expect(part(g, "unit").paragraphs[0].runs[0].text).toBe("단위: 건/일");
    }
    const unit = (more: object) => part(group(ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { ...CH, ...more })]).deck, "chart-focus"), "unit")?.paragraphs[0].runs[0].text;
    expect([unit({ unit: "하루 처리 건수" }), unit({ unit: "none" }), unit({ chart: CH.chart.replace("(건/일)", "") })]).toEqual(["하루 처리 건수", undefined, undefined]);
    // A fuller chart keeps the chart text and a round scale end.
    const six = part<ChartEl>(group(ok(deckFor("forest", "pitch"), [ins(0, "chart-focus", { ...CH, chart: `방식\t건\n${[1, 2, 3, 4, 5, 6].map((k) => `${k}월\t${170 + k}`).join("\n")}` })]).deck, "chart-focus"), "chart");
    expect([six.fontSize, six.max]).toEqual([22, undefined]);
  });
});
