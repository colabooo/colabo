// @vitest-environment happy-dom
// Seeded property tests (a tiny PRNG, no dependency): random decks and op sequences, and hostile input at the op
// boundary. Whatever the agent sends, applyOps either says why it refused or leaves a deck that parses, saves and
// reloads unchanged, leaves the deck it started from untouched (undo restores it), and that lint, outline, the
// renderer and the PPTX writer read without throwing or writing NaN, undefined or Infinity; the PPTX passes the
// OOXML checks. Line height is one whole-px value on every path that computes it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./core/assets";
import { BUILTIN_COMPONENTS } from "./core/components";
import { decodeDeck, encodeDeck } from "./core/file";
import { WIDE_PNG } from "./core/fixtures/images";
import * as H from "./core/history";
import { DeckSchema, RECIPE_IDS, newDeck, type Deck, type Paragraph } from "./core/model";
import { applyOps } from "./core/ops";
import { outline } from "./core/outline";
import { THEME_IDS } from "./core/themes";
import { LINE_HEIGHT, lineBox, linePx } from "./core/textLayout";
import { leaves } from "./core/tree";
import { exportPptx } from "./export/pptx/package";
import { pptxProblems } from "./export/pptx/ooxmlCheck";
import { txBody } from "./export/pptx/text";
import { lintDeck } from "./lint/rules";
import { SlideView } from "./render/SlideView";
import { toDom } from "./render/paragraphDom";

/** mulberry32: 32-bit state, good enough to spread cases; the seed is in every failure message. */
function prng(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)];
  return { next, int, pick, chance: (p: number) => next() < p };
}
type R = ReturnType<typeof prng>;

const BAD = /NaN|undefined|Infinity|\[object Object\]/;
const TEXTS = ["", " ", "A", "제목", "Revenue 18%", "에이전트와 같이 쓰는 편집기 Colabo", "🚀 launch", "1,284억 원", "a\nb", "x".repeat(400), "감사합니다", "Q&A", "2026", "&<>\"'", "é"];
const hex = (r: R) => "#" + Array.from({ length: r.pick([3, 4, 6, 8]) }, () => "0123456789abcdef"[r.int(0, 15)]).join("");
const color = (r: R) => (r.chance(0.6) ? r.pick(["bg", "surface", "text", "muted", "accent1", "accent2", "accent3"]) : hex(r));
const gradient = (r: R) => ({
  kind: r.pick(["linear", "radial"]),
  ...(r.chance(0.7) && { angle: r.pick([0, 90, 180, 270, 360, 1e-7, 359.9999999, r.next() * 360]) }),
  stops: Array.from({ length: r.int(2, 3) }, () => ({ color: color(r), pos: r.pick([0, 1, 0.5, 0.7, r.next()]), ...(r.chance(0.5) && { alpha: r.pick([0, 1, r.next()]) }) })),
});
const paint = (r: R, theme: Deck["theme"]) => {
  const names = Object.keys(theme.gradients ?? {});
  return r.chance(0.5) ? color(r) : r.chance(0.5) && names.length ? `gradient.${r.pick(names)}` : gradient(r);
};
const run = (r: R, theme: Deck["theme"]) => ({
  text: r.pick(TEXTS),
  ...(r.chance(0.7) && { size: r.pick([0, 1, 9.5, 14, 18, 24, 33.6, 62.4, 80, 100, 160, 280, 900]) }),
  ...(r.chance(0.3) && { color: paint(r, theme) }),
  ...(r.chance(0.3) && { font: r.pick(["heading", "mono", "Inter", "Black Han Sans"]) }),
  ...(r.chance(0.2) && { weight: r.int(1, 9) * 100 }),
  ...(r.chance(0.2) && { bold: true }),
  ...(r.chance(0.2) && { tracking: r.int(-100, 300) }),
});
const paragraphs = (r: R, theme: Deck["theme"]) => Array.from({ length: r.int(0, 3) }, () => ({
  ...(r.chance(0.6) && { lineHeight: r.pick([0.8, 0.9, 1, 1.05, 1.15, 1.2, 1.25, 1.4, 1.8, 2.5]) }),
  ...(r.chance(0.3) && { align: r.pick(["left", "center", "right"]) }),
  ...(r.chance(0.3) && { list: r.pick(["bullet", "dash", "number"]) }),
  runs: Array.from({ length: r.int(0, 3) }, () => run(r, theme)),
}));
function element(r: R, theme: Deck["theme"], photo: string) {
  const box = { name: r.pick(["title", "body", "photo", "scrim", "unit", "screenshot", "item-1", "source", "x"]), x: r.int(-300, 1500), y: r.int(-300, 900), w: r.pick([0, 1, 20, r.int(0, 1400)]), h: r.pick([0, 1, 20, r.int(0, 800)]), ...(r.chance(0.2) && { opacity: r.next() }) };
  const shadow = () => ({ color: color(r), blur: r.int(0, 80), x: r.int(-30, 30), y: r.int(-30, 30) });
  switch (r.int(0, 4)) {
    case 0: return { ...box, type: "text", paragraphs: paragraphs(r, theme), ...(r.chance(0.2) && { rotation: r.int(-720, 720) }) };
    case 1: return { ...box, type: "shape", geometry: r.pick(["rect", "roundRect", "ellipse", "triangle", "line"]), ...(r.chance(0.8) && { fill: paint(r, theme) }), ...(r.chance(0.3) && { stroke: { color: color(r), width: r.pick([0, 1, 3, 40]) } }), ...(r.chance(0.3) && { shadow: shadow() }), ...(r.chance(0.3) && { radius: r.int(0, 400) }), ...(r.chance(0.5) && { paragraphs: paragraphs(r, theme) }) };
    case 2: return { ...box, type: "image", fit: r.pick(["cover", "contain", "fill"]), ...(r.chance(0.8) && { assetId: photo }), ...(r.chance(0.4) && { grayscale: true }), ...(r.chance(0.4) && { shadow: shadow() }), ...(r.chance(0.3) && { radius: r.int(0, 100) }), ...(r.chance(0.2) && { mask: "ellipse" }), ...(r.chance(0.2) && { crop: { l: 0.1, t: 0, r: 0.2, b: 0.3 } }) };
    case 3: {
      const kind = r.pick(["bar", "line", "pie"]), n = r.int(1, 5), cats = Array.from({ length: n }, (_, i) => `C${i}`);
      return { ...box, w: Math.max(box.w, 40), h: Math.max(box.h, 40), type: "chart", kind, categories: cats, series: kind === "pie" ? [{ name: "s", values: cats.map(() => r.int(1, 100)) }] : Array.from({ length: r.int(1, 3) }, (_, j) => ({ name: `S${j}`, values: cats.map(() => r.pick([0, -5, 1e6, r.next() * 100])) })),
        ...(r.chance(0.5) && { labels: r.pick([true, false, "all", "ends", "focus"]) }),
        ...(r.chance(0.4) && { format: { ...(r.chance(0.6) && { decimals: r.int(0, 6) }), ...(r.chance(0.4) && { prefix: r.pick(["$", "₩", "약 "]) }), ...(r.chance(0.5) && { suffix: r.pick(["%", "억", "%p", " pts"]) }), ...(r.chance(0.5) && { sign: true }) } }), ...(kind !== "pie" && r.chance(0.5) && { axis: r.pick(["full", "minimal", "none"]) }), ...(r.chance(0.5) && { fontSize: r.int(10, 48) }), ...(kind !== "pie" && r.chance(0.4) && { highlight: [cats[0]] }), ...(kind === "bar" && r.chance(0.3) && { horizontal: true }) };
    }
    default: return { ...box, type: "table", ...(r.chance(0.3) && { emphasisColumn: { index: 0, fill: color(r) } }) };
  }
}
function op(r: R, d: Deck, photo: string): unknown {
  const si = r.int(0, d.slides.length - 1), names = leaves(d.slides[si]).map((e) => e.name);
  switch (r.int(0, 11)) {
    case 0: case 1: case 2: return { op: "add", slide: si, element: element(r, d.theme, photo) };
    case 3: return { op: "addSlide", ...(r.chance(0.5) && { background: paint(r, d.theme) }) };
    case 4: return { op: "updateSlide", slide: si, props: { background: paint(r, d.theme), notes: r.pick(TEXTS) } };
    case 5: return { op: "setTheme", ...(r.chance(0.7) && { preset: r.pick(THEME_IDS) }), recipe: r.pick([...RECIPE_IDS, null]), ...(r.chance(0.5) && { minutes: r.pick([1, 15, 240, null]) }) };
    case 6: return { op: "insertComponent", slide: si, component: r.pick(BUILTIN_COMPONENTS).id, ...(r.chance(0.5) && { text: { title: r.pick(TEXTS), "item-1": r.pick(TEXTS), number: r.pick(TEXTS) } }) };
    case 7: return names.length ? { op: "stepRun", slide: si, steps: Array.from({ length: r.int(1, 4) }, () => ({ focus: [r.pick(names)] })), ...(r.chance(0.5) && { dim: r.next() }), ...(r.chance(0.5) && { transition: r.pick(["none", "morph"]) }) } : { op: "addSlide" };
    case 8: return { op: "duplicateSlide", slide: si };
    case 9: return d.slides.length > 1 ? { op: "deleteSlide", slide: si } : { op: "addSlide" };
    case 10: return names.length ? { op: "update", target: r.pick(names), slide: si, props: r.pick([{ x: r.int(-100, 1300) }, { opacity: r.next() }, { paragraphs: paragraphs(r, d.theme) }, { fill: paint(r, d.theme) }, { grayscale: true }, { w: 0, h: 0 },
      { text: r.pick(TEXTS) }, { text: paragraphs(r, d.theme) }, { style: { color: color(r), ...(r.chance(0.5) && { list: r.pick(["bullet", "number", null]) }) } }, { w: r.int(1, 1400), scaleText: true }]) } : { op: "addSlide" };
    default: return names.length ? { op: "delete", target: r.pick(names), slide: si } : { op: "addSlide" };
  }
}

function freeze<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); for (const x of Object.values(v)) freeze(x); }
  return v;
}

/** JSON with keys sorted: the same deck whatever order its keys were set in. */
const canon = (v: unknown) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Everything that reads a deck, on `d`: problems found (an empty list when all is well). */
function readers(d: Deck): string[] {
  const out: string[] = [];
  if (!DeckSchema.safeParse(d).success) out.push(`deck does not parse: ${DeckSchema.safeParse(d).error?.issues[0].message}`);
  for (const w of lintDeck(d)) if (BAD.test(w.message)) out.push(`lint ${w.rule}: ${w.message}`);
  const o = outline(d);
  if (BAD.test(o)) out.push(`outline: ${o.split("\n").find((l) => BAD.test(l))}`);
  for (const s of d.slides) {
    const html = renderToStaticMarkup(createElement(SlideView, { slide: s, theme: d.theme }));
    // Markup only (attributes, styles), not the text the deck holds.
    const bad = html.replace(/>[^<]*</g, "><").match(/[^<>]{0,80}(NaN|undefined|Infinity)[^<>]{0,40}/);
    if (bad) out.push(`SlideView: ${bad[0]}`);
  }
  out.push(...pptxProblems(exportPptx(d)));
  const back = decodeDeck(encodeDeck(d, getAsset)).deck;
  if (canon(back) !== canon(d)) {
    const a = canon(d), b = canon(back); let i = 0; while (a[i] === b[i]) i++;
    out.push(`save and reload changed the deck at …${a.slice(Math.max(0, i - 80), i + 60)} → …${b.slice(Math.max(0, i - 80), i + 60)}`);
  }
  return out;
}

let photo = "";
beforeAll(async () => { photo = await putAsset(WIDE_PNG); });

describe("random op sequences", () => {
  for (let seed = 1; seed <= 40; seed++)
    it(`seed ${seed}: refused with a reason, or a deck every reader takes; the old deck is untouched and undo restores it`, () => {
      const r = prng(seed);
      let d = newDeck(), h = H.emptyHistory();
      for (let step = 0; step < 25; step++) {
        const o = op(r, d, photo), before = JSON.stringify(d);
        freeze(d);
        const res = applyOps(d, [o]);
        expect(JSON.stringify(d), `seed ${seed} step ${step}: ${JSON.stringify(o).slice(0, 200)} wrote through`).toBe(before);
        if (!res.ok) { expect(res.message, `seed ${seed} step ${step}`).toMatch(/\w/); expect(res.message).not.toMatch(BAD); continue; }
        h = H.push(h, d);
        const u = H.undo(h, res.deck)!;
        expect(JSON.stringify(u.deck)).toBe(before);
        const re = H.redo(u.h, u.deck)!;
        expect(re.deck).toBe(res.deck);
        h = re.h; d = res.deck;
      }
      expect(readers(d), `seed ${seed}`).toEqual([]);
    });
});

describe("hostile input at the op boundary", () => {
  const base = () => applyOps(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, { op: "add", slide: 0, element: { type: "text", name: "t", paragraphs: [{ runs: [{ text: "x" }] }] } }]);
  const g = (stops: unknown[], extra = {}) => ({ kind: "linear", stops, ...extra });
  const s = (color: string, pos: number, alpha?: number) => ({ color, pos, ...(alpha !== undefined && { alpha }) });
  // "refuse": the op fails with a message naming the problem; "take": it applies and every reader takes the deck.
  const HOSTILE: [string, unknown][] = [
    ["NaN x", { op: "add", slide: 0, element: { type: "shape", x: NaN } }],
    ["Infinity width", { op: "add", slide: 0, element: { type: "shape", w: Infinity } }],
    ["negative width", { op: "add", slide: 0, element: { type: "shape", w: -5 } }],
    ["huge x", { op: "add", slide: 0, element: { type: "shape", x: 1e20, y: -1e20, w: 1e20, h: 1e20 } }],
    ["huge run size", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "big", size: 1e12 }] }] } }],
    ["negative run size", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "x", size: -1 }] }] } }],
    ["line height 0", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ lineHeight: 0, runs: [{ text: "x" }] }] } }],
    ["0-stop gradient", { op: "add", slide: 0, element: { type: "shape", fill: g([]) } }],
    ["1-stop gradient", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0)]) } }],
    ["4-stop gradient", { op: "updateSlide", slide: 0, props: { background: g([s("bg", 0), s("bg", 0.3), s("bg", 0.6), s("bg", 1)]) } }],
    ["alpha 1.5", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0, 1.5), s("text", 1)]) } }],
    ["alpha -0.1", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0, -0.1), s("text", 1)]) } }],
    ["pos 2", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0), s("text", 2)]) } }],
    ["angle 361", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0), s("text", 1)], { angle: 361 }) } }],
    ["angle just over 0", { op: "add", slide: 0, element: { type: "shape", fill: g([s("bg", 0), s("text", 1)], { angle: 1e-9 }) } }],
    ["unknown gradient kind", { op: "add", slide: 0, element: { type: "shape", fill: { kind: "conic", stops: [s("bg", 0), s("text", 1)] } } }],
    ["unknown theme gradient", { op: "updateSlide", slide: 0, props: { background: "gradient.nope" } }],
    ["url() colour", { op: "add", slide: 0, element: { type: "shape", fill: "url(http://x)" } }],
    ["unknown geometry", { op: "add", slide: 0, element: { type: "shape", geometry: "hexagon" } }],
    ["unknown axis", { op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }], axis: "half" } }],
    ["unknown labels", { op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }], labels: "some" } }],
    ["chart font 4", { op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }], fontSize: 4 } }],
    ["unknown recipe", { op: "setTheme", recipe: "keynotes" }],
    ["unknown preset", { op: "setTheme", preset: "midnight" }],
    ["minutes 0", { op: "setTheme", minutes: 0 }],
    ["minutes 241", { op: "setTheme", minutes: 241 }],
    ["stepRun no steps", { op: "stepRun", slide: 0, steps: [] }],
    ["stepRun empty focus", { op: "stepRun", slide: 0, steps: [{ focus: [] }] }],
    ["stepRun unknown name", { op: "stepRun", slide: 0, steps: [{ focus: ["nobody"] }] }],
    ["stepRun dim 2", { op: "stepRun", slide: 0, steps: [{ focus: ["t"] }], dim: 2 }],
    ["stepRun 13 steps", { op: "stepRun", slide: 0, steps: Array.from({ length: 13 }, () => ({ focus: ["t"] })) }],
    ["shadow negative blur", { op: "add", slide: 0, element: { type: "image", fit: "cover", shadow: { color: "#000", blur: -1, x: 0, y: 0 } } }],
    ["grayscale string", { op: "add", slide: 0, element: { type: "image", fit: "cover", grayscale: "yes" } }],
    ["empty name", { op: "add", slide: 0, element: { type: "text", name: "", paragraphs: [{ runs: [{ text: "x" }] }] } }],
    ["empty text", { op: "add", slide: 0, element: { type: "text", name: "e", paragraphs: [{ runs: [{ text: "" }] }, { runs: [] }] } }],
    ["long string", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "가나다 ".repeat(20000) }] }] } }],
    ["emoji and mixed scripts", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "👩‍👩‍👧 한글 Latin 🇰🇷 \u{1F600}", color: "gradient.hero", size: 120 }] }] } }],
    ["lone surrogate", { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [{ text: "a\uD800b\u0001c" }] }] } }],
    ["zero-size shape with text", { op: "add", slide: 0, element: { type: "shape", geometry: "ellipse", w: 0, h: 0, fill: "gradient.bloom", paragraphs: [{ runs: [{ text: "가" }] }] } }],
    ["zero-size image with shadow", { op: "add", slide: 0, element: { type: "image", fit: "cover", assetId: "__photo__", w: 0, h: 0, shadow: { color: "#000", blur: 10, x: 1, y: 1 }, radius: 10 } }],
    ["emphasis column past the end", { op: "add", slide: 0, element: { type: "table", emphasisColumn: { index: 9 } } }],
    ["image shadow unknown token", { op: "add", slide: 0, element: { type: "image", fit: "cover", shadow: { color: "nope", blur: 4, x: 0, y: 0 } } }],
  ];
  const REFUSE = new Set(["NaN x", "Infinity width", "negative width", "negative run size", "line height 0", "0-stop gradient", "1-stop gradient", "4-stop gradient", "alpha 1.5", "alpha -0.1", "pos 2", "angle 361", "unknown gradient kind", "unknown theme gradient", "url() colour", "unknown geometry", "unknown axis", "unknown labels", "chart font 4", "unknown recipe", "unknown preset", "minutes 0", "minutes 241", "stepRun no steps", "stepRun empty focus", "stepRun unknown name", "stepRun dim 2", "stepRun 13 steps", "shadow negative blur", "grayscale string", "emphasis column past the end", "image shadow unknown token", "empty name"]);
  for (const [name, raw] of HOSTILE)
    it(`${name}: ${REFUSE.has(name) ? "refused with a reason" : "taken, and every reader takes the deck"}`, () => {
      const b = base();
      if (!b.ok) throw new Error(b.message);
      const fill = (v: unknown): unknown => (v === "__photo__" ? photo : Array.isArray(v) ? v.map(fill) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v);
      const res = applyOps(b.deck, [fill(raw)]);
      if (REFUSE.has(name)) {
        expect(res.ok, `${name} was taken`).toBe(false);
        // A reason a reader can act on: where and what, never an object dump.
        expect(!res.ok && res.message).toMatch(/\w{3}.*\w{3}/);
        expect(!res.ok && res.message).not.toMatch(/\[object|undefined/);
        return;
      }
      if (!res.ok) throw new Error(`${name} refused: ${res.message}`);
      expect(readers(res.deck)).toEqual([]);
    });
});

describe("line height", () => {
  it("is a whole px, never more than factor × size and less than 1px (plus WebKit's 1/64 px size step) under it", () => {
    const r = prng(7);
    for (let k = 0; k < 5000; k++) {
      const f = r.pick([0.8, 0.9, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4, 1.5, 1.8, 2.5, 0.8 + r.next() * 1.7]), s = r.pick([r.int(1, 400), r.int(64, 400 * 64) / 64, r.next() * 400]);
      const px = linePx(f, s);
      expect(Number.isInteger(px)).toBe(true);
      expect(px).toBeLessThanOrEqual(f * s + 1e-9);
      expect(px).toBeGreaterThan(f * s - 1 - f / 64);
    }
  });

  it("the paragraph's strut is never shorter than any of its runs' lines", () => {
    const r = prng(8), theme = newDeck().theme;
    for (let k = 0; k < 2000; k++) {
      const p = paragraphs(r, theme)[0] as Paragraph | undefined;
      if (!p) continue;
      for (const run of p.runs) expect(lineBox(p, 24)).toBeGreaterThanOrEqual(linePx(p.lineHeight ?? LINE_HEIGHT, run.size ?? 24));
    }
  });

  it("is the same px in SlideView, the text editor's DOM and PPTX line spacing", () => {
    const r = prng(9), theme = newDeck().theme;
    for (let k = 0; k < 400; k++) {
      const ps = paragraphs(r, theme) as Paragraph[];
      if (!ps.length) continue;
      const want = ps.map((p) => lineBox(p, 24));
      const html = renderToStaticMarkup(createElement(SlideView, { slide: { ...newDeck().slides[0], elements: [{ id: "t", name: "t", type: "text", x: 0, y: 0, w: 400, h: 400, paragraphs: ps }] }, theme }));
      expect([...html.matchAll(/<p style="[^"]*line-height:(\d+)px/g)].map((m) => Number(m[1]))).toEqual(want);
      // Each run's own line: whole px too, as the strut.
      for (const m of html.matchAll(/<span style="line-height:([^;"]+)/g)) expect(m[1]).toMatch(/^\d+px$/);
      const dom = document.createElement("div");
      dom.append(toDom(ps, theme, 24));
      expect([...dom.children].map((b) => (b as HTMLElement).style.lineHeight)).toEqual(want.map((px) => `${px}px`));
      for (const sp of dom.querySelectorAll("span")) expect(sp.style.lineHeight).toMatch(/^\d+px$/);
      // spcPts is 1/100 pt: 75 per px, so a whole px is a multiple of 75; PowerPoint's ceiling is 1584 pt (2112 px).
      const spc = [...txBody(ps, theme, 1, "t", "left").matchAll(/<a:spcPts val="(\d+)"/g)].map((m) => Number(m[1]) / 75);
      expect(spc).toEqual(want.map((px) => Math.min(px, 2112)));
    }
  });
});
