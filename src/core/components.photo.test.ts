// @vitest-environment happy-dom
// Layouts that take a photo: a replace keeps it, image-full's cover crop and anchor, the credit on the foot line,
// split-image's title and words. The photos are synthetic assets of a set size (a wide 3000 × 2000, a tall 2000 ×
// 3000). Titles keep their round and item ids (r4 B8, r10 M2, …): item numbers are the friction logs' and the reviews'.
// Examples follow round 3's testers' decks (a keynote on light pollution, night theme with photos).
import { beforeAll, describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./assets";
import { TALL_PNG, WIDE_PNG } from "./fixtures/images";
import type { Deck, Element, ImageEl, TextEl } from "./model";
import { ok, deckFor, els, named } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";

const runs = (e: Element | undefined) => (e as TextEl).paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim());
const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A width × height photo, calm all over (a night sky). Distinct bytes per photo: an asset's id is its content's hash. */
async function photo(width: number, height: number, bytes: Uint8Array = PX) {
  const id = await putAsset(bytes), a = getAsset(id)!;
  Object.assign(a, { width, height, grid: Array(64).fill("#202830ff"), spread: Array(64).fill(["#181818ff", "#383838ff"]) });
  return id;
}
let wide = "", tall = "";
beforeAll(async () => { wide = await photo(3000, 2000, WIDE_PNG); tall = await photo(2000, 3000, TALL_PNG); });

describe("r4 A13: a replace keeps the photo behind the words", () => {
  const base = { claim: "가까운 별 보기 좋은 곳\n영양 국제밤하늘보호공원", support: "2015년, 아시아 최초로 지정", source: "사진: 미국 국립공원관리청" };
  const photoOf = (d: Deck) => els(d).find((e): e is ImageEl => e.type === "image");
  it("text only: the photo, its crop and a scrim stay; the result says so", () => {
    const d0 = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: base, images: { image: wide } },
      { op: "update", target: "image", props: { crop: { l: 0, r: 0, t: 0.25, b: 0 } } }]).deck;
    const r = ok(d0, [{ op: "insertComponent", slide: 0, component: "statement-center", replace: "statement-center", text: { support: "none" } }]);
    expect(photoOf(r.deck)).toMatchObject({ assetId: wide, crop: { t: 0.25, b: 0 } });
    expect(els(r.deck).some((e) => e.name === "scrim")).toBe(true);
    expect(named(r.deck, "support")).toBeUndefined();
    expect(r.notes?.join(" ")).toMatch(/photo "image" kept/);
  });
  it("images image \"none\" removes it", () => {
    const d0 = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: base, images: { image: wide } }]).deck;
    const r = ok(d0, [{ op: "insertComponent", slide: 0, component: "statement-center", replace: "statement-center", text: {}, images: { image: "none" } }]);
    expect(photoOf(r.deck)).toBeUndefined();
    expect(els(r.deck).some((e) => e.name === "scrim")).toBe(false);
  });
  it("a layout whose design draws the photo (split-image) keeps it too", () => {
    const d0 = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "split-image", text: { title: "바다 대신 가로등 쪽으로" }, images: { image: tall } }]).deck;
    const r = ok(d0, [{ op: "insertComponent", slide: 0, component: "split-image", replace: "split-image", text: { label: "바다거북 새끼" } }]);
    expect(photoOf(r.deck)?.assetId).toBe(tall);
  });
});

describe("r4 A5: image-full says what its cover crop cuts, and anchor keeps a side", () => {
  it("a 3:2 photo in the image band loses a third of its height: the note says from where and names anchor", () => {
    const r = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "도시 불빛에 물든 지평선" }, images: { image: wide } }]);
    expect(r.notes?.join(" ")).toMatch(/cuts \d+% of the photo's height .*half from the top and half from the bottom.*"anchor":"top" or "bottom"/);
  });
  it("anchor bottom: the crop keeps the bottom edge (b 0), the whole slack from the top", () => {
    const r = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "도시 불빛에 물든 지평선", anchor: "bottom" }, images: { image: wide } }]);
    const img = els(r.deck).find((e): e is ImageEl => e.type === "image")!;
    expect(img.crop!.b).toBe(0);
    expect(img.crop!.t).toBeGreaterThan(0.2);
    expect((r.notes ?? []).join(" ")).not.toMatch(/cuts/);
  });
  it("anchor on a photo behind the words is kept (no calm-crop move)", () => {
    const r = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "불을 끄면\n하늘이 돌아옵니다", anchor: "top" }, images: { image: wide } }]);
    expect(els(r.deck).find((e): e is ImageEl => e.type === "image")!.crop!.t).toBe(0);
  });
});

describe("r4 A3/C8: every layout that takes a photo takes its credit, on the foot line beside the photo, never on it", () => {
  const overlap = (a: Element, b: Element) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const [id, recipe, text] of [["split-image", "pitch", { title: "아파트 단지 안 동선까지 계산합니다" }], ["split-image", "keynote", { title: "바다 대신 가로등 쪽으로" }],
    ["quote-portrait", "pitch", { "quote-text": "아침 배차가 20분이면 끝납니다", attribution: "김도윤\n물류팀장" }], ["cover-image", "pitch", { title: "한결리빙 배송 경로 최적화", "meta-left": "루트온 · 2026년 11월" }]] as const)
    it(`${id} (${recipe})`, () => {
      const image = id === "quote-portrait" ? "photo" : "image";
      const d = ok(deckFor(recipe === "pitch" ? "cobalt" : "night", recipe), [{ op: "insertComponent", slide: 0, component: id, text: { ...text, credit: "사진: 위키미디어 공용, 퍼블릭 도메인" }, images: { [image]: tall } }]).deck;
      const credit = named(d, "credit")!, pic = els(d).find((e) => e.type === "image")!;
      expect(credit.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("")).toBe("사진: 위키미디어 공용, 퍼블릭 도메인");
      expect(overlap(credit, pic), JSON.stringify([credit.x, credit.y, credit.w])).toBe(false);
      for (const t of els(d).filter((e) => e.type === "text" && e !== credit)) expect(overlap(credit, t), t.name).toBe(false);
      expect(lintDeck(d).filter((w) => w.rule === "text-overlap" || w.rule === "text-on-image")).toEqual([]);
    });
  it("beside a source line the two share the foot line, the credit right", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "가까운 별 보기 좋은 곳", source: "자료: 국제밤하늘협회", credit: "사진: 미국 국립공원관리청" }, images: { image: wide } }]).deck;
    const s = named(d, "source")!, c = named(d, "credit")!;
    expect([s.y, c.y]).toEqual([664, 664]);
    expect(s.x + s.w).toBeLessThanOrEqual(c.x - 24);
    expect(c.paragraphs[0].align).toBe("right");
  });
  it("cover-image: the credit shares the presenter line's baseline and ends where the text column's rule ends (legacy sweep, slide 2)", () => {
    for (const [preset, recipe] of [["ledger", "report"], ["cobalt", "pitch"], ["night", "keynote"]] as const) {
      const d = ok(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "cover-image", text: { label: "Field report", title: "Dispatch in twenty minutes", subtitle: "Two team leads build the plan by hand every morning", "meta-left": "Routeon · Kim", credit: "Photo: NASA, public domain" }, images: { image: wide } }]).deck;
      const m = named(d, "meta-left")!, c = named(d, "credit")!, rule = named(d, "rule")!;
      // One baseline: the same top, size and line height (meta-left at y 652, 24 tall, line height 1.35; the credit was on
      // the foot band's y 664 at 1.45, 664 + 0.45 × 18 / 2 − (652 + 0.35 × 18 / 2) ≈ 13px lower in a talk deck).
      expect([c.y, c.h, c.paragraphs[0].lineHeight, runs(c)[0].size], recipe).toEqual([m.y, m.h, m.paragraphs[0].lineHeight, runs(m)[0].size]);
      // Its right end on the rule's (x 80 + 576 = 656), not the photo's edge less 24 (720 − 24 = 696).
      expect([c.x + c.w, c.paragraphs[0].align], recipe).toEqual([rule.x + rule.w, "right"]);
      expect(m.x + m.w, recipe).toBeLessThanOrEqual(c.x - 24);
    }
  });
  it("a talk cover's foot line holds its presenter and date: the credit goes to the head band, right", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "cover", text: { title: "한결리빙 배송 경로 최적화 제안", label: "제안서", "meta-left": "루트온", "meta-right": "2026년 11월 24일", credit: "사진: 위키미디어 공용" }, images: { image: wide } }]).deck;
    const c = named(d, "credit")!;
    expect(c.y + c.h).toBeLessThanOrEqual(64);
    expect(c.paragraphs[0].align).toBe("right");
    const l = named(d, "label")!;
    expect(l.y >= c.y + c.h || l.y + l.h <= c.y || l.x + l.w <= c.x, JSON.stringify([l.x, l.y, l.w, l.h])).toBe(true);
  });
  it("image-full's credit is its label (credit fills it)", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "우주에서 본 한반도의 밤", credit: "사진: NASA" }, images: { image: wide } }]).deck;
    expect(runs(named(d, "label")).map((r) => r.text).join("")).toBe("사진: NASA");
    expect(named(d, "credit")).toBeUndefined();
  });
});

describe("r4 A16: split-image in a shown deck sets its title at stage size", () => {
  const text = { label: "바다거북 새끼", title: "바다 대신\n가로등 쪽으로" };
  it("the statement role (64px or more in a keynote), centred on the photo by its ink; size caps it", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "split-image", text, images: { image: tall } }]).deck;
    const t = named(d, "title")!, l = named(d, "label")!;
    expect(runs(t)[0].size!).toBeGreaterThanOrEqual(64);
    const top = l.y, bottom = t.y + t.h;
    expect(Math.abs((top + bottom) / 2 - 360)).toBeLessThanOrEqual(24);
    const capped = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "split-image", text: { ...text, size: "56" }, images: { image: tall } }]).deck;
    expect(runs(named(capped, "title"))[0].size).toBe(56);
  });
  it("a talk deck keeps the title role", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "split-image", text: { title: "아파트 단지 안 동선까지 계산합니다" }, images: { image: tall } }]).deck;
    expect(runs(named(d, "title"))[0].size!).toBeLessThanOrEqual(56);
  });
});

describe("renders after r4: split-image centres its words on the photo by the lines they lay out in", () => {
  // In real layout the title takes two lines (the measuring pass loosened its estimate, fit -1) and the body three; the
  // centring counted lines at 94% of the width (three and four) and set the block 20px above the photo's middle.
  it("the title and body boxes centre on y 360", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "split-image", fit: { title: -1 }, text: { title: "A driver covers twelve stops a day", body: "Today a dispatcher plans the routes in a spreadsheet every morning. A late order means starting over while the trucks wait." } }]).deck;
    const t = named(d, "title")!, b = named(d, "body")!;
    expect(Math.abs((t.y + b.y + b.h) / 2 - 360)).toBeLessThanOrEqual(8);
  });
});
