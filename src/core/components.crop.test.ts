// @vitest-environment happy-dom
// A photo's crop under a layout's words: the calmest part goes under them, and a crop changed later sets the app's own
// scrim again. In r3 B17 a synthetic asset stands in for the tester's photo: its 8 × 8 cells' spreads are set by hand
// (the app reads them from the picture at 512 × 512, assets.cellSpread); luminance range = lum(light) − lum(dark).
// Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'.
// Examples in r9 and r10 are from other trades, never the test briefs; r3 B17's follows tester A's keynote.
import { describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./assets";
import { busyShare, calmCrop, inkOf } from "./components";
import { applyOps } from "./ops";
import { newDeck, slotOf, DeckSchema, type ImageEl, type TextEl, type Deck, type GroupEl, type ShapeEl } from "./model";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { ok, deckFor, els, notes, lint, ins } from "./fixtures/deck";
import { decodeDeck, encodeDeck } from "./file";

const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const CALM: [string, string] = ["#202020ff", "#505050ff"];
 // range 48: a night sky with stars (the tester's crop: 28–63)
const BUSY: [string, string] = ["#0c0c0cff", "#818181ff"];
 // range 117: the tree's crown (12–129)
/** A width × height photo whose cells in columns `busyCols` (0–7) are BUSY and the rest CALM. */
async function photo(width: number, height: number, busyCols: number[]) {
  const id = await putAsset(PX), a = getAsset(id)!;
  Object.assign(a, { width, height, grid: Array(64).fill("#303030ff"), spread: Array.from({ length: 64 }, (_, k) => (busyCols.includes(k % 8) ? BUSY : CALM)) });
  return id;
}
const CLAIM = { claim: "다른 공해와 달리\n불을 끄면 하늘이 돌아온다", support: "바로 그날 밤에" };
const insert = (id: string) => {
  const r = applyOps(newDeck(), [{ op: "setTheme", preset: "night", recipe: "keynote" }, { op: "insertComponent", slide: 0, component: "statement-center", text: CLAIM, images: { image: id } }]);
  if (!r.ok) throw new Error(r.message);
  return r;
};
const image = (r: { deck: ReturnType<typeof newDeck> }) => walk(r.deck.slides[0].elements).map((n) => n.el).find((e) => e.type === "image") as ImageEl;

describe("r3 B17: the crop puts the calmest part of the photo under the words", () => {
  it("a 3:1 photo busy in its left three columns slides right: the words then lie over calm cells only", async () => {
    // Cover in 1280 × 720: the photo is drawn 2160 × 720 (scale 720 / 1280 = 0.5625), 1280 / 2160 = 59.3% of its width
    // shows, slack 40.7%. Centred, the words (x 120–1160) cover u 0.226–0.776: columns 1–6, the busy 1 and 2 among them.
    // The crop moves in eighths of the slack, nearest the centre first, and the words count by their ink. Column 3 starts
    // at u 0.375; the ink's left edge x0 maps to u = l + (x0 / 1280) × 0.593. At 5/8 (l 0.254) that needs x0 ≥ 261, at
    // 6/8 (l 0.305) x0 ≥ 151: the claim's longer line at its size starts between the two, so 6/8 is the first calm offset.
    const id = await photo(3840, 1280, [0, 1, 2]);
    const r = insert(id), img = image(r);
    const claim = walk(r.deck.slides[0].elements).map((n) => n.el).find((e) => e.name === "claim") as TextEl;
    const x0 = inkOf(claim, r.deck.theme).x;
    expect(x0).toBeGreaterThan(151);
    expect(x0).toBeLessThan(261);
    expect(img.crop!.l).toBeCloseTo(0.407 * 6 / 8, 2);
    expect(img.crop!.r).toBeCloseTo(0.407 * 2 / 8, 2);
    const words = walk(r.deck.slides[0].elements).map((n) => n.el).filter((e): e is TextEl => e.type === "text").map((e) => ({ ...e, ...inkOf(e, r.deck.theme) }));
    expect(busyShare(words, img, getAsset(id)!)).toBe(0);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image")).toEqual([]);
    // No note about the photo (r4: the result also states the sizes its display slots took).
    expect((r.notes ?? []).filter((n) => !/^insertComponent "statement-center": "claim" \d+px$/.test(n))).toEqual([]);
  });
  it("calm under the centred crop: the crop stays centred (no crop set)", async () => {
    const r = insert(await photo(3840, 1280, [0, 7]));
    expect(image(r).crop).toBeUndefined();
  });
  it("busy wherever it slides: the insert says so and names the calmer side; lint says it too", async () => {
    // Busy in columns 1–6 of a 16:9 photo (no slack): no crop can help; the calmer halves are equal left and right, top
    // and bottom alike, so no side is calmer.
    const r = insert(await photo(1920, 1080, [1, 2, 3, 4, 5, 6]));
    expect(image(r).crop).toBeUndefined();
    expect(r.notes?.[0]).toMatch(/^insertComponent "statement-center": the words still sit on a busy part of the photo \(edges as large as their strokes under \d+% of them\); no part of it is calmer/);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image").map((w) => w.message)[0]).toMatch(/crosses a busy part of it/);
    // Busy in its left half only: the right is named.
    const half = insert(await photo(1920, 1080, [0, 1, 2, 3]));
    expect(half.notes?.[0]).toMatch(/its calmer side is the right/);
  });
  it("calmCrop leaves a photo with its own crop, or not cover-fit, alone", async () => {
    const id = await photo(3840, 1280, [0, 1, 2]), a = getAsset(id)!;
    const el = { id: "i", name: "image", type: "image", x: 0, y: 0, w: 1280, h: 720, fit: "cover", assetId: id } as ImageEl;
    const words = [{ id: "t", name: "claim", type: "text", x: 120, y: 200, w: 1040, h: 200, paragraphs: [] } as unknown as TextEl];
    expect(calmCrop(words, { ...el, crop: { l: 0.1, r: 0, t: 0, b: 0 } }, a)).toBeUndefined();
    expect(calmCrop(words, { ...el, fit: "contain" }, a)).toBeUndefined();
  });
});

describe("r9 3d: a crop changed under a photo layout's words sets its scrim again", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  // A wide photo, its left half light and its right half dark.
  async function photo() { const id = await putAsset(PX); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => (k % 8 < 4 ? "#f4f4f4ff" : "#202020ff")), spread: undefined, texture: undefined }); return id; }
  const made = async () => { const id = await photo(); return ok(deckFor("daylight", "keynote"), [ins(0, "statement-center", { claim: "천천히 걸으면\n더 많이 보인다" }, { images: { image: id } })]).deck; };
  const scrim = (d: Deck) => els(d).find((e) => e.name === "scrim") as ShapeEl & { fill: { stops: { color: string; alpha: number }[] } };
  const peak = (d: Deck) => Math.max(...scrim(d).fill.stops.map((s) => s.alpha));
  const crop = (d: Deck, c: object) => ok(d, [{ op: "update", slide: 0, target: "image", props: { crop: c } }]);
  it("a light part, then a dark part: the scrim follows, the result says so, and lint has nothing on its contrast", async () => {
    const d = await made();
    const light = crop(d, { l: 0, r: 0.5, t: 0, b: 0.5 }), dark = crop(d, { l: 0.5, r: 0, t: 0.5, b: 0 });
    expect(JSON.stringify(scrim(light.deck).fill)).not.toBe(JSON.stringify(scrim(dark.deck).fill));
    for (const r of [light, dark]) {
      expect(notes(r)).toMatch(/the scrim over it is set again/);
      expect(lint(r.deck, "text-on-image").filter((f) => /:1/.test(f.message))).toEqual([]);
      expect(peak(r.deck)).toBeLessThan(0.6);
    }
  });
  it("words already light on a dark photo stay light; the stops alone are set again", async () => {
    const dark = crop(await made(), { l: 0.5, r: 0, t: 0.5, b: 0 }).deck;
    expect(scrim(dark).fill.stops[0].color).toBe("text");
    const light = crop(dark, { l: 0, r: 0.5, t: 0, b: 0.5 });
    expect(scrim(light.deck).fill.stops[0].color).toBe("text");
    expect(lint(light.deck, "text-on-image").filter((f) => /:1/.test(f.message))).toEqual([]);
  });
  it("a scrim changed by hand, and a photo in another layout, are left alone", async () => {
    const d = ok(await made(), [{ op: "update", slide: 0, target: "scrim", props: { fill: "#00000080" } }]).deck;
    const r = crop(d, { l: 0, r: 0.5, t: 0, b: 0.5 });
    expect((scrim(r.deck) as ShapeEl).fill).toBe("#00000080");
    expect(notes(r)).not.toMatch(/scrim/);
    const s = ok(deckFor("daylight", "keynote"), [ins(0, "split-image", { title: "능선" }, { images: { image: await photo() } })]).deck;
    expect(notes(ok(s, [{ op: "update", slide: 0, target: "image", props: { crop: { l: 0, r: 0.2, t: 0, b: 0 } } }]))).not.toMatch(/scrim/);
    expect((els(s).find((e) => e.name === "image") as ImageEl).assetId).toBeTruthy();
  });
});

describe("r10 m1: a crop update sets the app's own scrim again, and only that", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const photo = async () => { const id = await putAsset(PX); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, (_, k) => (k % 8 < 4 ? "#f4f4f4ff" : "#202020ff")), spread: undefined, texture: undefined }); return id; };
  type Grad = { kind: "linear"; angle: number; stops: { color: string; pos: number; alpha: number }[] };
  const scrim = (d: Deck) => els(d).find((e) => slotOf(e) === "scrim") as Omit<ShapeEl, "fill"> & { fill: Grad };
  const crop = (d: Deck, c: Record<string, number>) => ok(d, [{ op: "update", slide: 0, target: "image", props: { crop: { l: 0, r: 0, t: 0, b: 0, ...c } } }]);
  const tune = (d: Deck, f: (fill: Grad) => unknown) => ok(d, [{ op: "update", slide: 0, target: "scrim", props: { fill: f(scrim(d).fill) } }]).deck;
  const made = async () => ok(deckFor("daylight", "keynote"), [ins(0, "statement-center", { claim: "천천히 걸으면\n더 많이 보인다" }, { images: { image: await photo() } })]).deck;
  const plain = (d: Deck): Deck => { const c = structuredClone(d); for (const e of c.slides[0].elements) if (e.type === "group") delete (e.component as { scrim?: unknown } | undefined)?.scrim; return c; };
  const HANDS: [string, (f: Grad) => unknown][] = [
    ["every alpha darker", (f) => ({ ...f, stops: f.stops.map((s) => ({ ...s, alpha: 0.85 })) })],
    ["a hundredth off", (f) => ({ ...f, stops: f.stops.map((s, i) => (i ? s : { ...s, alpha: Math.round((s.alpha + 0.01) * 100) / 100 })) })],
    ["a stop moved", (f) => ({ ...f, stops: f.stops.map((s, i) => (i === 1 ? { ...s, pos: 0.4 } : s)) })],
  ];
  for (const [what, f] of HANDS) for (const old of [false, true])
    it(`a scrim tuned by hand stays (${what}${old ? ", a deck from before the record" : ""}), and nothing is said of it`, async () => {
      const d = tune(old ? plain(await made()) : await made(), f), mine = structuredClone(scrim(d).fill);
      const r = crop(d, { r: 0.5, b: 0.5 });
      expect(scrim(r.deck).fill).toEqual(mine);
      expect(notes(r)).not.toMatch(/scrim/);
      // The same after another crop, and after a save.
      expect(scrim(crop(decodeDeck(encodeDeck(r.deck, getAsset)).deck, { l: 0.5, b: 0.5 }).deck).fill).toEqual(mine);
    });
  for (const old of [false, true])
    it(`the app's own is set again at every crop${old ? " (a deck from before the record)" : ""}, also after its group moved or was resized, or was saved`, async () => {
      const d = old ? plain(await made()) : await made(), fresh = async (c: Record<string, number>) => JSON.stringify(scrim(crop(await made(), c).deck).fill);
      const a = crop(d, { r: 0.5, b: 0.5 });
      expect(notes(a)).toMatch(/the scrim over it is set again/);
      expect(JSON.stringify(scrim(a.deck).fill)).toBe(await fresh({ r: 0.5, b: 0.5 }));
      const b = crop(decodeDeck(encodeDeck(a.deck, getAsset)).deck, { l: 0.5, b: 0.5 });
      expect(notes(b)).toMatch(/the scrim over it is set again/);
      expect(JSON.stringify(scrim(b.deck).fill)).not.toBe(JSON.stringify(scrim(a.deck).fill));
      const g = b.deck.slides[0].elements[0], moved = ok(b.deck, [{ op: "update", slide: 0, target: g.id, props: { x: g.x + 1 } }]).deck;
      expect(notes(crop(moved, { r: 0.5, b: 0.5 }))).toMatch(/the scrim over it is set again/);
    });
  it("put back to the app's own by a replace, it follows the crop again", async () => {
    const d = ok(tune(await made(), HANDS[0][1]), [ins(0, "statement-center", undefined, { replace: "statement-center" })]).deck;
    expect(notes(crop(d, { r: 0.5, b: 0.5 }))).toMatch(/the scrim over it is set again/);
  });
  it("a record with a scrim that is no gradient loads without it", async () => {
    const raw = JSON.parse(JSON.stringify(await made()));
    raw.slides[0].elements[0].component.scrim = { kind: "linear", stops: 3 };
    const p = DeckSchema.parse(raw).slides[0].elements[0] as GroupEl;
    expect(p.component!.id).toBe("statement-center");
    expect(p.component!.scrim).toBeUndefined();
  });
});
