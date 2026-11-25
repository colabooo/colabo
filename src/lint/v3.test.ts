// The design system's lint rules at their edges: each case is set up so that one threshold, branch or exemption decides it,
// with the expected numbers worked out by hand in the comments (rules.json values: words.actionTitle hangul [6, 14],
// contrast.text.min large 3, deck.compositionRun.max keynote 3, deck.stepRun.max 6, type.focal.min keynote 64,
// type.focalRatio.min keynote 2.5, color.accentHues.max keynote 1, emphasis.dimOpacity max 0.35).
import { beforeAll, describe, expect, it } from "vitest";
import { getAsset, putAsset } from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { applyOps } from "../core/ops";
import { RULES } from "../kb";
import { lintDeck } from "./rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}): Paragraph => ({ runs: [{ text, ...run }] });
const text = (id: string, x: number, y: number, w: number, h: number, ps: Paragraph[], extra: object = {}): Element => ({ id, name: id, type: "text", x, y, w, h, paragraphs: ps, ...extra });
const shape = (id: string, x: number, y: number, w: number, h: number, extra: object = {}): Element => ({ id, name: id, type: "shape", geometry: "rect", x, y, w, h, ...extra }) as Element;
const group = (name: string, children: Element[]): Element => ({ id: `g-${name}`, name, type: "group", x: 0, y: 0, w: 1280, h: 720, children }) as Element;
const deckOf = (recipe: Deck["recipe"] | undefined, ...slides: (Element[] | { elements: Element[]; stepOf?: string })[]): Deck => {
  const d = newDeck();
  d.slides = slides.map((s, i) => ({ ...newSlide(), id: `s${i + 1}`, ...(Array.isArray(s) ? { elements: s } : s) }));
  return recipe ? { ...d, recipe } : d;
};
const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule).map((w) => w.message);
const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const titled = (size = 56, bodyY = 200) => [text("title", 80, 64, 1120, 80, [p("A title for the page", { size })]), text("body", 80, bodyY, 1120, 300, [p(words(8), { size: 28 })])];

describe("composition-run (r6 A6, C12)", () => {
  const P = (component: string, body: Record<string, string>) => ({ component, body });
  const deckFrom = (preset: string, recipe: string, list: { component: string; body: Record<string, string>; images?: Record<string, string> }[], background?: (i: number) => string | undefined) => {
    const r = applyOps(newDeck(), [{ op: "setTheme", preset, recipe }, ...list.flatMap(({ component, body }, i) => [...(i ? [{ op: "addSlide", index: i, ...(background?.(i) && { background: background(i) }) }] : []), { op: "insertComponent", slide: i, component, text: body }])]);
    if (!r.ok) throw new Error(r.message);
    return r.deck;
  };
  const T = { title: "예약 이행률은 82%입니다" };
  const FOUR = [P("process", { ...T, "step-1": "접수", "step-2": "배정", "step-3": "안내" }), P("table-clean", { ...T, table: "대안\t한계\n대형 업체\t구축 7개월\n해외 서비스\t규정에 약함", source: "자료: 자사 정리" }), P("metric-grid", { ...T, "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", "metric-3": "8곳", "label-3": "진료실", source: "자료: 현황 집계" }), P("before-after", { ...T, before: "82%", after: "91%", source: "자료: 현황 집계" })];
  const COVER = P("cover", { title: "제안" }), CLOSE = P("closing", { message: "시범을 승인해 주십시오", "step-1": "시범" });
  const CLAIM = (i: number) => P(i % 3 ? "statement-center" : "statement", { claim: `숲은 천천히\n자란다 ${"가나다라마바사아자차카타파하"[i]}` });
  const NUM = P("hero-stat", { number: "62%", caption: "숲에서 쉬는 사람", footnote: "자료: 시민 조사(2024년)" }), SEC = P("section-panel", { number: "01", title: "숲의 시간" });
  const talk = (n: number, other: number) => [P("cover", { title: "숲" }), ...Array.from({ length: n }, (_, i) => [CLAIM(i), ...(i < other ? [NUM] : [])]).flat(), P("closing-line", { line: "한 그루를 세어 보세요" })];
  it("four titled pages in a row in a pitch, whatever their bodies (figures larger than the title): one warning, with the recipe's own alternatives", () => {
    const w = only(deckFrom("forest", "pitch", [COVER, ...FOUR, CLOSE]), "composition-run");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^4 slides in a row open with a title top left/);
    expect(w[0]).toMatch(/statement-center, statement.*hero-stat.*split-image/);
    expect(only(deckFrom("forest", "pitch", [COVER, ...FOUR.slice(0, 3), CLOSE]), "composition-run")).toEqual([]);
    expect(only(deckFrom("forest", "pitch", [COVER, ...FOUR.slice(0, 2), NUM, ...FOUR.slice(2), CLOSE]), "composition-run")).toEqual([]);
    expect(only(deckFrom("ledger", "report", [COVER, ...FOUR, CLOSE]), "composition-run")).toEqual([]);
  });
  it("ten claims alone on one ground, spread out, in a keynote: one warning listing them; alternatives it has", () => {
    const d = deckFrom("daylight", "keynote", talk(10, 9)), w = only(d, "composition-run");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^10 of the deck's 19 content slides are a claim centred alone on the same ground \(slides 2, 4,/);
    expect(w[0]).toMatch(/the "image" slot of statement-center.*hero-stat.*split-image, image-full.*focus-list/);
  });
  it("six of them, or a third of the content, or some on another ground or over a photo, are fine", () => {
    expect(only(deckFrom("daylight", "keynote", talk(6, 6)), "composition-run")).toEqual([]);
    expect(only(deckFrom("daylight", "keynote", [...talk(8, 8).slice(0, -1), ...Array.from({ length: 10 }, () => [NUM, SEC]).flat(), P("closing-line", { line: "끝" })]), "composition-run")).toEqual([]);
    const list = talk(10, 9);
    expect(only(deckFrom("daylight", "keynote", list, (i) => (list[i].component.startsWith("statement") && i % 4 === 1 ? "surface" : undefined)), "composition-run")).toEqual([]);
  });
  it("four in a row", () => {
    const w = only(deckFrom("daylight", "keynote", [P("cover", { title: "숲" }), NUM, CLAIM(0), CLAIM(1), CLAIM(2), CLAIM(3), NUM, P("closing-line", { line: "끝" })]), "composition-run");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^4 slides in a row are a claim centred alone/);
  });
});

describe("text-overlap: a chart that runs into the text beside it (r6 B6)", () => {
  const chart = (h: number): Element => ({ id: "c", name: "chart", type: "chart", kind: "bar", x: 80, y: 244, w: 1120, h, categories: ["1Q", "2Q"], series: [{ name: "방문", values: [1, 2] }] }) as Element;
  const body = text("body", 80, 528, 1120, 104, [p("문학 16.8만 권, 아동 6.4만 권", { size: 20 }), p("성인 밖 이용은 8.4만 권", { size: 20 })]);
  it("6px into the bullets under it is said, with how to share the area; ending above them is not", () => {
    const w = only(deckOf("report", [chart(290), body]), "text-overlap");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/the chart "chart" \(to y 534\) and the text "body" \(from y 528\) overlap by \d+×6px/);
    expect(only(deckOf("report", [body, chart(290)]), "text-overlap")).toHaveLength(1);
    expect(only(deckOf("report", [chart(280), body]), "text-overlap")).toEqual([]);
  });
  it("a label put on the chart, and a box that reaches over it while its words do not, are fine", () => {
    expect(only(deckOf("report", [chart(290), text("note", 300, 300, 200, 40, [p("최대", { size: 20 })])]), "text-overlap")).toEqual([]);
    expect(only(deckOf("report", [text("head", 80, 180, 1120, 100, [p("머리", { size: 20 })]), chart(290)]), "text-overlap")).toEqual([]);
  });
});

describe("furniture-mismatch", () => {
  const body = () => [text("t", 80, 64, 1120, 80, [p("결론을 말하는 제목입니다", { size: 40 })]), text("b", 80, 200, 1120, 300, [p(words(30), { size: 20 })])];
  const num = text("page-number", 1120, 666, 80, 24, [{ runs: [{ text: "2", field: "slideNumber", size: 14 }] }]);
  it("a shown deck shows no section label either; a deck-mark recipe says one small mark is fine", () => {
    const label = text("section-label", 80, 28, 600, 24, [p("1. Problem", { size: 14 })]);
    expect(only(deckOf("keynote", body(), [...body(), label], body()), "furniture-mismatch")).toEqual(["a keynote deck shows no section label (one small deck-mark at most); delete it"]);
  });
  it("the first and the last slide are not content pages, however full", () => {
    // Slide 1 and 3 have 32 words and no number: still no warning (they open and close the deck). Slide 2 carries both
    // pieces a read page needs (r2: section label and page number).
    const label = text("section-label", 80, 30, 600, 24, [p("1. 실적", { size: 14 })]);
    expect(only(deckOf("report", body(), [...body(), num, label], body()), "furniture-mismatch")).toEqual([]);
  });
});

describe("focal-size, kpi-line, unit-missing, chart-axis", () => {
  const chart = (over: object = {}): Element => ({ id: "c", name: "chart", type: "chart", kind: "bar", x: 80, y: 220, w: 760, h: 400, categories: ["2Q26", "3Q26"], series: [{ name: "Revenue", values: [1, 2] }], ...over }) as Element;
  it("focal-size: exactly type.focal.min passes; a list layout marks its focus by contrast and is exempt", () => {
    expect(only(deckOf("keynote", [text("t", 80, 200, 1120, 80, [p("A claim", { size: 64 })])]), "focal-size")).toEqual([]);
    const items = [1, 2, 3].map((n) => text(`item-${n}`, 120, 100 + n * 120, 1040, 80, [p(`Item ${n}`, { size: 48 })]));
    // Three items of one family are a list however they were made (round r1 C9: agenda, spec-list and process could not
    // pass): exempt. Two are not a list: the largest text, 48px, is under keynote's 64.
    expect(only(deckOf("keynote", items), "focal-size")).toEqual([]);
    expect(only(deckOf("keynote", items.slice(0, 2)), "focal-size")).toHaveLength(1);
    expect(only(deckOf("keynote", [group("focus-list", items.slice(0, 2))]), "focal-size")).toEqual([]);
  });
  it("kpi-line: an action title of exactly words.actionTitle's lower bound with a figure, a Hangul sentence ending, or a takeaway line", () => {
    const page = (title: string, extra: Element[] = []) => deckOf("ir", [text("title", 80, 64, 1120, 60, [p(title, { size: 36 })]), chart(), text("source", 80, 664, 800, 24, [p("출처: 회사 자료, 단위: 억 원", { size: 14 })]), ...extra]);
    expect(only(page("매출이 지난 분기보다 18% 늘어 최고"), "kpi-line")).toEqual([]); // 6 words, a figure
    expect(only(page("매출이 지난 분기보다 18% 늘었다"), "kpi-line")).toHaveLength(1); // 5 words
    expect(only(page("매출이 지난 분기보다 크게 늘어 최고가 됐습니다"), "kpi-line")).toEqual([]); // 7 words, a sentence ending (다)
    expect(only(page("매출", [text("takeaway", 80, 120, 1120, 60, [p("전년 대비 18% 증가", { size: 32 })])]), "kpi-line")).toEqual([]);
  });
  it("unit-missing: a filled unit slot counts whatever it says; a unit word in the title counts (억)", () => {
    const bare = [text("title", 80, 64, 1120, 60, [p("Revenue grew in the third quarter", { size: 40 })]), chart()];
    expect(only(deckOf("ir", [...bare, text("unit", 80, 196, 400, 20, [p("by quarter", { size: 14 })])]), "unit-missing")).toEqual([]);
    expect(only(deckOf("ir", [text("title", 80, 64, 1120, 60, [p("매출은 1,284억", { size: 40 })]), chart()]), "unit-missing")).toEqual([]);
  });
  it("chart-axis: a pie has no value axis to compare", () => {
    expect(only(deckOf("keynote", [chart({ kind: "pie", series: [{ name: "s", values: [1, 2] }] })]), "chart-axis")).toEqual([]);
  });
});

describe("composition-run and step-run", () => {
  it("a step run counts once in a composition run", () => {
    // A, B, C and C's step: three compositions, not four (keynote max 3).
    expect(only(deckOf("keynote", titled(), titled(), titled(), { elements: titled(), stepOf: "s3" }), "composition-run")).toEqual([]);
    expect(only(deckOf("keynote", titled(), titled(), titled(), titled()), "composition-run")).toHaveLength(1);
  });
  it("the signature: a 36–64px title (72px is a display title), a body below y 180", () => {
    expect(only(deckOf("keynote", titled(72), titled(72), titled(72), titled(72)), "composition-run")).toEqual([]);
    expect(only(deckOf("keynote", titled(56, 160), titled(56, 160), titled(56, 160), titled(56, 160)), "composition-run")).toEqual([]);
  });
  it("step-run: six steps are fine, seven are not; one element moved is a step, two are a new slide", () => {
    const run = (n: number) => Array.from({ length: n }, (_, i) => ({ elements: titled(), ...(i && { stepOf: "s1" }) }));
    expect(only(deckOf("keynote", ...run(6)), "step-run")).toEqual([]);
    expect(only(deckOf("keynote", ...run(7)), "step-run")).toEqual(["the step run from [s1] is 7 slides; keep it to 6 (split the diagram, or show the rest at once)"]);
    const moved = (dy: number[]) => titled().map((e, i) => ({ ...e, y: e.y + (dy[i] ?? 0) }));
    expect(only(deckOf("keynote", titled(), { elements: moved([0, 40]), stepOf: "s1" }), "step-run")).toEqual([]);
    expect(only(deckOf("keynote", titled(), { elements: moved([20, 40]), stepOf: "s1" }), "step-run")).toEqual(["this step of the run from [s1] moves or renames 2 elements; steps keep the first slide's elements in place (dim, colour or add one)"]);
  });
  it("context at emphasis.dimOpacity max (0.35) is dimmed context: it may sit under text", () => {
    const pair = (o: number) => deckOf(undefined, [text("a", 80, 80, 400, 100, [p("context")], { opacity: o }), text("b", 80, 80, 400, 100, [p("focus")])]);
    expect(only(pair(0.35), "text-overlap")).toEqual([]);
    expect(only(pair(0.36), "text-overlap")).toHaveLength(1);
  });
});

describe("accent-hues and closing-empty", () => {
  const sq = (id: string, fill: string, x: number) => shape(id, x, 300, 100, 100, { fill });
  const t = text("t", 80, 64, 600, 80, [p("Hues", { size: 64 })]);
  it("counts colours from 25% saturation, in 30° bins centred on the multiples of 30°", () => {
    // #a65959 is hsl(0, 30%, 50%) and #5980a6 hsl(210, 30%, 50%): two hues, over keynote's one.
    expect(only(deckOf("keynote", [t, sq("a", "#a65959", 80), sq("b", "#5980a6", 300)]), "accent-hues")[0]).toMatch(/uses 2 accent hues \(210°, 0°\)/);
    // #e65e1a: r 230, g 94, b 26 → h = 60 × (94 − 26) / (230 − 26) = 20°; #e6a21a: g 162 → h = 60 × 136 / 204 = 40°.
    // 20 / 30 and 40 / 30 both round to bin 1 (30°): one hue.
    expect(only(deckOf("keynote", [t, sq("a", "#e65e1a", 80), sq("b", "#e6a21a", 300)]), "accent-hues")).toEqual([]);
  });
  it("a theme's own gradient is its palette, not extra hues", () => {
    const d = ok(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, { op: "add", slide: 0, element: { type: "text", name: "n", x: 80, y: 200, w: 1120, h: 200, paragraphs: [{ runs: [{ text: "Gradient", size: 120, color: "gradient.hero" }] }] } }]);
    expect(only(d, "accent-hues")).toEqual([]);
  });
  it("closing-empty: a one-slide deck has no closing; thanks with a next step is a closing", () => {
    expect(only(deckOf(undefined, [text("t", 80, 300, 1120, 100, [p("감사합니다", { size: 88 })])]), "closing-empty")).toEqual([]);
    const cover = [text("c", 80, 200, 1120, 200, [p("Cover", { size: 96 })])];
    expect(only(deckOf(undefined, cover, [text("t", 80, 300, 1120, 100, [p("감사합니다", { size: 88 })]), text("n", 80, 450, 1120, 60, [p("다음 단계: 베타 신청", { size: 32 })])]), "closing-empty")).toEqual([]);
  });
});

describe("gradient-use", () => {
  const night = () => ok(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }]);
  const radial = { kind: "radial", stops: [{ color: "accent1", pos: 0, alpha: 0.5 }, { color: "accent1", pos: 0.7, alpha: 0 }] };
  it("two glows, and a glow with a shadow, are named", () => {
    const two = ok(night(), [0, 400].map((x) => ({ op: "add", slide: 0, element: { type: "shape", geometry: "ellipse", x, y: 100, w: 300, h: 300, fill: radial } })));
    expect(only(two, "gradient-use")).toContain("2 glows (radial gradients); one light behind one thing");
    const linear = ok(night(), [0, 400].map((x) => ({ op: "add", slide: 0, element: { type: "shape", x, y: 100, w: 300, h: 300, fill: { ...radial, kind: "linear" } } })));
    expect(only(linear, "gradient-use").some((m) => /glow/.test(m))).toBe(false);
    const shadow = ok(night(), [{ op: "add", slide: 0, element: { type: "shape", geometry: "ellipse", x: 0, y: 100, w: 300, h: 300, fill: radial } }, { op: "add", slide: 0, element: { type: "image", fit: "cover", x: 400, y: 100, w: 300, h: 300, shadow: { color: "#00000080", blur: 20, x: 0, y: 10 } } }]);
    expect(only(shadow, "gradient-use")).toContain("a glow and a shadow on one slide; a product sits on one of them (a glow, or a shadow under it), not both");
  });
  it("reads its stop limit from rules.json (gradient.stops.max)", () => {
    const d = ok(night(), [{ op: "updateSlide", slide: 0, props: { background: "gradient.hero" } }]); // hero has 3 stops
    expect(only(d, "gradient-use")).toEqual([]);
    const v = RULES["gradient.stops.max"], was = v.value;
    try { v.value = 2; expect(only(d, "gradient-use")).toEqual(["a gradient with 3 stops; keep to 2"]); } finally { v.value = was; }
  });
});

describe("text-on-image", () => {
  let id = "";
  beforeAll(async () => { id = await putAsset(WIDE_PNG); });
  // night: bg #050506, text #f3f3f0. The photo's cells are set by hand (the grid is computed only where a DOM decodes images).
  const photo = (grid: string[]) => { getAsset(id)!.grid = grid; return { op: "add", slide: 0, element: { type: "image", name: "photo", assetId: id, x: 0, y: 0, w: 1280, h: 720, fit: "fill" } }; };
  const bright = Array(64).fill("#f0f0f0ff");
  const scrim = (fill: unknown, extra: object = {}) => ({ op: "add", slide: 0, element: { type: "shape", name: "scrim", geometry: "rect", x: 0, y: 160, w: 1280, h: 560, fill, ...extra } });
  const quote = (x: number, y: number, w: number, h: number, name = "quote") => ({ op: "add", slide: 0, element: { type: "text", name, x, y, w, h, paragraphs: [{ runs: [{ text: "사진 위의 문장", size: 48 }] }] } });
  const lint = (...ops: unknown[]) => only(ok(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, ...ops]), "text-on-image");
  const up = (stops: [number, number][]) => ({ kind: "linear", angle: 90, stops: stops.map(([pos, alpha]) => ({ color: "bg", pos, alpha })) });

  it("composites the scrim at the text's weakest point (worked by hand)", () => {
    // Angle 90 runs bottom → top over the scrim (y 720 → 160): t = (720 − y) / 560. Alpha 1 → 0, so at the text's top
    // (y 200) t = 0.9286 and alpha 0.0714: under = 5 × 0.0714 + 240 × 0.9286 = 223 (#dfdfdf, blue 223 too).
    // L(#f3f3f0) = 0.8944, L(#dfdfdf) = 0.7379: (0.9444 / 0.7879) = 1.199, printed 1.1. Needs 3 (48px).
    expect(lint(photo(bright), scrim(up([[0, 1], [1, 0]])), quote(80, 200, 900, 80))).toEqual([`"quote" on the photo "photo" is 1.1:1 through its scrim at its weakest point; needs 3.0:1 — make the scrim more opaque where the text sits, move the text onto its dense end, or pick a calmer part of the photo`]);
    // Moved to the dense end (y 600–680: alpha ≥ 0.786, under ≤ 55): 10:1 and more, no warning.
    expect(lint(photo(bright), scrim(up([[0, 1], [1, 0]])), quote(80, 600, 900, 80))).toEqual([]);
  });
  it("past the last stop the scrim is the last stop's colour (as CSS draws it), not an extrapolation", () => {
    // Stops end at 0.5 with alpha 0: above y 440 the photo shows unscrimmed: #f3f3f0 on #f0f0f0 is 1.03:1, printed 1.
    expect(lint(photo(bright), scrim(up([[0, 0.92], [0.5, 0]])), quote(80, 200, 900, 80))[0]).toMatch(/ is 1:1 through its scrim/);
  });
  it("a radial scrim is a circle out to the box's farthest corner, as the app draws it", () => {
    // Box 1280 × 560 centred at (640, 440): the corner is 698.6 away. The text at x 600–680, y 170–250 is at most
    // hypot(40, 270) = 273 from the centre, t ≤ 0.39: inside the dense stops (alpha 0.95), so it passes.
    const dense = { kind: "radial", stops: [{ color: "bg", pos: 0, alpha: 0.95 }, { color: "bg", pos: 0.5, alpha: 0.95 }, { color: "bg", pos: 0.6, alpha: 0 }] };
    expect(lint(photo(bright), scrim(dense), quote(600, 170, 80, 80))).toEqual([]);
    // In an ellipse shape it is the ellipse through the box's corners: there the same point is at t = 0.68, clear.
    expect(lint(photo(bright), scrim(dense, { geometry: "ellipse" }), quote(600, 170, 80, 80))).toHaveLength(1);
    // And nothing past the ellipse's edge (t > 1/√2 in that measure): text in the box's corner, at (10–90, 170–230),
    // is at t ≥ hypot(550 / 905, 210 / 396) = 0.81, on the bare photo however dense the stops.
    const solid = { kind: "radial", stops: [{ color: "bg", pos: 0, alpha: 0.95 }, { color: "bg", pos: 1, alpha: 0.95 }] };
    expect(lint(photo(bright), scrim(solid, { geometry: "ellipse" }), quote(10, 170, 80, 60))[0]).toMatch(/ is 1:1 through its scrim/);
    expect(lint(photo(bright), scrim(solid), quote(10, 170, 80, 60))).toEqual([]);
  });
  it("reads the photo cell under the text, row by row (#rrggbbaa means)", () => {
    // Bright only in the right column (cells 7, 15, …, 63); a faint scrim (alpha 0.1).
    const right = Array.from({ length: 64 }, (_, k) => (k % 8 === 7 ? "#f0f0f0ff" : "#101010ff"));
    const faint = up([[0, 0.1], [1, 0.1]]);
    expect(lint(photo(right), scrim(faint), quote(80, 600, 300, 80))).toEqual([]); // bottom left: dark cells
    expect(lint(photo(right), scrim(faint), quote(1140, 200, 120, 80))).toHaveLength(1); // top right: bright cells
  });
  it("shorthand hex in a scrim is read like the long form", () => {
    const white = (c: string) => ({ kind: "linear", angle: 90, stops: [{ color: c, pos: 0 }, { color: c, pos: 1 }] });
    const long = lint(photo(bright), scrim(white("#ffffffee")), quote(80, 500, 900, 80));
    expect(long).toHaveLength(1);
    expect(lint(photo(bright), scrim(white("#fffe")), quote(80, 500, 900, 80))).toEqual(long);
  });
  it("a scrim's own opacity thins it; a solid panel is the contrast rule's, not this one's; page furniture is read against the photo", () => {
    // At opacity 0.4 (above the dimmed-context 0.35): under = 5 × 0.4 + 240 × 0.6 = 146; L 0.2874 → 0.9445 / 0.3374 = 2.8.
    expect(lint(photo(bright), scrim(up([[0, 1], [1, 1]]), { opacity: 0.4 }), quote(80, 500, 900, 80))[0]).toMatch(/ is 2\.7:1 through its scrim/);
    expect(lint(photo(bright), scrim(up([[0, 1], [1, 1]])), quote(80, 500, 900, 80))).toEqual([]);
    // A hand-made scrim grouped with its photo, the group at opacity 0.4: the same 0.4 thins it (round r1 A16), so the
    // same 2.7:1; the group's opacity is not lost by reading its leaves.
    const grouped = [photo(bright), scrim(up([[0, 1], [1, 1]])), { op: "group", targets: ["photo", "scrim"], name: "backdrop" }, { op: "update", target: "backdrop", props: { opacity: 0.4 } }];
    expect(lint(...grouped, quote(80, 500, 900, 80))[0]).toMatch(/ is 2\.7:1 through its scrim/);
    const d = ok(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, photo(bright), { op: "add", slide: 0, element: { type: "shape", name: "panel", x: 60, y: 480, w: 940, h: 120, fill: "#ffffff" } }, quote(80, 500, 900, 80)]);
    expect(only(d, "text-on-image")).toEqual([]);
    expect(only(d, "contrast")).toHaveLength(1);
    // Furniture with nothing under it is not told to get a scrim, but it must read on the photo (round r1 C19): night's
    // light text on #f0f0f0 is about 1:1 (needs 3.0 at 48px); on #101010 it is well over 3.
    expect(lint(photo(bright), quote(1120, 666, 80, 24, "page-number"))[0]).toMatch(/^page furniture "page-number" sits on the photo "photo" at 1(\.\d)?:1 \(needs 3\.0:1\); a full-bleed photo slide carries no furniture/);
    expect(lint(photo(Array(64).fill("#101010ff")), quote(1120, 666, 80, 24, "page-number"))).toEqual([]);
  });
});

describe("contrast of gradient paints", () => {
  it("a stop's own #rrggbbaa alpha composites over the background, as its alpha field does", () => {
    // White → white at alpha 0 on night's #050506: the clear end is the background itself, 1:1.
    const d = (c: string) => ok(newDeck(), [{ op: "setTheme", preset: "night" }, { op: "add", slide: 0, element: { type: "text", name: "t", x: 80, y: 80, w: 800, h: 100, paragraphs: [{ runs: [{ text: "Fade", size: 48, color: { kind: "linear", stops: [{ color: "#ffffff", pos: 0 }, { color: c, pos: 1 }] } }] }] } }]);
    expect(only(d("#ffffff00"), "contrast")[0]).toMatch(/^contrast 1:1 for "t" \(#050506 on #050506\)/);
    expect(only(d("#fff0"), "contrast")).toEqual(only(d("#ffffff00"), "contrast"));
    expect(only(d("#ffffff"), "contrast")).toEqual([]);
  });
  it("shorthand hex backgrounds are composited, never NaN", () => {
    const d = ok(newDeck(), [{ op: "updateSlide", slide: 0, props: { background: "#bbe" } }, { op: "add", slide: 0, element: { type: "text", name: "t", x: 80, y: 80, w: 800, h: 100, paragraphs: [{ runs: [{ text: "Fade", size: 48, color: { kind: "linear", stops: [{ color: "#000", pos: 0 }, { color: "#0000", pos: 1 }] } }] }] } }]);
    // The clear end is the background: #bbbbee on #bbbbee, 1:1.
    expect(only(d, "contrast")[0]).toMatch(/^contrast 1:1 for "t" \(#bbbbee on #bbbbee\)/);
  });
});

describe("weak-hierarchy (recipe) and photo-treatment", () => {
  it("weak-hierarchy: 64 over 30 is 2.13×, under keynote's 2.5; 64 over 28 passes, 28 being the floor (type.body.min.keynote)", () => {
    const d = (size: number) => deckOf("keynote", [text("t", 80, 64, 1120, 80, [p("Title", { size: 64 })]), text("b", 80, 300, 1120, 60, [p("Body line", { size })])]);
    expect(only(d(30), "weak-hierarchy")[0]).toMatch(/is 64px and the next text 30px \(2\.13×\)/);
    expect(only(d(28), "weak-hierarchy")).toEqual([]);
  });
  it("photo-treatment: colour photos alone are one treatment", async () => {
    const id = await putAsset(WIDE_PNG);
    const img = (name: string) => ({ op: "add", slide: 0, element: { type: "image", name, assetId: id, x: 0, y: 0, w: 160, h: 80, fit: "cover" } });
    expect(only(ok(newDeck(), [img("a"), img("b")]), "photo-treatment")).toEqual([]);
  });
});
