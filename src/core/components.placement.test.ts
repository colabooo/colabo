// Where components and page furniture land: the foot line and its baseline, the live page number, insertComponent's y
// and h, a replace in place, a step run rebuilt, the outline's count of step runs, furniture on a photo slide. Expected
// values are worked out by hand in the comments from type-scale.json (caption: show and talk 16–18px, read 14, Hangul
// line height 1.45) and the foot line of colabo-design (y 664–692). Titles keep their round ids (r3 A1, …).
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type TextEl } from "./model";
import { applyOps } from "./ops";
import { els, named } from "./fixtures/deck";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]);
const run = (e: Element | undefined) => (e as TextEl).paragraphs[0].runs[0];

describe("r3 A1: every foot line fits its box and shares one baseline", () => {
  // 18px × 1.45 = 26.1px: in a 24px box the app's measure (1px slack) overflowed with any Hangul source. A 28px box
  // from y 664 holds it (to 692, the foot line of colabo-design); the slide number sits in the same box, size and face.
  for (const [preset, recipe, size] of [["night", "keynote", 18], ["cobalt", "pitch", 18], ["ledger", "report", 14]] as const) {
    it(`${recipe}: source, footnote and page number at y 664, 28px tall, ${size}px at line height 1.45`, () => {
      const d = ok(deckFor(preset, recipe), [
        { op: "insertComponent", slide: 0, component: "bar-compare", text: { title: "8년이면 두 배", "name-1": "지금", "value-1": "1", "name-2": "8년 뒤", "value-2": "2", source: "자료: 2011~2022년 시민 관측 5만여 건 분석" } },
        { op: "insertComponent", slide: 0, component: "page-furniture", text: { "section-label": "해마다 더 밝게" } },
        { op: "addSlide" },
        { op: "insertComponent", slide: 1, component: "hero-stat", text: { number: "83%", caption: "빛공해가 있는 하늘 아래 사는 세계 인구", footnote: "자료: 세계 빛공해 지도(2016)" } },
      ]);
      for (const [name, slide] of [["source", 0], ["page-number", 0], ["footnote", 1]] as const) {
        const e = named(d, name, slide)!;
        expect([e.y, e.h, run(e).size, e.paragraphs[0].lineHeight], name).toEqual([664, 28, size, 1.45]);
        expect(Math.ceil(size * 1.45)).toBeLessThanOrEqual(e.h + 1);
      }
    });
  }
  it("hero-stat's footnote is flush left at x 80 as every other source (A7), not centred", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "30%", caption: "그냥 버려지는 야외 조명", footnote: "미국 야외 조명 기준 추정치" } }]);
    const f = named(d, "footnote")!;
    expect([f.x, f.w, f.paragraphs[0].align ?? "left"]).toEqual([80, 960, "left"]);
  });
});

describe("r3 A2: the page number is always the live slide number", () => {
  const field = (e: TextEl | undefined) => e?.paragraphs.flatMap((p) => p.runs).filter((r) => r.field === "slideNumber").length;
  for (const c of ["page-furniture", "report-page", "kpi-verdict", "exhibit"]) {
    const base: Record<string, Record<string, string>> = {
      "page-furniture": { "section-label": "현황" },
      "report-page": { title: "4분기 계획", headline: "예약 4.2만 개가 목표" },
      "kpi-verdict": { verdict: "매출 +12.7%", chart: "분기\t매출\n1Q\t10\n2Q\t12" },
      exhibit: { title: "함께 검토한 팀이 절반 시간에 끝냈다", chart: "구분\t시간\n혼자\t9.5\n함께\t4.6" },
    };
    it(`${c}: "#" or "5" in page-number still draws the field; left out it is drawn; "none" leaves it off`, () => {
      for (const given of ["#", "5", undefined]) {
        const d = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: c, text: { ...base[c], ...(given !== undefined && { "page-number": given }) } }]);
        const pn = named(d, "page-number");
        expect(field(pn), `${c} ${given}`).toBe(1);
        // The field's text is the slide's number (ops renumber fields after every op), never the given "#".
        expect(pn!.paragraphs.flatMap((p) => p.runs).map((r) => r.text).join(""), `${c} ${given}`).toBe("1");
      }
      const off = ok(deckFor("ledger", "report"), [{ op: "insertComponent", slide: 0, component: c, text: { ...base[c], "page-number": "none" } }]);
      expect(named(off, "page-number")).toBeUndefined();
    });
  }
});

describe("r3 A3: insertComponent y and h, and moving a component later", () => {
  const C5 = { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "차량당 하루 평균 주행", "metric-3": "1.1억 원", "label-3": "월 유류비 (약)", focus: "3", source: "자료: 한결리빙 물류팀 제공" };
  const title = { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 70, paragraphs: [{ lineHeight: 1.3, runs: [{ text: "개선의 출발점은 정시율·주행거리·유류비", size: 48, font: "heading" }] }] } };
  it("tester C's call (pitch, y 200, h 420): the block hangs from the box's top and stays inside it", () => {
    const r = applyOps(deckFor("cobalt", "pitch"), [title, { op: "insertComponent", slide: 0, component: "metric-grid", y: 200, h: 420, text: C5 }]);
    if (!r.ok) throw new Error(r.message);
    const parts = els(r.deck).filter((e) => e.type !== "group" && e.name !== "source" && e.name !== "title");
    const top = Math.min(...parts.map((e) => e.y)), bottom = Math.max(...parts.map((e) => e.y + e.h));
    // Inside 200–620, hung from its top unless it must drop to reach the balance line (y 504) (r5 W4: not centred).
    expect(top).toBeGreaterThanOrEqual(200);
    expect(bottom).toBeLessThanOrEqual(620);
    expect(top === 200 || Math.abs(bottom - 504) < 8).toBe(true);
    expect(r.notes?.join("\n") ?? "").not.toMatch(/centred in it/);
    expect(named(r.deck, "source")!.y).toBe(664);
  });
  it("y alone moves the body; the source stays on the foot line", () => {
    const d = ok(deckFor("cobalt", "pitch"), [title, { op: "insertComponent", slide: 0, component: "metric-grid", y: 300, text: C5 }]);
    expect(named(d, "rule-1")!.y).toBe(300);
    expect(named(d, "source")!.y).toBe(664);
  });
  it("update {y} with bands stay (the agent's default) leaves the source in its band and says so; bands move takes it along", () => {
    const d = ok(deckFor("cobalt", "pitch"), [title, { op: "insertComponent", slide: 0, component: "metric-grid", text: C5 }]);
    const g = d.slides[0].elements.at(-1)!;
    const stay = applyOps(d, [{ op: "update", target: g.id, props: { y: g.y + 48 }, bands: "stay" }]);
    if (!stay.ok) throw new Error(stay.message);
    expect(named(stay.deck, "source")!.y).toBe(664);
    expect(named(stay.deck, "rule-1")!.y).toBe(g.y + 48);
    expect(stay.notes?.[0]).toMatch(/"source" stayed in its band/);
    const move = ok(d, [{ op: "update", target: g.id, props: { y: g.y + 48 }, bands: "move" }]);
    expect(named(move, "source")!.y).toBe(664 + 48);
    // The editor's drag sends no bands: the whole group moves, as before.
    expect(named(ok(d, [{ op: "update", target: g.id, props: { y: g.y + 48 } }]), "source")!.y).toBe(664 + 48);
  });
  it("closing in a box keeps inside it (it ran 45px past y 620 in pitch)", () => {
    const r = applyOps(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "closing", y: 200, h: 420, text: { message: "김포센터 6주 무료 파일럿, 시작을 승인해 주십시오", "who-1": "승인", "step-1": "파일럿 시작", "when-1": "오늘", "who-2": "연동", "step-2": "WMS API 연동", "when-2": "1–2주차" } }]);
    if (!r.ok) throw new Error(r.message);
    expect(Math.max(...els(r.deck).filter((e) => e.type !== "group").map((e) => e.y + e.h))).toBeLessThanOrEqual(620);
  });
  it("a full-bleed layout ignores y and says so", () => {
    const r = applyOps(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "section-panel", y: 240, text: { title: "지금의 배차" } }]);
    if (!r.ok) throw new Error(r.message);
    expect(named(r.deck, "panel")!.y).toBe(0);
    expect(r.notes?.[0]).toMatch(/fills the slide/);
  });
});

describe("r3 B15: insertComponent replace re-runs a placed component in its place", () => {
  it("adds a slot left out at insert (A: the hero-stat footnote), keeping the words, id, name, z-order, and the slide's other elements", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "add", slide: 0, element: { type: "text", name: "note", x: 80, y: 600, w: 300, h: 30, paragraphs: [{ runs: [{ text: "x" }] }] } },
      { op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "30%", caption: "그냥 버려지는 야외 조명" } }, { op: "reorder", target: "hero-stat", index: 0 }]);
    const g0 = d.slides[0].elements[0];
    const r = applyOps(d, [{ op: "insertComponent", slide: 0, component: "hero-stat", replace: "hero-stat", text: { footnote: "미국 야외 조명 기준 추정치" } }]);
    if (!r.ok) throw new Error(r.message);
    const g = r.deck.slides[0].elements[0];
    expect([g.id, g.name, r.deck.slides[0].elements.length]).toEqual([g0.id, "hero-stat", 2]);
    expect(named(r.deck, "number")!.paragraphs.map((p) => p.runs.map((x) => x.text).join(""))).toEqual(["30%"]);
    expect(named(r.deck, "caption")!.paragraphs[0].runs[0].text).toBe("그냥 버려지는 야외 조명");
    expect(named(r.deck, "footnote")!.paragraphs[0].runs[0].text).toBe("미국 야외 조명 기준 추정치");
    expect(r.notes?.join()).toMatch(/replaced "hero-stat" in place, keeping "number", "caption"/);
  });
  it("adds statement-center's support line (A25) and re-fits; its payoff accent is kept", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "다른 공해와 달리\n불을 끄면 하늘이 돌아온다" } }]);
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "statement-center", replace: "statement-center", text: { support: "바로 그날 밤에" } }]);
    expect(named(r, "claim")!.paragraphs.map((p) => p.runs[0].color ?? "text")).toEqual(["text", "accent1"]);
    expect(named(r, "support")!.paragraphs[0].runs[0].text).toBe("바로 그날 밤에");
  });
  it("a fixed-place component keeps the place it was moved to; a one-op undo step; a name that is not a top-level group fails", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "callout", text: { heading: "배차가 20분이면 끝납니다" } }]);
    const q = d.slides[0].elements[0];
    const moved = ok(d, [{ op: "update", target: q.id, props: { x: q.x + 40, y: q.y + 24 } }]);
    const r = ok(moved, [{ op: "insertComponent", slide: 0, component: "callout", replace: q.id, text: { body: "팀장 두 분의 아침 두 시간이 돌아옵니다" } }]);
    expect([r.slides[0].elements[0].x, r.slides[0].elements[0].y]).toEqual([moved.slides[0].elements[0].x, moved.slides[0].elements[0].y]);
    expect(named(r, "heading")!.paragraphs[0].runs[0].text).toBe("배차가 20분이면 끝납니다");
    const bad = applyOps(d, [{ op: "insertComponent", slide: 0, component: "callout", replace: "heading", text: {} }]);
    expect(bad.ok ? "" : bad.message).toMatch(/must be a group at the top level/);
  });
});

describe("r3 B16: stepRun again on the first slide rebuilds its copies", () => {
  it("tester A's case: a title changed on the first step reaches every copy; the run stays three slides", () => {
    const steps = [1, 2, 3].map((i) => ({ focus: [`num-${i}`, `track-${i}`, `step-${i}`] }));
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "우리 동네에서", "step-1": "바깥 등 살피기", "step-2": "안 쓰는 불 끄기", "step-3": "눈부신 등 알리기" } }, { op: "addSlide" }, { op: "stepRun", slide: 0, steps }]);
    expect(d.slides).toHaveLength(4);
    const edited = ok(d, [{ op: "update", slide: 0, target: "title", props: { text: "오늘 밤 우리 동네에서" } }]);
    const r = applyOps(edited, [{ op: "stepRun", slide: 0, steps }]);
    if (!r.ok) throw new Error(r.message);
    expect(r.deck.slides).toHaveLength(4);
    for (const i of [1, 2]) expect(named(r.deck, "title", i)!.paragraphs[0].runs[0].text).toBe("오늘 밤 우리 동네에서");
    expect(r.deck.slides.filter((s) => s.stepOf === r.deck.slides[0].id)).toHaveLength(2);
    expect(r.notes?.[0]).toMatch(/replaced the 2 copies/);
    // On a copy it says where to run it.
    const onCopy = applyOps(edited, [{ op: "stepRun", slide: 1, steps }]);
    expect(onCopy.ok ? "" : onCopy.message).toMatch(/run stepRun on that first slide/);
  });
});

describe("r3 C19 / C21: outline counts step runs once, aims inside the range, and reports the mix", () => {
  it("tester A's shape: 30 slides with 5 step copies read as 25 for time; 15 minutes ≈ 30–60, aim 38 (24 s), slow end 30", async () => {
    const { paceLine, mixLine } = await import("./outline");
    const d = ok(deckFor("night", "keynote"), [{ op: "setTheme", minutes: 15 }, ...Array.from({ length: 24 }, () => ({ op: "addSlide" }))]);
    // 25 slides; a step run of 6 on slide 2 adds 5 copies → 30 slides, 25 counted.
    const run = ok(d, [{ op: "add", slide: 1, element: { type: "text", name: "item-1", x: 80, y: 200, w: 400, h: 60, paragraphs: [{ runs: [{ text: "a" }] }] } }, { op: "stepRun", slide: 1, steps: Array.from({ length: 6 }, () => ({ focus: ["item-1"] })) }]);
    expect(run.slides).toHaveLength(30);
    // 25 × 15 = 375 s = 6.25 → 6.5 min (half minutes), 25 × 30 = 750 s = 12.5; 900 s / 30 = 30, / 15 = 60, / 24 = 37.5 → 38.
    expect(paceLine(run, [15, 30], 24)).toBe("30 slides, 25 counting each step run once; at 15–30 s a slide about 6.5–12.5 minutes; ≈ 30–60 slides for 15 minutes, aim 38 (24 s a slide; for an audience that needs a slower pace, 30), step runs counted once");
    expect(mixLine(run)).toBe(""); // no component on any slide: nothing classed
  });
  it("the mix: each slide classed by its component, cover and close aside, against the recipe's shares", async () => {
    const { mixLine } = await import("./outline");
    const t = (claim: string) => ({ claim });
    const d = ok(deckFor("night", "keynote"), [...Array.from({ length: 6 }, () => ({ op: "addSlide" })),
      { op: "insertComponent", slide: 0, component: "cover", text: { title: "사라지는 밤" } },
      { op: "insertComponent", slide: 1, component: "statement-center", text: t("밤이 밝아진다") },
      { op: "insertComponent", slide: 2, component: "hero-stat", text: { number: "83%", caption: "빛공해 하늘 아래 사는 인구" } },
      { op: "insertComponent", slide: 3, component: "chart-focus", text: { takeaway: "8년이면 두 배", chart: "시점\t밝기\n지금\t1\n8년 뒤\t2" } },
      { op: "insertComponent", slide: 4, component: "section", text: { title: "둘" } },
      { op: "insertComponent", slide: 5, component: "hero-stat", text: { number: "30%", caption: "버려지는 조명" } },
      { op: "insertComponent", slide: 6, component: "closing-line", text: { line: "불 하나를 꺼 보세요" } }]);
    // Slides 2–6 counted (5): statement 1 (0.20), evidence 3 (0.60), breather 1 (0.20); keynote aims 0.45 / 0.3 / 0.25.
    // r4 (A10): a hero number is evidence, as the metric grid it is the twin of (r3 counted it a statement).
    expect(mixLine(d)).toBe("Mix of 5 slides (cover and close aside, step runs once; ±0.15 is fine): statement 0.20 (aim 0.45): statement-center; evidence 0.60 (aim 0.3): hero-stat ×2, chart-focus; breather 0.20 (aim 0.25): section");
  });
});

describe("r3: page furniture on a slide with a photo", () => {
  it("with no room beside the photo (a portrait on the left, a full-bleed photo) the section label is left as it is", async () => {
    const { putAsset } = await import("./assets");
    const id = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    const furniture = { op: "insertComponent", slide: 0, component: "page-furniture", text: { "section-label": "한결리빙 배송의 오늘" } };
    const portrait = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "quote-portrait", text: { "quote-text": "배차가 20분이면 끝납니다", attribution: "물류팀장" }, images: { photo: id } }, furniture]);
    // It was squeezed to 80px at x 80 (and wrapped, and the fit pass said to shorten it); it keeps its place and its width (760px since r6: the one head band).
    expect([named(portrait, "section-label")!.x, named(portrait, "section-label")!.w]).toEqual([80, 760]);
    const bleed = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "불을 끄면 하늘이 돌아온다" }, images: { image: id } }, furniture]);
    expect([named(bleed, "section-label")!.x, named(bleed, "section-label")!.w]).toEqual([80, 760]);
  });
});

describe("matrix-2x2: an item label never crosses the x-axis, flips off the y-axis when it can (legacy sweep, slide 25)", () => {
  const fill = { "x-label": "한결리빙 배송의 오늘", "y-label": "한결리빙 배송의 오늘", q1: "주문 데이터 연동", q2: "자동 배차·경로", q3: "기사 앱 전송", q4: "실시간 관제", "us-label": "주문 데이터 연동", "item-1-label": "주문 데이터 연동", "item-2-label": "자동 배차·경로", "item-3-label": "기사 앱 전송", title: "아침 배차 2시간을 20분으로 줄입니다" };
  const at = (preset: string, recipe: string) => ok(deckFor(preset, recipe), [{ op: "insertComponent", slide: 0, component: "matrix-2x2", text: fill }]);
  for (const [preset, recipe] of [["ledger", "report"], ["cobalt", "pitch"], ["night", "keynote"]] as const) {
    it(`${recipe}: each item label 8px clear of the x-axis and inside the plot`, () => {
      const d = at(preset, recipe), xa = named(d, "x-axis")!, ya = named(d, "y-axis")!;
      for (const i of [1, 2, 3]) {
        const l = named(d, `item-${i}-label`)!;
        expect(l.y + l.h <= xa.y - 8 || l.y >= xa.y + 8, `item-${i} vs x-axis`).toBe(true);
        expect(l.x >= xa.x && l.x + l.w <= xa.x + xa.w && l.y >= ya.y && l.y + l.h <= ya.y + ya.h, `item-${i} in the plot`).toBe(true);
      }
    });
  }
  it("report: item-1 set above the axis, item-2 flipped left of its dot, item-3 and us-label as before", () => {
    const d = at("ledger", "report"), box = (n: string) => { const e = named(d, n)!; return [e.x, e.y, e.w, e.h]; };
    // The title fits under y 168, so the axes keep their places: x-axis at y 404, y-axis at x 640. An item label's box
    // holds two lines of the report body role (20px): 2 × 20 × 1.55 = 62, + 4 = 66.
    // item-1's dot (16px at 320, 394) has its centre at 402, over the axis: its label (x 320 + 32 = 352) ends 8px over
    // it, at 396, so its top is 396 − 66 = 330 (no "us" top within 6px: the dot's 316, its label's 316).
    expect(box("item-1")).toEqual([320, 394, 16, 16]);
    expect(box("item-1-label")).toEqual([352, 330, 200, 66]);
    // item-2 (dot at 440, 548) beside it at 472..672 crosses the y-axis; on the left, 440 − 16 − 200 = 224..424 at
    // y 556 − 33 = 523..589 is in the plot and clear of q3 (160..400, from 640 − 35 = 605): flipped, right-aligned.
    expect(box("item-2-label")).toEqual([224, 523, 200, 66]);
    expect(named(d, "item-2-label")!.paragraphs[0].align).toBe("right");
    // item-3 (dot at 660, 480): 692..892 at 488 − 33 = 455 crosses neither axis; us-label as the layout set it.
    expect(box("item-3-label")).toEqual([692, 455, 200, 66]);
    expect(box("us-label")).toEqual([836, 316, 300, 35]);
  });
  it("keynote: item-2's flipped box would overlap q3, so it stays beside its dot", () => {
    // Keynote line2 is 97: item-2's label spans 556 ± 48.5 → 507..604; q3 starts at 640 − 51 = 589 and spans x 160..400,
    // which the flipped box (224..424) overlaps. It stays at 440 + 32 = 472, left-aligned.
    const l = named(at("night", "keynote"), "item-2-label")!;
    expect([l.x, l.paragraphs[0].align ?? "left"]).toEqual([472, "left"]);
  });
});
