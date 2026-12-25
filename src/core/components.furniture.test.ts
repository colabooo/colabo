// @vitest-environment happy-dom
// Page furniture and the head of a page: the head band, a cover's label and presenter, exhibit's label and head band,
// furniture over a section's pages, every body layout's title and its box. Titles keep their round and item ids (r4 B8,
// r10 M2, …): item numbers are the friction logs' and the reviews'. Examples from r5 on are from other trades (a clinic
// network, a ferry line, a city library, a hospital), never the test briefs; r4's follow its testers' decks (a keynote
// on light pollution, a quarterly report, a sales proposal).
import { describe, expect, it } from "vitest";
import { getAsset } from "./assets";
import { slotOf, type Deck, type Element, type TextEl, type GroupEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, deckFor, els, named, notes, lint, ins } from "./fixtures/deck";
import { lintDeck } from "../lint/rules";
import { decodeDeck, encodeDeck } from "./file";

const textOf = (e: Element | undefined) => (e?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const group = (d: Deck, name: string, slide = 0) => d.slides[slide].elements.find((e) => e.name === name) as GroupEl;
const part = (g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as TextEl | undefined;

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

describe("r6 item 7: one head band per deck", () => {
  const band = (d: Deck, slide: number) => ["section-label", "deck-name"].map((n) => { const e = named(d, n, slide)!; const r = e.paragraphs[0].runs[0]; return { n, x: e.x, y: e.y, w: e.w, h: e.h, weight: r.weight, color: r.color, size: r.size, align: e.paragraphs[0].align }; });
  it("page-furniture draws the head band report-page draws (B5): same places, weights and colours", () => {
    const d = ok(deckFor("ledger", "report"), [
      { op: "insertComponent", slide: 0, component: "report-page", text: { title: "분원별 실적", headline: "세 분원 모두 늘었습니다", body: "강남 +12%\n분당 +9%", "section-label": "01 실적", "deck-name": "치과 그룹 3분기 리뷰", source: "자료: 진료 집계" } },
      { op: "addSlide", index: 1 },
      { op: "insertComponent", slide: 1, component: "chart-pair", text: { "chart-1": "구분\t값\n강남\t3\n분당\t5", "chart-2": "구분\t값\n초진\t4\n재진\t6" } },
      { op: "insertComponent", slide: 1, component: "page-furniture", text: { "section-label": "01 실적", "deck-name": "치과 그룹 3분기 리뷰" } },
    ]).deck;
    expect(band(d, 1)).toEqual(band(d, 0));
  });
});

describe("r9 more: exhibit carries a read deck's section label (B10)", () => {
  const X = { title: "분관 개관이 방문 증가의 대부분을 만들었음(+4.4만 명)", "chart-title": "분관별 방문 증가", unit: "만 명", chart: "분관\t증가\n본관\t0.9\n동부\t2.6", source: "자료: 집계" };
  it("at the report page's place, the figure label after it, one page number; without one as before", () => {
    const page = ok(deckFor("ledger", "report"), [ins(0, "report-page", { title: "이용", headline: "방문이 늘어남", "section-label": "01 실적", "deck-name": "3분기 리뷰" })]).deck;
    const d = ok(deckFor("ledger", "report"), [ins(0, "exhibit", { ...X, "section-label": "01 실적", "deck-name": "3분기 리뷰" })]).deck;
    const at = (x: Deck, n: string) => { const e = els(x).find((k) => k.name === n)!; return [e.x, e.y]; };
    for (const n of ["section-label", "deck-name", "page-number"]) expect(at(d, n), n).toEqual(at(page, n));
    const s = els(d).find((e) => e.name === "section-label")!, l = els(d).find((e) => e.name === "exhibit-label")!;
    expect(l.x).toBeGreaterThanOrEqual(s.x + s.w + 16);
    expect(els(d).filter((e) => e.name === "page-number")).toHaveLength(1);
    expect(lint(d, "furniture-mismatch")).toEqual([]);
    const none = ok(deckFor("ledger", "report"), [ins(0, "exhibit", X)]).deck;
    expect(els(none).map((e) => e.name)).not.toContain("section-label");
    expect(at(none, "exhibit-label")[0]).toBe(80);
  });
});

describe("r9 more: page furniture on a section's pages in one op (C5)", () => {
  const deck = () => ok(deckFor("forest", "pitch"), [{ op: "addSlide" }, { op: "addSlide" }, { op: "addSlide" }]).deck;
  it("puts the same one on each slide named, once, with its live number; a slide that has one is left and said", () => {
    const d = ok(deck(), [ins(2, "page-furniture", { "section-label": "손으로" })]).deck;
    const r = ok(d, [ins(1, "page-furniture", { "section-label": "01 오늘" }, { slides: [1, 2, d.slides[3].id] })]);
    expect(r.deck.slides.map((s) => s.elements.length)).toEqual([0, 1, 1, 1]);
    expect([1, 3].map((i) => textOf(els(r.deck, i).find((e) => e.name === "section-label")))).toEqual(["01 오늘", "01 오늘"]);
    expect([1, 3].map((i) => textOf(els(r.deck, i).find((e) => e.name === "page-number")))).toEqual(["2", "4"]);
    expect(textOf(els(r.deck, 2).find((e) => e.name === "section-label"))).toBe("손으로");
    expect(notes(r)).toMatch(/slide 3 \(index 2\) has one already/);
    expect(r.created).toHaveLength(2);
  });
  it("is for furniture only, and an unknown slide fails the whole op", () => {
    expect(applyOps(deck(), [ins(0, "statement", { claim: "한 문장" }, { slides: [1] })]).ok).toBe(false);
    const d = deck();
    expect(applyOps(d, [ins(0, "page-furniture", { "section-label": "x" }, { slides: [9] })]).ok).toBe(false);
  });
});

describe("r9 6f: a cover says who presents it once", () => {
  const cover = (label: string, meta: string) => ok(deckFor("ledger", "report"), [ins(0, "cover", { label, title: "3분기 운영 리뷰", "meta-left": meta, "meta-right": "2026년 11월" })]);
  it("the same words in the label and the meta row are drawn once, and the result says what each is for", () => {
    const r = cover("한빛도서관", "한빛도서관");
    expect(els(r.deck).filter((e) => textOf(e) === "한빛도서관").map((e) => e.name)).toEqual(["meta-left"]);
    expect(notes(r)).toMatch(/drawn once, in the meta row/);
  });
  it("different words are both drawn", () => {
    const r = cover("운영위원회 사전 자료", "한빛도서관");
    expect(els(r.deck).map((e) => e.name)).toContain("label");
    expect(notes(r)).not.toMatch(/drawn once/);
  });
});

describe("r9 6: component defects", () => {
  it("image-full: the credit on one line at its own width, the caption the rest, never over each other", () => {
    for (const caption of ["새벽 능선에서 본 은하수", "새벽 능선에서 본 은하수와 계곡 아래 마을의 불빛이 만나는 자리, 여름"]) {
      const d = ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption, credit: "사진: 미국 국립공원관리청(NPS), 퍼블릭 도메인" })]).deck;
      const c = els(d).find((e) => e.name === "caption")!, l = els(d).find((e) => e.name === "label")!;
      expect(l.w).toBeGreaterThan(340);
      expect(c.x + c.w).toBeLessThanOrEqual(l.x - 24);
      expect(l.x + l.w).toBe(1200);
    }
    const none = ok(deckFor("daylight", "keynote"), [ins(0, "image-full", { caption: "능선" })]).deck;
    expect(els(none).find((e) => e.name === "caption")!.w).toBe(1120);
  });
  it("metric labels: the first line names the number alike, with one line or two", () => {
    const look = (label: string) => { const d = ok(deckFor("forest", "pitch"), [ins(0, "metric-grid", { "metric-1": "82%", "label-1": label, "metric-2": "24분", "label-2": label })]).deck; const r = els(d).find((e) => e.name === "label-1")!.paragraphs![0].runs[0]; return [r.color, r.weight]; };
    expect(look("예약 이행률")).toEqual(look("예약 이행률\n100건 중 18건 취소"));
    expect(look("예약 이행률")).toEqual(["text", 600]);
  });
  it("kpi-verdict: the unit line and chart start under the head, not at a fixed y", () => {
    const at = (verdict: string) => { const d = ok(deckFor("ledger", "report"), [ins(0, "kpi-verdict", { "metric-label": "방문", verdict, unit: "단위: 만 명", chart: "분기\t방문\n1Q\t35.1\n2Q\t39.4" })]).deck; const v = els(d).find((e) => e.name === "verdict")!, u = els(d).find((e) => e.name === "unit")!; return { gap: u.y - (v.y + v.h), end: ((c) => c.y + c.h)(els(d).find((e) => e.name === "chart")!) }; };
    for (const v of ["3분기 방문 41.2만 명", "3분기 방문 41.2만 명, 최근 5개 분기 중 최대이며 분관 두 곳의 개관이 늘어난 방문의 대부분을 만들었고 본관은 지난해와 비슷한 수준을 지킴"]) {
      expect(at(v).gap).toBeGreaterThanOrEqual(24);
      expect(at(v).gap).toBeLessThanOrEqual(40);
      expect(at(v).end).toBe(640);
    }
  });
});

describe("r10 m4: a cover's label left off as the same words as its meta row comes back when they differ", () => {
  const ORG = "한빛 도서관", C = { label: ORG, title: "2026 이용 리뷰", "meta-left": ORG, "meta-right": "2026.11" };
  const made = (id = "cover", recipe = "report") => ok(deckFor("ledger", recipe), [ins(0, id, C)]).deck;
  const drawn = (d: Deck) => els(d).filter((e) => textOf(e) === ORG).map((e) => slotOf(e));
  for (const recipe of ["report", "pitch"]) it(`${recipe}: a new meta row draws the label again`, () => {
    const d = made("cover", recipe);
    expect(drawn(d)).toEqual(["meta-left"]);
    const r = ok(d, [ins(0, "cover", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]);
    expect(drawn(r.deck)).toEqual(["label"]);
    expect(notes(r)).toMatch(/keeping[^;]*"label"/);
  });
  it("after re-runs that change nothing, a save, and a meta row edited or deleted by hand", () => {
    let d = made();
    for (let i = 0; i < 2; i++) { const r = ok(d, [ins(0, "cover", undefined, { replace: "cover" })]); expect(drawn(r.deck)).toEqual(["meta-left"]); expect(notes(r)).toMatch(/drawn once/); d = decodeDeck(encodeDeck(r.deck, getAsset)).deck; }
    const edited = ok(d, [{ op: "update", slide: 0, target: "meta-left", props: { text: "기획팀 김하늘" } }, ins(0, "cover", { title: "2026 이용 리뷰와 계획" }, { replace: "cover" })]).deck;
    expect(drawn(edited)).toEqual(["label"]);
    expect(drawn(ok(d, [{ op: "delete", slide: 0, target: "meta-left" }, ins(0, "cover", undefined, { replace: "cover" })]).deck)).toEqual(["label"]);
    expect(drawn(ok(d, [ins(0, "cover", { "meta-left": "none" }, { replace: "cover" })]).deck)).toEqual(["label"]);
  });
  it("a label drawn again is the deck's own words from then on: edited or deleted by hand it stays so", () => {
    const d = ok(made(), [ins(0, "cover", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]).deck;
    expect(group(d, "cover").component!.options).not.toHaveProperty("label");
    expect(drawn(ok(d, [{ op: "delete", slide: 0, target: "label" }, ins(0, "cover", undefined, { replace: "cover" })]).deck)).toEqual([]);
    const own = ok(d, [{ op: "update", slide: 0, target: "label", props: { text: "정기 보고" } }, ins(0, "cover", undefined, { replace: "cover" })]).deck;
    expect(els(own).some((e) => textOf(e) === "정기 보고")).toBe(true);
    expect(drawn(own)).toEqual([]);
  });
  it("a label given in the call, or turned off, wins over the one left off", () => {
    expect(drawn(ok(made(), [ins(0, "cover", { label: "정기 보고", "meta-left": "기획팀" }, { replace: "cover" })]).deck)).toEqual([]);
    const off = ok(made(), [ins(0, "cover", { label: "none" }, { replace: "cover" })]).deck;
    expect(drawn(ok(off, [ins(0, "cover", { "meta-left": "기획팀" }, { replace: "cover" })]).deck)).toEqual([]);
  });
  it("replaced by the other cover, the words come along", () => {
    const d = ok(made(), [ins(0, "cover-image", { "meta-left": "기획팀 김하늘" }, { replace: "cover" })]).deck;
    expect(drawn(d)).toEqual(["label"]);
    expect(drawn(ok(made(), [ins(0, "cover-image", undefined, { replace: "cover" })]).deck)).toEqual(["meta-left"]);
  });
});

describe("r10 m7: exhibit's head band holds its own parts apart", () => {
  const E = { title: "분관 예약이 본관보다 빨리 늘었습니다", "chart-title": "분기별 예약", unit: "건", chart: "\t본관\n1분기\t900\n2분기\t1000", source: "자료: 도서관 집계" };
  const LONG = "02 이용 현황과 다음 분기 계획, 그리고 지점별 예약 이행률의 변화", DECK = "한빛 도서관 2026 이용 현황 리뷰 및 내년 계획";
  const band = (text: Record<string, string>) => { const d = ok(deckFor("ledger", "report"), [ins(0, "exhibit", { ...E, ...text })]).deck, g = group(d, "exhibit"); return { d, sec: part(g, "section-label"), fig: part(g, "exhibit-label")!, deck: part(g, "deck-name") }; };
  for (const sec of ["", "02 이용", "02 이용 현황과 다음 분기 계획", LONG, `${LONG} ${LONG}`]) for (const deck of ["", "이용 리뷰", DECK]) for (const fig of ["", "그림 12", "그림 12. 부록의 표 3을 다시 그림"])
    it(`section ${sec.length}, deck name ${deck.length}, figure label ${fig.length} characters`, () => {
      const b = band({ ...(sec && { "section-label": sec }), ...(deck && { "deck-name": deck }), ...(fig && { "exhibit-label": fig }) });
      expect(lint(b.d, "text-overlap")).toEqual([]);
      const parts = [b.sec, b.fig, b.deck].filter((e): e is TextEl => !!e);
      for (let i = 1; i < parts.length; i++) expect(parts[i].x - (parts[i - 1].x + parts[i - 1].w)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...parts.map((e) => e.x + e.w))).toBeLessThanOrEqual(1200);
      // The figure label has room for its words (14px bold Hangul is about 14px a character), and starts by the section's.
      expect(b.fig.w).toBeGreaterThanOrEqual(Math.min(400, (fig || "그림 1").length * 10));
    });
  it("a section label a report page holds on one line has the room here too, and a short one keeps the figure label beside it", () => {
    // Measured in the app: 354px of ink (the width it had was capped at 360). The figure label follows it, not 160px on.
    const a = band({ "section-label": LONG, "deck-name": DECK });
    expect(a.sec!.w).toBeGreaterThan(366);
    expect(a.fig.x).toBeLessThan(80 + 354 + 24 + 60);
    expect(band({ "section-label": `${LONG}, 지점 별첨`, "deck-name": DECK }).sec!.w).toBeGreaterThan(440);
    const b = band({ "section-label": "02 이용", "deck-name": DECK });
    expect(b.fig.x).toBeLessThan(170);
    // Measured in the app: at 41px it wrapped. A number before words is no figure with a unit at half size.
    expect(b.sec!.w).toBeGreaterThanOrEqual(52);
    const w = (t: string) => band({ "section-label": t }).sec!.w;
    expect(w("02 이용 현황") - w("가나 이용 현황")).toBeGreaterThan(-20);
    expect(w("02 이용 현황")).toBeGreaterThan(84);
    // Latin is drawn in the label's mono face, which is wider.
    expect(band({ "section-label": "Section 2. Use of the branches, next quarter" }).sec!.w).toBeGreaterThan(340);
  });
});
