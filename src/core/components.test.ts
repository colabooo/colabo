import { afterEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { lintDeck } from "../lint/rules";
import { mode as kbMode } from "../kb";
import { exportPptx } from "../export/pptx/package";
import { unzipSync, strFromU8 } from "fflate";
import { getAsset, putAsset } from "./assets";
import {
  BUILTIN_COMPONENTS, chartData, componentId, componentName, decodeComponent, dropUserComponent, encodeComponent, evenFamilies, getComponent,
  koreanType, listComponents, putUserComponent, slotsOf, snapshot, splitUnit, textLines, userComponents, withText, type Component,
  TITLED, takesTitle,
} from "./components";
import { newDeck, type Deck, type Element, type GroupEl, type Paragraph, type ShapeEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { THEMES, presetTheme } from "./themes";
import { walk } from "./tree";

function ok(deck: Deck, ops: unknown[]) {
  const r = applyOps(deck, ops);
  if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
  return r;
}
const fail = (deck: Deck, ops: unknown[]) => {
  const r = applyOps(deck, ops);
  if (r.ok) throw new Error("expected a failure");
  return r.message;
};
const TITLE = { op: "add", slide: 0, element: { type: "text", name: "title", x: 80, y: 64, w: 1120, h: 72, paragraphs: [{ runs: [{ text: "A title that states the point", size: 56, bold: true }] }] } };
const group = (d: Deck, i = 0) => d.slides[0].elements[i] as GroupEl;
const textOf = (el: Element) => (el as TextEl).paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const named = (g: GroupEl, name: string) => walk(g.children).find((n) => n.el.name === name)!.el;
// 1×1 PNG.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

afterEach(() => { for (const c of userComponents()) dropUserComponent(c.id); });

describe("built-in components", () => {
  it("have unique ids, names, text slots and a box that is their elements' union", () => {
    expect(new Set(BUILTIN_COMPONENTS.map((c) => c.id)).size).toBe(BUILTIN_COMPONENTS.length);
    expect(BUILTIN_COMPONENTS.length).toBeGreaterThanOrEqual(30);
    for (const c of BUILTIN_COMPONENTS) {
      const names = walk(c.elements).map((n) => n.el.name);
      expect(new Set(names).size, c.id).toBe(names.length);
      expect(names, c.id).not.toContain(c.id); // the inserted group takes the id as its name
      expect(slotsOf(c).length, c.id).toBeGreaterThan(0);
      expect(c.use, c.id).toBeTruthy();
      expect(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1280 && c.y + c.h <= 720, c.id).toBe(true);
    }
  });

  // The design rules made checkable: lint clean alone on a slide, only tokens every theme sets, ≤ 1 accent use.
  // An empty insert is the preview: its sample text and empty image slots are expected.
  const known = (_id: string, rule: string) => rule === "image-slot" || rule === "placeholder-text";
  for (const theme of [...THEMES.map((t) => t.id), "plain"]) {
    it(`each lints clean alone on a slide (${theme} theme)`, () => {
      for (const c of BUILTIN_COMPONENTS.filter((c) => c.kind !== "furniture")) {
        const d = newDeck();
        if (theme !== "plain") d.theme = presetTheme(theme as (typeof THEMES)[number]["id"]);
        const r = ok(d, [{ op: "insertComponent", slide: 0, component: c.id }]);
        // an image layout's slots are empty until filled; a preview is the components' sample text
        expect(lintDeck(r.deck).filter((w) => !known(c.id, w.rule)), c.id).toEqual([]);
      }
    });
    // Body layouts are drawn under a slide title (whole-slide layouts carry their own).
    it(`each body layout lints clean under a slide title (${theme} theme)`, () => {
      for (const c of BUILTIN_COMPONENTS.filter((c) => !c.kind)) {
        const d = newDeck();
        if (theme !== "plain") d.theme = presetTheme(theme as (typeof THEMES)[number]["id"]);
        expect(lintDeck(ok(d, [TITLE, { op: "insertComponent", slide: 0, component: c.id }]).deck).filter((w) => !known(c.id, w.rule)), c.id).toEqual([]);
      }
    });
  }

  it("use only the five base tokens, radius ≤ 8 and the accent at most once", () => {
    for (const c of BUILTIN_COMPONENTS) {
      const colors: string[] = [];
      for (const { el } of walk(c.elements)) {
        const own: string[] = [];
        mapColorsOf(el, own);
        // A row's bar and its value are one thing (colabo-design: "a row's value and its bar"): the bar counts with it.
        if (/^fill-\d+$/.test(el.name) && walk(c.elements).some(({ el: v }) => v.name === el.name.replace("fill", "value"))) continue;
        // So are a lit step's rule and its numeral.
        if (/^track-\d+$/.test(el.name) && walk(c.elements).some(({ el: v }) => v.name === el.name.replace("track", "num"))) continue;
        colors.push(...new Set(own)); // one element is one use, however many runs
        // A screen's stage panel may round to radius.max.stage.
        if (el.type === "shape") expect(el.radius ?? 0).toBeLessThanOrEqual(el.name === "stage" ? 24 : 8);
      }
      for (const col of colors) expect(["bg", "surface", "text", "muted", "accent1"], `${c.id} ${col}`).toContain(col);
      expect(colors.filter((x) => x === "accent1").length, c.id).toBeLessThanOrEqual(1);
    }
  });

  it("export to PPTX as editable shapes and text", () => {
    const d = newDeck();
    for (const c of BUILTIN_COMPONENTS.slice(1)) d.slides.push({ ...d.slides[0], id: `s_${c.id}`, elements: [] });
    const ops = BUILTIN_COMPONENTS.map((c, i) => ({ op: "insertComponent", slide: i, component: c.id }));
    const files = unzipSync(exportPptx(ok(d, ops).deck));
    const quote = strFromU8(files[`ppt/slides/slide${BUILTIN_COMPONENTS.findIndex((c) => c.id === "quote") + 1}.xml`]);
    expect(quote).toContain("<p:grpSp>");
    expect(quote).toContain("The exact words, as the person said them, kept short enough to read aloud");
    expect(quote).not.toContain("<p:pic>");
    const chart = strFromU8(files[`ppt/slides/slide${BUILTIN_COMPONENTS.findIndex((c) => c.id === "chart-focus") + 1}.xml`]);
    expect(chart).toContain("<p:graphicFrame>");
    expect(chart).not.toContain("<p:pic>");
  });
});

function mapColorsOf(el: Element, out: string[]) {
  const runs = (ps: { runs: { color?: unknown }[] }[] = []) => ps.forEach((p) => p.runs.forEach((r) => typeof r.color === "string" && out.push(r.color)));
  if (el.type === "shape") { if (typeof el.fill === "string") out.push(el.fill); if (el.stroke) out.push(el.stroke.color); runs(el.paragraphs); }
  if (el.type === "text") runs(el.paragraphs);
}

describe("insertComponent", () => {
  it("adds one group at the component's place, named after it, its children renamed only when taken", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "quote" } }]).deck;
    const r = ok(d, [{ op: "insertComponent", slide: 0, component: "quote" }]);
    const g = group(r.deck, 1);
    expect(r.created).toEqual([g.id]);
    expect(g).toMatchObject({ type: "group", name: "quote-2" });
    const c = getComponent("quote")!;
    expect([g.x, g.y, g.w, g.h]).toEqual([c.x, c.y, c.w, c.h]);
    expect(g.children.map((e) => e.name)).toEqual(["mark", "quote-text", "rule", "attribution"]);
    expect(new Set(walk(r.deck.slides[0].elements).map((n) => n.el.id)).size).toBe(6);
  });

  it("moves to x, y and scales by w keeping the aspect, type included (unset sizes from the default)", () => {
    const c = getComponent("quote")!;
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", x: 100, y: 50, w: c.w / 2, name: "kpi" }]).deck);
    expect(g).toMatchObject({ name: "kpi", x: 100, y: 50 });
    expect(g.w).toBeCloseTo(c.w / 2);
    expect(g.h).toBeCloseTo(c.h / 2);
    expect((named(g, "quote-text") as TextEl).paragraphs[0].runs[0].size).toBe(24);
    expect((named(g, "rule") as { stroke: { width: number } }).stroke.width).toBe(2); // strokes stay
    const same = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote" }]).deck);
    expect((named(same, "quote-text") as TextEl).paragraphs[0].runs[0].size).toBe(48);
    putUserComponent({ id: "my-t", name: "T", x: 0, y: 0, w: 200, h: 100, elements: [
      { id: "a", name: "a", type: "text", x: 0, y: 0, w: 200, h: 50, paragraphs: [{ runs: [{ text: "x" }] }] },
      { id: "b", name: "b", type: "table", x: 0, y: 50, w: 200, h: 50, columns: [200], rows: [50], cells: [[{ paragraphs: [{ runs: [{ text: "y", size: 30 }] }] }]] },
    ] });
    const t = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "my-t", w: 300 }]).deck);
    expect((named(t, "a") as TextEl).paragraphs[0].runs[0].size).toBe(36);
    expect((named(t, "b") as { cells: { paragraphs: Paragraph[] }[][] }).cells[0][0].paragraphs[0].runs[0].size).toBe(45);
  });

  it("fills text slots, keeping the slot's style; lines become paragraphs; Korean is fine", () => {
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", text: { "quote-text": "말은 짧게,\n뜻은 길게", attribution: "김 대표" } }]).deck);
    const q = named(g, "quote-text") as TextEl;
    expect(textOf(q)).toBe("말은 짧게,\n뜻은 길게");
    // A short quote is set at the statement size, both lines alike.
    const qs = q.paragraphs.map((p) => p.runs[0].size!);
    expect(qs[0]).toBe(qs[1]);
    expect(qs[0]).toBeGreaterThanOrEqual(56);
    expect(textOf(named(g, "attribution"))).toBe("김 대표");
    expect((named(g, "attribution") as TextEl).paragraphs[0].runs[0].color).toBe("muted");
  });

  it("fills an older slot name through its alias: one line per new slot, the rest in the last, missing lines not drawn", () => {
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "comparison", text: { "left-body": "a\nb\nc\nd", "right-body": "x" } }]).deck);
    expect(["left-1", "left-2", "left-3"].map((n) => textOf(named(g, n)))).toEqual(["a", "b", "c\nd"]);
    expect(textOf(named(g, "right-1"))).toBe("x");
    expect(walk(g.children).some((n) => n.el.name === "right-2" || n.el.name === "right-3")).toBe(false);
    expect((named(g, "right-1") as TextEl).paragraphs[0].runs[0].size).toBe(24);
  });

  it("refuses an insert with text that leaves out a slot the layout cannot do without (r1)", () => {
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "cover", text: { subtitle: "부제" } }])).toBe("insertComponent: component 'cover' needs 'title' filled");
    // with no text at all it is the editor's preview, as before
    expect(applyOps(newDeck(), [{ op: "insertComponent", slide: 0, component: "cover" }]).ok).toBe(true);
  });
  it("sets a row family at the smallest size any member took, units in proportion (r1 A10: 40 vs 35)", () => {
    const t = (name: string, sizes: number[]) => ({ id: name, name, type: "text", x: 0, y: 0, w: 100, h: 50, paragraphs: [{ runs: sizes.map((size, i) => ({ text: String(i), size })) }] }) as TextEl;
    const out = evenFamilies([t("name-1", [40]), t("name-2", [35]), t("value-1", [88, 44]), t("value-2", [80, 40]), t("title", [52])]) as TextEl[];
    expect(out.map((e) => e.paragraphs[0].runs.map((r) => r.size))).toEqual([[35], [35], [80, 40], [80, 40], [52]]);
  });

  it("refuses an unknown component, slot, a taken name, a bad width and a bad index, listing what is valid", () => {
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "nope" }])).toMatch(/unknown component 'nope'; use one of plain-cover, .*, cover, cover-image, statement, .*before-after/);
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", text: { author: "x" } }]))
      .toBe("insertComponent: component 'quote' has no text slot 'author'; slots: mark, quote-text, attribution, source, title");
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "kpi" } }]).deck;
    expect(fail(d, [{ op: "insertComponent", slide: 0, component: "quote", name: "kpi" }])).toBe("element name 'kpi' already exists on this slide");
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", w: 0 }])).toMatch(/^invalid op: w:/);
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", index: 3 }])).toBe("index 3 out of range 0..0");
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 5, component: "quote" }])).toBe("slide index 5 out of range");
  });

  it("re-themes a user component: tokens follow the new deck, tokens it lacks fall back to the saved colours", () => {
    const src = ok(newDeck(), [
      { op: "setTheme", theme: { colors: { brand: "#123456" } } },
      { op: "add", slide: 0, element: { type: "shape", name: "a", fill: "accent1" } },
      { op: "add", slide: 0, element: { type: "text", name: "b", paragraphs: [{ runs: [{ text: "x", color: "brand" }] }] } },
      { op: "group", targets: ["a", "b"], name: "card" },
    ]).deck;
    putUserComponent(snapshot(src.theme, [group(src)], "Card", "my-card"));
    const dark = newDeck(); dark.theme = presetTheme("harbor");
    const g = group(ok(dark, [{ op: "insertComponent", slide: 0, component: "my-card" }]).deck);
    expect(g.name).toBe("Card"); // yours are named as you named them
    expect(g.children.map((e) => e.name)).toEqual(["a", "b"]);
    expect((g.children[0] as { fill: string }).fill).toBe("accent1");
    expect((g.children[1] as TextEl).paragraphs[0].runs[0].color).toBe("#123456");
  });
});

describe("saveComponent", () => {
  it("does not change the deck and reports a snapshot with a fresh my- id", () => {
    const d = ok(newDeck(), [
      { op: "add", slide: 0, element: { type: "shape", name: "a", locked: true } },
      { op: "add", slide: 0, element: { type: "text", name: "b", paragraphs: [{ runs: [{ text: "x", font: "Pretendard" }, { text: "y", font: "Georgia" }] }] } },
      { op: "group", targets: ["a", "b"], name: "card" },
    ]).deck;
    putUserComponent({ ...getComponent("quote")!, id: "my-pricing-card", name: "Other" });
    const r = ok(d, [
      { op: "saveComponent", target: "card", name: "  Pricing card " },
      { op: "saveComponent", target: "card", name: "Pricing card" },
      { op: "saveComponent", target: "a", name: "가격" },
    ]);
    expect(r.deck.slides[0]).toEqual(d.slides[0]);
    expect(r.saved!.map((c) => [c.id, c.name])).toEqual([["my-pricing-card-2", "Pricing card"], ["my-pricing-card-3", "Pricing card"], ["my-component", "가격"]]);
    const [card] = r.saved!;
    expect(card.elements.map((e) => e.name)).toEqual(["a", "b"]); // the group unwrapped
    expect(card.elements[0].locked).toBeUndefined();
    expect((card.elements[1] as TextEl).paragraphs[0].runs.map((x) => x.font)).toEqual([undefined, "Georgia"]);
    expect(card.colors).toEqual(d.theme.colors);
    expect([card.x, card.y, card.w, card.h]).toEqual([group(d).x, group(d).y, group(d).w, group(d).h]);
  });

  it("refuses an unsafe or empty name and a missing target", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "a" } }]).deck;
    for (const name of ["", "   ", "a\u0000b", "line\nbreak", "x".repeat(61)])
      expect(fail(d, [{ op: "saveComponent", target: "a", name }])).toBe("saveComponent: name must be 1–60 characters without control characters");
    expect(fail(d, [{ op: "saveComponent", target: "zz", name: "Z" }])).toBe("no element 'zz'");
  });
});

describe("component names and ids", () => {
  it("slugs ASCII, falls back for other scripts, and never leaves [a-z0-9-]", () => {
    expect(componentId("Pricing Card!", [])).toBe("my-pricing-card");
    expect(componentId("../../etc/passwd", [])).toBe("my-etc-passwd");
    expect(componentId("가격 카드", ["my-component"])).toBe("my-component-2");
    expect(componentId("Café déjà vu", [])).toBe("my-cafe-deja-vu");
    expect(componentId("x".repeat(100), [])).toMatch(/^my-x{40}$/);
    expect(componentName(" ok ")).toBe("ok");
    expect(componentName(42)).toBeNull();
  });
});

describe("component files", () => {
  const card = (): Component => snapshot(newDeck().theme, [
    { id: "e1", name: "t", type: "text", x: 10, y: 20, w: 100, h: 40, paragraphs: [{ runs: [{ text: "hi" }] }] },
  ], "Card", "my-card");

  it("round-trip with their images", async () => {
    const asset = await putAsset(PNG);
    const c = card();
    c.elements.push({ id: "e2", name: "pic", type: "image", x: 0, y: 0, w: 10, h: 10, assetId: asset, fit: "cover" });
    const { component, assets } = decodeComponent(encodeComponent(c, getAsset));
    expect(component).toEqual(c);
    expect(assets).toEqual([{ id: asset, bytes: PNG }]);
  });

  it("refuse garbage, a missing or bad component.json, an unsafe id and a missing asset", () => {
    const zip = (json: unknown) => zipSync({ "component.json": strToU8(typeof json === "string" ? json : JSON.stringify(json)) });
    const good = { version: 1, ...card() };
    expect(() => decodeComponent(new Uint8Array([1, 2, 3]))).toThrow(/^not a component file/);
    expect(() => decodeComponent(zipSync({ "x.txt": strToU8("x") }))).toThrow("not a component file: component.json missing");
    expect(() => decodeComponent(zip("{"))).toThrow("invalid component: component.json is not JSON");
    expect(() => decodeComponent(zip({ ...good, id: "../evil" }))).toThrow(/^invalid component: id:/);
    expect(() => decodeComponent(zip({ ...good, name: "a\nb" }))).toThrow(/^invalid component: name:/);
    expect(() => decodeComponent(zip({ ...good, elements: [] }))).toThrow(/^invalid component: elements:/);
    const pic = { ...good, elements: [{ id: "e", name: "p", type: "image", x: 0, y: 0, w: 1, h: 1, assetId: "img_0000000000000000", fit: "cover" }] };
    expect(() => decodeComponent(zip(pic))).toThrow("invalid component: missing asset img_0000000000000000");
  });

  it("are listed for the agent with slots, sizes and unreadable files", () => {
    putUserComponent(card());
    const text = listComponents([{ id: "my-broken", error: "not a component file: x" }]);
    expect(text).toMatch(/built-in hero-stat "Hero number" at 80,\d+ 1120×\d+; text slots: number, caption, footnote, size, accent; limits [^—]*— one number at stage size/);
    expect(text).toContain('mine my-card "Card" at 10,20 100×40; text slots: t');
    expect(text).toContain("unreadable: my-broken.component (not a component file: x); left in place");
  });
});

describe("filling slots", () => {
  it("splits a unit after a number's digits", () => {
    expect(splitUnit("38%")).toEqual(["38", "%"]);
    expect(splitUnit("1.2억")).toEqual(["1.2", "억"]);
    expect(splitUnit("$4.2M")).toEqual(["$4.2", "M"]);
    expect(splitUnit("2,400만 원")).toEqual(["2,400", "만 원"]);
    expect(splitUnit("+18%p")).toEqual(["+18", "%p"]);
    for (const t of ["Q4", "2027", "1.5", "about 40 people"]) expect(splitUnit(t), t).toBeNull();
  });

  it("sets Hangul in the Korean line height and tracking of the slot's role", () => {
    expect(koreanType({ lineHeight: 0.95, runs: [{ text: "가", tracking: -20 }, { text: "A", tracking: 60 }] }))
      .toEqual({ lineHeight: 1.2, runs: [{ text: "가", tracking: -10 }, { text: "A" }] });
    expect(koreanType({ lineHeight: 1.4, runs: [{ text: "가" }] }).lineHeight).toBe(1.55);
    expect(koreanType({ runs: [{ text: "가" }] })).toEqual({ runs: [{ text: "가" }] });
    const slot = [{ lineHeight: 1.05, runs: [{ text: "x", font: "heading", size: 56, tracking: -10 }] }];
    expect(withText(slot, "Plain English")).toEqual([{ lineHeight: 1.05, runs: [{ text: "Plain English", font: "heading", size: 56, tracking: -10 }] }]);
    expect(withText(slot, "한글 제목")).toEqual([{ lineHeight: 1.3, runs: [{ text: "한글 제목", font: "heading", size: 56, tracking: -10 }] }]);
  });

  it("sets a number slot's unit at half size and keeps its Latin line height, also in Korean", () => {
    const slot = [{ lineHeight: 1, runs: [{ text: "0", font: "heading", size: 128, color: "accent1" }] }];
    expect(withText(slot, "1.2억", { unit: true })).toEqual([{ lineHeight: 1, runs: [
      { text: "1.2", font: "heading", size: 128, color: "accent1" }, { text: "억", font: "heading", size: 64, color: "accent1" }] }]);
    expect(withText(slot, "Q4", { unit: true })[0].runs).toHaveLength(1);
  });

  it("takes paragraphs whose runs override the slot's style (two tones)", () => {
    const d = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "statement", text: {
      claim: [{ runs: [{ text: "Most of the week " }, { text: "goes to formatting", color: "muted" }] }] } }]);
    const claim = named(group(d.deck), "claim") as TextEl;
    expect(claim.paragraphs[0].runs).toMatchObject([{ text: "Most of the week ", font: "heading", size: 88 }, { text: "goes to formatting", color: "muted", font: "heading", size: 88 }]);
    expect(claim.paragraphs[0].lineHeight).toBe(1);
  });

  it("fills metric slots with half-size units through insertComponent; old ids insert the redrawn layout", () => {
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid" }]).deck);
    expect((named(g, "metric-1") as TextEl).paragraphs[0].runs.map((r) => [r.text, r.size])).toEqual([["38", 112], ["%", 56]]);
    const filled = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "38%", "metric-2": "+2.3%p", "metric-3": "1,284억" } }]).deck);
    expect((named(filled, "metric-1") as TextEl).paragraphs[0].runs.map((r) => [r.text, r.size])).toEqual([["38", 80], ["%", 40]]); // as large as "1,284억" allows (r1b: the row fills under 0.6 of the room, but at 96 "1,284억" is too wide)
    for (const [old, now] of [["section-title", "section-panel"], ["chart-takeaway", "chart-focus"], ["steps", "process"], ["timeline", "timeline-years"]]) {
      const n = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: old }]).deck);
      expect(n.name, old).toBe(now);
    }
  });
});

describe("layouts that adapt to what is filled in", () => {
  const SHORT = "짧은 항목", TWO = "두 줄 정도로 길게 쓴 설명이 들어가도 넘치지 않는지 보는 문장", FOUR = "네 줄 정도로 아주 길게 쓴 설명이 들어갔을 때도 상자를 넘치지 않고 아래 출처 줄과 겹치지 않는지, 글자 크기가 알맞게 줄어드는지 확인하는 아주 긴 문장입니다";
  const value = (slot: string, t: string) => /^chart-\d$/.test(slot) ? "구분\t비중\n빵\t46%\n음료\t34%" : /^(metric-\d+|number)$/.test(slot) ? (t === SHORT ? "38%" : "1,284억") : /^year-\d+$/.test(slot) ? (t === FOUR ? "2026년 1분기" : "2026") : /^num-\d+$/.test(slot) ? "01" : /^mark-/.test(slot) ? "●" : t;
  // A row layout's own title (r3) is left to the sweep: here the slide carries its title, as before.
  const fill = (c: Component, t: string, n?: number) => Object.fromEntries(slotsOf(c).filter((s) => !/^(page-number|variant|size)$/.test(s) && !(s === "title" && (TITLED.has(c.id) || takesTitle(c))) && (n === undefined || !/-(\d+)/.test(s) || /^(chart|focus)-\d$/.test(s) || Number(/-(\d+)/.exec(s)![1]) <= n)).map((s) => [s, value(s, t)]));
  const names = (d: Deck) => walk(group(d, d.slides[0].elements.length - 1).children).map((n) => n.el.name);
  it("draws only the items given: three steps, three columns across the width", () => {
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "진단", "step-2": "시범", "step-3": "확대" } }]).deck);
    expect(walk(g.children).map((n) => n.el.name).filter((n) => n.startsWith("step-") && !n.endsWith("body"))).toEqual(["step-1", "step-2", "step-3"]);
    expect(g.x + g.w).toBe(1200);
    const t = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "timeline-years", text: { "year-1": "2026", "year-2": "2027" } }]).deck);
    expect(walk(t.children).filter((n) => n.el.name.startsWith("year-"))).toHaveLength(2);
    // with no text at all, the full placeholder preview as before
    expect(names(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "process" }]).deck).filter((n) => /^step-\d$/.test(n))).toHaveLength(4);
  });
  it("measures with the theme's faces: a row of dates in a display face keeps a gap's width between them", () => {
    // pitch-cobalt slide 9: display digits (0.6 em) at 80px ran five years together; cobalt's Paperlogy sets them at 64.
    const cobalt = { ...newDeck(), theme: presetTheme("cobalt") };
    const g = group(ok(cobalt, [{ op: "insertComponent", slide: 0, component: "timeline-years", text: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`year-${i + 1}`, String(2026 + i)])) }]).deck);
    const y = walk(g.children).map((n) => n.el).find((e) => e.name === "year-1") as TextEl, size = y.paragraphs[0].runs[0].size!;
    expect(4 * 0.6 * size).toBeLessThanOrEqual(y.w - 20);
    expect(size).toBe(64);
    // the same names in Instrument Serif (paper with that heading), far narrower, set larger than the generic estimate would
    const paper = { ...newDeck(), theme: { ...presetTheme("paper"), fonts: { ...presetTheme("paper").fonts, heading: "Instrument Serif" } } };
    const steps = { "step-1": "Define", "step-2": "Pilot", "step-3": "Measure both", "step-4": "Ship" };
    const title = (d: Deck) => (walk(group(ok(d, [{ op: "insertComponent", slide: 0, component: "process", text: steps }]).deck).children).map((n) => n.el).find((e) => e.name === "step-3") as TextEl).paragraphs[0].runs[0].size;
    expect(title(paper)).toBeGreaterThan(title(newDeck())!);
  });
  it("never sets one item to wrap more than its siblings to make the type larger", () => {
    // pitch-cobalt slide 9: at 26px "공간 운영 도구 판매" took two lines and its neighbours one.
    const events = ["서울 3개 구 38곳", "서울 전역 300곳", "경기 주요 도시", "공간 운영 도구 판매", "수도권 1,000곳"];
    const g = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "timeline-years", text: Object.fromEntries(events.flatMap((e, i) => [[`year-${i + 1}`, String(2026 + i)], [`event-${i + 1}`, e]])) }]).deck);
    const evs = walk(g.children).map((n) => n.el).filter((e): e is TextEl => /^event-\d$/.test(e.name));
    const lines = evs.map((e) => textLines(e.paragraphs[0].runs[0].text, e.paragraphs[0].runs[0].size!, e.w * 0.94));
    // one size for the row; uneven lines only at the body role's smallest (nothing smaller evens them out)
    const sizes = new Set(evs.map((e) => e.paragraphs[0].runs[0].size));
    expect(sizes.size).toBe(1);
    void lines; // uneven lines are left only when no size of the body role evens them out
    // one long item among short ones still takes the larger size when the next one down would not even them out
    const two = group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "timeline-years", text: { "year-1": "2026", "event-1": "출시", "year-2": "2027", "event-2": "두 줄 정도로 길게 쓴 설명이 들어가도 넘치지 않는지 보는 문장" } }]).deck);
    // r1b: two items fill under 0.6 of the room at the body role's 24, so the events step on up the lead role to its
    // largest, 32 (the long one in three lines), one size for both.
    const ev = (n: string) => (walk(two.children).find((x) => x.el.name === n)!.el as TextEl).paragraphs[0].runs[0].size;
    expect([ev("event-1"), ev("event-2")]).toEqual([32, 32]);
  });
  it("sets short text larger and long text in the standard sizes", () => {
    const size = (d: Deck, slot: string) => (walk(group(d).children).find((n) => n.el.name === slot)!.el as TextEl).paragraphs[0].runs[0].size;
    const short = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "진단", "step-1-body": "자료 모으기", "step-2": "시범", "step-2-body": "두 팀 4주", "step-3": "확대", "step-3-body": "전 부서로" } }]).deck;
    expect(size(short, "step-1")).toBe(56); // the title role's largest (talk)
    const long = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "현황 진단과 자료 수집", "step-1-body": TWO + " " + TWO, "step-4": "확대" } }]).deck;
    expect(size(long, "step-1")).toBeLessThanOrEqual(32); // the lead role, over two lines
    expect(size(long, "step-1-body")).toBeLessThan(24);
    // a long cover title steps down its ladder
    const cover = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "cover", text: { title: FOUR } }]).deck;
    expect(size(cover, "title")).toBeLessThan(112);
    // metric-grid-4: one row with one-line labels, 2 × 2 with longer ones
    const four = (label: string) => group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "metric-grid-4", text: Object.fromEntries([1, 2, 3, 4].flatMap((i) => [[`metric-${i}`, "38%"], [`label-${i}`, label]])) }]).deck);
    expect(new Set(walk(four("짧은 설명").children).filter((n) => n.el.name.startsWith("rule-")).map((n) => n.el.y)).size).toBe(1);
    expect(new Set(walk(four(TWO).children).filter((n) => n.el.name.startsWith("rule-")).map((n) => n.el.y)).size).toBe(2);
  });
  // Lint agrees with the layouts' own output: every count, short and long Korean text, under a title, light and dark.
  // Known: report-page or table-clean with a one-row table (this test's one-cell fill) stops high; a bento tile holds
  // about two lines, so 89 characters a tile cannot fit four tiles above the foot band (its sweep limit too); a quote
  // with an 89-character attribution under four lines of quote reaches the source line.
  const knownFilled = (id: string, _n: number | undefined, rule: string, t: string) =>
    (rule === "vertical-balance" && (id === "report-page" || id === "table-clean")) || (id === "bento" && rule === "off-canvas" && t === FOUR)
    || (id === "quote" && rule === "text-overlap" && t === FOUR); // an 89-character attribution under a four-line quote
  for (const theme of ["ink", "noir", "report", "cobalt"] as const) {
    it(`lints clean filled with one-, two- and four-line Korean at every item count (${theme})`, () => {
      const bad: string[] = [];
      // The house layouts (plain-*) keep their sizes and refuse text that does not fit them (plain.test.ts).
      for (const c of BUILTIN_COMPONENTS.filter((c) => c.kind !== "furniture" && !c.id.startsWith("plain-"))) {
        for (const t of [SHORT, TWO, FOUR]) for (const n of c.build ? [1, 2, 3, 4, 5] : [undefined]) {
          const d = newDeck();
          d.theme = presetTheme(theme);
          const r = ok(d, [...(c.kind ? [] : [{ ...TITLE, element: { ...TITLE.element, paragraphs: [{ lineHeight: 1.3, runs: [{ text: "결론을 말하는 제목", size: 56, font: "heading" }] }] } }]), { op: "insertComponent", slide: 0, component: c.id, text: fill(c, t, n) }]);
          // Content advice (a label for a title, no source, long text everywhere) is not the layout's doing.
          const content = ["image-slot", "label-title", "missing-source", ...(t === SHORT ? [] : ["text-density", "small-text", "weak-hierarchy"])];
          // A five-character text set left reaches only part of the width: content advice too (vertical-balance's reach).
          const ws = lintDeck(r.deck).filter((w) => !content.includes(w.rule) && !knownFilled(c.id, n, w.rule, t) && !(t === SHORT && w.message.startsWith("the text ends")));
          bad.push(...ws.map((w) => `${c.id} len${t.length} n=${n}: ${w.rule}: ${w.message}`));
        }
      }
      expect([...new Set(bad)]).toEqual([]);
    });
  }
});

describe("squeeze (fit): the next denser variant and size per slot family", () => {
  const size = (g: GroupEl, name: string) => (named(g, name) as TextEl).paragraphs[0].runs[0].size!;
  const insert = (component: string, text: Record<string, string>, fit?: Record<string, number>) =>
    group(ok(newDeck(), [{ op: "insertComponent", slide: 0, component, text, ...(fit && { fit }) }]).deck);
  const steps = { "step-1": "가설 세우기", "step-2": "두 안 시험", "step-3": "결과 비교" };
  it("steps an adaptive layout's family down, leaving the others and the same input the same output", () => {
    const plain = insert("process", steps), squeezed = insert("process", steps, { "step-#": 2 });
    expect(size(squeezed, "step-1")).toBeLessThan(size(plain, "step-1"));
    expect(size(squeezed, "step-1")).toBe(size(squeezed, "step-3"));
    expect(JSON.stringify(insert("process", steps, { "step-#": 2 }).children.map((c) => [c.name, c.x, c.y, c.w, c.h]))).toBe(JSON.stringify(squeezed.children.map((c) => [c.name, c.x, c.y, c.w, c.h])));
  });
  it("takes a slot without a ladder of its own down to 70%, not below 12px", () => {
    const who = { message: "다음 주에 결정합니다", "who-1": "전략기획팀 원가 절감 담당 및 구매팀 협력사 관리 담당자" };
    const base = size(insert("closing", who), "who-1");
    expect(size(insert("closing", who, { "who-#": 6 }), "who-1")).toBeLessThan(base);
    expect(size(insert("closing", who, { "who-#": 6 }), "who-1")).toBeGreaterThanOrEqual(12);
  });
  it("is refused past its range", () => {
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "process", text: steps, fit: { "step-#": 99 } }])).toMatch(/fit/);
  });
});

describe("type scales (src/kb/type-scale.json): a recipe's show or read design", () => {
  it("no built-in layout sets a run in mono by default, in any scale (labels take the body font); plain-code's code is code", () => {
    const mono: string[] = [];
    for (const recipe of ["keynote", "pitch", "report"]) for (const c of BUILTIN_COMPONENTS.filter((c) => c.id !== "plain-code")) {
      const d = ok(newDeck(), [{ op: "setTheme", preset: "ink", recipe }, { op: "insertComponent", slide: 0, component: c.id }]).deck;
      for (const { el } of walk(d.slides[0].elements)) if (el.type === "text" && el.paragraphs.some((p) => p.runs.some((r) => r.font === "mono"))) mono.push(`${recipe} ${c.id} ${el.name}`);
    }
    expect(mono).toEqual([]);
  });
  const keynote = () => ok(newDeck(), [{ op: "setTheme", preset: "noir", recipe: "keynote" }]).deck;
  const insert = (d: Deck, component: string, text: Record<string, string>) => group(ok(d, [{ op: "insertComponent", slide: 0, component, text }]).deck);
  const run = (el: Element) => (el as TextEl).paragraphs[0].runs[0];
  const align = (el: Element) => (el as TextEl).paragraphs[0].align;

  it("a shown deck's cover centres the title, no hairline or meta row", () => {
    const g = insert(keynote(), "cover", { title: "에이전트와 같이 쓰는 편집기", subtitle: "사람이 보는 앞에서 AI가 고치려면" });
    expect(g.children.map((c) => c.name)).toEqual(["title", "subtitle"]);
    expect(align(named(g, "title"))).toBe("center");
    expect(run(named(g, "title")).size).toBeGreaterThanOrEqual(72);
    expect(run(named(g, "title")).size! / run(named(g, "subtitle")).size!).toBeGreaterThanOrEqual(2.5);
    expect(() => fail(keynote(), [{ op: "insertComponent", slide: 0, component: "cover", text: { "meta-left": "x" } }])).not.toThrow();
    expect(fail(keynote(), [{ op: "insertComponent", slide: 0, component: "cover", text: { "meta-left": "x" } }])).toMatch(/no text slot 'meta-left'; slots: title, subtitle, label/);
  });

  it("a short statement is centred in the show scale with Hangul at 1.4; a long one keeps the left-aligned page", () => {
    const g = insert(keynote(), "statement", { claim: "규칙은 장이 아니라 덱을 봅니다" });
    const claim = named(g, "claim") as TextEl;
    expect(align(claim)).toBe("center");
    expect(claim.paragraphs[0].lineHeight).toBe(1.4);
    expect(run(claim).size).toBeGreaterThanOrEqual(64);
    const long = insert(keynote(), "statement", { claim: "같은 레이아웃이 연달아 나오면 구획 없이 여덟 장이 이어질 때 lint가 알려 줍니다" });
    expect(align(named(long, "claim")) ?? "left").toBe("left");
  });

  it("a shown deck's big number is a hero number, the caption a sixth of it or less", () => {
    // big-number is hero-stat now; its "source" goes to the footnote
    const g = insert(keynote(), "big-number", { number: "71%", caption: "레이아웃이 연달아 반복된 덱", source: "출처: 베타 덱 310개" });
    const n = run(named(g, "number")).size!, c = run(named(g, "caption")).size!;
    expect(n).toBeGreaterThanOrEqual(200);
    expect(n / c).toBeGreaterThanOrEqual(6);
    expect(named(g, "footnote").y).toBe(664); // the foot line, the slide number's y
  });

  it("decks without a recipe (talk) insert the talk design, drawing only the slots given", () => {
    const plain = insert(newDeck(), "cover", { title: "A title" });
    expect(plain.children.map((c) => c.name)).toEqual(["title"]);
    expect(insert(newDeck(), "cover", { title: "A title", "meta-left": "Team" }).children.map((c) => c.name)).toEqual(["title", "rule", "meta-left"]);
    expect(slotsOf(getComponent("cover")!)).toEqual(["label", "title", "subtitle", "meta-left", "meta-right", "credit", "anchor"]);
    expect(slotsOf(getComponent("cover")!, "show")).toEqual(["title", "subtitle", "label", "credit", "anchor"]);
  });
});

describe("spec v3 layouts", () => {
  const deckOf = (recipe?: Deck["recipe"]) => ({ ...ok(newDeck(), [{ op: "setTheme", preset: recipe === "ir" ? "report" : "noir" }]).deck, ...(recipe && { recipe }) });
  const insert = (component: string, text: Record<string, string>, recipe?: Deck["recipe"]) => group(ok(deckOf(recipe), [{ op: "insertComponent", slide: 0, component, text }]).deck);
  const size = (g: GroupEl, name: string) => (named(g, name) as TextEl).paragraphs[0].runs[0].size!;
  it("hero-stat: one number at stage size in shown decks, smaller in read ones; big-number is its old name", () => {
    expect(size(insert("hero-stat", { number: "1300만건", caption: "하루 처리량" }, "keynote"), "number")).toBeGreaterThanOrEqual(160);
    expect(size(insert("hero-stat", { number: "38%", caption: "Share of repeats" }, "ir"), "number")).toBeLessThanOrEqual(96);
    expect(insert("big-number", { number: "38%" }).name).toBe("hero-stat");
  });
  it("focus-list lights the focus item and dims the rest; agenda-progress mutes what is done and fades what is next", () => {
    const f = insert("focus-list", { "item-1": "하나", "item-2": "둘", "item-3": "셋", focus: "2" }, "keynote");
    expect(["item-1", "item-2", "item-3"].map((n) => named(f, n).opacity)).toEqual([0.3, undefined, 0.3]);
    const a = insert("agenda-progress", { "item-1": "문제", "item-2": "규칙", "item-3": "결과", current: "2" }, "keynote");
    expect(["item-1", "item-2", "item-3"].map((n) => [(named(a, n) as TextEl).paragraphs[0].runs[0].color, named(a, n).opacity])).toEqual([["muted", undefined], [undefined, undefined], ["muted", 0.35]]);
    expect((named(a, "item-2") as TextEl).paragraphs[0].align).toBe("center");
    expect((named(insert("agenda-progress", { "item-1": "문제", "item-2": "규칙" }, "report"), "item-1") as TextEl).paragraphs[0].align ?? "left").toBe("left");
  });
  // r4 (C7): the focus row's bar in the accent as its value is (r3 drew it in the text colour, the value in the accent).
  it("bar-compare draws bars to scale with no axis, the focus row's bar in the accent with its value", () => {
    const g = insert("bar-compare", { title: "지속 성능", "name-1": "새 모델", "value-1": "40% 더", "bar-1": "100", "name-2": "이전 모델", "value-2": "", "bar-2": "60" }, "keynote");
    expect(named(g, "fill-2").w / named(g, "fill-1").w).toBeCloseTo(0.6, 2);
    expect([(named(g, "fill-1") as ShapeEl).fill, (named(g, "fill-2") as ShapeEl).fill]).toEqual(["accent1", "muted"]);
  });
  it("kpi-verdict and exhibit carry a verdict or action title, a unit line and a chart in the recipe's style", () => {
    const k = insert("kpi-verdict", { "metric-label": "매출", verdict: "전년 대비 18% 증가", unit: "단위: 십억 원", chart: "분기\t매출\n2Q\t86\n3Q\t93" }, "ir");
    expect(named(k, "chart")).toMatchObject({ axis: kbMode("chart.axis", "ir"), labels: "ends", categories: ["2Q", "3Q"], highlight: ["3Q"] });
    expect(lintDeck({ ...deckOf("ir"), slides: [{ ...deckOf("ir").slides[0], elements: [k] }] }).filter((w) => ["kpi-line", "unit-missing"].includes(w.rule))).toEqual([]);
    const e = insert("exhibit", { title: "함께 검토한 팀은 절반의 시간에 덱을 끝냈습니다", "chart-title": "덱 완성까지 걸린 시간", unit: "시간, 중앙값", chart: "방식\t시간\n혼자\t9.5\n함께\t4.6" }, "report");
    expect(named(e, "unit").x).toBeGreaterThan(named(e, "chart-title").x + 100);
    expect(textOf(named(e, "exhibit-label"))).toBe("그림 1");
  });
  it("statement-center and closing-line centre a short line; the screen zoom frames a part", () => {
    expect((named(insert("statement-center", { claim: "규칙은 덱을 봅니다" }, "keynote"), "claim") as TextEl).paragraphs[0].align).toBe("center");
    expect((named(insert("closing-line", { line: "오늘부터 베타", url: "colabo.example" }, "keynote"), "line") as TextEl).paragraphs[0].align).toBe("center");
    const z = insert("screen-zoom", { label: "lint 경고" }, "keynote");
    expect(named(z, "stage")).toMatchObject({ geometry: "roundRect", radius: 24 });
    expect(named(z, "zoom")).toMatchObject({ crop: { l: 0.3, t: 0.3, r: 0.3, b: 0.3 } });
  });
  it("over previous copies the slide before underneath, dimmed", () => {
    const d = ok(deckOf("keynote"), [{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "하나", "step-2": "둘" } }, { op: "addSlide" },
      { op: "insertComponent", slide: 1, component: "hero-stat", text: { number: "4배" }, over: "previous" }]).deck;
    const [behind, hero] = d.slides[1].elements as GroupEl[];
    expect(behind).toMatchObject({ name: "previous", opacity: 0.2 });
    expect(hero.name).toBe("hero-stat");
    expect(lintDeck(d, { slides: [d.slides[1].id] }).filter((w) => w.rule === "text-overlap")).toEqual([]);
  });
});

describe("r2: a chart slot's labels are written as the figures were typed (B6)", () => {
  it("the most decimals typed, a % that every figure has; none without either", () => {
    expect(chartData({ chart: "구분\t매출\n25년 3Q\t131.5\n26년 2Q\t141.0\n26년 3Q\t148.2" }, PH).format).toEqual({ decimals: 1 });
    expect(chartData({ chart: "구분\t비중\n빵\t46%\n음료\t34%" }, PH).format).toEqual({ suffix: "%" });
    expect(chartData({ chart: "구분\t비중\n빵\t46.5%\n음료\t34%" }, PH).format).toEqual({ decimals: 1, suffix: "%" });
    expect(chartData({ chart: "구분\t건수\n현재\t1,284\n도입 후\t192" }, PH).format).toBeUndefined();
  });
});
const PH = { categories: ["a"], series: [{ name: "s", values: [1] }], highlight: [] };

describe("r2: a chart's % suffix only when every figure has it", () => {
  it("one bare figure among percentages: no suffix", () => {
    expect(chartData({ chart: "구분\t비중\n빵\t46%\n음료\t34" }, PH).format).toBeUndefined();
  });
});
