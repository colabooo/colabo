// Round r3 (tester A: a 15-minute science talk, keynote / night; tester C: a 30-minute B2B proposal, pitch / cobalt).
// Expected values are worked out by hand in the comments from type-scale.json (caption: show and talk 16–18px, read 14,
// Hangul line height 1.45) and the foot line of colabo-design (y 664–692).
import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Element, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { lintDeck } from "../lint/rules";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r.deck; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]);
const els = (d: Deck, slide = 0) => walk(d.slides[slide].elements).map((n) => n.el);
const named = (d: Deck, name: string, slide = 0) => els(d, slide).find((e) => e.name === name) as TextEl | undefined;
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

describe("r3 A6: focus-list without a figure starts at the margin when it reaches across", () => {
  it("tester A's four lines (keynote): x 80, not 216; a short list stays optically centred", () => {
    const items = { "item-1": "아래로만 비추는 갓 씌운 등", "item-2": "따뜻한 색, 3000K 이하", "item-3": "필요한 만큼만 밝게", "item-4": "필요한 시간에만 켜기", focus: "1" };
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "focus-list", text: items }]);
    for (const i of [1, 2, 3, 4]) expect(named(d, `item-${i}`)!.x).toBe(80);
    // "주문 연동" … at the statement size end near x 600 from the margin, short of 55% of 1280 (704): centred on the slide.
    const short = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "focus-list", text: { "item-1": "주문 데이터 연동", "item-2": "자동 배차·경로", "item-3": "기사 앱 전송", "item-4": "실시간 관제" } }]);
    expect(named(short, "item-1")!.x).toBeGreaterThan(80);
  });
});

describe("r3 A10: team-list takes the six people layouts.md documents", () => {
  it("name-4..6 insert (two rows of three), no longer 'has no text slot'", () => {
    const text = Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((i) => [[`name-${i}`, `이름 ${i} · 역할`], [`credential-${i}`, "물류 스타트업 7년"]]));
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "team-list", text }]);
    const ys = [1, 2, 3, 4, 5, 6].map((i) => named(d, `name-${i}`)!.y);
    expect(new Set(ys.slice(0, 3)).size).toBe(1);
    expect(ys[3]).toBeGreaterThan(ys[0]);
  });
});

describe("r3 B11: a content title over a row of parallel items is a legitimate structure (lint)", () => {
  const steps = { "step-1": "바깥 등 살피기", "step-2": "안 쓰는 불 끄기", "step-3": "눈부신 등 알리기" };
  const titled = (size: number) => ({ op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 72, paragraphs: [{ lineHeight: 1.3, runs: [{ text: "우리 동네에서", size, font: "heading" }] }] } });
  const hierarchy = (d: Deck) => lintDeck(d).filter((w) => /^(weak-hierarchy|focal-size)$/.test(w.rule)).map((w) => `${d.slides.findIndex((s) => s.id === w.slide) + 1}: ${w.rule} ${w.message.slice(0, 60)}`);
  for (const size of [52, 32]) it(`keynote: a ${size}px title over a process and its step run raises nothing`, () => {
    // Tester A: 52px over 48px names drew "1.08×" on the step slides (the other steps dimmed, so the lit one stood alone),
    // 32px "1.5×" the other way round. Three steps are one row: its lit step is not a level under the title.
    const d = ok(deckFor("night", "keynote"), [{ op: "addSlide" }, titled(size), { op: "insertComponent", slide: 0, component: "process", text: steps }, { op: "addSlide" }]);
    const run = ok(d, [{ op: "stepRun", slide: 0, steps: [1, 2, 3].map((i) => ({ focus: [`num-${i}`, `track-${i}`, `step-${i}`] })) }]);
    // The run dims the other steps on every slide (opacity at most emphasis.dimOpacity.max).
    expect(walk(run.slides[1].elements).find((n) => n.el.name === "step-1")!.el.opacity).toBeLessThan(0.5);
    expect(hierarchy(run)).toEqual([]);
  });
  it("with no title the same row raises nothing either (it already passed; now for the same reason)", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "addSlide" }, { op: "insertComponent", slide: 0, component: "process", text: steps }, { op: "addSlide" }]);
    expect(hierarchy(d)).toEqual([]);
  });
});

describe("r3 B11: row layouts take their own title and fill the stage below it", () => {
  it("keynote process with a title: title 52px at y 64, numerals at most 1.6× the names, the row reaching the balance line", () => {
    // Title: show Hangul title role 44–52, one line → 52 × 1.3 = 67.6 → 68 + 4 = 72 tall. Names 48 on one line in 352px;
    // their numerals round(48 × 1.5 / 8) × 8 = 72. r5 W4 (A26): numerals grown to the display role's largest (120)
    // outweighed the three actions, so they stay counters (at most 1.6× the names); r6 (A21–24): the row filled too little
    // of the stage, so the steps go down it, the last past the balance line (y 504).
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { title: "우리 동네에서", "step-1": "바깥 등 살피기", "step-2": "안 쓰는 불 끄기", "step-3": "눈부신 등 알리기" } }]);
    const t = named(d, "title")!;
    expect([t.y, t.h, run(t).size]).toEqual([64, 72, 52]);
    expect(run(named(d, "num-1")).size).toBeLessThanOrEqual(1.6 * run(named(d, "step-1")).size!);
    const step = named(d, "step-3")!;
    expect(step.y + step.h).toBeGreaterThanOrEqual(504);
    expect(named(d, "num-1")!.y).toBeGreaterThanOrEqual(64 + 72 + 32);
  });
  for (const c of ["metric-grid", "timeline-years", "focus-list"]) it(`${c} draws the title it is given at y 64 and its block under it`, () => {
    const text: Record<string, Record<string, string>> = {
      "metric-grid": { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "주행", "metric-3": "1.1억 원", "label-3": "유류비" },
      "timeline-years": { "year-1": "1–2주", "event-1": "연동", "year-2": "3–6주", "event-2": "파일럿", "year-3": "7–8주", "event-3": "평가" },
      "focus-list": { "item-1": "아래로만 비추는 갓 씌운 등", "item-2": "따뜻한 색, 3000K 이하", "item-3": "필요한 만큼만 밝게" },
    };
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: c, text: { title: "개선의 출발점은 정시율·주행거리·유류비", ...text[c] } }]);
    const t = named(d, "title")!;
    expect(t.y).toBe(64);
    const rest = els(d).filter((e) => e.type !== "group" && e.name !== "title" && e.name !== "source");
    expect(Math.min(...rest.map((e) => e.y))).toBeGreaterThanOrEqual(t.y + t.h);
  });
});

describe("r3 B12: one role at one size across slides", () => {
  const C5 = { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "차량당 하루 평균 주행", "metric-3": "1.1억 원", "label-3": "월 유류비 (약)" };
  const C12 = { "metric-1": "12명", "label-1": "물류 스타트업 출신 팀", "metric-2": "31곳", "label-2": "고객사", "metric-3": "94%", "label-3": "재계약률" };
  const deck3 = (size?: string) => ok(deckFor("cobalt", "pitch"), [{ op: "addSlide" }, { op: "addSlide" },
    { op: "insertComponent", slide: 0, component: "metric-grid", text: C5 },
    { op: "insertComponent", slide: 1, component: "metric-grid", text: { ...C12, ...(size && { size }) } },
    { op: "insertComponent", slide: 2, component: "metric-grid-2", text: { "metric-1": "87%", "label-1": "지금", "metric-2": "94%", "label-2": "도입 후", ...(size && { size }) } }]);
  const sizes = (d: Deck) => [0, 1, 2].map((i) => run(named(d, "metric-1", i)).size);
  it("tester C's grids set their numbers as large as each allows; lint warns (not info) and names the tightest size", () => {
    // r5 C5: a later insert is held at the size the role has in the deck; a size above what fits lets each set its own.
    const d = deck3("999"), [a, b] = sizes(d) as number[];
    expect(b).toBeGreaterThan(a * 1.1);
    const w = lintDeck(d).filter((x) => x.rule === "role-size");
    // r5 B14: one finding on each slide that is off (2 and 3), none on slide 1.
    expect(w.map((x) => d.slides.findIndex((s) => s.id === x.slide))).toEqual([1, 2]);
    expect(w[0].message).toMatch(new RegExp(`^metric-grid "metric-#" is ${b}px here and ${a}px on slide 1.*hold it at one size \\(the tightest is ${a}px, slide 1\\): re-run it with "size":"${a}"`));
  });
  it("size caps the numbers: the same deck held at the tightest slide's size reads as one, and lint is quiet", () => {
    const a = sizes(deck3())[0]!, d = deck3(String(a));
    expect(sizes(d)).toEqual([a, a, a]);
    expect(lintDeck(d).filter((x) => x.rule === "role-size")).toEqual([]);
  });
  it("size caps hero-stat's number and a statement's claim", () => {
    const h = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "hero-stat", text: { number: "30%", caption: "버려지는 조명", size: "160" } }]);
    expect(run(named(h, "number")).size).toBe(160);
    const s = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "불을 끄면\n하늘이 돌아온다", size: "64" } }]);
    expect(run(named(s, "claim")).size).toBe(64);
  });
});

describe("r3 B14: statement-center's accent, and where statements centre", () => {
  const claim = "다른 공해와 달리\n불을 끄면 하늘이 돌아온다";
  const colours = (d: Deck) => named(d, "claim")!.paragraphs.map((p) => p.runs[0].color ?? "text");
  it("default: the second line in the accent; accent 0 none, accent 1 the first", () => {
    const at = (accent?: string) => colours(ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim, ...(accent !== undefined && { accent }) } }]));
    expect(at()).toEqual(["text", "accent1"]);
    expect(at("0")).toEqual(["text", "text"]);
    expect(at("none")).toEqual(["text", "text"]);
    expect(at("1")).toEqual(["accent1", "text"]);
  });
  it("a short statement is centred in a pitch deck too (the skill now says so), a long one left", () => {
    const d = (c: string) => named(ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "statement", text: { claim: c } }]), "claim")!.paragraphs[0].align;
    expect(d("차량 64대가 하루 3,200건을 배송합니다")).toBe("center");
    expect(d("팀장 두 분이 매일 아침 엑셀로 두 시간씩 배차를 짜고 늦은 배송은 전화로 따로 알립니다") ?? "left").toBe("left");
  });
});

describe("r3 B13: charts on a stage or a TV", () => {
  const chart = (d: Deck) => els(d).find((e) => e.type === "chart") as import("./model").ChartEl;
  it("C16 (pitch): two bars read at 28px (r7 C10: a step over the talk reading floor), both labelled, no unlabelled grid", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { chart: "구분\t정시 배송률\n지금\t87\n도입 후 (예상)\t94", takeaway: "고객 3곳 평균 개선 폭 +7%p를 적용한 예상치", source: "자료: 한결리빙 물류팀 제공" } }]);
    const c = chart(d);
    expect([c.fontSize, c.labels, c.axis]).toEqual([28, true, "none"]);
  });
  it("A11 (keynote): three bars all labelled at 36px (r7 C10: a step over the show reading floor); an added chart of six keeps the recipe's focus labels", () => {
    const d = ok(deckFor("night", "keynote"), [{ op: "insertComponent", slide: 0, component: "chart-focus", text: { chart: "시점\t밝기\n지금\t1\n8년 뒤\t2\n16년 뒤\t4", takeaway: "8년이면 두 배" } }]);
    expect([chart(d).fontSize, chart(d).labels, chart(d).axis]).toEqual([36, true, "none"]);
    const six = ok(deckFor("night", "keynote"), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["a", "b", "c", "d", "e", "f"], series: [{ name: "x", values: [1, 2, 3, 4, 5, 6] }] } }]);
    expect([chart(six).labels, chart(six).fontSize]).toEqual(["focus", 28]);
  });
  it("lint chart-axis agrees: a labelled few-bar pitch chart without a grid raises nothing", () => {
    const d = ok(deckFor("cobalt", "pitch"), [{ op: "add", slide: 0, element: { type: "chart", kind: "bar", categories: ["지금", "도입 후"], series: [{ name: "정시율", values: [87, 94] }] } }]);
    expect(chart(d).axis).toBe("none");
    expect(lintDeck(d).filter((w) => w.rule === "chart-axis")).toEqual([]);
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
