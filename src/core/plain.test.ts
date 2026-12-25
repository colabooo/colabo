// The house style (theme and recipe plain, the plain-* layouts) against the owner's signed-off deck
// (src/lint/fixtures/house-good.json): a deck built from the nine layouts lints clean in recipe plain, draws no lines, boxes or
// small text, and lands where the reference put the same content.
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { lintDeck } from "../lint/rules";
import { putAsset } from "./assets";
import { DeckSchema, type Deck, type Element, type ShapeEl, type Slide, type TextEl } from "./model";
import { applyOps } from "./ops";
import { DEFAULT_THEME, startingDeck } from "./themes";
import { leaves } from "./tree";
import { orphaned } from "./components/plain";
import { ARCH, TREE } from "./fixtures/diagrams";
import { faceOf, textLines, width, wrapWords } from "./components/type";

const house = JSON.parse(readFileSync(new URL("../lint/fixtures/house-good.json", import.meta.url), "utf8")) as Deck;
const ref = (n: number) => leaves(house.slides[n - 1]);
const refEl = (n: number, name: string) => ref(n).find((e) => e.name === name)!;
const words = (e: Element) => (e as TextEl).paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const said = (n: number, name: string) => words(refEl(n, name));
/** The first `k` lines of a reference text (a slide of the plain recipe keeps to 30 words). */
const first = (n: number, name: string, k: number) => said(n, name).split("\n").slice(0, k).join("\n");

/** A grey PNG of w × h (stored blocks: no image library in the tests). */
function png(w: number, h: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3, 0x99); row[0] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))]));
}

let photo = "";
beforeAll(async () => { photo = await putAsset(png(1424, 960)); });

const insert = (slide: number, component: string, text: Record<string, string>, images?: Record<string, string>) => ({ op: "insertComponent", slide, component, text, ...(images && { images }) });
/** The 12-slide deck from the nine layouts, its words from the reference deck; each slide's sources in its notes. */
function houseDeck(): Deck {
  const d = startingDeck();
  const notes = (n: number) => house.slides[n - 1].notes;
  const ops: unknown[] = [];
  const slides: [string, Record<string, string>, number, Record<string, string>?][] = [
    ["plain-cover", { title: said(1, "cover-title"), subtitle: said(1, "cover-sub"), meta: said(1, "cover-meta") }, 1],
    ["plain-list", { title: said(26, "title"), explain: said(26, "explain"), "item-1": `${said(26, "i1-head")}\n${said(26, "i1-desc")}`, "item-2": `${said(26, "i2-head")}\n${said(26, "i2-desc")}` }, 26],
    ["plain-numbers", { title: said(6, "title"), explain: said(6, "explain"), "metric-1": "203.3만", "label-1": said(6, "m-1-label"), "metric-2": "63.1만", "label-2": said(6, "m-2-label"), "metric-3": "31.0%", "label-3": said(6, "m-3-label"), focus: "3" }, 6],
    ["plain-numbers", { title: "문제가\n어려워질수록", explain: said(16, "explain"), "metric-1": "40.0%", "label-1": said(16, "p2-sub") }, 16],
    ["plain-numbers", { title: said(7, "title"), explain: said(7, "explain"), ...Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`metric-${i}`, said(7, `n-${i}`)], [`label-${i}`, first(7, `n-${i}-label`, 1)]])) }, 7],
    ["plain-bars", { title: "문제가\n어려워질수록", note: said(15, "title-desc"), explain: said(15, "explain"), bars: [1, 2, 3, 4, 5].map((i) => `${said(15, `p1-bar-${i}-label`)}\t${said(15, `p1-bar-${i}-value`)}`).join("\n"), highlight: "3" }, 15],
    ["plain-table", { title: said(20, "title"), explain: said(20, "explain"), table: ["과제\t에이닷올\t톡톡박사\t이음큐브", ...[1, 2, 3].map((r) => [said(20, `r${r}-task`), ...[1, 2, 3].map((c) => said(20, `r${r}-c${c}`).split("\n")[0])].join("\t"))].join("\n") }, 20],
    ["plain-statement", { claim: said(10, "quote"), by: said(10, "quote-by"), explain: said(10, "explain") }, 10],
    ["plain-list", { title: said(18, "title"), explain: said(18, "explain"), ...Object.fromEntries([1, 3].map((i, k) => [`item-${k + 1}`, `${said(18, `w${i}-head`)}\n${said(18, `w${i}-desc`)}`])) }, 18],
    ["plain-image", { title: "펠리컨 SVG", explain: "같은 요청에 세 서비스가 그린 그림이다.", caption: "왼쪽부터 에이닷올, 톡톡박사, 이음큐브" }, 18],
    ["plain-statement", { claim: "쉬운 일은 하지만,\n어려운 일은 아직이다" }, 36],
    ["plain-sources", { title: "출처", sources: [9, 11, 13, 15].map((p) => said(38, `src-P${p}`)).join("\n") }, 38],
  ];
  slides.forEach(([component, text, n], i) => {
    if (i) ops.push({ op: "addSlide", index: i });
    ops.push({ op: "updateSlide", slide: i, props: { notes: notes(n) } });
    ops.push(insert(i, component, text, component === "plain-image" ? { image: photo } : undefined));
  });
  const r = applyOps(d, ops);
  if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
  return r.deck;
}

describe("house style (plain)", () => {
  it("is where a new deck starts", () => {
    expect(DEFAULT_THEME).toBe("plain");
    expect(startingDeck()).toMatchObject({ recipe: "plain", theme: { colors: { bg: "#ffffff", text: "#000000" }, fonts: { headingWeight: 600 } } });
  });

  it("a deck of the nine layouts lints clean, with no line, box or small text", () => {
    const d = houseDeck();
    DeckSchema.parse(d);
    expect(lintDeck(d).map((w) => `${w.slide} ${w.rule} ${w.message}`)).toEqual([]);
    const weight = (font: string | undefined, w: number | undefined) => w ?? (font === "heading" ? d.theme.fonts.headingWeight : 400);
    d.slides.forEach((slide, i) => {
      const els = leaves(slide);
      for (const e of els) {
        expect(e.type === "shape" && (e.geometry === "line" || Math.min(e.w, e.h) < 5), `slide ${i + 1} ${e.name}`).toBe(false);
        for (const r of e.paragraphs?.flatMap((p) => p.runs) ?? []) {
          expect(r.size!, `slide ${i + 1} ${e.name}`).toBeGreaterThanOrEqual(20);
          expect([400, 600], `slide ${i + 1} ${e.name}`).toContain(weight(r.font, r.weight));
        }
      }
      const title = els.find((e) => e.name === "title") as TextEl | undefined;
      if (i > 0 && title) {
        expect(title.x, `slide ${i + 1}`).toBe(80);
        expect(title.paragraphs[0].runs[0].size, `slide ${i + 1}`).toBe(40);
        // The right column starts at x 488; a big number's box sits round(size / 24) to the left of it.
        const right = els.filter((e) => e.x >= 448);
        for (const e of right) expect(e.x - (/^metric-\d+$/.test(e.name) ? -Math.round((e as TextEl).paragraphs[0].runs[0].size! / 24) : 0), `slide ${i + 1} ${e.name}`).toBeGreaterThanOrEqual(488);
        expect(Math.min(...right.map((e) => e.x + (/^metric-\d+$/.test(e.name) ? Math.round((e as TextEl).paragraphs[0].runs[0].size! / 24) : 0))), `slide ${i + 1}`).toBe(488);
      }
    });
    // Only the number focus names is in the accent: slide 3 lights its third, the others none.
    const lit = (i: number) => leaves(d.slides[i]).filter((e) => /^metric-\d+$/.test(e.name) && (e as TextEl).paragraphs[0].runs[0].color === "accent1").map((e) => e.name);
    expect([2, 3, 4].map(lit)).toEqual([["metric-3"], [], []]);
  });

  /** The reference's element and ours, by name, within `tol` px, at the same size. */
  const near = (d: Deck, slide: number, pairs: [string, string][], ours: Slide, tol = 8) => {
    for (const [mine, theirs] of pairs) {
      const a = leaves(ours).find((e) => e.name === mine) as TextEl, b = refEl(slide, theirs) as TextEl;
      expect(a, mine).toBeDefined();
      expect(Math.abs(a.x - b.x), `${mine} x ${a.x} vs ${b.x}`).toBeLessThanOrEqual(tol);
      expect(Math.abs(a.y - b.y), `${mine} y ${a.y} vs ${b.y}`).toBeLessThanOrEqual(tol);
      expect(a.paragraphs[0].runs[0].size, mine).toBe(b.paragraphs[0].runs[0].size);
    }
    return d;
  };
  const one = (component: string, text: Record<string, string>) => {
    const r = applyOps(startingDeck(), [insert(0, component, text)]);
    if (!r.ok) throw new Error(r.message);
    return r.deck.slides[0];
  };
  it("sets slide 6 of the reference (three stacked numbers) where it is", () => {
    const s = one("plain-numbers", { title: said(6, "title"), explain: said(6, "explain"), ...Object.fromEntries([1, 2, 3].flatMap((i) => [[`metric-${i}`, said(6, `m-${i}`)], [`label-${i}`, said(6, `m-${i}-label`)]])) });
    near(house, 6, [["title", "title"], ["explain", "explain"], ...[1, 2, 3].flatMap((i): [string, string][] => [[`metric-${i}`, `m-${i}`], [`label-${i}`, `m-${i}-label`]])], s, 4);
    // Rows 36px apart, as the reference's: the step from one number to the next is the reference's.
    const y = (n: string) => leaves(s).find((e) => e.name === n)!.y;
    expect([y("metric-2") - y("metric-1"), y("metric-3") - y("metric-2")]).toEqual([refEl(6, "m-2").y - refEl(6, "m-1").y, refEl(6, "m-3").y - refEl(6, "m-2").y]);
  });
  it("sets a list slide of the reference (slide 18) where it is", () => {
    const s = one("plain-list", { title: said(18, "title"), explain: said(18, "explain"), ...Object.fromEntries([1, 2, 3].map((i) => [`item-${i}`, `${said(18, `w${i}-head`)}\n${said(18, `w${i}-desc`)}`])) });
    near(house, 18, [["title", "title"], ["explain", "explain"], ...[1, 2, 3].flatMap((i): [string, string][] => [[`item-${i}`, `w${i}-head`], [`item-${i}-desc`, `w${i}-desc`]])], s, 4);
  });
  it("sets the quotation (slide 10) where it is, its claim at 96px as the reference has it", () => {
    const s = one("plain-statement", { claim: said(10, "quote"), by: said(10, "quote-by"), explain: said(10, "explain") });
    near(house, 10, [["claim", "quote"], ["by", "quote-by"], ["explain", "explain"]], s, 4);
  });
  it("sets a claim at 96px only while it keeps to two lines", () => {
    const at = (claim: string) => (leaves(one("plain-statement", { claim })).find((e) => e.name === "claim") as TextEl).paragraphs[0].runs[0].size;
    expect(at("쉬운 일은 하지만,\n어려운 일은 아직이다")).toBe(96);
    expect(at("쉬운 일은 하지만,\n어려운 일은\n아직이다")).toBe(72);
  });

  it("draws a bar of at least 2px for a tiny value, and lint takes the bars for a chart", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-bars", { title: "비용", explain: "100만 토큰당 달러, 가장 싼 모델부터.", bars: ["가\t0.002", "나\t0.047", "다\t0.049", "라\t0.063", "마\t2.907"].join("\n") })]);
    if (!r.ok) throw new Error(r.message);
    const fills = leaves(r.deck.slides[0]).filter((e) => /^fill-\d+$/.test(e.name));
    expect(fills).toHaveLength(5);
    expect(Math.min(...fills.map((e) => e.w))).toBeGreaterThanOrEqual(2);
    expect(lintDeck(r.deck).map((w) => `${w.rule} ${w.message}`)).toEqual([]);
  });

  it("near-align does not run in recipe plain: a bar's value sits where its bar ends", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-bars", { title: "비용", explain: "100만 토큰당 달러.", bars: "가\t100\t메모\n나\t99.8\t메모\n다\t50\t메모" })]);
    if (!r.ok) throw new Error(r.message);
    const near = (recipe: string) => lintDeck({ ...r.deck, recipe } as Deck).filter((w) => w.rule === "near-align");
    expect(near("plain")).toEqual([]);
    expect(near("pitch").length).toBeGreaterThan(0);
  });

  it("placeholder-text reports a text marked [직접 작성] until it is written", () => {
    const marked = (explain: string) => {
      const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "목록", explain, "item-1": "하나", "item-2": "둘" })]);
      if (!r.ok) throw new Error(r.message);
      return lintDeck(r.deck).filter((w) => w.rule === "placeholder-text").length;
    };
    expect(marked("[직접 작성] 이 장에서 말할 이유")).toBe(1);
    expect(marked("[직접 작성]")).toBe(1);
    expect(marked("직접 작성한 설명이다.")).toBe(0);
  });

  it("the reference deck in recipe plain is held to small-print's 20px floor alone and to its own word budget", () => {
    const rules = lintDeck({ ...house, recipe: "plain" }).map((w) => w.rule);
    expect(rules.filter((r) => r === "small-text" || r === "text-density")).toEqual([]);
  });

  it("the reference deck in recipe plain: none of the rules plain switches off speaks", () => {
    const rules = new Set(lintDeck({ ...house, recipe: "plain" }).map((w) => w.rule));
    for (const off of ["composition-run", "layout-repeat", "deck-rhythm", "label-title", "furniture-mismatch", "missing-source", "focal-size", "weak-hierarchy"]) expect(rules.has(off as never), off).toBe(false);
  });

  it("a key number without a source asks for a line in the notes, never on the slide, and a notes line answers it", () => {
    const build = (notes?: string) => applyOps(startingDeck(), [insert(0, "plain-cover", { title: "표지" }), { op: "addSlide" } as never,
      insert(1, "plain-numbers", { title: "지금 상태", "metric-1": "31.0%", "label-1": "접속자 중 질문한 사람" }), ...(notes ? [{ op: "updateSlide", slide: 1, props: { notes } } as never] : [])]);
    const said = (notes?: string) => { const r = build(notes); if (!r.ok) throw new Error(r.message); return lintDeck(r.deck).filter((w) => w.rule === "missing-source").map((w) => w.message); };
    expect(said()).toHaveLength(1);
    expect(said()[0]).toContain("this slide's notes");
    expect(said()[0]).not.toContain("small source line");
    expect(said("출처: 과기정통부 2026.12.18")).toEqual([]);
  });

  it("an item too long for its lines fails the insert, naming the slot and what fits", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "목록", "item-1": "짧은 항목", "item-2": `두 번째\n${"아주 긴 설명이 계속 이어집니다 ".repeat(8)}` })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/"item-2-desc" takes \d+ lines at 26px in its 712px column and holds 2 \(about \d+ characters.*shorten it or split the slide/);
  });

  // colabo-deck's order of work, step 2: deck_new, then the whole deck in one apply, slides addressed by index.
  it("a twelve-slide deck is one batch: setTheme, then addSlide, insertComponent and notes for each slide", () => {
    const body: [string, Record<string, string>][] = [
      ["plain-cover", { title: "분기 점검", subtitle: "무엇이 바뀌었고 다음에 무엇을 하는지", meta: "2026년 12월 · 운영팀" }],
      ["plain-list", { title: "지금 상태", explain: "세 가지가 달라졌다.", "item-1": "접수 창구 통합\n두 곳을 한 곳으로 줄였다", "item-2": "응답 시간 단축\n평균 이틀에서 하루로", "item-3": "야간 근무 조정" }],
      ["plain-numbers", { title: "접수 건수", note: "단위: 건", explain: "전 분기보다 늘었다.", "metric-1": "1,240", "label-1": "이번 분기" }],
      ["plain-numbers", { title: "세 지표", explain: "모두 목표를 넘었다.", "metric-1": "92%", "label-1": "처리율", "metric-2": "1.1일", "label-2": "평균 응답", "metric-3": "4.6", "label-3": "만족도", focus: "2" }],
      ["plain-bars", { title: "지역별 건수", explain: "서울이 가장 많다.", bars: "서울\t420\n부산\t310\n대구\t180", highlight: "1" }],
      ["plain-table", { title: "분기 비교", explain: "처리율이 올랐다.", table: "구분\t3분기\t4분기\n처리율\t88%\t92%\n응답\t2.0일\t1.1일" }],
      ["plain-statement", { claim: "빨리 답하는 것이\n가장 큰 변화다", by: "운영팀장" }],
      ["plain-image", { title: "새 접수 화면", explain: "한 화면에서 모두 접수한다.", caption: "접수 화면" }],
      ["plain-list", { title: "남은 과제", explain: "두 가지가 남았다.", "item-1": "주말 응답\n인력을 다시 나눈다", "item-2": "안내 문구\n쉬운 말로 고친다" }],
      ["plain-numbers", { title: "다음 목표", explain: "응답을 더 줄인다.", "metric-1": "0.8일", "label-1": "평균 응답 목표" }],
      ["plain-statement", { claim: "다음 분기에는\n주말도 하루 안에" }],
      ["plain-sources", { title: "출처", sources: "운영팀. (2026). 4분기 접수 집계. 내부 자료." }],
    ];
    const ops: unknown[] = [{ op: "setTheme", preset: "plain", recipe: "plain", minutes: 12 }];
    body.forEach(([component, text], i) => {
      if (i) ops.push({ op: "addSlide" }); // a new deck already has slide 0
      ops.push(insert(i, component, text, component === "plain-image" ? { image: photo } : undefined));
      ops.push({ op: "updateSlide", slide: i, props: { notes: "출처: 운영팀 4분기 집계" } });
    });
    const r = applyOps(startingDeck(), ops);
    if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
    expect(r.deck).toMatchObject({ recipe: "plain", minutes: 12 });
    expect(r.deck.slides.map((s) => s.elements.map((e) => e.name))).toEqual(body.map(([c]) => [c]));
    expect(r.deck.slides.every((s) => s.notes === "출처: 운영팀 4분기 집계")).toBe(true);
    expect(lintDeck(r.deck).filter((w) => ["text-overflow", "off-canvas", "text-overlap"].includes(w.rule))).toEqual([]);
  });
});

describe("replacing a plain layout's data", () => {
  const words = (s: Slide, re: RegExp) => leaves(s).filter((e) => re.test(e.name)).map((e) => `${e.name}=${(e as TextEl).paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n")}`);
  const place = (component: string, text: Record<string, string>) => {
    const a = applyOps(startingDeck(), [insert(0, component, text)]);
    if (!a.ok) throw new Error(a.message);
    return { deck: a.deck, id: a.deck.slides[0].elements.at(-1)!.id };
  };
  const again = (deck: Deck, id: string, component: string, text: Record<string, string>) => applyOps(deck, [{ ...insert(0, component, text), replace: id }]);

  it("draws bars from the new rows alone: names, values, notes, lengths and the lit bar", () => {
    const { deck, id } = place("plain-bars", { title: "비용", bars: "가\t10\t옛 메모\n나\t20\n다\t30", highlight: "3" });
    const r = again(deck, id, "plain-bars", { bars: "라\t5\n마\t40\t새 메모", highlight: "1" });
    if (!r.ok) throw new Error(r.message);
    const s = r.deck.slides[0];
    expect(words(s, /^(name|value|note)-\d+$/)).toEqual(["name-1=라", "value-1=5", "name-2=마", "value-2=40", "note-2=새 메모"]);
    const fills = leaves(s).filter((e) => /^fill-\d+$/.test(e.name)) as ShapeEl[];
    expect(fills.map((e) => e.fill)).toEqual(["accent1", "accent2"]);
    expect(fills[1].w / fills[0].w).toBeCloseTo(8, 0);
    expect((r.notes ?? []).join(" ")).not.toMatch(/keeping[^;]*"(name|value|note)-\d+"/);
  });
  it("draws a table from the new rows alone", () => {
    const { deck, id } = place("plain-table", { title: "표", table: "항목\t옛1\t옛2\n가\t1\t2\n나\t3\t4\n다\t5\t6" });
    const r = again(deck, id, "plain-table", { table: "구분\t새\n라\t7\n마\t8" });
    if (!r.ok) throw new Error(r.message);
    expect(words(r.deck.slides[0], /^(head-\d+|cell-\d+-\d+)$/)).toEqual(["head-1=구분", "head-2=새", "cell-1-1=라", "cell-1-2=7", "cell-2-1=마", "cell-2-2=8"]);
    expect((r.notes ?? []).join(" ")).not.toMatch(/keeping[^;]*"(head|cell)-/);
  });
  it("draws sources from the new lines alone", () => {
    const { deck, id } = place("plain-sources", { title: "출처", sources: "옛 출처 하나\n옛 출처 둘\n옛 출처 셋" });
    const r = again(deck, id, "plain-sources", { sources: "새 출처 하나\n새 출처 둘" });
    if (!r.ok) throw new Error(r.message);
    expect(words(r.deck.slides[0], /^sources-\d+$/)).toEqual(["sources-1=새 출처 하나", "sources-2=새 출처 둘"]);
    expect((r.notes ?? []).join(" ")).not.toMatch(/keeping[^;]*"sources-/);
  });
  it("a replace without the data keeps it: rows, values, notes, the lit bars, the table and the sources", () => {
    const bars = place("plain-bars", { title: "비용", bars: "가\t10\t옛 메모\n나\t20\n다\t30", highlight: "3" });
    const b = again(bars.deck, bars.id, "plain-bars", { title: "새 제목" });
    if (!b.ok) throw new Error(b.message);
    expect(words(b.deck.slides[0], /^(name|value|note)-\d+$/)).toEqual(["name-1=가", "value-1=10", "note-1=옛 메모", "name-2=나", "value-2=20", "name-3=다", "value-3=30"]);
    expect((leaves(b.deck.slides[0]).filter((e) => /^fill-\d+$/.test(e.name)) as ShapeEl[]).map((e) => e.fill)).toEqual(["accent2", "accent2", "accent1"]);
    expect(words(b.deck.slides[0], /^title$/)).toEqual(["title=새 제목"]);
    const table = place("plain-table", { title: "표", table: "\t옛1\t옛2\n가\t1\t2\n나\t3\t4" });
    const t = again(table.deck, table.id, "plain-table", { title: "새 표" });
    if (!t.ok) throw new Error(t.message);
    expect(words(t.deck.slides[0], /^(head-\d+|cell-\d+-\d+)$/)).toEqual(["head-2=옛1", "head-3=옛2", "cell-1-1=가", "cell-1-2=1", "cell-1-3=2", "cell-2-1=나", "cell-2-2=3", "cell-2-3=4"]);
    const src = place("plain-sources", { title: "출처", sources: "하나\n둘" });
    const r = again(src.deck, src.id, "plain-sources", { title: "새 출처" });
    if (!r.ok) throw new Error(r.message);
    expect(words(r.deck.slides[0], /^sources-\d+$/)).toEqual(["sources-1=하나", "sources-2=둘"]);
  });
});

describe("an empty first field stays an empty cell", () => {
  const cells = (s: Slide, re: RegExp) => leaves(s).filter((e) => re.test(e.name)).map((e) => `${e.name}=${words(e)}`);
  const put = (component: string, text: Record<string, string>) => {
    const r = applyOps(startingDeck(), [insert(0, component, text)]);
    if (!r.ok) throw new Error(r.message);
    return r.deck.slides[0];
  };
  it("plain-table: a header row and a row that start with a tab keep their columns", () => {
    const s = put("plain-table", { title: "표", table: "\t실제 전력망 기준\t시장 기준\n구글\t1.2\t0.3\n\t2.0\t0.5" });
    expect(cells(s, /^head-\d+$/)).toEqual(["head-2=실제 전력망 기준", "head-3=시장 기준"]);
    expect(cells(s, /^cell-2-\d+$/)).toEqual(["cell-2-2=2.0", "cell-2-3=0.5"]);
    const x = (name: string) => leaves(s).find((e) => e.name === name)!.x;
    expect(x("head-2")).toBe(x("cell-1-2"));
  });
  it("plain-bars: a row without a label keeps its value in the value column", () => {
    const s = put("plain-bars", { title: "막대", bars: "\t10\n나\t20" });
    expect(cells(s, /^(name|value)-\d+$/)).toEqual(["name-1=", "value-1=10", "name-2=나", "value-2=20"]);
  });
});

describe("plain-numbers too tall", () => {
  it("names the label whose second line to move, and how many the slide has room for", () => {
    const text = { title: "세 숫자", "metric-1": "1.2만", "label-1": "첫째\n둘째 줄", "metric-2": "3.4만", "label-2": "둘째\n둘째 줄", "metric-3": "5.6만", "label-3": "셋째" };
    const r = applyOps(startingDeck(), [insert(0, "plain-numbers", text)]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/the numbers are \d+px tall and the slide holds 592px; three numbers at 96px leave room for a second line under one label: put the second line of "label-2" in explain or drop it, or split the slide$/);
    // With that line out, it fits.
    expect(applyOps(startingDeck(), [insert(0, "plain-numbers", { ...text, "label-2": "둘째" })]).ok).toBe(true);
  });
});

describe("the house style breaks its own lines", () => {
  const trial = JSON.parse(readFileSync(new URL("../lint/fixtures/trial3-build.json", import.meta.url), "utf8")) as unknown[];
  const lastLines = (d: Deck) => d.slides.flatMap((s, i) => leaves(s).flatMap((e) => {
    if (e.type !== "text" || e.paragraphs.length !== 1 || e.paragraphs[0].runs.length !== 1) return [];
    const run = e.paragraphs[0].runs[0], lines = wrapWords(run.text.split("\n").at(-1)!, run.size!, e.w, faceOf(d.theme, run));
    return lines && orphaned(lines, run.size!) ? [`slide ${i + 1} ${e.name}`] : [];
  }));
  it("a third blind build's deck has no last line alone, by lint ko-orphan's test", () => {
    const r = applyOps(startingDeck(), trial);
    if (!r.ok) throw new Error(r.message);
    expect(lastLines(r.deck)).toEqual([]);
    const explain = (n: number) => words(leaves(r.deck.slides[n - 1]).find((e) => e.name === "explain")!);
    // The six it reported: the break moves back, the line count stays.
    expect(explain(3)).toBe("[직접 작성] 작업별 차이를\n말하는 리드 문장");
    expect(explain(8)).toBe("총 배출이 25% 늘어난 까닭과 남은 문제를 회사 보고서는\n이렇게 적었습니다.");
  });
  it("a paragraph the agent broke itself is left as written", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "제목", explain: "[직접 작성] 작업별 차이를 말하는\n리드 문장", "item-1": "하나", "item-2": "둘" })]);
    if (!r.ok) throw new Error(r.message);
    const el = leaves(r.deck.slides[0]).find((e) => e.name === "explain") as TextEl;
    expect(el.paragraphs.map((p) => p.runs.map((x) => x.text).join(""))).toEqual(["[직접 작성] 작업별 차이를 말하는", "리드 문장"]);
  });
  // An English blind build (Dec 2026): "together." and "sponsor." were each alone on the last line.
  it("English text ends with two words on its last line too; code keeps its lines", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "Who joins", explain: "The pilot needs students and a sponsor.", "item-1": "Students", "item-1-desc": "Students in the pilot courses who will join a study group together.", "item-2": "Faculty" }),
      { op: "addSlide" }, insert(1, "plain-code", { title: "Code", code: "const paid = orders.filter((o) => o.paid) ?? none" })]);
    if (!r.ok) throw new Error(r.message);
    const at = (s: number, name: string) => words(leaves(r.deck.slides[s]).find((e) => e.name === name)!);
    expect(at(0, "explain")).toBe("The pilot needs students and\na sponsor.");
    expect(at(0, "item-1-desc")).toBe("Students in the pilot courses who will join a study\ngroup together.");
    expect(at(1, "code")).toBe("const paid = orders.filter((o) => o.paid) ?? none");
    // Display text: one word alone is an orphan; a paragraph's tail of more than twelve characters is not.
    expect(orphaned([["Help", "us", "start"], ["semester."]], 72)).toBe(true);
    expect(orphaned([["The", "pilot", "needs"], ["responsibilities."]], 24)).toBe(false);
    expect(lastLines(r.deck)).toEqual([]);
  });
});

describe("a statement's box is as tall as the lines its claim is drawn in", () => {
  it("two claims at different sizes are no role-size finding, and the insert offers no holdSizes", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-statement", { claim: "We start next term." }), { op: "addSlide" },
      insert(1, "plain-statement", { claim: "Help us start the StudyMate pilot in three courses next semester." })]);
    if (!r.ok) throw new Error(r.message);
    const size = (s: number) => (leaves(r.deck.slides[s]).find((e) => e.name === "claim") as TextEl).paragraphs[0].runs[0].size;
    expect([size(0), size(1)]).toEqual([96, 72]);
    expect(lintDeck(r.deck).filter((w) => w.rule === "role-size")).toEqual([]);
    expect((r.notes ?? []).join("\n")).not.toMatch(/holdSizes|claim/);
  });
  it("the explain line sits directly under a two-line claim (an English blind build: a third, empty line)", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-statement", { claim: "Help us start the StudyMate pilot in three courses next semester.", explain: "Join as one of the 20 pilot users, or sponsor the pilot as a faculty member." })]);
    if (!r.ok) throw new Error(r.message);
    const el = (name: string) => leaves(r.deck.slides[0]).find((e) => e.name === name) as TextEl;
    const claim = el("claim"), size = claim.paragraphs[0].runs[0].size!, lh = claim.paragraphs[0].lineHeight!;
    const lines = textLines(words(claim), size, claim.w, faceOf(r.deck.theme, claim.paragraphs[0].runs[0]));
    expect([size, lines]).toEqual([72, 2]);
    expect(claim.h).toBe(Math.ceil(size * lh * lines));
    expect(el("explain").y).toBe(claim.y + claim.h + 28);
  });
});

describe("update of a plain layout's words lays it out again", () => {
  const listDeck = () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "제목", note: "메모", explain: "짧다.", "item-1": "하나", "item-2": "둘" })]);
    if (!r.ok) throw new Error(r.message);
    return r.deck;
  };
  const el = (d: Deck, name: string) => leaves(d.slides[0]).find((e) => e.name === name)!;
  it("a longer explain grows its box, and what is around it moves to keep the block centred", () => {
    const d = listDeck(), long = "이 문장은 설명을 길게 늘여서 두 줄이 넘게 차지하도록 쓴 것으로, 상자가 함께 자라야 한다.";
    const r = applyOps(d, [{ op: "update", target: el(d, "explain").id, props: { text: long } }]);
    if (!r.ok) throw new Error(r.message);
    const was = el(d, "explain"), now = el(r.deck, "explain");
    expect(words(now).replace(/\n/g, " ")).toBe(long);
    expect(now.h).toBeGreaterThan(was.h);
    expect(now.id).toBe(was.id);
    expect(el(r.deck, "title").y).toBeLessThan(el(d, "title").y);
    // Its box holds its lines, by the layout's own estimate.
    const run = (now as TextEl).paragraphs[0].runs[0];
    expect(textLines(words(now), run.size!, now.w, faceOf(r.deck.theme, run)) * run.size! * 1.4).toBeLessThanOrEqual(now.h + 1);
    expect(r.created).toEqual([]);
  });
  it("a text that cannot fit fails with the layout's fit message", () => {
    const d = listDeck();
    const r = applyOps(d, [{ op: "update", target: el(d, "explain").id, props: { text: "아주 긴 설명 ".repeat(30) } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/insertComponent "plain-list": "explain" takes \d+ lines at 24px in its 368px column and holds 4/);
  });
  it("a drawn cell changes its row of the data", () => {
    const r0 = applyOps(startingDeck(), [insert(0, "plain-bars", { title: "비용", bars: "가\t10\n나\t20", highlight: "2" })]);
    if (!r0.ok) throw new Error(r0.message);
    const r = applyOps(r0.deck, [{ op: "update", target: el(r0.deck, "value-1").id, props: { text: "40" } }]);
    if (!r.ok) throw new Error(r.message);
    const fills = leaves(r.deck.slides[0]).filter((e) => /^fill-\d+$/.test(e.name)) as ShapeEl[];
    expect(fills[0].w).toBeGreaterThan(fills[1].w);
    expect(fills.map((f) => f.fill)).toEqual(["accent2", "accent1"]);
  });
  it("a group that is no longer the layout takes the update as before", () => {
    const d = listDeck();
    const r0 = applyOps(d, [{ op: "add", slide: 0, parent: "plain-list", element: { type: "text", name: "mine", paragraphs: [{ runs: [{ text: "x" }] }] } }]);
    if (!r0.ok) throw new Error(r0.message);
    const was = el(r0.deck, "explain");
    const r = applyOps(r0.deck, [{ op: "update", target: was.id, props: { text: "이 문장은 설명을 길게 늘여서 두 줄이 넘게 차지하도록 쓴 것으로, 상자가 함께 자라야 한다." } }]);
    if (!r.ok) throw new Error(r.message);
    expect(el(r.deck, "explain").h).toBe(was.h);
  });
});

describe("text-overflow in a plain deck", () => {
  it("says to shorten the text or split the slide, never a smaller font size", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "제목", explain: "설명", "item-1": "하나", "item-2": "둘" })]);
    if (!r.ok) throw new Error(r.message);
    const el = leaves(r.deck.slides[0]).find((e) => e.name === "explain")!;
    const said = lintDeck(r.deck, { overflow: () => [el.id] }).filter((w) => w.rule === "text-overflow").map((w) => w.message);
    expect(said).toEqual(['"explain" text overflows its box; shorten it or split the slide (the house style keeps its type sizes)']);
    expect(said.join(" ")).not.toMatch(/font size/);
  });
});

describe("sources, code, a free right column and a table that steps down", () => {
  const put = (component: string, text: Record<string, string>) => applyOps(startingDeck(), [insert(0, component, text)]);
  const parts = (d: Deck) => leaves(d.slides[0]);
  const part = (d: Deck, name: string) => parts(d).find((e) => e.name === name) as TextEl;
  const lines = (e: TextEl) => e.paragraphs.map((p) => p.runs.map((r) => r.text).join(""));
  const source = (i: number) => `운영팀. (2026). ${i}분기 접수 집계. 내부 자료.`;

  it("plain-sources takes 14 one-line sources and refuses entries taller than the slide's 592px", () => {
    const r = put("plain-sources", { title: "출처", sources: Array.from({ length: 14 }, (_, i) => source(i + 1)).join("\n") });
    if (!r.ok) throw new Error(r.message);
    expect(parts(r.deck).filter((e) => /^sources-\d+$/.test(e.name))).toHaveLength(14);
    const over = put("plain-sources", { title: "출처", sources: Array.from({ length: 15 }, (_, i) => source(i + 1)).join("\n") });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.message).toMatch(/the sources are \d+px tall at 20px and the slide holds 592px; shorten them or put the rest on a second sources slide/);
  });

  it("plain-code keeps the snippet's indentation and blank lines, in the mono face", () => {
    const code = "SELECT id, total\n  FROM orders\n\n  WHERE paid = 1;";
    const r = put("plain-code", { title: "주문 조회", explain: "결제된 주문만 고른다.", code });
    if (!r.ok) throw new Error(r.message);
    const el = part(r.deck, "code");
    expect(lines(el)).toEqual(["SELECT id, total", "  FROM orders", "", "  WHERE paid = 1;"]);
    expect(el.paragraphs.every((p) => p.runs.every((r) => r.font === "mono" && r.size === 24))).toBe(true);
    expect(r.deck.theme.fonts.mono).toBe("JetBrains Mono");
  });

  it("plain-code sets 24, 22 or 20px by its longest line and its line count, and refuses what does not fit at 20", () => {
    const size = (code: string) => { const r = put("plain-code", { title: "코드", code }); if (!r.ok) throw new Error(r.message); return part(r.deck, "code").paragraphs[0].runs[0].size; };
    const many = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
    expect(size("a".repeat(40))).toBe(24);
    expect(size("a".repeat(50))).toBe(22); // 46 a line at 24, 50 at 22
    expect(size("a".repeat(54))).toBe(20);
    expect(size(many(16))).toBe(24);
    expect(size(many(17))).toBe(22);
    expect(size(many(19))).toBe(20);
    for (const code of ["a".repeat(60), many(20)]) {
      const r = put("plain-code", { title: "코드", code });
      expect(r.ok, code.slice(0, 10)).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/"code" has \d+ lines, the longest \d+ characters; at 20px its 712px column holds 55 characters a line and 19 lines; shorten the lines or split the snippet/);
    }
  });

  it("lint: a plain-code slide's SQL capitals are no shouty-copy and its code no words, while mono elsewhere still is", () => {
    const code = Array.from({ length: 18 }, (_, i) => `SELECT id, total FROM orders WHERE week = ${i + 1};`).join("\n"); // 126 words
    const r = applyOps(startingDeck(), [insert(0, "plain-code", { title: "주문 조회", explain: "결제된 주문만 고른다.", code }),
      { op: "addSlide" }, insert(1, "plain-list", { title: "목록", explain: "설명", "item-1": "하나", "item-2": "둘" }),
      { op: "add", slide: 1, element: { type: "text", name: "label", x: 488, y: 600, w: 300, h: 36, paragraphs: [{ runs: [{ text: "status", font: "mono", size: 24 }] }] } }]);
    if (!r.ok) throw new Error(r.message);
    const said = lintDeck(r.deck).filter((w) => w.rule === "shouty-copy" || w.rule === "text-density");
    expect(said.filter((w) => w.slide === r.deck.slides[0].id)).toEqual([]);
    expect(said.filter((w) => w.slide === r.deck.slides[1].id).map((w) => w.rule)).toEqual(["shouty-copy"]);
  });

  it("plain-free draws only the title block, where plain-list puts the same one", () => {
    const left = { title: "구조", note: "2026년 12월", explain: "세 부분이 어떻게 이어지는지 본다." };
    const free = put("plain-free", left), list = put("plain-list", { ...left, "item-1": "하나", "item-2": "둘" });
    if (!free.ok || !list.ok) throw new Error("insert failed");
    const box = (d: Deck) => parts(d).filter((e) => ["title", "note", "explain"].includes(e.name)).map(({ name, x, y, w, h }) => ({ name, x, y, w, h }));
    expect(parts(free.deck).map((e) => e.name).sort()).toEqual(["explain", "note", "title"]);
    expect(box(free.deck)).toEqual(box(list.deck));
  });

  it("plain-table steps its cells down to fit (header two px under them) and refuses what does not fit at 22", () => {
    // 776px across at 26px, 722 at 24, 669 at 22
    const t = "구분\t처리율 목표치\t평균 응답 시간\t월간 접수 건수\n서울 본부 접수 창구\t92퍼센트 달성\t하루 이내 응답\t1,240건\n부산 지점\t88퍼센트\t이틀 이내\t870건";
    const r = put("plain-table", { title: "지점별 현황", table: t });
    if (!r.ok) throw new Error(r.message);
    const at = (name: string) => part(r.deck, name).paragraphs[0].runs[0].size;
    expect([at("head-2"), at("cell-1-1"), at("cell-1-2")]).toEqual([20, 22, 22]);
    const wide = put("plain-table", { title: "표", table: `구분\t첫째\t둘째\t셋째\n가\t${"가나다라마바사아자차카"}\t${"가나다라마바사아자차카"}\t${"가나다라마바사아자차카"}\n나\t3\t4\t5` });
    expect(wide.ok).toBe(false);
    if (!wide.ok) expect(wide.message).toMatch(/its cells need \d+px across at 22px and the column holds 712px, one line each; shorten the widest cells \(column 1 \d+px, .*\) or split the table/);
  });

  const LOGO_LIST = { title: "세 서비스", explain: "세 회사가 같은 일을 한다.", "item-1": "에이닷\n통화 요약과 일정", "item-2": "카카오 톡비서\n대화 속 할 일", "item-3": "익시오\n전화 비서" };
  it("plain-list without logos draws as it did before logos", () => {
    const r = put("plain-list", LOGO_LIST);
    if (!r.ok) throw new Error(r.message);
    expect(parts(r.deck).map(({ name, type, x, y, w, h }) => ({ name, type, x, y, w, h, text: type === "text" ? part(r.deck, name).paragraphs.map((q) => q.runs.map((u) => u.text).join("")).join("\n") : "" }))).toMatchSnapshot();
  });

  it("plain-list draws logo-2 on item 2's head line, 12px after its text, 45px tall, and no other image", async () => {
    const logo = await putAsset(png(300, 100));
    const r = applyOps(startingDeck(), [insert(0, "plain-list", LOGO_LIST, { "logo-2": logo })]);
    if (!r.ok) throw new Error(r.message);
    const images = parts(r.deck).filter((e) => e.type === "image"), head = part(r.deck, "item-2");
    expect(images).toHaveLength(1);
    const fc = faceOf(r.deck.theme, { lh: 1.4, weight: r.deck.theme.fonts.headingWeight ?? 600 });
    expect(images[0]).toMatchObject({ name: "logo-2", assetId: logo, fit: "contain", y: head.y, h: 45, w: 135, x: head.x + Math.ceil(width("카카오 톡비서", 32, fc)) + 12 });
    // Lint takes the head and its logo for one line, not two parts on top of each other.
    expect(lintDeck(r.deck).filter((w) => w.element === images[0].id || w.element === head.id)).toEqual([]);
  });

  const PIC = { title: "새 접수 화면", explain: "한 화면에서 모두 접수한다.", caption: "접수 화면" };
  const geometry = (d: Deck) => parts(d).map(({ name, type, x, y, w, h }) => ({ name, type, x, y, w, h }));
  it("plain-image without a known picture draws the 712 × 480 box as before", () => {
    const r = put("plain-image", PIC);
    if (!r.ok) throw new Error(r.message);
    expect(geometry(r.deck)).toMatchSnapshot();
  });

  it("plain-image sets its box to the picture's shape, at the column's left, the caption 12px under it", async () => {
    const box = async (w: number, h: number) => {
      const r = applyOps(startingDeck(), [insert(0, "plain-image", PIC, { image: await putAsset(png(w, h)) })]);
      if (!r.ok) throw new Error(r.message);
      const img = parts(r.deck).find((e) => e.type === "image")!, cap = part(r.deck, "caption");
      expect(cap.y).toBe(img.y + img.h + 12);
      expect(cap.x).toBe(488);
      return { x: img.x, w: img.w, h: img.h, deck: r.deck };
    };
    expect(await box(400, 300)).toMatchObject({ x: 488, w: 640, h: 480 });
    const wide = await box(900, 300);
    expect(wide).toMatchObject({ x: 488, w: 712, h: 237 });
    // A replace with a new caption keeps the picture and its shape.
    const r = applyOps(wide.deck, [{ op: "insertComponent", slide: 0, component: "plain-image", replace: "plain-image", text: { caption: "새 캡션" } }]);
    if (!r.ok) throw new Error(r.message);
    const img = parts(r.deck).find((e) => e.type === "image")!;
    expect({ w: img.w, h: img.h, caption: part(r.deck, "caption").y - img.y - img.h }).toEqual({ w: 712, h: 237, caption: 12 });
  });
});

// Widths below are the theme's own advances (components/type width), rounded up: names SemiBold at 26px (24 in the tree),
// subs and labels Regular at 20px. A node's box is its text / 0.94 rounded up (the slack every plain fit check keeps), and
// the columns are as wide as those boxes; an edge starts 16 after the measured text, not the box.
describe("plain-diagram", () => {
  const put = (text: Record<string, string>) => applyOps(startingDeck(), [insert(0, "plain-diagram", text)]);
  const ok = (text: Record<string, string>) => { const r = put(text); if (!r.ok) throw new Error(r.message); return r.deck; };
  const drawn = (d: Deck) => leaves(d.slides[0]).filter((e) => /^(node|edge)-/.test(e.name));
  const box = (d: Deck) => Object.fromEntries(drawn(d).map((e) => [e.name, [e.x, e.y, e.w, e.h, ...(e.type === "shape" && e.arrow ? [e.arrow] : [])]]));
  const size = (d: Deck) => (drawn(d).find((e) => e.name === "node-1") as TextEl).paragraphs[0].runs[0].size;
  const failing = (text: Record<string, string>) => { const r = put(text); expect(r.ok).toBe(false); return r.ok ? "" : r.message; };

  it("architecture: three columns as wide as their content, the vertical edges' labels beside their lines", () => {
    // Boxes: React 웹 96.1 / 0.94 → 103; column 2's widest is the sub "claude -p로 진단하고 조치" 215.8 / 0.94 → 230; MySQL
    // 85.3 / 0.94 → 91. Gap 1 carries the labelled horizontal edge: 16 + (REST·WebSocket 158 + 16) + 16 = 206; gap 2 the
    // unlabelled one: 80. 103 + 230 + 91 + 206 + 80 = 710, the 2 left over split: gaps 207 and 81, so x 488, 798, 1109.
    // Rows: a name line 37 (26 × 1.4) and a sub line 30, 67 a row; a vertical edge makes the gap 96: 3 × 67 + 2 × 96 = 393,
    // and the label over row 1's line rises 36 − 19 = 17 above it: 410 tall, from y 155, the rows at 172, 335, 498.
    const d = ok(ARCH);
    expect(size(d)).toBe(26);
    expect(box(d)).toEqual({
      "node-1": [488, 172, 103, 37], "node-1-sub": [488, 209, 38, 30],
      "node-2": [798, 172, 179, 37], "node-2-sub": [798, 209, 127, 30],
      "node-3": [1109, 172, 91, 37], // its box ends at x 1200
      "node-4": [798, 335, 138, 37], "node-4-sub": [798, 372, 121, 30],
      "node-5": [798, 498, 162, 37], "node-5-sub": [798, 535, 230, 30],
      // React 웹's text ends 488 + 97; the line from 601 to Express's x − 16 (782) at the name line's middle (172 + 19); heads at both.
      "edge-1": [601, 191, 181, 0, "both"], "edge-1-label": [601, 155, 181, 30],
      // Express 백엔드's text ends 798 + 168: from 982 to 1109 − 16; no head.
      "edge-2": [982, 191, 111, 0],
      // At column 2's x + 12, from row 1's bottom + 12 (172 + 67 + 12) to row 2's top − 12 (323): its head at Express, the start.
      // Its label from x + 28 to the column's end (798 + 230).
      "edge-3": [810, 251, 0, 72, "start"], "edge-3-label": [826, 272, 202, 30],
      "edge-4": [810, 414, 0, 72, "end"], "edge-4-label": [826, 435, 202, 30],
    });
  });

  it("tree: one run and one trunk from servers into column 3, a stub to each table, the same-row one straight on", () => {
    // At 26 the boxes (users 70, servers 95, consultations 170, tool_calls 118) and the gaps (users–servers 16 + 48 + 16 =
    // 80, 1:N being 29 + 16 = 45; servers' elbow 16 + 48 + 40 = 104; consultations–tool_calls 80) take 453 + 264 = 717 > 712.
    // At 24: users 60.6 → 65, servers 82.1 → 88, consultations 147.5 → 157, tool_calls 101.5 → 108: 418 + 264 = 682, 10 a
    // gap left over: x 488, 643, 845, 1092 (tool_calls' box ends at 1200).
    // Rows: a 34 name line and a 30 sub, 64 each, gap 40 (no vertical edge): 480 tall, from y 120, moved up 2 so the label
    // over row 3 (y 309) does not sit 2px off the title's top (y 307): rows at 118, 222, 326, 430, 534, middles 135 … 551.
    const d = ok(TREE);
    expect(size(d)).toBe(24);
    const b = box(d);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => b[`node-${n}`].slice(0, 2))).toEqual([[845, 118], [845, 222], [488, 326], [643, 326], [845, 326], [845, 430], [1092, 430], [845, 534]]);
    expect(b["edge-1"]).toEqual([565, 343, 62, 0]); // users' text end 488 + 61 + 16 to servers' x − 16
    expect(b["edge-1-label"]).toEqual([565, 307, 62, 30]);
    // servers' text end 643 + 83 + 16 = 742 to the trunk at 845 − 40; the trunk from the first table's middle to the last's.
    expect(b["edge-2-run"]).toEqual([742, 343, 63, 0]);
    expect(b["edge-2-trunk"]).toEqual([805, 135, 0, 416]);
    expect([2, 3, 4, 5, 6].map((n) => b[`edge-${n}`])).toEqual([135, 239, 343, 447, 551].map((y) => [805, y, 24, 0]));
    expect(b["edge-2-label"]).toEqual([742, 307, 63, 30]);
    expect(b["edge-7"]).toEqual([1009, 447, 67, 0]); // consultations' text end 845 + 148 + 16 to 1092 − 16
    // Drawn once: one run, one trunk, one label for the five edges.
    expect(Object.keys(b).filter((k) => /-(run|trunk|label)$/.test(k)).sort()).toEqual(["edge-1-label", "edge-2-label", "edge-2-run", "edge-2-trunk", "edge-7-label"]);
  });

  it("heads follow the edge's kind whichever way it is drawn: an elbow's head at its run's start or its stub's end", () => {
    // A (column 1) to C (column 2, row 2) is drawn from A: C -> A puts the head on the run's start; A -> B, B in A's row,
    // is the straight continuation, its head on its stub's end.
    const b = box(ok({ title: "흐름", nodes: "A\tB\n\tC", edges: "C\t->\tA\nA\t->\tB" }));
    expect([b["edge-1-run"][4], b["edge-1-trunk"][4], b["edge-1"][4], b["edge-2"][4]]).toEqual(["start", undefined, undefined, "end"]);
    expect(b["edge-2"][1]).toBe(b["edge-1-run"][1]);
  });

  it("steps 26 → 24 → 22 to the largest size at which the columns and their gaps fit 712px, and fails past 22", () => {
    const label = (l: string) => ({ ...ARCH, edges: ARCH.edges.replace("REST·WebSocket", l) });
    // The boxes, gap 2 and the 32 + 16 around the label take 103 + 230 + 91 + 80 + 48 = 552 at 26, 95 + 230 + 84 + 128 = 537
    // at 24, 87 + 230 + 77 + 128 = 522 at 22: the label may be 160, 175 or 190px. REST·WebSockets is 168, REST·WebSocket·IO 184.
    expect(size(ok(label("REST·WebSockets")))).toBe(24);
    expect(size(ok(label("REST·WebSocket·IO")))).toBe(22);
    expect(failing(label("REST·WebSocket 양방향 통신"))).toMatch(/^insertComponent "plain-diagram": the diagram is 777px wide at 22px and the column holds 712px; its widest column is column 2 \(230px, "claude -p로 진단하고 조치"\), and edge "React 웹 <-> Express 백엔드" needs 303px between columns 1 and 2: shorten the names, the subs or the label, or put the nodes in fewer columns$/);
  });

  it("a small diagram stays at x 488, its gap no wider than 240", () => {
    const b = box(ok({ title: "흐름", nodes: "Web\tServer", edges: "Web\t->\tServer" }));
    // Web's text is 55 wide, its box 59: the gap needs 80 and the width left over would make it over 500; capped at 240,
    // Server stands at 488 + 59 + 240 and the rest of the column stays empty. The line starts at the text's end + 16.
    expect([b["node-1"][0], b["node-2"][0]]).toEqual([488, 787]);
    expect(b["edge-1"]).toEqual([559, b["edge-1"][1], 787 - 16 - 559, 0, "end"]);
  });

  it("edges sharing one run take its one label: one given none draws the same as all given it", () => {
    const nodes = "A\tB\n\tC\n\tD";
    const some = box(ok({ title: "구조", nodes, edges: "A\t--\tB\t1:N\nA\t--\tC\nA\t--\tD" }));
    const all = box(ok({ title: "구조", nodes, edges: "A\t--\tB\t1:N\nA\t--\tC\t1:N\nA\t--\tD\t1:N" }));
    expect(some).toEqual(all);
    expect(Object.keys(some).filter((k) => k.endsWith("-label"))).toEqual(["edge-1-label"]);
  });

  it("fails naming the node or the edge and what to do", () => {
    const f = (nodes: string, edges = "") => failing({ title: "구조", nodes, edges });
    expect(f("A\tB", "A\t->\tC")).toBe('insertComponent "plain-diagram": edge "A -> C": no node is named "C"; the nodes are "A", "B"');
    expect(f("A\tA")).toBe('insertComponent "plain-diagram": the node "A" is in "nodes" twice (row 1, column 1 and row 1, column 2); give each node its own name');
    expect(f("A\tB\tC", "A\t--\tC")).toBe('insertComponent "plain-diagram": edge "A -- C": the node "B" stands between them in row 1; move it to another cell or drop the edge');
    expect(f("A\nB\nC", "A\t->\tC")).toBe('insertComponent "plain-diagram": edge "A -> C": the node "B" stands between them in column 1; move it to another cell or drop the edge');
    expect(f("A\tB\nX\tC", "A\t->\tC")).toBe('insertComponent "plain-diagram": edge "A -> C": the node "B" stands on its run in row 1; move it to another cell or drop the edge');
    expect(f("A\tB\n\tC", "A\t->\tB\tx\nA\t->\tC\ty")).toMatch(/the edges from "A" into column 2 \("A -> B", "A -> C"\) share one line out of it and one label: give them the same label, or none$/);
    expect(f("A\tB", "A\t=>\tB")).toMatch(/line 1 of "edges" \("A\\t=>\\tB"\) is not from<TAB>kind<TAB>to/);
    expect(f("A")).toBe('insertComponent "plain-diagram": "nodes" has 1 node; a diagram takes at least 2');
    expect(f("A\tB\tC\tD\tE")).toMatch(/"nodes" takes 1 to 6 rows of 1 to 4 tab-separated cells .*; 1 row of up to 5 cells given$/);
    expect(f("A\nB\nC\nD\nE\nF\nG")).toMatch(/; 7 rows of up to 1 cells given$/);
    // Six rows with subs and a vertical edge: 6 × 67 + 5 × 64 = 722 > 592.
    expect(f("A|a\nB|b\nC|c\nD|d\nE|e\nF|f", "A\t->\tB")).toBe('insertComponent "plain-diagram": "nodes" has 6 rows, 722px tall at 26px with 64px between them, and the slide holds 592px: too many rows; drop the subs or split the diagram over two slides');
  });

  it("gives every node's name and sub a box of at least its estimated text width / 0.94 (the real renderer's slack)", () => {
    for (const t of [ARCH, TREE]) {
      const d = ok(t);
      for (const e of drawn(d)) if (e.type === "text" && e.name.startsWith("node-")) {
        const run = e.paragraphs[0].runs[0];
        expect(e.w, e.name).toBeGreaterThanOrEqual(width(run.text, run.size!, faceOf(d.theme, run)) / 0.94);
      }
      expect(Math.max(...drawn(d).map((e) => e.x + e.w))).toBeLessThanOrEqual(1200);
    }
  });

  it("keeps every part in the right column (x 488–1200, y 64–656) and no text under 20px", () => {
    for (const t of [ARCH, TREE]) for (const e of drawn(ok(t))) {
      expect(e.x, e.name).toBeGreaterThanOrEqual(488);
      expect(e.x + e.w, e.name).toBeLessThanOrEqual(1200);
      expect(e.y, e.name).toBeGreaterThanOrEqual(64);
      expect(e.y + e.h, e.name).toBeLessThanOrEqual(656);
      if (e.type === "text") expect(e.paragraphs[0].runs[0].size, e.name).toBeGreaterThanOrEqual(20);
    }
  });

  it("a replace keeps the nodes and edges it leaves out; new nodes keep the edges by name", () => {
    const d = ok(ARCH), id = d.slides[0].elements.at(-1)!.id;
    const same = applyOps(d, [{ ...insert(0, "plain-diagram", { title: "새 구조" }), replace: id }]);
    if (!same.ok) throw new Error(same.message);
    expect(box(same.deck)).toEqual(box(d));
    // MySQL moved to row 2: Express -- MySQL becomes an elbow.
    const moved = applyOps(d, [{ ...insert(0, "plain-diagram", { nodes: "React 웹|Vite\tExpress 백엔드|요금 계산, 추천\n\tGo 에이전트|내 서버에 설치\tMySQL\n\tClaude Code|claude -p로 진단하고 조치" }), replace: id }]);
    if (!moved.ok) throw new Error(moved.message);
    expect(Object.keys(box(moved.deck))).toEqual(expect.arrayContaining(["edge-2-run", "edge-2-trunk", "edge-2", "edge-1-label", "edge-4-label"]));
  });

  it("an update of a node's name lays the diagram out again, its edges following the new name", () => {
    const d = ok(ARCH), node2 = drawn(d).find((e) => e.name === "node-2")!;
    const r = applyOps(d, [{ op: "update", target: node2.id, props: { text: "API 서버" } }]);
    if (!r.ok) throw new Error(r.message);
    const b = box(r.deck);
    expect(words(drawn(r.deck).find((e) => e.name === "node-2")!)).toBe("API 서버");
    expect(b["edge-2"][0]).toBeLessThan(989); // starts 16 after the shorter name
    expect(b["edge-3"]).toEqual(box(d)["edge-3"]);
    // A replace after it keeps the new name, its edges still joined.
    const again = applyOps(r.deck, [{ ...insert(0, "plain-diagram", { title: "다시" }), replace: r.deck.slides[0].elements.at(-1)!.id }]);
    if (!again.ok) throw new Error(again.message);
    expect(box(again.deck)).toEqual(b);
  });
});
