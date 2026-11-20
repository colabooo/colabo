// @vitest-environment happy-dom
// Round r4 fixes (testers of round 3: A a keynote on light pollution, night theme with photos; B a quarterly report,
// ledger; C a sales proposal, cobalt). Item numbers are the friction logs' (A13, B8, C1…).
import { beforeAll, describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./assets";
import { newDeck, type Deck, type Element, type ImageEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
const runs = (e: Element | undefined) => (e as TextEl).paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim());
const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
/** A width × height photo, calm all over (a night sky). */
async function photo(width: number, height: number) {
  const id = await putAsset(PX), a = getAsset(id)!;
  Object.assign(a, { width, height, grid: Array(64).fill("#202830ff"), spread: Array(64).fill(["#181818ff", "#383838ff"]) });
  return id;
}
let wide = "", tall = "";
beforeAll(async () => { wide = await photo(3000, 2000); tall = await photo(2000, 3000); });

describe("r4 B8/B11/C1: a replace keeps a number's unit at half size", () => {
  // C's metric grid: "87%", "142km", "1.1억 원" (number at full size, unit at half).
  const grid = { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "차량 1대 하루 평균 주행", "metric-3": "1.1억 원", "label-3": "월 유류비", source: "자료: 한결리빙 제공 현황" };
  const ratio = (e: Element | undefined) => { const r = runs(e), top = Math.max(...r.map((x) => x.size!)); return r.map((x) => [x.text, Math.round((x.size! / top) * 100) / 100]); };
  for (const text of [{}, { size: "96" }, { size: "96", focus: "3" }, { "label-1": "정시율" }]) it(`metric-grid replaced with ${JSON.stringify(text)}`, () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: grid }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text }]).deck;
    for (const m of ["metric-1", "metric-2", "metric-3"]) expect(ratio(named(r, m)), m).toEqual(ratio(named(d, m)));
    expect(ratio(named(r, "metric-3"))).toEqual([["1.1", 1], ["억 원", 0.5]]);
  });
  it("a replace that re-lights (focus) takes the old focus colour off: one number in the accent", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...grid, focus: "1" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "metric-grid", replace: "metric-grid", text: { focus: "3" } }]).deck;
    const lit = ["metric-1", "metric-2", "metric-3"].filter((m) => runs(named(r, m)).some((x) => x.color === "accent1"));
    expect(lit).toEqual(["metric-3"]);
  });
  it("hero-stat and before-after keep theirs too", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "1,500만 원", caption: "한결리빙 월 유류비 예상 절감액" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { size: "120" } }]).deck;
    expect(runs(named(r, "number")).map((x) => x.size)).toEqual([120, 60]);
  });
});

describe("r4 C5: a short qualifier before a figure is set like the unit", () => {
  it("약 6배: 약 and 배 at half the number's size, one paragraph (one baseline)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "약 6배", caption: "월 예상 유류비 절감액은 월 사용료의 약 6배" } }]).deck;
    const n = named(d, "number")!, r = runs(n);
    expect(n.paragraphs).toHaveLength(1);
    expect(r.map((x) => x.text.trim())).toEqual(["약", "6", "배"]);
    expect([r[0].size! / r[1].size!, r[2].size! / r[1].size!]).toEqual([0.5, 0.5]);
  });
  for (const [v, parts] of [["최대 3곳", ["최대", "3", "곳"]], ["up to 40%", ["up to", "40", "%"]], ["평균 2.5시간", ["평균", "2.5", "시간"]], ["38%", ["38", "%"]], ["$4.2M", ["$4.2", "M"]]] as const)
    it(`${v}`, () => {
      const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": v, "label-1": "a", "metric-2": "2곳", "label-2": "b" } }]).deck;
      expect(runs(named(d, "metric-1")).map((x) => x.text.trim())).toEqual(parts);
    });
  it("lint takes no ko-orphan on a number slot's figure", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "약 6배", caption: "월 사용료의 6배" } }]).deck;
    const id = named(d, "number")!.id, cap = named(d, "caption")!.id;
    const ws = lintDeck(d, { orphans: () => [id, cap] }).filter((w) => w.rule === "ko-orphan");
    expect(ws.map((w) => w.element)).toEqual([cap]);
  });
});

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

describe("r4 A9: \"none\" leaves a placed slot off in one replace", () => {
  it("process: the step bodies go, the steps stay", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "오늘부터 할 일", "step-1": "등은 아래로", "step-1-body": "갓을 씌운다", "step-2": "빈 곳은 끄기", "step-2-body": "타이머", "step-3": "별 세어 보기", "step-3-body": "한 달에 한 번" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "process", replace: "process", text: { "step-1-body": "none", "step-2-body": "none", "step-3-body": "none" } }]);
    expect(els(r.deck).filter((e) => /^step-\d-body$/.test(e.name))).toEqual([]);
    expect(els(r.deck).filter((e) => /^step-\d$/.test(e.name))).toHaveLength(3);
    expect(r.notes?.join(" ")).toMatch(/left off "step-1-body"/);
  });
  it("a value slot keeps reading \"none\" as its value (focus none lights nothing)", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "주문 수신", "step-2": "자동 배차", focus: "none" } }]).deck;
    expect(els(d).filter((e) => e.type === "shape" && e.stroke?.color === "accent1")).toEqual([]);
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
  it("a talk cover's foot line holds its presenter and date: the credit goes to the head band, right", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "cover", text: { title: "한결리빙 배송 경로 최적화 제안", label: "제안서", "meta-left": "루트온", "meta-right": "2026년 11월 24일", credit: "사진: 위키미디어 공용" }, images: { image: wide } }]).deck;
    const c = named(d, "credit")!;
    expect(c.y + c.h).toBeLessThanOrEqual(64);
    expect(c.paragraphs[0].align).toBe("right");
    expect(named(d, "label")!.x + named(d, "label")!.w).toBeLessThanOrEqual(c.x);
  });
  it("image-full's credit is its label (credit fills it)", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "우주에서 본 한반도의 밤", credit: "사진: NASA" }, images: { image: wide } }]).deck;
    expect(runs(named(d, "label")).map((r) => r.text).join("")).toBe("사진: NASA");
    expect(named(d, "credit")).toBeUndefined();
  });
});
