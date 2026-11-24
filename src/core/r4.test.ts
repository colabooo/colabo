// @vitest-environment happy-dom
// Round r4 fixes (testers of round 3: A a keynote on light pollution, night theme with photos; B a quarterly report,
// ledger; C a sales proposal, cobalt). Item numbers are the friction logs' (A13, B8, C1…).
import { beforeAll, describe, expect, it } from "vitest";
import { getAsset, putAsset } from "./assets";
import { TALL_PNG, WIDE_PNG } from "./fixtures/images";
import { newDeck, type Deck, type Element, type ImageEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";
import { textLines } from "./components";
import { chartPaint, valueLabelShown } from "./chart";
import { resolveColor, type ChartEl } from "./model";
import { runAdvances } from "../fonts/registry";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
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
  for (const [v, parts] of [["최대 3곳", ["최대", "3", "곳"]], ["up to 40%", ["up to", "40", "%"]], ["평균 2.5시간", ["평균", "2.5", "시간"]], ["38%", ["38", "%"]], ["$4.2M", ["$4.2", "M"]], ["약 30", ["약", "30"]]] as const)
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
    const l = named(d, "label")!;
    expect(l.y >= c.y + c.h || l.y + l.h <= c.y || l.x + l.w <= c.x, JSON.stringify([l.x, l.y, l.w, l.h])).toBe(true);
  });
  it("image-full's credit is its label (credit fills it)", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "image-full", text: { caption: "우주에서 본 한반도의 밤", credit: "사진: NASA" }, images: { image: wide } }]).deck;
    expect(runs(named(d, "label")).map((r) => r.text).join("")).toBe("사진: NASA");
    expect(named(d, "credit")).toBeUndefined();
  });
});

describe("r4 A2: the pace line of a short deck", () => {
  it("one slide reads in seconds, not 0.5–0.5 minutes; a long deck in minutes", async () => {
    const { paceLine } = await import("./outline");
    const one = deckFor("noir", "keynote");
    expect(paceLine(one, [15, 30])).toBe("1 slide; at 15–30 s a slide about 15–30 seconds");
    const many = ok(one, Array.from({ length: 9 }, () => ({ op: "addSlide" }))).deck;
    expect(paceLine(many, [15, 30])).toBe("10 slides; at 15–30 s a slide about 2.5–5 minutes");
  });
});

describe("r4 A10/B16: the mix classes twins alike and a report page by its body", () => {
  it("keynote: feature-name is a breather as section is; hero-stat evidence as metric-grid", async () => {
    const { mixLine } = await import("./outline");
    const d = ok(deckFor("night", "keynote"), [...Array.from({ length: 5 }, () => ({ op: "addSlide" })),
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "사라지는 밤" } },
      { op: "insertComponent", slide: 1, component: "feature-name", text: { kicker: "첫 번째 이야기", name: "밝아진 밤" } },
      { op: "insertComponent", slide: 2, component: "hero-stat", text: { number: "83%", caption: "빛공해 하늘 아래 사는 인구" } },
      { op: "insertComponent", slide: 3, component: "statement-center", text: { claim: "별은 그대로인데\n눈에서 사라집니다" } },
      { op: "insertComponent", slide: 4, component: "metric-grid", text: { "metric-1": "250개", "label-1": "지금", "metric-2": "100개", "label-2": "18년 뒤" } },
      { op: "insertComponent", slide: 5, component: "closing-line", text: { line: "불 하나 끄고" } }]).deck;
    expect(mixLine(d)).toBe("Mix of 4 slides (cover and close aside, step runs once; ±0.15 is fine): statement 0.25 (aim 0.45): statement-center; evidence 0.50 (aim 0.3): hero-stat, metric-grid; breather 0.25 (aim 0.25): feature-name");
  });
  it("report: a page with a metric grid is the metric grid; with a table slot a table; prose alone report-page", async () => {
    const { mixLine } = await import("./outline");
    const page = (slide: number, text: Record<string, string>) => ({ op: "insertComponent", slide, component: "report-page", text: { title: "핵심 실적", headline: "매출 12.7% 증가", ...text } });
    const d = ok(deckFor("ledger", "report"), [...Array.from({ length: 4 }, () => ({ op: "addSlide" })),
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "3분기 실적" } }, page(1, {}),
      { op: "insertComponent", slide: 1, component: "metric-grid", text: { "metric-1": "148.2억", "label-1": "매출", "metric-2": "11.9억", "label-2": "영업이익" } },
      page(2, { table: "항목\t실적\n매출\t148.2" }), page(3, { body: "첫째\n둘째" }), { op: "insertComponent", slide: 4, component: "closing", text: { message: "결정해 주십시오" } }]).deck;
    expect(mixLine(d)).toContain("evidence 1.00 (aim 0.8): metric-grid, report-page table, report-page");
  });
});

describe("r4 B3: a kpi-verdict's verdict is its head message", () => {
  it("no text-density 'without a head message' on a filled verdict; still on a report page without a headline", () => {
    const words = "매출 성장은 매장 순증 5곳과 객단가 6.6% 상승에서 나왔고 방문객은 1.4% 줄었으며 원재료비는 늘었지만 인건비와 임차료가 줄었습니다";
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출 추이", verdict: "3분기 매출 148.2억 원, 최근 5개 분기 중 최대", chart: "분기\t매출\n25년 3Q\t131.5\n26년 3Q\t148.2", note: `${words}\n${words}`, source: "자료: 회사 내부 집계" } }]).deck;
    expect(lintDeck(d).filter((w) => /without a head message/.test(w.message))).toEqual([]);
    const p = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", name: "body", x: 80, y: 244, w: 1120, h: 300, paragraphs: [{ runs: [{ text: `${words} ${words} ${words}` }] }] } }]).deck;
    expect(lintDeck(p).filter((w) => /without a head message/.test(w.message))).toHaveLength(1);
  });
});

describe("r4 B6: a chart of several series lights a series", () => {
  const chart = "항목\t2025년 3분기\t2026년 3분기\n원재료비\t32.8\t34.2\n인건비\t28.9\t27.5\n임차료\t10.1\t9.8";
  const chartOf = (d: Deck) => els(d).find((e) => e.type === "chart") as Extract<Element, { type: "chart" }>;
  it("by default the last series (the current period), in the accent; no category lit", () => {
    const c = chartOf(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { verdict: "원재료비율 1.4%p 상승", chart } }]).deck);
    expect(c.highlight).toEqual(["2026년 3분기"]);
    expect(c.series.map((s) => s.color ?? null)).toEqual([null, "accent1"]);
  });
  it("focus names a series; a category still lights a category", () => {
    const by = (focus: string) => chartOf(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { takeaway: "원재료비만 올랐습니다", chart, focus } }]).deck);
    expect(by("2025년 3분기").highlight).toEqual(["2025년 3분기"]);
    expect(by("원재료비").highlight).toEqual(["원재료비"]);
    expect(by("none").highlight).toEqual([]);
  });
});

describe("r4 B4/B7/B15: kpi-verdict's note column", () => {
  const note = "세 항목 합계 71.5%(전년 71.8%)\n4분기 목표: 원재료비율 33%대\n수단: 버터 연간 계약 전환";
  it("the note is a 368px column of bullets beside a 704px chart, its block centred on the chart's height, its lines opened", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "비용 구조", verdict: "원재료비율 34.2%로 1.4%p 상승", unit: "단위: 매출 대비 %", chart: "항목\t비율\n원재료비\t34.2\n인건비\t27.5", note } }]).deck;
    const n = named(d, "note")!, c = els(d).find((e) => e.type === "chart")!;
    expect([n.x, n.w, c.w]).toEqual([832, 368, 704]);
    expect(n.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    expect(Math.abs(n.y + n.h / 2 - (c.y + c.h / 2))).toBeLessThanOrEqual(8);
    // Three one-line bullets: their spacing opens to its cap (line height 2) rather than leaving them packed at the top.
    expect(n.paragraphs.map((p) => p.lineHeight)).toEqual([2, 2, 2]);
  });
  it("U+2028 breaks a line inside one bullet (one paragraph, one marker)", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { verdict: "매출 +12.7%", chart: "분기\t매출\n2Q\t141\n3Q\t148.2", note: "전년 동기 대비 +16.7억 원 (+12.7%)\n2개 분기 연속 증가" } }]).deck;
    const n = named(d, "note")!;
    expect(n.paragraphs).toHaveLength(2);
    expect(n.paragraphs[0].runs.map((r) => r.text).join("")).toBe("전년 동기 대비 +16.7억 원\n(+12.7%)");
  });
});

describe("r4 B1/B14/B17: a read-deck summary carries figures and bullets on one page", () => {
  const head = { "section-label": "요약", title: "3분기 요약", headline: "매출 12.7%, 영업이익 29.3% 늘어 영업이익률 8.0%", source: "자료: 회사 내부 집계(2026년 3분기)" };
  const bullets = "성장 요인: 매장 순증 5곳, 객단가 6.6% 상승\n과제: 원재료비율 1.4%p 상승, 경기 북부 2개점 적자\n결정 요청: 인천 2곳 출점 승인, 의정부역점 폐점 기준 합의";
  const grid = { "metric-1": "148.2억 원", "label-1": "매출\n전년 131.5억 원, +12.7%", "metric-2": "11.9억 원", "label-2": "영업이익\n전년 9.2억 원, +29.3%", "metric-3": "8.0%", "label-3": "영업이익률\n전년 7.0%, +1.0%p", focus: "2" };
  const check = (d: Deck) => {
    const all = els(d), body = named(d, "body")!, block = all.filter((e) => /^(rule|metric|label)-\d$/.test(e.name));
    const top = Math.min(...block.map((e) => e.y)), end = Math.max(...block.map((e) => e.y + e.h));
    expect(top).toBe(244);
    expect(body.y).toBeGreaterThanOrEqual(end + 16);
    expect(body.y + body.h).toBeLessThanOrEqual(632);
    expect(body.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    // No rule under the head message beside the grid's own rules; nothing lint finds about balance, overlap or rules.
    expect(all.filter((e) => e.name === "rule")).toEqual([]);
    expect(lintDeck(d).filter((w) => /^(vertical-balance|text-overlap|double-rule|text-overflow|accent-uses)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
    // The re-lay keeps the number the call lit (focus 2), and only that one.
    expect(["metric-1", "metric-2", "metric-3"].filter((m) => runs(named(d, m)).some((r) => r.color === "accent1"))).toEqual(["metric-2"]);
    return { body, end };
  };
  it("page with bullets first, then the metric grid (no y, no h)", () => {
    check(ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } }, { op: "insertComponent", slide: 0, component: "metric-grid", text: grid }]).deck);
  });
  it("the metric grid first (the page without a body), then the page's bullets by replace", () => {
    const r = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: head }, { op: "insertComponent", slide: 0, component: "metric-grid", text: grid },
      { op: "insertComponent", slide: 0, component: "report-page", replace: "report-page", text: { body: bullets } }]);
    check(r.deck);
    expect(r.notes?.join(" ")).toMatch(/share the body area/);
    // The grid keeps its words and units through the re-lay.
    expect(runs(named(r.deck, "metric-1")).map((x) => x.text)).toEqual(["148.2", "억 원"]);
  });
  it("a chart added with no y or h shares the area the same way", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } },
      { op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["2Q", "3Q"], series: [{ name: "매출", values: [141, 148.2] }] } }]).deck;
    const c = els(d).find((e) => e.type === "chart")!, body = named(d, "body")!;
    expect([c.x, c.y, c.w]).toEqual([80, 244, 1120]);
    expect(body.y).toBeGreaterThanOrEqual(c.y + c.h + 16);
  });
  it("a chart-pair inserted on a page with bullets under a two-line head message shares the area, clear of the head", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "채널·카테고리별 매출", headline: "매출의 61%가 매장 내 판매, 앱 주문 비중은 26%로 확대\n빵이 46%를 차지, 가을 '밤 식빵'은 6주간 31만 개 판매", body: "앱 주문 비중 18% → 26%(+8%p)\n밤 식빵: 가을 시즌 라인, 6주간 31만 개 판매" } },
      { op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "채널별 매출 비중", "chart-1": "채널\t비중\n매장 내\t61%\n포장\t22%", "chart-2-title": "카테고리별 매출 비중", "chart-2": "카테고리\t비중\n빵\t46%\n음료\t34%", "focus-1": "none", "focus-2": "빵" } }]).deck;
    const head = named(d, "headline")!, t = named(d, "chart-1-title")!, body = named(d, "body")!, chart = els(d).find((e) => e.name === "chart-1")!;
    expect(t.y).toBeGreaterThanOrEqual(head.y + head.h + 24);
    expect(body.y).toBeGreaterThanOrEqual(chart.y + chart.h + 16);
    expect(lintDeck(d).filter((w) => /^(text-overlap|accent-uses|vertical-balance)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
  });
  it("a bullets-only body opens its line spacing toward its room (to 1.8 at most)", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: bullets } }]).deck;
    expect(named(d, "body")!.paragraphs[0].lineHeight).toBe(1.8);
    const long = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { ...head, body: Array(12).fill("성장 요인: 매장 순증 5곳, 객단가 6.6% 상승").join("\n") } }]).deck;
    expect(named(long, "body")!.paragraphs[0].lineHeight).toBe(1.6);
  });
  it("lint's advice for a page that stops high names the pattern", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: head }, { op: "insertComponent", slide: 0, component: "metric-grid-2", y: 244, h: 200, text: { "metric-1": "2개점", "label-1": "적자 지속 매장", "metric-2": "+18%", "label-2": "버터 단가" } }]).deck;
    expect(lintDeck(d).find((w) => w.rule === "vertical-balance")?.message).toMatch(/report page's bullets .*share the body area/);
  });
});

describe("r4 B9: a block laid out in the body area by the balance advice passes the balance rule", () => {
  it("metric-grid y 244 h 388 on a report page ends at or past 77% of the height", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "3분기에 드러난 과제", headline: "경기 북부 2개점 적자 지속, 버터 단가 18% 상승" } },
      { op: "insertComponent", slide: 0, component: "metric-grid", y: 244, h: 388, text: { "metric-1": "2개점", "label-1": "적자 지속 매장(경기 북부)", "metric-2": "+18%", "label-2": "버터 단가 상승률(전년 대비)", "metric-3": "7.5개월", "label-3": "신규점 손익분기 도달 평균" } }]).deck;
    expect(lintDeck(d).filter((w) => w.rule === "vertical-balance")).toEqual([]);
  });
});

describe("r4 C13: a title's box is laid out for the lines it draws on", () => {
  it("section-panel: 루트온과 시작하는 방법 (Black Han Sans draws every syllable of it) gets a one-line box, as the other sections", () => {
    const h = (title: string) => named(ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "section-panel", text: { number: "03", title, subtitle: "다른 선택지와의 차이, 비용, 일정" } }]).deck, "title")!.h;
    expect(h("루트온과 시작하는 방법")).toBe(h("한결리빙의 배송, 지금"));
  });
  it("the measuring pass loosens a family whose box holds more lines than its text takes in real layout", async () => {
    const { fitInsert } = await import("../ai/fit");
    // 12 syllables and a space at 112px: 1,150px by the estimate, past the 1,080px box (two lines); one line in a real
    // layout that draws it narrower (as a tracking or a narrower face would).
    const title = "가나다라마바사아자차 카타";
    const measure = (async (slide: Deck["slides"][number], _t: unknown, ids: string[]) => ({ overflow: new Set<string>(), lines: new Map(walk(slide.elements).map((n) => n.el).filter((e) => ids.includes(e.id)).map((e) => [e.id, 1])) })) as Parameters<typeof fitInsert>[2];
    const op = { op: "insertComponent", slide: 0, component: "section-panel", text: { number: "03", title } };
    const before = named(ok(deckFor("cobalt", "pitch"), [op]).deck, "title")!;
    expect(before.h).toBeGreaterThan(2 * 112 * 1.2);
    const r = await fitInsert(deckFor("cobalt", "pitch"), op, measure!);
    expect(r.op.fit).toEqual({ title: -1 });
    expect(named(ok(deckFor("cobalt", "pitch"), [r.op]).deck, "title")!.h).toBeLessThan(2 * 112 * 1.2);
  });
});

describe("r4 C7: bar-compare bars are not pills, the lit bar is in its value's accent, the rows start under the title", () => {
  const text = { title: "매일 아침 배차, 2시간에서 20분으로", "name-1": "지금", "sub-1": "팀장 2명, 엑셀", "value-1": "2시간", "bar-1": "120", "name-2": "루트온 도입 후", "sub-2": "예상", "value-2": "20분", "bar-2": "20", focus: "2", source: "추정: 고객사 3곳 평균" };
  for (const [preset, recipe] of [["cobalt", "pitch"], ["night", "keynote"], ["ledger", "report"]] as const) it(recipe, () => {
    const d = ok(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "bar-compare", text }]).deck;
    for (const e of els(d).filter((x) => /^(fill|track)-\d$/.test(x.name))) expect((e as { radius?: number }).radius ?? 0, e.name).toBeLessThanOrEqual(2);
    const fill = els(d).find((e) => e.name === "fill-2") as { fill?: string };
    expect([fill.fill, runs(named(d, "value-2"))[0].color]).toEqual(["accent1", "accent1"]);
    const title = named(d, "title")!;
    expect(named(d, "name-1")!.y - (title.y + title.h)).toBeLessThanOrEqual(80);
    expect(lintDeck(d).filter((w) => w.rule === "vertical-balance" || w.rule === "accent-uses")).toEqual([]);
  });
});

describe("r4 B10/C6, r5 B8/C8, r6 B11/C11: a filled table row has air past the text on both sides, the text stays put and the rules end with the fill", () => {
  const table = "지역\t매장 수\t매출(억 원)\n서울\t21\t78.6\n경기 북부\t7\t17.1\n합계\t47\t148.2";
  const tableOf = (d: Deck) => els(d).find((e) => e.type === "table") as Extract<Element, { type: "table" }>;
  const filled = () => ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "table-clean", text: { table } },
    { op: "updateCell", target: "table", row: 2, col: 0, props: { fill: "surface" } }, { op: "updateCell", target: "table", row: 2, col: 1, props: { fill: "surface" } }, { op: "updateCell", target: "table", row: 2, col: 2, props: { fill: "surface" } }]).deck;
  // r5 B8, C8: the wings ran 12px past the rules; r6 B11, C11: a fill moved every row's text 12px off the title's line. The
  // text stays on the table's edges; fill and rules are drawn out to one edge past them.
  it("the outer text of every row stays on the table's edge, filled or not; the table is drawn 12px wider at both", async () => {
    const { cellStyle, tableOutset, drawnColumns } = await import("./table");
    const t = tableOf(filled());
    for (const r of [0, 1, 2, 3]) expect([cellStyle(t, r, 0).pad.l, cellStyle(t, r, 2).pad.r]).toEqual([0, 0]);
    expect([tableOutset(t), drawnColumns(t).reduce((a, b) => a + b, 0)]).toEqual([{ l: 12, r: 12 }, t.w + 24]);
    const plain = { ...t, cells: t.cells.map((r) => r.map(({ fill: _f, ...c }) => c)) };
    expect([tableOutset(plain), drawnColumns(plain)]).toEqual([{ l: 0, r: 0 }, t.columns]);
  });
  it("a fill in the first column alone draws the table out on that side only; side rules keep it in its box", async () => {
    const { tableOutset } = await import("./table");
    const t = tableOf(filled());
    const first = { ...t, cells: t.cells.map((r) => r.map(({ fill, ...c }, k) => (k === 0 && fill ? { ...c, fill } : c))) };
    expect(tableOutset(first)).toEqual({ l: 12, r: 0 });
    expect(tableOutset({ ...t, rules: { ...t.rules, sides: { color: "text", width: 1 } } })).toEqual({ l: 0, r: 0 });
  });
  it("the app's grid and the PPTX's frame are wider by the outset, one native table, no shapes beside it", async () => {
    const { createElement } = await import("react"), { renderToStaticMarkup } = await import("react-dom/server");
    const { SlideView } = await import("../render/SlideView"), { slideXml } = await import("../export/pptx/slide");
    const d = filled();
    const html = renderToStaticMarkup(createElement(SlideView, { slide: d.slides[0], theme: d.theme }));
    expect(html).toMatch(/left:-12px;top:0;right:-12px/);
    const x = slideXml(d.slides[0], d.theme), t = tableOf(d);
    expect(x).not.toContain("row fill");
    expect(x).not.toContain('marL="0"');
    expect(x).toContain(`marL="${12 * 9525}"`);
    expect(x).toContain(`<a:off x="${(t.x - 12) * 9525}" y="${t.y * 9525}"/><a:ext cx="${(t.w + 24) * 9525}"`);
  });
});

describe("r4 C3: every body layout takes the slide's title, in the recipe's one title style", () => {
  const title = "정시 배송률은 87%에서\n94%로 오를 것으로 예상합니다";
  const at = (component: string, text: Record<string, string>) => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component, text: { title, ...text } }]).deck;
    const t = named(d, "title")!, r = t.paragraphs[0].runs[0];
    const below = els(d).filter((e) => e !== t && e.type !== "group" && !/^(source|page-number)$/.test(e.name));
    return { key: [t.x, t.y, r.size, r.font], gap: Math.min(...below.map((e) => e.y)) - (t.y + t.h), lint: lintDeck(d).filter((w) => /^(text-overlap|off-canvas)$/.test(w.rule)) };
  };
  it("before-after, table-clean and metric-grid set it alike, their blocks under it", () => {
    const ba = at("before-after", { before: "87%\n100건 중 13건 지연", after: "94%\n100건 중 6건 지연" });
    const tc = at("table-clean", { table: "선택지\t알려진 한계와 강점\nA사\t구축 6개월\n루트온\t2주 연동" });
    const mg = at("metric-grid", { "metric-1": "87%", "label-1": "정시율", "metric-2": "142km", "label-2": "주행" });
    expect(ba.key).toEqual(mg.key);
    expect(tc.key).toEqual(mg.key);
    for (const x of [ba, tc]) { expect(x.gap).toBeGreaterThanOrEqual(24); expect(x.lint).toEqual([]); }
  });
  it("every body layout's slot list names title", async () => {
    const { BUILTIN_COMPONENTS, slotsOf } = await import("./components");
    expect(BUILTIN_COMPONENTS.filter((c) => !c.kind && !slotsOf(c, "talk").includes("title")).map((c) => c.id)).toEqual([]);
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

describe("r4 C9: process on a meeting-room TV", () => {
  it("step descriptions at the supporting line's floor (28px in a pitch deck), the row filling the room under the title", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "주문부터 배송 완료까지\n루트온이 하는 일", "step-1": "주문 수신", "step-1-body": "기존 WMS와 API 연동", "step-2": "자동 배차", "step-2-body": "3분 안에 차량·경로 생성", "step-3": "기사 앱", "step-3-body": "차량별 배송 순서 전달", "step-4": "실시간 관제", "step-4-body": "위치 확인, 지연 알림", focus: "2" } }]).deck;
    expect(runs(named(d, "step-1-body"))[0].size!).toBeGreaterThanOrEqual(28);
    expect(lintDeck(d).filter((w) => /^(vertical-balance|small-text|text-overlap|off-canvas)$/.test(w.rule))).toEqual([]);
    const b = named(d, "step-1-body")!;
    expect(b.y + b.h).toBeGreaterThanOrEqual(560);
  });
});

describe("r4 C2: the insert result says the size its display slot took, and another size of the same role", () => {
  it("a second metric grid whose numbers set larger than the first: the note gives the size to pass", () => {
    const g = (a: string, b: string) => ({ "metric-1": a, "label-1": "정시율", "metric-2": b, "label-2": "주행" });
    const first = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { ...g("3,200건", "1,284억 원"), "metric-3": "64대", "label-3": "차량" } }]);
    const size1 = Math.max(...runs(named(first.deck, "metric-1")).map((r) => r.size!));
    expect(first.notes?.join(" ")).toContain(`"metric-#" ${size1}px`);
    // r5 C5: without size the second is held at the first's size, and the note says so; a size above it sets its own.
    const held = ok(first.deck, [{ op: "addSlide" }, { op: "insertComponent", slide: 1, component: "metric-grid", text: g("2곳", "64대") }]);
    expect(Math.max(...runs(named(held.deck, "metric-1", 1)).map((r) => r.size!))).toBe(size1);
    expect(held.notes?.join(" ")).toContain(`(held at ${size1}px, its size on slide 1`);
    const second = ok(first.deck, [{ op: "addSlide" }, { op: "insertComponent", slide: 1, component: "metric-grid", text: { ...g("2곳", "64대"), size: "999" } }]);
    const size2 = Math.max(...runs(named(second.deck, "metric-1", 1)).map((r) => r.size!));
    expect(size2).toBeGreaterThan(size1);
    expect(second.notes?.join(" ")).toContain(`"metric-#" ${size2}px, but ${size1}px on slide 1: one role, one size — pass "size":"${size1}" here`);
  });
});

describe("r4 B12: two charts on one page draw a unit at one length", () => {
  const channel = "채널\t비중\n매장 내 (61%)\t61\n포장 (22%)\t22\n배달 (11%)\t11\n기업 케이터링 (6%)\t6";
  const category = "카테고리\t비중\n빵\t46\n음료\t34\n케이크·디저트\t15\n기타\t5";
  it("chart-pair: one scale, one label room, equal pixels per unit; lint clean", async () => {
    const { pxPerUnit } = await import("./chart");
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "report-page", text: { title: "채널·카테고리별 매출", headline: "매출의 61%가 매장 내 판매, 빵이 46%를 차지" } },
      { op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "채널별 매출 비중 (%)", "chart-1": channel, "chart-2-title": "카테고리별 매출 비중 (%)", "chart-2": category, "focus-1": "매장 내 (61%)", source: "자료: 회사 내부 집계" } }]).deck;
    const [a, b] = els(d).filter((e) => e.type === "chart") as Extract<Element, { type: "chart" }>[];
    expect([a.min, a.max, a.labelWidth]).toEqual([b.min, b.max, b.labelWidth]);
    expect(pxPerUnit(a)).toBeCloseTo(pxPerUnit(b), 6);
    expect(a.y).toBeGreaterThanOrEqual(244);
    expect(lintDeck(d).filter((w) => /^(chart-scale|accent-uses|text-overlap|vertical-balance|off-canvas)$/.test(w.rule)).map((w) => w.message)).toEqual([]);
  });
  it("lint chart-scale compares what is drawn: the same max with plots of different length is flagged", () => {
    const chart = (name: string, x: number, tsv: string) => { const [, ...rows] = tsv.split("\n").map((r) => r.split("\t")); return { type: "chart", name, kind: "bar", horizontal: true, x, y: 300, w: 544, h: 260, max: 70, categories: rows.map((r) => r[0]), series: [{ name: "비중", values: rows.map((r) => Number(r[1])) }], format: { suffix: "%" } }; };
    const d = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: chart("channel", 80, channel) }, { op: "add", slide: 0, element: chart("category", 656, category) }]).deck;
    expect(lintDeck(d).find((w) => w.rule === "chart-scale")?.message).toMatch(/draw a unit at .* chart-pair/);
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

describe("r4 B13: a hand-added text takes the recipe's style for its role", () => {
  it("bullets in a report deck: the body role's size, line height 1.6, bullets; a source at caption size, muted", () => {
    const d = ok(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", name: "notes", role: "bullets", x: 80, y: 488, w: 1120, h: 140, paragraphs: [{ runs: [{ text: "성장 요인: 매장 순증 5곳" }] }, { runs: [{ text: "과제: 원재료비율 상승", bold: true }] }] } },
      { op: "add", slide: 0, element: { type: "text", name: "credit", role: "source", x: 80, y: 664, w: 960, h: 28, paragraphs: [{ runs: [{ text: "자료: 회사 내부 집계" }] }] } }]).deck;
    const b = named(d, "notes")!, s = named(d, "credit")!;
    expect(b.paragraphs.map((p) => [p.list, p.lineHeight, p.runs[0].size])).toEqual([["bullet", 1.6, 20], ["bullet", 1.6, 20]]);
    expect(b.paragraphs[1].runs[0].bold).toBe(true);
    expect([s.paragraphs[0].lineHeight, s.paragraphs[0].runs[0].size, s.paragraphs[0].runs[0].color]).toEqual([1.45, 14, "muted"]);
    expect("role" in b).toBe(false);
  });
  it("an unknown role, or a role on a shape, fails and lists the roles", () => {
    const r = applyOps(deckFor("ledger", "report"), [{ op: "add", slide: 0, element: { type: "text", role: "hero" } }]);
    expect(r.ok ? "" : r.message).toMatch(/role is one of title, lead, body/);
  });
});

describe("renders after r4: a squeezed row's boxes follow its smaller type", () => {
  // The measuring pass squeezed the descriptions once: the build set them at 28px with its 15% wider estimate (three
  // lines each), then the slot stepped to 25px, where each takes two lines. The boxes stayed three 28px lines tall and
  // left a blank band under the row.
  const steps = { title: "세 단계", "step-1": "연결", "step-1-body": "주문 시스템과 GPS를 연결합니다 (API 키 하나, 설치 30분)", "step-2": "배차", "step-2-body": "주문마다 가장 가까운 차량에 자동 배정, 기사 앱으로 알림", "step-3": "보고", "step-3-body": "매주 월요일 오전 9시에 비용·정시율·연료 사용량 요약 메일" };
  it("process descriptions: each box holds the lines its text takes at the size it was set in", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", fit: { "step-#-body": 1 }, text: steps }]).deck;
    const fresh = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "process", text: steps }]).deck;
    for (const k of [1, 2, 3]) {
      const b = named(d, `step-${k}-body`)!, r = b.paragraphs[0].runs[0], lh = b.paragraphs[0].lineHeight!;
      const lines = textLines(steps[`step-${k}-body` as keyof typeof steps], r.size!, b.w, (s) => runAdvances({ ...r, size: s }, d.theme));
      // Squeezed under the size the build sets unsqueezed (r5 W4: under a title the row grows into the body area, so
      // that size is no longer the 28px this was written against).
      expect(r.size).toBeLessThan(named(fresh, `step-${k}-body`)!.paragraphs[0].runs[0].size!);
      expect(b.h, `step-${k}-body`).toBe(Math.ceil(lines * r.size! * lh) + 4);
    }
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

describe("renders after r4: chart-pair's unlit chart in the tone the lit one's other bars recede to", () => {
  // The second chart, with no focus, was drawn in the muted text colour: darker than the first chart's dimmed bars.
  it("every bar of the unlit chart is painted as the lit chart's dimmed bars", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1-title": "지연 건수", "chart-1": "권역\t건수\n강남\t42\n송파\t31\n마포\t18", "focus-1": "강남", "chart-2-title": "유류비 비중", "chart-2": "권역\t비중\n강남\t34\n송파\t28\n마포\t22" } }]).deck;
    const [c1, c2] = ["chart-1", "chart-2"].map((n) => els(d).find((e) => e.name === n) as ChartEl);
    const paint = (c: ChartEl) => c.categories.map((_, i) => resolveColor(d.theme, chartPaint(c, d.theme)[0].fill(i)));
    const dimmed = paint(c1).slice(1);
    expect(new Set(dimmed).size).toBe(1);
    expect(paint(c2)).toEqual(c2.categories.map(() => dimmed[0]));
  });
  it("on a dark theme the unlit chart is the lit one's context: no contrast warning, as for its dimmed bars", () => {
    const d = ok(deckFor("noir", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-pair", text: { "chart-1": "권역\t건수\n강남\t42\n송파\t31", "focus-1": "강남", "chart-2": "권역\t비중\n강남\t34\n송파\t28" } }]).deck;
    expect(lintDeck(d).filter((w) => w.rule === "contrast")).toEqual([]);
  });
});

describe("renders after r4: kpi-verdict's note box holds the lines its bullets lay out in", () => {
  // Each bullet fits a line of the 338px a bullet sets its text in (368 less the 30px hanging indent); counted at 94% of
  // the column less 24px (322px), each took two, and the box was laid out for six lines of three.
  it("three one-line bullets: a three-line box", () => {
    const note = "원재료 값은 지난 분기보다 두 배로 늘었다\n객단가가 처음으로 전체의 20%를 넘었다\n배송 매출이 작년보다 크게 두 배로 늘었다";
    const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출", verdict: "3분기 매출 18억 원", chart: "분기\t매출\n1Q\t14\n2Q\t15\n3Q\t18", note } }]).deck;
    const n = named(d, "note")!, r = n.paragraphs[0].runs[0];
    expect(n.paragraphs.map((p) => p.list)).toEqual(["bullet", "bullet", "bullet"]);
    for (const p of n.paragraphs) expect(textLines(p.runs.map((x) => x.text).join(""), r.size!, n.w - 30, (s) => runAdvances({ ...r, size: s }, d.theme))).toBe(1);
    expect(n.h).toBe(Math.ceil(3 * r.size! * n.paragraphs[0].lineHeight!) + 4);
  });
});

describe("renders after r4: kpi-verdict with two series labels both, as the recipe's value labels say", () => {
  // rules.json chart.valueLabels: all = every point, ends = first, last and highlighted. With a prior and a current
  // year only the current (highlighted) series was labelled, so the year-on-year change could not be read off the bars.
  const kpi = (recipe: string) => {
    const d = ok(deckFor("ledger", recipe), [{ op: "insertComponent", slide: 0, component: "kpi-verdict", text: { "metric-label": "분기 매출", verdict: "3분기 매출 18억 원", chart: "분기\t2025\t2026\n1Q\t14\t15\n2Q\t15\t16\n3Q\t16\t18", note: "신규 매장이 매출을 이끌었다" } }]).deck;
    const c = els(d).find((e) => e.type === "chart") as ChartEl;
    return c.series.map((_, j) => c.categories.map((_, i) => valueLabelShown(c, j, i)));
  };
  it("report (all): every bar of both years", () => expect(kpi("report")).toEqual([[true, true, true], [true, true, true]]));
  it("ir (ends): both years at the first and last quarter, the highlighted current year throughout", () => expect(kpi("ir")).toEqual([[true, false, true], [true, true, true]]));
});
