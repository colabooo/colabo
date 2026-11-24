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
  it("lets an evenly spaced row, two items and items of different sizes pass", () => {
    expect(hits("uneven-gap", row([80, 480, 880]))).toEqual([]);
    expect(hits("uneven-gap", row([80, 440]))).toEqual([]);
    expect(hits("uneven-gap", [shape("a", 80, 240, 320, 240), shape("b", 440, 240, 200, 240), shape("c", 800, 240, 320, 240)])).toEqual([]);
  });
});

import { applyOps } from "../core/ops";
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
    // An exit left at the op's 500 ms default is too slow.
    expect(timed([{ target: "body", kind: "exit", effect: "fade" }])).toEqual(['"body" exit fade runs 500 ms; keep exits to 200–300 ms (motion.exit.duration)']);
    expect(timed([], { effect: "fade", duration: 1000 })).toEqual(["the fade transition into this slide runs 1000 ms; keep fade to 300–400 ms (motion.transition.duration)"]);
    expect(timed([], { effect: "morph", duration: 300 })).toEqual([expect.stringMatching(/^the morph transition into this slide runs 300 ms; keep morph to 600–800/)]);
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
