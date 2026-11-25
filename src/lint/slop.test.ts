// The slop tells unslop and taste-skill name that the older rules did not cover (round reels: effect-slop,
// shouty-copy, side-margins, uneven-gap). Each warns on a deck with the tell and not on the same deck without it.
import { describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck, type Element, type Paragraph } from "../core/model";
import { lintDeck } from "./rules";

const p = (text: string, size = 32): Paragraph => ({ runs: [{ text, size }] });
const text = (id: string, x: number, y: number, w: number, h: number, ps: Paragraph[] = [p("hi")]): Element => ({ id, name: id, type: "text", x, y, w, h, paragraphs: ps });
const shape = (id: string, x: number, y: number, w: number, h: number, extra: Partial<Element> = {}): Element =>
  ({ id, name: id, type: "shape", geometry: "rect", x, y, w, h, fill: "surface", ...extra }) as Element;
const deck = (elements: Element[]): Deck => { const d = newDeck(); d.slides = [{ ...newSlide(), id: "s1", elements }]; return d; };
const hits = (rule: string, els: Element[]) => lintDeck(deck(els)).filter((w) => w.rule === rule).map((w) => w.message);
const shadow = { color: "#00000033", blur: 24, x: 0, y: 8 };

describe("effect-slop", () => {
  it("warns on a drop-shadowed card and on more than one shadow a slide", () => {
    expect(hits("effect-slop", [shape("card", 80, 200, 400, 200, { shadow, paragraphs: [p("Fast")] } as never)])).toEqual(['"card" is a drop-shadowed card; drop the shadow and separate it by space or a surface colour']);
    expect(hits("effect-slop", [shape("a", 80, 200, 300, 200, { shadow } as never), shape("b", 500, 200, 300, 200, { shadow } as never)])).toEqual([expect.stringMatching(/^2 drop shadows on one slide \("a", "b"\); keep to 1/)]);
  });
  it("lets pictures under one shadow, a shadow that shows nothing and what the user locked pass", () => {
    const shot = (id: string, x: number, s = shadow) => ({ id, name: id, type: "image", assetId: "a", fit: "cover", x, y: 200, w: 260, h: 420, shadow: s }) as unknown as Element;
    expect(hits("effect-slop", [shot("one", 80), shot("two", 400), shot("three", 720)])).toEqual([]);
    expect(hits("effect-slop", [shot("one", 80), shot("two", 400, { ...shadow, blur: 60 })])).toHaveLength(1);
    expect(hits("effect-slop", [shape("a", 80, 200, 300, 200, { shadow: { ...shadow, color: "#00000000" }, paragraphs: [p("Fast")] } as never)])).toEqual([]);
    expect(hits("effect-slop", [shape("a", 80, 200, 300, 200, { shadow, locked: true, paragraphs: [p("Fast")] } as never)])).toEqual([]);
  });
  it("lets one shadow under one thing pass", () => {
    expect(hits("effect-slop", [shape("product", 400, 200, 400, 300, { shadow } as never), shape("card", 80, 200, 200, 200, { paragraphs: [p("Fast")] } as never)])).toEqual([]);
  });
});

describe("shouty-copy", () => {
  it("warns on capitals above label size, repeated marks and several exclamations", () => {
    expect(hits("shouty-copy", [text("t", 80, 80, 1000, 100, [p("GROW YOUR BUSINESS FASTER", 56)])])).toEqual([expect.stringMatching(/^"t" sets 4 words in capitals at 56px/)]);
    expect(hits("shouty-copy", [text("t", 80, 80, 1000, 100, [p("드디어 출시!!", 56)])])).toEqual([expect.stringMatching(/repeats exclamation marks \("출시!!"\)/)]);
    expect(hits("shouty-copy", [text("a", 80, 80, 1000, 100, [p("Fast!", 56)]), text("b", 80, 300, 1000, 100, [p("Cheap!")])])).toEqual([expect.stringMatching(/^2 exclamation marks on one slide/)]);
  });
  it("counts an exclamation before a closing bracket", () => {
    expect(hits("shouty-copy", [text("a", 80, 80, 1000, 100, [p("이번엔 다르다 (정말!)", 56)]), text("b", 80, 300, 1000, 100, [p("오늘 [공개!]")])])).toEqual([expect.stringMatching(/^2 exclamation marks on one slide/)]);
  });
  it("lets lists of names and acronyms, what somebody said, Korean and what the user locked pass", () => {
    const quiet = (...ts: string[]) => expect(hits("shouty-copy", ts.map((t, i) => text(`t${i}`, 80, 80 + i * 120, 1000, 100, [p(t, 48)]))), ts.join(" | ")).toEqual([]);
    quiet("KPI, ROI, SLA, NPS를 함께 본다");
    quiet("ROI · SLA · NPS · CSAT · ARR");
    quiet("NASA ESA JAXA ISRO");
    quiet("SAMSUNG SDS, LG CNS, SK HYNIX, POSCO");
    quiet("B2B와 B2C, D2C: 세 갈래");
    quiet("THE NORTH FACE 매장", "BANK OF AMERICA 사례");
    quiet("UNICEF and the WHO on PM2.5");
    quiet("“정말 편해요!”", "“다시 올게요!!” 라고 했다", '"STOP THE LINE NOW PLEASE"');
    expect(hits("shouty-copy", [{ ...text("q", 80, 80, 900, 100, [p("정말 편해요!")]), slot: "quote" } as never, text("b", 80, 300, 900, 100, [p("Really!")])])).toEqual([]);
    expect(hits("shouty-copy", [{ ...text("t", 80, 80, 900, 100, [p("GROW YOUR BUSINESS FASTER", 56)]), locked: true } as never])).toEqual([]);
  });
  it("still warns on a short shout and on one among other words", () => {
    expect(hits("shouty-copy", [text("t", 80, 80, 1000, 100, [p("WE WIN BIG NOW", 56)])])).toHaveLength(1);
    expect(hits("shouty-copy", [text("t", 80, 80, 1000, 100, [p("Today we GROW YOUR BUSINESS FASTER than ever", 40)])])).toHaveLength(1);
  });
  it("lets acronyms, a small capitals label and one exclamation pass", () => {
    expect(hits("shouty-copy", [
      text("t", 80, 80, 1000, 100, [p("Q4 ROI beat the KPI plan", 56)]),
      text("kicker", 80, 40, 400, 24, [p("CHAPTER ONE NEW MARKETS", 16)]),
      text("b", 80, 300, 1000, 100, [p("We did it!")]),
    ])).toEqual([]);
  });
});

describe("side-margins", () => {
  it("warns when content starts at the margin but runs past the right one", () => {
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), shape("box", 80, 240, 1160, 300)])).toEqual(["the content starts 80px from the left edge but reaches 40px from the right; keep the right margin 80px too"]);
  });
  it("goes by where the words end, and leaves what the user locked, what is turned and a right-aligned page alone", () => {
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), text("wide", 80, 240, 1180, 300, [p("짧은 글")])])).toEqual([]);
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), text("wide", 80, 240, 1180, 300, [{ ...p("짧은 글"), align: "right" }])])).toHaveLength(1);
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), shape("box", 80, 240, 1160, 300, { locked: true } as never)])).toEqual([]);
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), shape("tag", 1100, 300, 160, 40, { rotation: 12 } as never)])).toEqual([]);
    expect(hits("side-margins", [text("t", 640, 80, 560, 100, [{ ...p("오른쪽"), align: "right" }]), text("b", 640, 240, 560, 200, [{ ...p("맞춤"), align: "right" }])])).toEqual([]);
  });
  it("lets equal margins, a bleed and a block that stops short pass", () => {
    expect(hits("side-margins", [text("t", 80, 80, 1000, 100), shape("box", 80, 240, 1120, 300)])).toEqual([]);
    expect(hits("side-margins", [text("t", 80, 80, 500, 100), shape("photo", 640, 0, 640, 720)])).toEqual([]);
    expect(hits("side-margins", [text("t", 80, 80, 600, 100), text("b", 80, 240, 600, 100)])).toEqual([]);
  });
});

describe("uneven-gap", () => {
  const row = (xs: number[]) => xs.map((x, i) => shape(`c${i + 1}`, x, 240, 320, 240));
  it("warns on a row of one-size items with unequal gaps", () => {
    expect(hits("uneven-gap", row([80, 440, 840]))).toEqual(['"c1", "c2", "c3" sit in a row with gaps of 40, 80px; space them evenly']);
    const col = [0, 1, 2].map((i) => shape(`r${i + 1}`, 80, 120 + i * 140 + (i === 2 ? 30 : 0), 600, 100));
    expect(hits("uneven-gap", col)).toEqual([expect.stringMatching(/^"r1", "r2", "r3" sit in a column with gaps of 40, 70px/)]);
  });
  const col = (hs: [number, number][], size = (_: number) => 20) => hs.map(([y, h], i) => text(`l${i + 1}`, 80, y, 600, h, [p("글", size(i))]));
  it("lets pairs, groups, a heading over its items, marks and a row with something in its gap pass", () => {
    expect(hits("uneven-gap", col([[100, 30], [138, 30], [224, 30], [262, 30]]))).toEqual([]); // name, role, name, role
    expect(hits("uneven-gap", col([[100, 30], [140, 30], [180, 30], [300, 30], [340, 30], [380, 30]]))).toEqual([]); // two groups
    expect(hits("uneven-gap", col([[100, 30], [140, 30], [180, 30], [300, 30], [340, 30]]))).toEqual([]); // of three and of two
    expect(hits("uneven-gap", col([[100, 30], [170, 30], [224, 30], [294, 30]]))).toEqual([]); // the same from either end
    expect(hits("uneven-gap", col([[100, 30], [158, 30], [204, 30], [250, 30]], (i) => (i ? 20 : 26)))).toEqual([]);
    expect(hits("uneven-gap", [0, 70, 200, 230].map((x, i) => shape(`star${i}`, 80 + x, 300, 12, 12, { geometry: "ellipse" } as never)))).toEqual([]);
    expect(hits("uneven-gap", [...row([80, 420, 880]), shape("arrow", 780, 340, 60, 20)])).toEqual([]);
    expect(hits("uneven-gap", row([80, 440, 840]).map((e, i) => (i === 2 ? { ...e, locked: true } : e) as Element))).toEqual([]);
  });
  it("lets labels and bare bars placed by their own scale pass", () => {
    const at = (xs: number[], make: (x: number, i: number) => Element) => hits("uneven-gap", xs.map(make));
    expect(at([80, 300, 800, 1100], (x, i) => text(`year${i}`, x, 440, 80, 40, [p(`${2019 + i}`, 28)]))).toEqual([]);
    expect(at([120, 180, 420, 560], (y, i) => text(`year${i}`, 80, y, 120, 40, [p(`${2019 + i}`, 20)]))).toEqual([]);
    expect(at([80, 320, 700], (x, i) => shape(`task${i}`, x, 200, 200, 40))).toEqual([]);
    expect(at([80, 200, 400], (x, i) => shape(`bar${i}`, x, 300, 80, 300))).toEqual([]);
  });
  it("still warns on low cards, tiles and pictures, and on columns of text", () => {
    const xs = [80, 400, 780], low = xs.map((x, i) => shape(`c${i}`, x, 200, 300, 80));
    expect(hits("uneven-gap", low.map((c) => ({ ...c, paragraphs: [p("카드", 20)] }) as Element))).toHaveLength(1);
    expect(hits("uneven-gap", [...low, ...low.map((c) => text(`on ${c.id}`, c.x + 16, 220, 268, 40))])[0]).toMatch(/^"c0", "c1", "c2" /);
    expect(hits("uneven-gap", [80, 200, 360].map((x, i) => shape(`tile${i}`, x, 200, 80, 80)))).toHaveLength(1);
    expect(hits("uneven-gap", xs.map((x, i) => ({ id: `i${i}`, name: `i${i}`, type: "image", assetId: "a", fit: "cover", x, y: 200, w: 300, h: 80 }) as unknown as Element))).toHaveLength(1);
    expect(hits("uneven-gap", xs.map((x, i) => text(`t${i}`, x, 200, 300, 200, [p("글")])))).toHaveLength(1);
  });
  it("still warns on four with one gap off, whatever the others", () => {
    expect(hits("uneven-gap", col([[100, 30], [140, 30], [200, 30], [250, 30]]))).toHaveLength(1);
    expect(hits("uneven-gap", [80, 380, 700, 980].map((x, i) => shape(`c${i}`, x, 240, 240, 200)))).toHaveLength(1);
  });
  it("lets an evenly spaced row, two items and items of different sizes pass", () => {
    expect(hits("uneven-gap", row([80, 480, 880]))).toEqual([]);
    expect(hits("uneven-gap", row([80, 440]))).toEqual([]);
    expect(hits("uneven-gap", [shape("a", 80, 240, 320, 240), shape("b", 440, 240, 200, 240), shape("c", 800, 240, 320, 240)])).toEqual([]);
  });
});

import { applyOps } from "../core/ops";
import { BUILTIN_COMPONENTS, VARIANTS, slotsOf } from "../core/components";
import { KB_RECIPES, scaleOf } from "../kb";
it("no layout, variant or recipe of the app's own is a finding of these rules, kept as a group or taken apart", () => {
  const NEW = ["effect-slop", "shouty-copy", "side-margins", "uneven-gap", "motion-duration"], found: string[] = [];
  const word = (slot: string) => (/^(size|variant|accent|gradient|focus|focus-\d|current|recommend|recommended|table.*|now-at|bar-\d+|spec-\d+-at|anchor|credit|chart.*|num(ber)?-\d+)$/.test(slot) ? undefined : /^(metric|number|price|value|figure|before|after|kpi)/.test(slot) ? "1,284" : /title|claim|statement|quote|verdict|message/.test(slot) ? "The four-step plan our team wrote to replace the booking system" : "B2B ROI at IBM and SAP grew for two years");
  for (const recipe of [null, ...KB_RECIPES.map((r) => r.id)]) for (const c of BUILTIN_COMPONENTS) for (const variant of [undefined, ...((VARIANTS as Record<string, readonly string[]>)[c.id] ?? [])]) for (const more of [{}, { y: 260 }, { y: 244, h: 388 }]) {
    const text: Record<string, string> = variant ? { variant } : {};
    for (const s of slotsOf(c, scaleOf(recipe ?? undefined)) as string[]) { const w = word(s); if (w !== undefined && s !== "variant") text[s] = w; }
    const r = applyOps(newDeck(), [{ op: "setTheme", preset: "ink", recipe }, { op: "insertComponent", slide: 0, component: c.id, text, ...more }]);
    if (!r.ok) continue;
    const g = r.deck.slides[0].elements.find((e) => e.type === "group"), apart = g && applyOps(r.deck, [{ op: "ungroup", target: g.id, slide: 0 }]);
    for (const d of [r.deck, ...(apart?.ok ? [apart.deck] : [])]) for (const w of lintDeck(d)) if (NEW.includes(w.rule)) found.push(`${recipe} ${c.id} ${variant ?? ""} ${JSON.stringify(more)}: ${w.message}`);
  }
  expect(found).toEqual([]);
}, 60_000);
describe("motion-duration", () => {
  const timed = (animations: unknown[], transition?: unknown) => {
    const d = newDeck(); d.slides.push(newSlide());
    const ops: unknown[] = [{ op: "add", slide: 1, element: { type: "text", name: "title" } }, { op: "add", slide: 1, element: { type: "text", name: "body", y: 300 } }, { op: "setAnimations", slide: 1, animations }];
    if (transition) ops.push({ op: "setTransition", slide: 1, transition });
    const r = applyOps(d, ops);
    if (!r.ok) throw new Error(r.message);
    return lintDeck(r.deck).filter((w) => w.rule === "motion-duration").map((w) => w.message);
  };
  it("warns on an entrance, an exit or a fade or morph timed outside the motion tokens", () => {
    expect(timed([{ target: "title", kind: "entrance", effect: "fade", duration: 1200 }])).toEqual(['"title" entrance fade runs 1200 ms; keep entrances to 300–500 ms (motion.entrance.duration)']);
    expect(timed([{ target: "body", kind: "exit", effect: "fade", duration: 500 }])).toEqual(['"body" exit fade runs 500 ms; keep exits to 200–300 ms (motion.exit.duration)']);
    expect(timed([], { effect: "fade", duration: 1000 })).toEqual(["the fade transition into this slide runs 1000 ms; keep fade to 300–400 ms (motion.transition.duration)"]);
    expect(timed([], { effect: "morph", duration: 300 })).toEqual([expect.stringMatching(/^the morph transition into this slide runs 300 ms; keep morph to 600–800/)]);
  });
  it("the app's own defaults are no finding: every kind and effect, every transition, a step run", () => {
    for (const effect of ["fade", "fly", "wipe", "zoom", "float", "appear"]) for (const kind of ["entrance", "exit"]) expect(timed([{ target: "body", kind, effect }]), `${kind} ${effect}`).toEqual([]);
    for (const effect of ["pulse", "spin", "grow"]) expect(timed([{ target: "body", kind: "emphasis", effect }]), effect).toEqual([]);
    for (const effect of ["fade", "push", "wipe", "morph"]) expect(timed([], { effect }), effect).toEqual([]);
    for (const transition of [undefined, "morph"]) {
      const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "one" } }, { op: "add", slide: 0, element: { type: "text", name: "two", y: 300 } }, { op: "stepRun", slide: 0, steps: [{ focus: ["one"] }, { focus: ["two"] }], ...(transition && { transition }) }]);
      if (!r.ok) throw new Error(r.message);
      expect(lintDeck(r.deck).filter((w) => w.rule === "motion-duration")).toEqual([]);
    }
  });
  it("lets the skill's defaults, appear, emphasis and an unranged transition pass", () => {
    expect(timed([
      { target: "title", kind: "entrance", effect: "fade" },
      { target: "body", kind: "entrance", effect: "float", trigger: "withPrevious", delay: 100, duration: 400 },
      { target: "body", kind: "emphasis", effect: "pulse", duration: 2000 },
      { target: "title", kind: "exit", effect: "fade", duration: 250 },
      { target: "body", kind: "entrance", effect: "appear" },
    ], { effect: "morph", duration: 700 })).toEqual([]);
    expect(timed([], { effect: "fade" })).toEqual([]);
    expect(timed([], { effect: "push", duration: 900 })).toEqual([]);
  });
});
