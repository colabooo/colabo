// @vitest-environment happy-dom
// Words over a photo: a cell's spread, the scrim's stops, busy photos, the payoff's colour, flipped polarity, a cover's
// label on a photo, scrimFor on hand-made words, busy edges, and the words' colours on and off a photo. Photos are 1 ×
// 1 PNG assets whose 8 × 8 colour grid (and spread) each case sets by hand. Titles keep their round and item ids (r4
// B8, r10 M2, …): item numbers are the friction logs' and the reviews'.
import { describe, expect, it } from "vitest";
import { cellSpread, getAsset, putAsset } from "./assets";
import { scrimFor, scrimStops, SCRIM_BEND, SPREAD_MAX } from "./components";
import { applyOps } from "./ops";
import { newDeck, slotOf, type Element, type ImageEl, type TextEl, type Deck, type GroupEl } from "./model";
import { THEMES } from "./themes";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { exportPptx } from "../export/pptx/package";
import { unzipSync, strFromU8 } from "fflate";
import { readingFloor } from "../kb";
import { contrastRatio } from "./color";
import { oklch } from "./tint";
import { ok, deckFor, named, ins } from "./fixtures/deck";

const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A photo whose 8 × 8 cells are all `mean`, with each cell's spread `[dark, light]` when given. */
async function photo(mean: string, spread?: [string, string]) {
  const id = await putAsset(PX);
  getAsset(id)!.grid = Array(64).fill(mean);
  getAsset(id)!.spread = spread && Array(64).fill(spread);
  return id;
}
function insert(preset: string, recipe: string, component: string, text: Record<string, string>, id: string) {
  const r = applyOps(newDeck(), [{ op: "setTheme", preset, recipe }, { op: "insertComponent", slide: 0, component, text, images: { image: id } }]);
  if (!r.ok) throw new Error(r.message);
  return { deck: r.deck, els: walk(r.deck.slides[0].elements).map((n) => n.el) };
}
const LINE = { line: "불을 끄면\n별이 돌아옵니다" };
const STATEMENT = { claim: "밤에도 환하면\n잠이 얕아집니다", support: "빛이 멜라토닌 분비를 줄입니다" };
const stopsOf = (els: Element[]) => (els.find((e) => e.name === "scrim") as { fill: { stops: { color: string; alpha: number }[] } }).fill.stops;
const group = (d: Deck, name: string) => d.slides[0].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;

describe("a cell's spread: its darkest and lightest few pixels (r2)", () => {
  it("is the 2nd and 98th percentile pixel by luminance in each cell", () => {
    // 16 × 16 pixels: 2 × 2 per cell. Cell 0 holds black, white and two greys: by luminance black is first
    // (index floor(0.02 × 4) = 0) and white last (floor(0.98 × 4) = 3), whatever order they lie in.
    const n = 16, d = new Uint8ClampedArray(n * n * 4);
    const put = (x: number, y: number, v: number) => d.set([v, v, v, 255], (y * n + x) * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) put(x, y, 128);
    put(0, 0, 128); put(1, 0, 255); put(0, 1, 0); put(1, 1, 90);
    const s = cellSpread(d, n);
    expect(s[0]).toEqual(["#000000ff", "#ffffffff"]);
    expect(s[1]).toEqual(["#808080ff", "#808080ff"]);
  });
});

describe("the scrim's stops bend at most SCRIM_BEND at the middle (r2: the stripe across statement-center)", () => {
  it("words needing 0.6 only at the middle get 0.5 / 0.6 / 0.5, not a 0 / 0.6 / 0 tent", () => {
    // A point at y 0.5 needs the middle stop at 0.6; the ends could be 0, but then the line bends by 0.6 there. Bent
    // by at most 0.1, the ends' mean is at least 0.5: both at 0.5 (the lightest such).
    expect(SCRIM_BEND).toBe(0.1);
    expect(scrimStops([{ y: 0.5, a: 0.6 }])).toEqual([0.5, 0.6, 0.5]);
  });
  it("a valley is held to the same bend: dense at the top, clear at the foot goes nearly straight", () => {
    // y 0 needs 0.8: the top stop 0.8; the foot 0. A straight line would put 0.4 in the middle; 0.3 bends by 0.1, the
    // most allowed, and is the lightest.
    expect(scrimStops([{ y: 0, a: 0.8 }, { y: 1, a: 0 }])).toEqual([0.8, 0.3, 0]);
  });
});

describe("a busy photo: the words are checked against each cell's spread, not only its mean (r2)", () => {
  // night: text #f3f3f0 (L 0.8947), scrim #050506. Mean #303030: 11:1 bare, no scrim. A light end #ffffff: 3 × 1.05
  // needs L ≤ (0.8947 + 0.05) / 3.15 − 0.05 = 0.2499, sRGB 136.9: 5a + 255(1 − a) ≤ 136.9 → a ≥ 0.4724, so 0.48 in
  // 0.01 steps. Every point of the closing line sits on such cells: an even 0.48. (Flipped, #050506 words would need
  // a dense light scrim on #303030, and the photo's tone favours light words: it stays as it is.)
  it("a lit window under the words makes the scrim as dense as it needs, and lint agrees", async () => {
    const calm = insert("night", "keynote", "closing-line", LINE, await photo("#303030ff"));
    expect(stopsOf(calm.els).map((s) => s.alpha)).toEqual([0, 0, 0]);
    const busy = insert("night", "keynote", "closing-line", LINE, await photo("#303030ff", ["#000000ff", "#ffffffff"]));
    // Every row of the line's box gets at least 0.48 (the stops run straight between y 0, 360 and 720), and no stop is
    // much denser than that (the light end needs no more).
    const st = stopsOf(busy.els), line = busy.els.find((e) => e.name === "line")!;
    const at = (y: number) => (y <= 360 ? st[0].alpha + ((st[1].alpha - st[0].alpha) * y) / 360 : st[1].alpha + ((st[2].alpha - st[1].alpha) * (y - 360)) / 360);
    expect(st.every((x) => x.color === "bg" && x.alpha <= 0.52)).toBe(true);
    for (let k = 0; k <= 4; k++) expect(at(line.y + (line.h * k) / 4)).toBeGreaterThanOrEqual(0.48 - 1e-9);
    // Contrast is met; the texture is not (r3 B17): black and white specks in every cell show through 1 − 0.48 of the
    // scrim at 255 × 0.52 = 133 levels, past photo.busy.range (80), under every point of the line, and no side is calmer.
    expect(lintDeck(busy.deck).filter((w) => w.rule === "text-on-image").map((w) => w.message)).toEqual([expect.stringMatching(/^"line" on the photo "image" crosses a busy part of it \(edges as large as its strokes under 100% of the words.*no part of it is calmer: use a calmer photo, or split-image/)]);
  });
  it("lint says the photo is too busy when the words read on the cell means but not on their light spots", async () => {
    const { deck, els } = insert("night", "keynote", "closing-line", LINE, await photo("#303030ff", ["#000000ff", "#ffffffff"]));
    const scrim = els.find((e) => e.name === "scrim")!;
    const thin = applyOps(deck, [{ op: "update", target: scrim.id, props: { fill: { kind: "linear", angle: 270, stops: [0, 0.5, 1].map((pos) => ({ color: "bg", pos, alpha: 0.3 })) } } }]);
    if (!thin.ok) throw new Error(thin.message);
    // At 0.3 over white: 5 × 0.3 + 255 × 0.7 = 180 (L 0.456): (0.9447 / 0.506) = 1.87:1, printed 1.8.
    const w = lintDeck(thin.deck).filter((x) => x.rule === "text-on-image").map((x) => x.message);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^"line" on the photo "image" crosses light and dark spots .*: 1\.8:1 at the worst of them through its scrim \(needs 3\.0:1\); the photo is too busy behind the words — move them to a calm, even area of the photo, or use split-image/);
  });
});

describe("the payoff on a photo stands out or is one colour with the words (round r7 A14)", () => {
  const colours = (els: Element[]) => els.flatMap((e) => (e.type === "text" && e.name === "claim" ? e.paragraphs.map((p) => p.runs[0].color) : []));
  for (const t of THEMES)
    it(`${t.id}: on a dark and on a bright photo it is never a grey, another hue or under 5:1 where the words flip`, async () => {
      for (const tone of ["#14161aff", "#e8e8e8ff"]) {
        const { deck, els } = insert(t.id, "keynote", "statement-center", STATEMENT, await photo(tone));
        const [first, second] = colours(els) as string[];
        if (first !== "bg") continue; // its own side: the accent as set
        if (second === "bg") continue;
        const hex = (c: string) => deck.theme.colors[c] ?? c;
        expect(contrastRatio(hex(second), hex("text"))).toBeGreaterThanOrEqual(second === "accent1" || !/^#1/.test(tone) ? 5 : 7);
        // The theme's accent1 or a shade of it, in its hue.
        if (second !== "accent1") expect(second).toMatch(/^#/);
        const [at, own] = [oklch(hex(second)), oklch(hex("accent1"))];
        expect(Math.abs(Math.atan2(Math.sin(at.h - own.h), Math.cos(at.h - own.h)))).toBeLessThan(0.06);
        expect(at.c).toBeGreaterThanOrEqual(0.055);
        expect(at.l).toBeGreaterThan(0.29);
        expect(at.l).toBeLessThan(0.87);
      }
    });
  it("an accent bright enough is kept, a darker one set lighter in its hue and said, a grey or a dull one takes the words' colour, said (W6b item 3)", async () => {
    const id = await photo("#14161aff"), run = (colors: object) => {
      const r = applyOps(newDeck(), [{ op: "setTheme", preset: "daylight", recipe: "keynote", theme: { colors } }, { op: "insertComponent", slide: 0, component: "statement-center", text: STATEMENT, images: { image: id } }]);
      if (!r.ok) throw new Error(r.message);
      return [colours(walk(r.deck.slides[0].elements).map((n) => n.el)), (r.notes ?? []).join()] as const;
    };
    const [bright, b] = run({ accent1: "#5ec8f2" }), [blue, l] = run({}), [orange, o] = run({ accent1: "#b36b00" });
    expect(bright).toEqual(["bg", "accent1"]);
    expect(b).not.toContain("the accent line");
    expect(blue).toEqual(["bg", "#5ba1ff"]);
    expect(l).toContain("on this photo the accent line is #5ba1ff, the theme's accent1 in a shade that reads there");
    expect(orange).toEqual(["bg", expect.stringMatching(/^#/)]);
    expect(o).toContain("in a shade that reads there");
    // A grey, a green too dull to look like one, and (a deep one on a half-dark photo) a shade that would be near white.
    for (const accent1 of ["#4a4b50", "#1f4a33"]) {
      const [c, n] = run({ accent1 });
      expect(c, accent1).toEqual(["bg", "bg"]);
      expect(n).toContain("the accent line takes the words' own colour");
    }
  });
});

describe("words over a photo flip polarity when that needs far less scrim (r2), as plain data", () => {
  it("forest over a dark photo: the words in the background colour on a scrim in the text colour; PPTX writes the same", async () => {
    // forest text #13201a on #14161a is 1.0:1: its own way it needs a light scrim near 0.6 (over FLIP_AT); its
    // background colour #f7f9f8 is about 17:1 there bare. The payoff's accent1 #1d6b45 is 3.0:1 on the photo, short
    // of 3.15, and darker scrims only lower it: it is set lighter in its own hue, to 7:1 (W6b item 3).
    const { deck, els } = insert("forest", "pitch", "statement-center", STATEMENT, await photo("#14161aff"));
    expect(stopsOf(els).map((s) => [s.color, s.alpha])).toEqual([["text", 0], ["text", 0], ["text", 0]]);
    const runs = els.flatMap((e) => (e.type === "text" ? e.paragraphs.flatMap((p) => p.runs.map((r) => r.color)) : []));
    expect(runs).toEqual(["bg", "#6eb78d", "bg"]);
    expect(lintDeck(deck).filter((w) => w.rule === "text-on-image" || w.rule === "contrast")).toEqual([]);
    const xml = strFromU8(unzipSync(exportPptx(deck))["ppt/slides/slide1.xml"]);
    // The claim's first line in the background colour (lt1), as the theme's own colour, its payoff the shade; the scrim in dk1.
    expect(xml).toMatch(/<a:schemeClr val="lt1"\/><\/a:solidFill>[^]*?<a:t>밤에도 환하면<\/a:t>[^]*?<a:srgbClr val="6EB78D"\/>[^]*?<a:t>잠이 얕아집니다<\/a:t>/i);
    expect(xml).toMatch(/name="scrim"[^]*?<a:gs pos="0"><a:schemeClr val="dk1">/);
  });
});

describe("a cover's label goes with its low title on a photo (r2: alone in the top corner before)", () => {
  it("sits just over the title's first line, at its reading floor, and the title's box starts under it", async () => {
    const { els } = insert("forest", "pitch", "cover", { label: "시민 과학 강연", title: "사라지는 밤", subtitle: "빛공해 이야기" }, await photo("#14161aff"));
    const [label, title] = ["label", "title"].map((n) => els.find((e) => e.name === n) as TextEl);
    const size = title.paragraphs[0].runs[0].size!, lh = title.paragraphs[0].lineHeight ?? 1.2;
    // The title is one line set to the bottom of its box (y 136–512): its ink starts at 512 − size × line height; the
    // label (48 tall) ends 8px above that, on the 8px grid.
    expect(title.y + title.h).toBe(512);
    expect(label.y).toBe(Math.floor((512 - size * lh - 48 - 8) / 8) * 8);
    expect(title.y).toBe(label.y + 48);
    expect(label.paragraphs[0].runs[0].size).toBeGreaterThanOrEqual(readingFloor("pitch", "kicker"));
  });
});

describe("scrimFor on hand-made words (r2)", () => {
  const night = THEMES.find((t) => t.id === "night")!;
  const words = (y: number, color = "text"): TextEl => ({ id: `t${y}`, name: `t${y}`, type: "text", x: 200, y, w: 800, h: 70, paragraphs: [{ runs: [{ text: "가나다", size: 80, color }] }] } as TextEl);
  const full = (assetId: string): ImageEl => ({ id: "p", name: "image", type: "image", x: 0, y: 0, w: 1280, h: 720, fit: "fill", assetId } as ImageEl);
  it("a speck needs at most SPREAD_MAX of scrim (past it, lint calls the photo too busy rather than the scrim fogging it)", async () => {
    // Grey #8a8a8a words (L 0.254) on a #303030 cell mean read at 3.8:1 bare. Its white end needs L ≤ 0.304 / 3.15 −
    // 0.05 = 0.0465 (sRGB 60.9): 5a + 255(1 − a) ≤ 60.9 → a ≥ 0.7764, 0.78 in 0.01 steps: over SPREAD_MAX 0.75, so
    // 0.75. (Flipped, the grey on a light scrim never reaches 3.15 over #303030, and the dark photo favours light words.)
    const id = await photo("#303030ff", ["#000000ff", "#ffffffff"]);
    const r = scrimFor(night, [words(300, "#8a8a8a")], full(id), id)!;
    expect(SPREAD_MAX).toBe(0.75);
    expect(r.colours).toBeUndefined();
    // Where the words are (y 300–370), the scrim is 0.75 at least and somewhere under the 0.78 the speck alone asks.
    const [s0, s1, s2] = (r.fill as { stops: { alpha: number }[] }).stops.map((s) => s.alpha);
    const rows = [0, 1, 2, 3, 4].map((k) => { const y = (300 + 17.5 * k) / 720; return y <= 0.5 ? s0 + (s1 - s0) * y * 2 : s1 + (s2 - s1) * (y - 0.5) * 2; });
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(0.75 - 1e-9);
    expect(Math.min(...rows)).toBeLessThan(0.78);
  });
  it("the opposite side must need clearly less (FLIP_GAIN) unless the whole photo favours it", async () => {
    // Words in two rows of cells. Row 3 (y 270–360) #c2c2c2 (194): night's light words need the dark scrim at
    // (194 − 137) / 189 = 0.31 there, its dark words nothing. Row 4 (y 360–450) #303030 (48): the dark words need the
    // light scrim at (95 − 48) / 195 ≈ 0.25, the light ones nothing. Elsewhere #202020: a dark photo, which favours
    // light words. Fitted, the light side peaks at 0.37 and the dark side lower, but not 0.15 lower: they stay light.
    const id = await photo("#202020ff");
    getAsset(id)!.grid = Array.from({ length: 64 }, (_, k) => (k >> 3 === 3 ? "#c2c2c2ff" : k >> 3 === 4 ? "#303030ff" : "#202020ff"));
    const r = scrimFor(night, [words(280), words(370)], full(id), id)!;
    expect((r.fill as { stops: { alpha: number }[] }).stops.map((s) => s.alpha)).toEqual([0.37, 0.31, 0.06]);
    expect(r.colours).toBeUndefined();
    expect((r.fill as { stops: { color: string }[] }).stops[0].color).toBe("bg");
  });
});

describe("r4 A4/A12: busy means edges as large as a letter's strokes, not points of light", () => {
  const N = 512; // as the app reads a photo: 8 × 8 cells of 64 × 64 pixels
  const img = (f: (x: number, y: number) => number) => { const d = new Uint8ClampedArray(N * N * 4); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = f(x, y), i = 4 * (y * N + x); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return d; };
  it("cellTexture: a star field and a horizon stay calm; stripes as wide as a few pixels are busy", async () => {
    const { cellTexture } = await import("./assets");
    const stars = cellTexture(img((x, y) => ((x * 7 + y * 13) % 29 === 0 ? 255 : 20)), N);
    const ridge = cellTexture(img((x, y) => (y < 290 + Math.round(20 * Math.sin(x / 40)) ? 60 : 10)), N);
    const branches = cellTexture(img((x) => (Math.floor(x / 3) % 2 ? 150 : 20)), N);
    expect(Math.max(...stars)).toBeLessThan(12);
    expect(Math.max(...ridge)).toBeLessThan(12);
    expect(Math.min(...branches)).toBeGreaterThanOrEqual(12);
  });
  const deckWith = async (texture: number[], crop?: object) => {
    const id = await putAsset(PX), a = getAsset(id)!;
    Object.assign(a, { width: 4800, height: 2000, grid: Array(64).fill("#101820ff"), spread: Array(64).fill(["#000000ff", "#ffffffff"]), texture });
    return ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "cover", text: { title: "사라지는 밤", subtitle: "빛공해 이야기", label: "시립도서관 시민 과학 강연" }, images: { image: id } },
      ...(crop ? [{ op: "update", target: "image", props: { crop } }] : [])]).deck;
  };
  it("a cover over stars (spread wide, edges low) is not busy; edges at the busy level are, and the message names no thing it did not see", async () => {
    const calm = await deckWith(Array(64).fill(3));
    expect(lintDeck(calm).filter((w) => w.rule === "text-on-image" && /busy/.test(w.message))).toEqual([]);
    const busy = await deckWith(Array.from({ length: 64 }, (_, k) => (k < 32 ? 40 : 2)));
    const m = lintDeck(busy).find((w) => w.rule === "text-on-image" && /busy/.test(w.message))?.message ?? "";
    expect(m).toMatch(/edges as large as its strokes/);
    expect(m).not.toMatch(/branches|windows|crowd/);
  });
  it("a photo credit on the foot line is held to contrast, not texture (A12: a 14px credit over a ridge)", async () => {
    const id = await putAsset(PX), a = getAsset(id)!;
    Object.assign(a, { width: 3000, height: 2000, grid: Array(64).fill("#202020ff"), spread: Array(64).fill(["#181818ff", "#383838ff"]), texture: Array.from({ length: 64 }, (_, k) => (k >= 56 ? 60 : 2)) });
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "가까운 별 보기 좋은 곳", credit: "사진: 미국 국립공원관리청(샌타모니카 산맥)" }, images: { image: id } }]).deck;
    expect(named(d, "credit")!.y).toBe(664);
    expect(lintDeck(d).filter((w) => w.rule === "text-on-image").map((w) => w.message)).toEqual([]);
  });
  it("a panorama shown at full height is not told to crop toward its top", async () => {
    // 4800 × 2000 in 1280 × 720: the cover fit has slack only across; the calmer side is the bottom.
    const d = await deckWith(Array.from({ length: 64 }, (_, k) => (k < 32 ? 40 : 2)));
    const m = lintDeck(d).find((w) => w.rule === "text-on-image" && /busy/.test(w.message))?.message ?? "";
    expect(m).toMatch(/calmer side is the bottom, which its box already shows in full/);
    expect(m).not.toMatch(/crop the photo there/);
  });
});

describe("r13 n9: words' colours on a photo and off it", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  async function photo(tone: string, n: number) { const id = await putAsset(new Uint8Array([...PX, ...Array(n).fill(0)])); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, () => tone), spread: undefined }); return id; }
  const claim = (d: Deck) => part(group(d, "statement-center"), "claim"), colours = (d: Deck) => claim(d).paragraphs.map((p) => p.runs.map((r) => r.color ?? null));
  const two = [{ runs: [{ text: "천천히 ", color: "muted" }, { text: "걸으면", color: "accent2" }] }, { runs: [{ text: "더 많이 보인다" }] }];
  const put = async () => ok(deckFor("ink", "keynote"), [{ ...ins(0, "statement-center", {}), text: { claim: two }, images: { image: await photo("#101010ff", 7) } }]).deck;
  const again = (d: Deck, more: object = {}) => ok(d, [{ ...ins(0, "statement-center", {}, { replace: "statement-center" }), ...more }]).deck;

  it("a two-tone claim has its own colours back with the photo gone", async () => {
    const d = await put();
    expect(colours(d)[0]).not.toEqual(["muted", "accent2"]);
    const off = again(d, { images: { image: "none" } });
    expect(colours(off)[0]).toEqual(["muted", "accent2"]);
    // And after re-runs, a move and another photo of its tone in between.
    const later = again(again(ok(d, [{ op: "update", target: "statement-center", props: { opacity: 1 } }]).deck), { images: { image: await photo("#141414ff", 8) } });
    expect(colours(again(later, { images: { image: "none" } }))[0]).toEqual(["muted", "accent2"]);
  });
  it("a run set to the ground's colour by hand stays while its photo does, and is none on no photo", async () => {
    const d0 = await put(), ps = structuredClone(claim(d0).paragraphs);
    const hand = ps[1].runs[0];
    expect(hand.color).not.toBe("bg"); // the payoff, in its accent
    hand.color = "bg";
    const d = ok(d0, [{ op: "update", target: claim(d0).id, props: { paragraphs: ps }, exact: true }]).deck;
    expect(colours(again(d))[1]).toEqual(["bg"]);
    expect(colours(again(again(d)))[1]).toEqual(["bg"]);
    expect(colours(again(d, { images: { image: "none" } }))[1]).not.toEqual(["bg"]);
  });
});
