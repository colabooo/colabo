// The round r1 lint rules (blind test: placeholder text, reading size, sibling rows, doubled rules, empty areas,
// sources, figures against titles, word counts, transitions, accent uses, role sizes), each at its threshold from both
// sides with the numbers worked by hand in the comments, and a case that looks alike but must not fire. Values from
// rules.json, written out here on purpose (no constant is imported): type.body.min keynote 28, pitch 22;
// type.caption.min 14; layout.reach.min 55 (of 1280 = 704px); words.max keynote 12, pitch 30;
// motion.transitionTypes.max 2; color.accentUsesPerSlide.max 1; type.focalRatio.min pitch 2, report 1.3.
import { describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { lintDeck } from "./rules";

const p = (text: string, run: Partial<Paragraph["runs"][number]> = {}, para: Partial<Paragraph> = {}): Paragraph => ({ ...para, runs: [{ text, ...run }] });
const text = (name: string, x: number, y: number, w: number, h: number, ps: Paragraph[], extra: object = {}): Element => ({ id: name, name, type: "text", x, y, w, h, paragraphs: ps, ...extra }) as Element;
const group = (name: string, children: Element[], extra: object = {}): Element => ({ id: `g-${name}`, name, type: "group", x: 0, y: 0, w: 1280, h: 720, children, ...extra }) as Element;
const line = (name: string, x: number, y: number, w: number): Element => ({ id: name, name, type: "shape", geometry: "line", x, y, w, h: 0, stroke: { color: "text", width: 1 } }) as Element;
const rect = (name: string, x: number, y: number, w: number, h: number, extra: object = {}): Element => ({ id: name, name, type: "shape", geometry: "rect", x, y, w, h, ...extra }) as Element;
const chart = (name: string, extra: object = {}): Element => ({ id: name, name, type: "chart", kind: "bar", x: 80, y: 200, w: 520, h: 360, categories: ["Q3", "Q4"], series: [{ name: "매출", values: [1, 2] }], ...extra }) as Element;
type SlideIn = Element[] | { elements: Element[]; stepOf?: string; transition?: { effect: "none" | "fade" | "morph"; duration: number } };
const deckOf = (recipe: Deck["recipe"] | undefined, ...slides: SlideIn[]): Deck => {
  const d = newDeck();
  d.slides = slides.map((s, i) => ({ ...newSlide(), id: `s${i + 1}`, ...(Array.isArray(s) ? { elements: s } : s) }));
  return recipe ? { ...d, recipe } : d;
};
const only = (d: Deck, rule: string) => lintDeck(d).filter((w) => w.rule === rule);
const msgs = (d: Deck, rule: string) => only(d, rule).map((w) => w.message);
const words = (n: number, w = "말") => Array.from({ length: n }, () => w).join(" ");

describe("placeholder-text: a component's sample text left on the slide", () => {
  const korean = text("title", 80, 64, 1120, 80, [p("매출이 늘었습니다", { size: 40 })]);
  const english = text("title", 80, 64, 1120, 80, [p("Revenue grew in the third quarter", { size: 40 })]);
  it("three words or more count anywhere; a near miss does not", () => {
    // "Source: name, date" is metric-grid's sample: 3 words.
    expect(msgs(deckOf(undefined, [english, text("source-2", 80, 636, 1120, 28, [p("Source: name, date", { size: 16 })])]), "placeholder-text"))
      .toEqual(['"source-2" still shows the component\'s sample text "Source: name, date"; write the real text or delete the element (a slot you leave unfilled keeps its sample)']);
    // Spacing and line breaks do not hide it ("What this step involves", process's step body, split over two lines).
    expect(only(deckOf(undefined, [english, text("step-1-body", 80, 400, 300, 80, [p("What this step"), p("involves")])]), "placeholder-text")).toHaveLength(1);
    expect(only(deckOf(undefined, [english, text("source", 80, 636, 1120, 28, [p("Source: name and date", { size: 16 })])]), "placeholder-text")).toEqual([]);
  });
  it("an address counts anywhere, a short sample only on a Korean slide (one word only in its own slot)", () => {
    expect(only(deckOf(undefined, [english, text("contact", 80, 640, 600, 30, [p("name@company.com")])]), "placeholder-text")).toHaveLength(1);
    // "Context" (split-image's label): one word.
    expect(only(deckOf(undefined, [korean, text("label", 80, 136, 400, 24, [p("Context")])]), "placeholder-text")).toHaveLength(1);
    expect(only(deckOf(undefined, [english, text("label", 80, 136, 400, 24, [p("Context")])]), "placeholder-text")).toEqual([]);
    expect(only(deckOf(undefined, [korean, text("heading", 80, 136, 400, 24, [p("Context")])]), "placeholder-text")).toEqual([]);
    // "Next steps" (an agenda item): two words, so on a Korean slide in any slot; in an English deck it may be meant.
    expect(only(deckOf(undefined, [korean, text("note", 80, 300, 400, 40, [p("Next steps")])]), "placeholder-text")).toHaveLength(1);
    expect(only(deckOf(undefined, [english, text("item-5", 80, 300, 400, 40, [p("Next steps")])]), "placeholder-text")).toEqual([]);
  });
});

describe("small-text: what the audience reads in a shown deck is at least type.body.min", () => {
  const title = text("title", 80, 64, 1120, 80, [p("밤의 한반도", { size: 64 })]);
  it("at the minimum from both sides (keynote 28, pitch 22)", () => {
    expect(msgs(deckOf("keynote", [title, text("body", 80, 300, 600, 80, [p("국제우주정거장에서 본 남과 북", { size: 27 })])]), "small-text"))
      .toEqual(['"body" is 27px; a keynote deck sets text the audience reads (a label that explains a number included) at 28px or more (type.body.min): set it larger or move it to notes (furniture, credits, sources and units may stay down to 14px)']);
    expect(only(deckOf("keynote", [title, text("body", 80, 300, 600, 80, [p("국제우주정거장에서 본 남과 북", { size: 28 })])]), "small-text")).toEqual([]);
    expect(only(deckOf("pitch", [title, text("body", 80, 300, 600, 80, [p("두 주 만에 연동합니다", { size: 21 })])]), "small-text")).toHaveLength(1);
    expect(only(deckOf("pitch", [title, text("body", 80, 300, 600, 80, [p("두 주 만에 연동합니다", { size: 22 })])]), "small-text")).toEqual([]);
  });
  it("a caption is small only beside other reading text; a credit or label stays small", () => {
    const photo: Element = { id: "img", name: "image", type: "image", fit: "cover", x: 0, y: 0, w: 1280, h: 640 } as Element;
    const caption = (size: number) => text("caption", 80, 652, 760, 56, [p("원래 밤하늘은 이렇습니다", { size })]);
    const credit = text("label", 840, 662, 360, 36, [p("사진 NPS", { size: 16 })]);
    // The only words besides a credit (round r1 A14): 18px is read, so under 28 it is named; at 28 it passes.
    expect(msgs(deckOf("keynote", [photo, caption(18), credit]), "small-text")[0]).toMatch(/^"caption" is 18px and the only words on the slide besides labels and credits/);
    expect(only(deckOf("keynote", [photo, caption(28), credit]), "small-text")).toEqual([]);
    // With a 64px title on the slide the same 18px caption is a caption.
    expect(only(deckOf("keynote", [photo, title, caption(18), credit]), "small-text")).toEqual([]);
    // A credit by its words, whatever its name ("사진 …", "출처: …"), at 16px: no finding; the same 16px line that is
    // not a credit is reading text.
    expect(only(deckOf("keynote", [title, text("line", 80, 600, 600, 30, [p("사진 NASA 지구관측소", { size: 16 })])]), "small-text")).toEqual([]);
    expect(only(deckOf("keynote", [title, text("line", 80, 600, 600, 30, [p("출처: 세계 빛공해 지도", { size: 16 })])]), "small-text")).toEqual([]);
    expect(only(deckOf("keynote", [title, text("line", 80, 600, 600, 30, [p("빛이 바꾸는 것들", { size: 16 })])]), "small-text")).toHaveLength(1);
  });
  it("read decks keep the word count (a short 17px line in a report is not named)", () => {
    expect(only(deckOf("report", [title, text("body", 80, 300, 600, 80, [p("짧은 본문 한 줄", { size: 17 })])]), "small-text")).toEqual([]);
  });
});

describe("sibling-size: one row family is one size", () => {
  const row = (sizes: number[], prefix = "value") => sizes.map((s, i) => text(`${prefix}-${i + 1}`, 80, 200 + i * 80, 600, 60, [p("148.2억", { size: s })]));
  it("names the odd one with the row's size; half-pixel rounding decides near sizes", () => {
    expect(msgs(deckOf(undefined, [group("spec-list", row([24, 24, 28]))]), "sibling-size"))
      .toEqual(['"value-3" (28px) is not the 24px of "value-1", "value-2"; the items of one row family are one size: set it at 24px']);
    expect(only(deckOf(undefined, [group("spec-list", row([24, 24, 24]))]), "sibling-size")).toEqual([]);
    // Rounded to 0.5px: 24.2 → 24 (one size), 24.3 → 24.5 (two).
    expect(only(deckOf(undefined, [group("spec-list", row([24, 24.2]))]), "sibling-size")).toEqual([]);
    expect(only(deckOf(undefined, [group("spec-list", row([24, 24.3]))]), "sibling-size")).toHaveLength(1);
    // A tie takes the smaller size (round r1 A10: 40 and 35).
    expect(msgs(deckOf(undefined, [group("bar-compare", row([40, 35], "name"))]), "sibling-size")[0]).toMatch(/^"name-1" \(40px\) is not the 35px of "name-2"; .*set it at 35px$/);
  });
  it("rows in different groups, and the columns of a grid, are separate families", () => {
    expect(only(deckOf(undefined, [group("a", row([24])), group("b", [text("value-2", 700, 200, 400, 60, [p("1", { size: 28 })])])]), "sibling-size")).toEqual([]);
    // mark-row-column: column 1 at 28, column 2 at 24, each one size.
    const marks = [[1, 1, 28], [2, 1, 28], [1, 2, 24], [2, 2, 24]].map(([r, c, s]) => text(`mark-${r}-${c}`, 80 + c * 200, 100 + r * 80, 100, 60, [p("●", { size: s })]));
    expect(only(deckOf(undefined, [group("feature-matrix", marks)]), "sibling-size")).toEqual([]);
  });
});

describe("double-rule: two strokes a pixel or two apart are one line", () => {
  it("2px apart passes, 3px is doubled", () => {
    expect(only(deckOf(undefined, [line("a", 80, 200, 1120), line("b", 80, 202, 1120)]), "double-rule")).toEqual([]);
    expect(only(deckOf(undefined, [line("a", 80, 200, 1120), line("b", 80, 203, 1120)]), "double-rule")).toHaveLength(1);
  });
});

describe("vertical-balance: a block set in the middle, and the right side", () => {
  const items = (y: number) => [1, 2, 3].map((i) => text(`item-${i}`, 560, y + (i - 1) * 50, 640, 40, [p("한결리빙 배송의 오늘", { size: 22 })]));
  const head = (y: number) => text("title", 80, y, 400, 150, [p("오늘 말씀드릴", { size: 56 }), p("네 가지", { size: 56 })]);
  const balance = (d: Deck) => msgs(d, "vertical-balance").filter((m) => m.startsWith("content ends"));
  it("a block whose top gap is at least 0.6 of its bottom gap is centred, not stopped short", () => {
    // Items end at 340 + 2×50 + 40 = 480 (under 504). Bottom gap 640 − 480 = 160; 0.6 × 160 = 96.
    // Title at y 160: top gap 160 − 64 = 96 ≥ 96, centred. At y 159: 95 < 96, it stopped short.
    expect(balance(deckOf("pitch", [head(160), ...items(340)]))).toEqual([]);
    expect(balance(deckOf("pitch", [head(159), ...items(340)]))).toHaveLength(1);
  });
  // Three texts set left with lines longer than their boxes: each ends at its box's right edge, x + w.
  const block = (w: number, extra: object = {}) => [0, 1, 2].map((i) => text(`line-${i + 1}`, 80, 200 + i * 100, w, 80, [p(words(80, "word"), { size: 24 })], i ? extra : {}));
  const reach = (d: Deck) => msgs(d, "vertical-balance").filter((m) => m.startsWith("the text ends"));
  it("a left block must reach layout.reach.min of the width (704px): 703 fires, 704 does not", () => {
    // 80 + 623 = 703 < 704; 80 + 624 = 704.
    expect(reach(deckOf("keynote", block(623)))[0]).toMatch(/^the text ends at about x=703 \(55% of the width; the content should reach 55%\), leaving the right 577px empty/);
    expect(reach(deckOf("keynote", block(624)))).toEqual([]);
  });
  it("dimmed items of a list count where they are; two texts, centred text and a picture are exempt", () => {
    // Items 2 and 3 at 0.3 (a list in focus): still three texts on the left (round r1 A11).
    expect(reach(deckOf("keynote", block(623, { opacity: 0.3 })))).toHaveLength(1);
    expect(reach(deckOf("keynote", block(623).slice(0, 2)))).toEqual([]);
    const centred = block(623).map((e) => ({ ...e, paragraphs: [p(words(80, "word"), { size: 24 }, { align: "center" })] }) as Element);
    expect(reach(deckOf("keynote", centred))).toEqual([]);
    expect(reach(deckOf("keynote", [...block(623), { id: "img", name: "image", type: "image", fit: "cover", x: 760, y: 100, w: 400, h: 400 } as Element]))).toEqual([]);
    // The dimmed copy of the slide before (over previous) is not this slide's block.
    // Its own number, left and short, is one text: no block of three; the copy's three lines would make one.
    expect(reach(deckOf("keynote", [group("previous", block(623), { opacity: 0.2 }), text("number", 80, 200, 400, 300, [p("38%", { size: 200, font: "heading" })])]))).toEqual([]);
  });
});

describe("missing-source: covers, key numbers and what counts as a source", () => {
  const hero = (n: string, size = 280, foot?: string) => [text("number", 80, 152, 1120, 256, [p(n, { size })]), text("caption", 80, 448, 1120, 66, [p("세계 인구가 빛공해 하늘 아래 삽니다", { size: 44 })]), ...(foot ? [text("footnote", 80, 664, 1120, 24, [p(foot, { size: 16 })])] : [])];
  const two = (...slides: Element[][]) => deckOf("keynote", [text("t", 80, 300, 1120, 120, [p("표지", { size: 96 })])], ...slides);
  it("a figure at 64px or more is a key number; 63 is not; a sentence with a number is not", () => {
    expect(only(two(hero("83%", 64)), "missing-source")).toHaveLength(1);
    expect(only(two(hero("83%", 63)), "missing-source")).toEqual([]);
    expect(only(two(hero("31만 개")), "missing-source")).toHaveLength(1); // a figure with a spaced unit
    expect(only(two(hero("8년 뒤 두 배로")), "missing-source")).toEqual([]);
    expect(only(two(hero("2015")), "missing-source")).toEqual([]); // a year
  });
  it("a keynote (source when-data) notes it; a footnote that is not a source is no source (round r1 A21)", () => {
    expect(msgs(two(hero("30%", 280, "미국 기준 근삿값")), "missing-source")[0]).toMatch(/^\(info\) a chart or key number with no source on the slide;.*"미국 기준 근삿값" on the foot line is none of these$/);
    // r3 A5: with no foot line the message quotes nothing (it used to quote "미국 기준 근삿값", a test's text, on every slide).
    const bare = msgs(two(hero("30%", 280)), "missing-source")[0];
    expect(bare).toMatch(/no line on this slide is one$/);
    expect(bare).not.toContain("미국");
    for (const foot of ["출처: 세계 빛공해 지도(2016)", "자료 모루 베이커리", "현재 유류비 기준 루트온 추정", "2026년 10월 자체 분석", "Based on 310 decks", "Source: NASA", "1280×720 환산, 영상 프레임 측정"])
      expect(only(two(hero("30%", 280, foot)), "missing-source"), foot).toEqual([]);
  });
  it("skips the cover (its layout, or the first of several slides) and section openers, not a lone slide", () => {
    expect(only(deckOf("report", [group("cover", hero("148.2억", 96))], [text("x", 80, 80, 600, 40, [p("본문")])]), "missing-source")).toEqual([]);
    expect(only(deckOf("report", hero("148.2억", 96), [text("x", 80, 80, 600, 40, [p("본문")])]), "missing-source")).toEqual([]);
    expect(only(deckOf("report", [text("x", 80, 80, 600, 40, [p("본문")])], [group("section-panel", hero("148.2억", 96))]), "missing-source")).toEqual([]);
    expect(only(deckOf("report", hero("148.2억", 96)), "missing-source")).toHaveLength(1);
    // A chart on the first slide is evidence, cover or not.
    expect(only(deckOf("report", [chart("c")], [text("x", 80, 80, 600, 40, [p("본문")])]), "missing-source")).toHaveLength(1);
  });
});

describe("weak-hierarchy: a figure against the title, and lists", () => {
  const title = text("title", 80, 64, 1120, 72, [p("맨눈에 보이는 별", { size: 52 })]);
  const value = (size: number, t = "250개") => text("value-1", 800, 233, 400, 110, [p(t, { size })]);
  const fig = (d: Deck) => msgs(d, "weak-hierarchy").filter((m) => m.startsWith("the figure"));
  it("within a quarter of the title's size and not over it: 52 × 0.75 = 39", () => {
    expect(fig(deckOf("keynote", [title, value(50)]))[0]).toBe('the figure "value-1" is 50px, no larger than the title "title" (52px), so the two compete; make the number the focal element (at least 64px and clearly over the title) or set the title smaller');
    expect(fig(deckOf("keynote", [title, value(52)]))).toHaveLength(1);
    expect(fig(deckOf("keynote", [title, value(53)]))).toEqual([]);
    expect(fig(deckOf("keynote", [title, value(39)]))).toHaveLength(1);
    expect(fig(deckOf("keynote", [title, value(38.9)]))).toEqual([]);
  });
  it("not in read decks, not for a name with a number in it", () => {
    expect(fig(deckOf("report", [title, value(50)]))).toEqual([]);
    expect(fig(deckOf("keynote", [title, value(50, "18년 뒤")]))).toEqual([]);
  });
  it("three items of one family are a list: not a level under the title; two are", () => {
    // pitch ratio 2: a 48px title over 32px step names is 1.5×.
    const steps = (n: number) => Array.from({ length: n }, (_, i) => text(`step-${i + 1}`, 80 + i * 288, 419, 256, 60, [p("주문 연동", { size: 32 })]));
    const head = text("title", 80, 64, 1120, 72, [p("주문에서 기사 앱까지 자동으로 이어집니다", { size: 48 })]);
    expect(only(deckOf("pitch", [head, ...steps(3)]), "weak-hierarchy")).toEqual([]);
    expect(only(deckOf("pitch", [head, ...steps(2)]), "weak-hierarchy")).toHaveLength(1);
    // A list does not hide a column title that competes with the page title (round r1 B12: 36 under 40, report 1.3).
    const cols = [text("left-title", 80, 264, 512, 72, [p("① 인천 추가 출점", { size: 36 })]), ...[1, 2, 3].map((i) => text(`left-${i}`, 80, 280 + i * 88, 512, 60, [p("투자 11억 원", { size: 20 })]))];
    expect(msgs(deckOf("report", [text("title", 80, 60, 1120, 60, [p("결정 안건 배경", { size: 40 })]), ...cols]), "weak-hierarchy")[0]).toMatch(/^"title" is 40px and the next text 36px/);
  });
});

describe("text-density: step numerals and table cells are not words", () => {
  const nums = ["01", "02", "03"].map((n, i) => text(`num-${i + 1}`, 80 + i * 384, 288, 352, 104, [p(n, { size: 80 })]));
  const steps = (w: number) => [0, 1, 2].map((i) => text(`step-${i + 1}`, 80 + i * 384, 432, 352, 72, [p(words(i === 2 ? w : 3), { size: 48 })]));
  it("keynote 12: two title words + 3 + 3 + 4 = 12 passes, + 5 = 13 fires; the numerals add nothing", () => {
    const title = text("title", 80, 64, 1120, 120, [p("우리 동네에서", { size: 96 })]);
    expect(only(deckOf("keynote", [title, ...nums, ...steps(4)]), "text-density")).toEqual([]);
    expect(msgs(deckOf("keynote", [title, ...nums, ...steps(5)]), "text-density")[0]).toMatch(/^13 words \(step-3 5, step-1 3, step-2 3, [^)]*\); a keynote slide carries at most 12/);
  });
  it("a 4 × 3 table under a sentence title stays within pitch's 30", () => {
    const cell = (t: string) => ({ paragraphs: [p(t)] });
    const table = { id: "tb", name: "table", type: "table", x: 80, y: 244, w: 1120, h: 192, columns: [448, 224, 224, 224], rows: [48, 48, 48, 48],
      cells: Array.from({ length: 4 }, () => [cell(words(5)), cell(words(3)), cell(words(3)), cell(words(3))]) } as Element; // 56 words in cells
    expect(only(deckOf("pitch", [text("title", 80, 64, 1120, 72, [p("두 주 만에 연동하고 한국 도로를 압니다", { size: 48 })]), table]), "text-density")).toEqual([]);
  });
});

describe("transition-types: a cut and one more", () => {
  const t = (effect: "none" | "fade" | "morph") => ({ elements: [], transition: { effect, duration: effect === "none" ? 0 : 300 } });
  it("three kinds after the first slide are noted; two are not; the first slide's own is not counted", () => {
    expect(msgs(deckOf("keynote", t("none"), t("none"), t("fade"), t("morph")), "transition-types"))
      .toEqual(["(info) the deck moves between slides in 3 ways (cut on 1, fade on 1, morph on 1); keep to 2 (motion.transitionTypes.max): cut between slides, step runs included, and one transition into sections"]);
    expect(only(deckOf("keynote", t("none"), t("none"), t("fade"), t("fade")), "transition-types")).toEqual([]);
    expect(only(deckOf("keynote", t("morph"), t("none"), t("fade")), "transition-types")).toEqual([]);
  });
});

describe("accent-uses: the accent marks one thing a slide", () => {
  const head = (color?: string) => text("headline", 80, 132, 1120, 72, [p("포장 매출이 늘었음", { size: 24, ...(color && { color }) })]);
  it("two places fire; the chart's highlight and the word naming it are one", () => {
    // A bar chart's series is accent1 by default: the chart is one place, an accent headline a second.
    expect(msgs(deckOf("report", [head("accent1"), chart("chart")]), "accent-uses")[0]).toMatch(/^accent1 marks 2 things on this slide \("chart"; "headline"\)/);
    expect(only(deckOf("report", [head(), chart("chart")]), "accent-uses")).toEqual([]);
    const named = text("title", 80, 64, 1120, 60, [{ runs: [{ text: "Q4", color: "accent1", size: 40 }, { text: " 매출이 두 배", size: 40 }] }]);
    expect(only(deckOf("report", [named, chart("chart", { highlight: ["Q4"] })]), "accent-uses")).toEqual([]);
    // The theme's accent written as #hex is the accent (newDeck's accent1 is #2563eb).
    expect(only(deckOf("report", [head("#2563eb"), chart("chart")]), "accent-uses")).toHaveLength(1);
  });
  it("a row's value and bar are one; two charts with the same highlight are one, different ones two", () => {
    const row = group("bar-compare", [text("value-2", 800, 472, 400, 110, [p("100개", { size: 88, color: "accent1" })]), rect("fill-2", 80, 598, 448, 16, { fill: "accent1" })]);
    expect(only(deckOf("keynote", [row]), "accent-uses")).toEqual([]);
    const mark = group("timeline-years", [text("now", 600, 300, 80, 24, [p("지금", { size: 16, color: "accent1" })]), { ...line("now-line", 640, 330, 0), stroke: { color: "accent1", width: 2 } } as Element]);
    expect(only(deckOf("keynote", [mark]), "accent-uses")).toEqual([]);
    const two = (a: string, b: string) => deckOf("report", [chart("chart-1", { highlight: [a] }), chart("chart-2", { x: 660, categories: ["Q3", "Q4", "Q1"], series: [{ name: "s", values: [1, 2, 3] }], highlight: [b] })]);
    expect(only(two("Q4", "Q4"), "accent-uses")).toEqual([]);
    expect(only(two("Q4", "Q3"), "accent-uses")).toHaveLength(1);
  });
});

describe("role-size: one role, one size across the deck", () => {
  const claim = (size: number) => [group("statement-center", [text("claim", 120, 240, 1040, 228, [p("유럽·북미, 열에 여섯 이상", { size })])])];
  it("plain-statement sets its claim by its length: 96 and 72px in one deck are no finding; statement's still are", () => {
    const plain = (size: number) => [group("plain-statement", [text("claim", 80, 240, 1120, 228, [p("Help us start the pilot", { size })])])];
    expect(only(deckOf("plain", plain(96), plain(72)), "role-size")).toEqual([]);
    expect(only(deckOf("keynote", claim(64), claim(80)), "role-size")).toHaveLength(1);
  });
  it("lists the sizes and slides; whole-pixel rounding decides near sizes; a step copy is its run", () => {
    // r5 B14, C4: filed under the slide that is off (slide 2), on its group, not under slide 1.
    const d = deckOf("keynote", claim(64), claim(80), claim(64)), w = only(d, "role-size");
    expect(w.map((x) => x.message)).toEqual(['statement "claim" is 80px here and 64px on slides 1, 3; one role reads as one size across the deck: hold it at one size (the tightest is 64px, slides 1, 3): re-run it with "size":"64" in text (insertComponent with replace, or {"op":"holdSizes"} for every role at once; it caps the text)']);
    expect(w[0].slide).toBe(d.slides[1].id);
    // r3 B12: 80 / 64 = 1.25 is seen side by side (a warning); within 10% it stays info.
    expect(msgs(deckOf("keynote", claim(64), claim(70)), "role-size")[0]).toMatch(/^\(info\) /);
    // 64.4 rounds to 64 (one size), 64.6 to 65 (two).
    expect(only(deckOf("keynote", claim(64), claim(64.4)), "role-size")).toEqual([]);
    expect(only(deckOf("keynote", claim(64), claim(64.6)), "role-size")).toHaveLength(1);
    expect(only(deckOf("keynote", claim(64), { elements: claim(80), stepOf: "s1" }), "role-size")).toEqual([]);
  });
});

describe("furniture-mismatch and the photo slide", () => {
  const page = (h: number) => [text("title", 80, 176, 496, 176, [p("걸어서 10분 안의 빈 공간을 시간 단위로 빌립니다", { size: 48 })]), text("body", 80, 384, 496, 208, [p(words(20), { size: 24 })]),
    { id: "img", name: "image", type: "image", fit: "cover", x: 640, y: 0, w: 640, h } as Element];
  it("a photo reaching the page number's corner (to y 690 at x 1200) makes it a picture slide", () => {
    const cover = [text("c", 80, 200, 1120, 200, [p("표지", { size: 96 })])];
    // 0 + 690 = 690 reaches; 689 does not.
    expect(only(deckOf("pitch", cover, page(690), cover), "furniture-mismatch")).toEqual([]);
    expect(msgs(deckOf("pitch", cover, page(689), cover), "furniture-mismatch")[0]).toMatch(/^a pitch deck numbers every content page/);
  });
});
