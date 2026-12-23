// The house style (theme and recipe plain, the plain-* layouts) against the owner's signed-off deck
// (src/lint/fixtures/house-good.json): a deck built from the nine layouts lints clean in recipe plain, draws no lines, boxes or
// small text, and lands where the reference put the same content.
import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { lintDeck } from "../lint/rules";
import { putAsset } from "./assets";
import { DeckSchema, type Deck, type Element, type Slide, type TextEl } from "./model";
import { applyOps } from "./ops";
import { DEFAULT_THEME, startingDeck } from "./themes";
import { leaves } from "./tree";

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

  it("the reference deck in recipe plain is held to small-print's 20px floor alone and to its own word budget", () => {
    const rules = lintDeck({ ...house, recipe: "plain" }).map((w) => w.rule);
    expect(rules.filter((r) => r === "small-text" || r === "text-density")).toEqual([]);
  });

  it("the reference deck in recipe plain: none of the rules plain switches off speaks", () => {
    const rules = new Set(lintDeck({ ...house, recipe: "plain" }).map((w) => w.rule));
    for (const off of ["composition-run", "layout-repeat", "deck-rhythm", "label-title", "furniture-mismatch", "missing-source", "focal-size", "weak-hierarchy"]) expect(rules.has(off as never), off).toBe(false);
  });

  it("an item too long for its lines fails the insert, naming the slot and what fits", () => {
    const r = applyOps(startingDeck(), [insert(0, "plain-list", { title: "목록", "item-1": "짧은 항목", "item-2": `두 번째\n${"아주 긴 설명이 계속 이어집니다 ".repeat(8)}` })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/"item-2-desc" takes \d+ lines at 26px in its 712px column and holds 2 \(about \d+ characters.*shorten it or split the slide/);
  });
});
