// The plain recipe's house-style rules (decor-line, small-print, page-meta, index-mark, boxed-text, heavy-type and plain's
// label styling under shouty-copy): the owner's signed-off deck passes untouched, its rejected first version has every tell
// named, and decks of other recipes or none get none of them.
import { describe, expect, it } from "vitest";
import { DeckSchema, newDeck, newSlide, type Deck, type Element, type Paragraph, type Run } from "../core/model";
import { paragraphsToText } from "../core/text";
import { leaves } from "../core/tree";
import { applyOps } from "../core/ops";
import { startingDeck } from "../core/themes";
import { lintDeck } from "./rules";
import { paras } from "./common";
import good from "./fixtures/house-good.json";
import tells from "./fixtures/house-tells.json";
import { ARCH, TREE } from "../core/fixtures/diagrams";

const NEW = ["decor-line", "small-print", "page-meta", "index-mark", "boxed-text", "heavy-type"];
const load = (f: unknown, recipe?: string) => DeckSchema.parse({ ...(f as object), recipe });
const lintOf = (d: Deck) => lintDeck(d);

describe("house-style fixtures", () => {
  it("the signed-off deck passes in plain", () => {
    expect(lintOf(load(good, "plain")).filter((w) => NEW.includes(w.rule) || w.rule === "shouty-copy")).toEqual([]);
  });

  it("other recipes and no recipe get none of the plain rules", () => {
    for (const f of [good, tells]) for (const recipe of ["pitch", undefined])
      expect(lintOf(load(f, recipe)).filter((w) => NEW.includes(w.rule)), String(recipe)).toEqual([]);
  });

  it("the rejected first version has every tell named", () => {
    const d = load(tells, "plain"), ws = lintOf(d), theme = d.theme;
    const of = (rule: string) => ws.filter((w) => w.rule === rule);
    const text = (e: Element) => paragraphsToText(paras(e)).trim();
    const size = (r: Run) => r.size ?? 24;
    const sources = (s: (typeof d.slides)[number]) => leaves(s).some((e) => e.type === "text" && text(e) === "출처");
    const ids = (pick: (e: Element, s: (typeof d.slides)[number]) => boolean) => d.slides.flatMap((s) => leaves(s).filter((e) => pick(e, s)).map((e) => e.id)).sort();
    const warned = (rule: string) => of(rule).map((w) => w.element!).sort();

    // decor-line: one warning a slide, its count summing to every line and thin bar.
    const thin = (e: Element) => e.type === "shape" && (e.geometry === "line" || Math.min(e.w, e.h) <= 4);
    const lineSlides = d.slides.filter((s) => leaves(s).some(thin)).map((s) => s.id);
    expect(of("decor-line").map((w) => w.slide)).toEqual(lineSlides);
    const lines = of("decor-line").reduce((n, w) => n + Number(/^(\d+) decorative/.exec(w.message)![1]), 0);
    expect(lines).toBe(d.slides.reduce((n, s) => n + leaves(s).filter(thin).length, 0));
    expect(lines).toBe(46);

    // small-print: every text with a run under 20px, the sources slide included.
    const small = (e: Element) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && size(r) < 20));
    expect(warned("small-print")).toEqual(ids(small));
    const runs = (pick: (s: (typeof d.slides)[number]) => boolean) => d.slides.filter(pick).flatMap((s) => leaves(s).flatMap((e) => paras(e).flatMap((p) => p.runs))).filter((r) => r.text.trim() && size(r) < 20).length;
    expect(runs(() => true)).toBe(42);
    expect(runs((s) => !sources(s))).toBe(16);

    // page-meta: the "출처 ·" foot line and the small note set to the right margin above y 110, off the sources slide.
    const meta = (e: Element, s: (typeof d.slides)[number]) => e.type === "text" && !sources(s) && (/^출처 ·/.test(text(e)) || (e.y + e.h <= 110 && e.x + e.w >= 1200 && paras(e).every((p) => p.runs.every((r) => size(r) <= 22))));
    expect(warned("page-meta")).toEqual(ids(meta));
    expect(new Set(of("page-meta").map((w) => w.slide)).size).toBe(d.slides.length - 1);

    // index-mark: the circled numerals.
    expect(warned("index-mark")).toEqual(ids((e) => /[①-⑳]/.test(text(e))));

    // boxed-text: the grey cards ("그림자", "해야 할 것") with text on them.
    expect(warned("boxed-text")).toEqual(ids((e) => e.type === "shape" && e.fill === theme.colors.surface));
    expect(warned("boxed-text").length).toBe(4);

    // heavy-type: every text with a Bold run, a heading taking the theme's 700 included.
    const weight = (r: Run) => r.weight ?? (r.bold ? 700 : r.font === "heading" ? theme.fonts.headingWeight ?? 700 : 400);
    expect(warned("heavy-type")).toEqual(ids((e) => paras(e).some((p) => p.runs.some((r) => r.text.trim() && weight(r) > 600))));

    const counts = Object.fromEntries(NEW.map((r) => [r, of(r).length]));
    expect(counts).toEqual({ "decor-line": 16, "small-print": 42, "page-meta": 21, "index-mark": 6, "boxed-text": 4, "heavy-type": 107 });
  });
});

const p = (text: string, size = 24, run: Partial<Run> = {}): Paragraph => ({ runs: [{ text, size, ...run }] });
const text = (id: string, x: number, y: number, w: number, h: number, ps: Paragraph[] = [p("본문")]): Element => ({ id, name: id, type: "text", x, y, w, h, paragraphs: ps });
const shape = (id: string, x: number, y: number, w: number, h: number, extra: Partial<Element> = {}): Element =>
  ({ id, name: id, type: "shape", geometry: "rect", x, y, w, h, fill: "surface", ...extra }) as Element;
const deck = (elements: Element[], recipe: Deck["recipe"] = "plain"): Deck => { const d = newDeck(); d.recipe = recipe; d.slides = [{ ...newSlide(), id: "s1", elements }]; return d; };
const hits = (rule: string, els: Element[], recipe: Deck["recipe"] = "plain") => lintDeck(deck(els, recipe)).filter((w) => w.rule === rule).map((w) => w.message);

describe("decor-line", () => {
  it("warns on a 4px bar and a line, once a slide; a 48px chart bar passes", () => {
    expect(hits("decor-line", [shape("bar", 80, 300, 600, 4)])).toEqual(['1 decorative line or thin bar ("bar"); remove it and separate by space']);
    expect(hits("decor-line", [shape("a", 80, 200, 600, 0, { geometry: "line" }), shape("b", 80, 300, 4, 200), shape("c", 80, 400, 600, 2), shape("d", 80, 500, 600, 1)])).toEqual([expect.stringMatching(/^4 decorative lines or thin bars \("a", "b", "c" and 1 more\)/)]);
    expect(hits("decor-line", [shape("bar", 80, 300, 600, 48)])).toEqual([]);
    expect(hits("decor-line", [shape("bar", 80, 300, 600, 4)], "pitch")).toEqual([]);
  });
  it("takes bars of a chart for a chart: two or more sharing a left edge and a height of 24px or more, or a bottom and a width", () => {
    const tiny = [shape("h1", 300, 200, 2, 48), shape("h2", 300, 280, 600, 48), shape("h3", 301, 360, 3, 47)];
    expect(hits("decor-line", tiny)).toEqual([]);
    expect(hits("decor-line", [shape("v1", 300, 500, 48, 2), shape("v2", 400, 200, 48, 302)])).toEqual([]);
    // A lone rule, or thin bars that share no edge, still warn.
    expect(hits("decor-line", [shape("rule", 80, 300, 2, 300)])).toHaveLength(1);
    expect(hits("decor-line", [shape("a", 300, 200, 2, 48), shape("b", 340, 280, 600, 48)])).toHaveLength(1);
    expect(hits("decor-line", [shape("a", 300, 200, 2, 20), shape("b", 300, 280, 600, 20)])).toHaveLength(1);
  });
});

describe("small-print", () => {
  it("warns on a 19px run and lets a 20px one pass", () => {
    expect(hits("small-print", [text("note", 80, 300, 600, 40, [p("작은 글씨로 쓴 한 줄입니다 정말로 길게", 19)])])).toEqual(['"note" sets "작은 글씨로 쓴 한 줄입니다 정말로…" at 19px; nothing in a plain deck is under 20px: set it at 20px or more, or move it to the notes']);
    expect(hits("small-print", [text("note", 80, 300, 600, 40, [p("작은 글씨", 20)])])).toEqual([]);
  });
  it("holds the sources slide to 20px too", () => {
    const title = text("title", 80, 52, 200, 52, [p("Sources", 40)]);
    expect(hits("small-print", [title, text("s1", 80, 300, 600, 40, [p("[1] 보도자료", 19)])])).toHaveLength(1);
    expect(hits("small-print", [title, text("s1", 80, 300, 600, 40, [p("[1] 보도자료", 20)])])).toEqual([]);
  });
});

describe("page-meta", () => {
  it("warns on small text in the foot band and lets the same at 26px pass", () => {
    expect(hits("page-meta", [text("meta", 80, 630, 600, 30, [p("2026.12 기준", 18)])])).toEqual([expect.stringMatching(/^"meta" \("2026.12 기준"\) is small text in the foot band/)]);
    expect(hits("page-meta", [text("meta", 80, 630, 600, 36, [p("2026.12 기준", 26)])])).toEqual([]);
  });
  it("warns on a note in the top-right corner, a source line and a slide number", () => {
    expect(hits("page-meta", [text("note", 900, 62, 300, 32, [p("단위: 억원", 22)])])).toEqual([expect.stringMatching(/in the top-right corner/)]);
    expect(hits("page-meta", [text("note", 80, 62, 300, 32, [p("단위: 억원", 22)])])).toEqual([]);
    expect(hits("page-meta", [text("src", 80, 560, 600, 32, [p("Source: Statistics Korea", 24)])])).toEqual([expect.stringMatching(/is a source line on the slide/)]);
    expect(hits("page-meta", [text("src", 80, 560, 600, 32, [p("출처를 밝히지 않았다", 24)])])).toEqual([]);
    expect(hits("page-meta", [text("n", 1100, 300, 60, 32, [{ runs: [{ text: "3", size: 24, field: "slideNumber" }] }])])).toEqual([expect.stringMatching(/is a slide number/)]);
  });
});

describe("index-mark", () => {
  it("warns on ① and a large counter; 1 / 3 and 38 pass", () => {
    expect(hits("index-mark", [text("a", 80, 200, 600, 40, [p("① 첫째 항목")])])).toEqual(['"a" numbers its item with "①"; remove the numeral: the order is the order of the items']);
    expect(hits("index-mark", [text("n", 80, 200, 100, 60, [p("01", 48)])])).toEqual([expect.stringMatching(/^"n" is a counter \("01"\)/)]);
    expect(hits("index-mark", [text("n", 80, 200, 100, 60, [p("2.", 24, { color: "accent1" })])])).toHaveLength(1);
    expect(hits("index-mark", [text("n", 80, 200, 100, 60, [p("03 /", 32)])])).toHaveLength(1);
    expect(hits("index-mark", [text("n", 80, 200, 400, 160, [p("1 / 3", 128)])])).toEqual([]);
    expect(hits("index-mark", [text("n", 80, 200, 100, 60, [p("38", 32)])])).toEqual([]);
    expect(hits("index-mark", [text("n", 80, 200, 400, 160, [p("2,500억원", 96)])])).toEqual([]);
    expect(hits("index-mark", [text("n", 80, 200, 100, 40, [p("2", 24)])])).toEqual([]);
  });
  it("a plain-numbers metric is a quantity, not a counter: 1 university, 3 pilot courses", () => {
    const r = applyOps(startingDeck(), [{ op: "insertComponent", slide: 0, component: "plain-numbers", text: { title: "The pilot", "metric-1": "1", "label-1": "university", "metric-2": "3", "label-2": "pilot courses" } }]);
    if (!r.ok) throw new Error(r.message);
    expect(lintDeck(r.deck).filter((w) => w.rule === "index-mark")).toEqual([]);
    // The same numeral outside the layout's metric slot still is one.
    expect(hits("index-mark", [text("metric-1", 80, 200, 100, 60, [p("1", 96)])])).toHaveLength(1);
  });
});

describe("boxed-text", () => {
  it("warns on a grey card with text on it; a bar with its value beside it passes", () => {
    expect(hits("boxed-text", [shape("card", 80, 400, 360, 96), text("t", 104, 430, 300, 32)])).toEqual(['"card" is a filled card with text on it; set the text on the page itself and group by space and weight, not by a card']);
    expect(hits("boxed-text", [shape("card", 80, 400, 360, 96, { paragraphs: [p("카드")] } as never)])).toHaveLength(1);
    expect(hits("boxed-text", [shape("bar", 80, 400, 360, 48, { fill: "accent1" }), text("v", 450, 408, 80, 32, [p("38")])])).toEqual([]);
    expect(hits("boxed-text", [shape("card", 80, 400, 360, 96, { fill: "bg" }), text("t", 104, 430, 300, 32)])).toEqual([]);
  });
  it("warns on a framed box around text", () => {
    expect(hits("boxed-text", [shape("frame", 80, 400, 360, 96, { fill: undefined, stroke: { color: "muted", width: 1 } }), text("t", 104, 430, 300, 32)])).toEqual([expect.stringMatching(/^"frame" is a framed box/)]);
  });
});

describe("heavy-type and label styling", () => {
  it("warns on Bold and lets SemiBold pass", () => {
    expect(hits("heavy-type", [text("t", 80, 200, 600, 40, [p("굵게", 32, { weight: 700 })])])).toEqual(['"t" sets "굵게" in weight 700; use the heading weight 600 or 400']);
    expect(hits("heavy-type", [text("t", 80, 200, 600, 40, [p("굵게", 32, { bold: true })])])).toHaveLength(1);
    expect(hits("heavy-type", [text("t", 80, 200, 600, 40, [p("굵게", 32, { weight: 600 })])])).toEqual([]);
    expect(hits("heavy-type", [text("t", 80, 200, 600, 40, [p("굵게", 32, { weight: 700 })])], "pitch")).toEqual([]);
  });
  it("warns on a mono face, wide tracking and a capitals label under shouty-copy", () => {
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("2026년 12월", 24, { font: "mono" })])])).toEqual([expect.stringMatching(/label styling \(a mono face\)/)]);
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("섹션", 24, { tracking: 40 })])])).toHaveLength(1);
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("섹션", 24, { tracking: 20 })])])).toEqual([]);
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("KEY FINDINGS", 20)])])).toHaveLength(1);
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("A.X K2", 28)])])).toEqual([]);
    expect(hits("shouty-copy", [text("t", 80, 200, 600, 40, [p("KEY FINDINGS", 20)])], "pitch")).toEqual([]);
  });
});

describe("a plain layout's own data and drawing (two blind trial builds)", () => {
  /** Lint of a plain deck whose slide 0 is `component` filled with `text`, then `more` placed beside it. */
  const built = (component: string, text: Record<string, string>, more: Element[] = [], edit: (d: Deck) => void = () => {}) => {
    const r = applyOps(startingDeck(), [{ op: "insertComponent", slide: 0, component, text }]);
    if (!r.ok) throw new Error(r.message);
    r.deck.slides[0].elements.push(...more);
    edit(r.deck);
    return lintDeck(r.deck);
  };
  const rules = (ws: { rule: string }[], rule: string) => ws.filter((w) => w.rule === rule);
  const SCORES = "Kakao\t66\nNaver\t14\nKT\t11\nSKT\t9\nLG\t8";

  it("index-mark: a plain-bars value and a plain-table cell are quantities, not counters", () => {
    expect(rules(built("plain-bars", { title: "점수", bars: SCORES, highlight: "4,5" }), "index-mark")).toEqual([]);
    // A table cell "3" lit in the accent by hand.
    const lit = (d: Deck) => { for (const e of leaves(d.slides[0])) if (e.name === "cell-1-2" && e.type === "text") e.paragraphs[0].runs[0].color = "accent1"; };
    expect(rules(built("plain-table", { title: "횟수", table: "과제\t횟수\n예약\t3\n결제\t12" }, [], lit), "index-mark")).toEqual([]);
    // The same numeral, lit, outside a layout's data slot is still a counter.
    expect(hits("index-mark", [text("value-4", 600, 200, 100, 40, [p("9", 26, { color: "accent1" })])])).toHaveLength(1);
  });

  it("weak-hierarchy: plain-numbers' metrics are peers, none of them a title, however written", () => {
    const ws = built("plain-numbers", { title: "효과", "metric-1": "12~24%", "label-1": "시간 절감", "metric-2": "40%", "label-2": "응답률", "metric-3": "2/3", "label-3": "만족한 사람" });
    expect(rules(ws, "weak-hierarchy")).toEqual([]);
    // A title text at the top that a figure as large competes with still is one.
    expect(hits("weak-hierarchy", [text("title", 80, 64, 600, 116, [p("지금 상태", 96)]), text("figure", 80, 300, 600, 116, [p("40%", 96)])])).toHaveLength(1);
  });

  it("accent-uses: the lit rows of one plain-bars are one use of the accent", () => {
    const red = (d: Deck) => { d.theme.colors.accent1 = "#e5484d"; };
    expect(rules(built("plain-bars", { title: "점수", bars: SCORES, highlight: "2,3,4" }, [], red), "accent-uses")).toEqual([]);
    const other = text("aside", 488, 600, 400, 40, [p("다른 강조", 24, { color: "accent1" })]);
    expect(rules(built("plain-bars", { title: "점수", bars: SCORES, highlight: "2" }, [other], red), "accent-uses")).toHaveLength(1);
  });

  it("decor-line and boxed-text leave plain-free's own diagram alone, and still warn on a plain-list", () => {
    const diagram = () => [shape("line-api", 600, 300, 200, 2, { geometry: "line" }), shape("line-db", 600, 360, 200, 2), shape("node", 600, 420, 300, 96, { stroke: { color: "text", width: 2 }, fill: "bg" }), text("node-label", 620, 440, 260, 40, [p("API 서버", 24)])];
    const free = built("plain-free", { title: "구조" }, diagram());
    expect([...rules(free, "decor-line"), ...rules(free, "boxed-text")]).toEqual([]);
    const list = built("plain-list", { title: "구조", "item-1": "하나", "item-2": "둘" }, diagram());
    expect(rules(list, "decor-line")).toHaveLength(1);
    expect(rules(list, "boxed-text")).toHaveLength(1);
  });

  it("accent-uses reads no paint from a line's fill (a line draws none); a line's accent stroke still counts", () => {
    // Two arrows saved with the fill add once gave every shape, and one line stroked in the accent: one use, not three.
    const arrow = (id: string, y: number) => shape(id, 520, y, 300, 0, { geometry: "line", fill: "accent1", arrow: "end" } as Partial<Element>);
    const lit = shape("a3", 520, 400, 300, 0, { geometry: "line", stroke: { color: "accent1", width: 2 } });
    const other = text("aside", 488, 600, 400, 40, [p("다른 강조", 24, { color: "accent1" })]);
    expect(rules(built("plain-free", { title: "흐름" }, [arrow("a1", 200), arrow("a2", 300), lit]), "accent-uses")).toEqual([]);
    expect(rules(built("plain-free", { title: "흐름" }, [arrow("a1", 200), lit, other]), "accent-uses")).toHaveLength(1);
  });

  it("plain-diagram's two example fills lint with no finding at all; a line drawn by hand beside one still is a decor-line", () => {
    for (const t of [ARCH, TREE]) expect(built("plain-diagram", t).map((w) => `${w.rule}: ${w.message}`)).toEqual([]);
    const ws = built("plain-diagram", ARCH, [shape("rule", 488, 640, 400, 0, { geometry: "line" })]);
    expect(ws.filter((w) => w.rule === "decor-line").map((w) => w.element)).toEqual(["rule"]);
  });
});
