// @vitest-environment happy-dom
// Round 13 fixes (W6c): what the re-review of fix/r7-frictions found. Examples from a city library, never the test briefs.
import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { DeckSchema, newDeck, slotOf, type ChartEl, type Deck, type Element, type GroupEl, type TableEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { decodeDeck, encodeDeck, mendedIn } from "./file";
import { BUILTIN_COMPONENTS, getComponent, slotsOf } from "./components";
import { getAsset, putAsset } from "./assets";
import { touchingLabels } from "./chart";
import { lintDeck } from "../lint/rules";
import { scaleOf } from "../kb";
import { decodeRecovery } from "../editor/recovery";
import { commit, getState, setDeck, undo } from "../editor/store";

const ok = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (!r.ok) throw new Error(r.message); return r; };
const refused = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (r.ok) throw new Error("accepted"); return r; };
const deckFor = (preset: string, recipe: string) => ok(newDeck(), [{ op: "setTheme", preset, recipe }]).deck;
const group = (d: Deck, name: string) => d.slides[0].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
const notes = (r: { notes?: string[] }) => (r.notes ?? []).join("\n");
const ins = (slide: number, component: string, text?: Record<string, string>, more: Record<string, unknown> = {}) => ({ op: "insertComponent", slide, component, ...(text && { text }), ...more });
const overlaps = (d: Deck) => lintDeck(d).filter((f) => f.rule === "text-overlap").map((f) => f.message);
/** The deck as it opens again, and that its file is sound as written (opening repairs one that is not). */
const opens = (d: Deck) => { DeckSchema.parse(JSON.parse(JSON.stringify(d))); return decodeDeck(encodeDeck(d, getAsset)).deck; };
/** A file of `d` as an older build may have written it: its slides changed by hand. */
const file = (d: Deck, change: (els: any[]) => void) => { const raw = structuredClone(d); change(raw.slides[0].elements); return zipSync({ "deck.json": strToU8(JSON.stringify(raw)) }); };

const PAGE = { title: "지점 이용", headline: "강변관이 대출을 이끌었다", body: "강변관 대출은 두 해 이어 늘었다\n북부관은 공사로 한 달 닫았다", source: "자료: 도서관 통계" };
const PAIR = { "chart-1-title": "대출(만 권)", "chart-1": "관\t대출\n강변\t14\n중앙\t12\n북부\t9", "chart-2-title": "방문(만 명)", "chart-2": "관\t방문\n강변\t21\n중앙\t18\n북부\t11" };
const page = (more: object = {}) => ok(deckFor("ink", "report"), [ins(0, "report-page", { ...PAGE, ...more })]).deck;
const rows = (n: number) => "관\t수\n" + Array.from({ length: n }, (_, i) => `${i + 1}관\t${i * 7}`).join("\n");
const body = (d: Deck) => part(group(d, "report-page"), "body");

describe("r13 C1: no accepted call leaves a deck that does not open again", () => {
  const SPEC = Object.fromEntries([1, 2, 3, 4].flatMap((i) => [["key-" + i, "항목 " + i], ["value-" + i, "첫 줄\n둘째 줄\n셋째 줄\n넷째 줄"]]));
  it.each([["table-clean", { table: rows(9) }], ["table-clean", { table: rows(12) }], ["spec-list", SPEC]])("%s leaves the bullets no room: they stay, whole and on the slide, and the result and lint say so", (c, text) => {
    const was = page(), r = ok(was, [ins(0, c, text as Record<string, string>)]), b = body(r.deck);
    expect(opens(r.deck)).toEqual(r.deck);
    expect([b.x, b.y, b.w, b.h]).toEqual([body(was).x, body(was).y, body(was).w, body(was).h]);
    expect(b.paragraphs[0].runs[0].size).toBe(body(was).paragraphs[0].runs[0].size);
    expect(notes(r)).toMatch(new RegExp(`"${c}" ends at y \\d+ and leaves the bullets no room under it: they stay at y 244–632 and the two are drawn over each other \\(lint text-overlap\\)\\. The page cannot hold both: move the block or the bullets to another slide, or put less in the block`));
    expect(overlaps(r.deck).some((m) => m.includes('"body"'))).toBe(true);
    // The block brings its own top rule.
    expect(lintDeck(r.deck).filter((f) => f.rule === "double-rule")).toEqual([]);
  });
  it("a row fewer still shares the page", () => {
    const r = ok(page(), [ins(0, "table-clean", { table: rows(5) })]), b = body(r.deck);
    expect(notes(r)).toContain("share the body area");
    expect(b.y + b.h).toBe(632);
  });
  it("under a block the user locked low on the page there is no room: the bullets take the room above it", () => {
    const d = ok(page(), [ins(0, "chart-pair", PAIR), { op: "update", target: "chart-pair", props: { y: 390 } }, { op: "update", target: "chart-pair", props: { locked: true } }]).deck;
    const r = ok(d, [ins(0, "report-page", { body: "한 줄\n두 줄\n세 줄" }, { replace: "report-page" })]), b = body(r.deck);
    expect(opens(r.deck)).toEqual(r.deck);
    expect(b.y).toBe(244);
    expect(b.y + b.h).toBeLessThanOrEqual(390 - 24);
    expect(group(r.deck, "chart-pair")).toEqual(group(d, "chart-pair"));
    expect(notes(r)).toMatch(/"chart-pair" ends at y \d+ and leaves the bullets no room under it: they go above it \(y 244–\d+\)/);
    expect(notes(r)).not.toContain("go under it");
    expect(part(group(r.deck, "report-page"), "rule")).toBeTruthy();
    expect(overlaps(r.deck)).toEqual([]);
  });
  it("and where it has none above either, they stay and it is said", () => {
    const d = ok(page(), [ins(0, "chart-pair", PAIR), { op: "update", target: "chart-pair", props: { y: 270, h: 380 } }, { op: "update", target: "chart-pair", props: { locked: true } }]).deck;
    const r = ok(d, [ins(0, "report-page", { body: "한 줄\n두 줄\n세 줄" }, { replace: "report-page" })]);
    expect(opens(r.deck)).toEqual(r.deck);
    expect(notes(r)).toContain("ask the user to unlock it");
    expect(overlaps(r.deck).some((m) => m.includes('"body"'))).toBe(true);
  });
  it("the share's note says where a locked block is", () => {
    const d = ok(page(), [ins(0, "chart-pair", PAIR, { h: 160 }), { op: "update", target: "chart-pair", props: { y: 300 } }, { op: "update", target: "chart-pair", props: { locked: true } }]).deck;
    expect(notes(ok(d, [ins(0, "report-page", { body: "한 줄" }, { replace: "report-page" })]))).toContain("chart-pair y 300–");
  });
  it("a page scaled to nothing has no lines to lay out, a page whose head lies at the foot no body area", () => {
    const tiny = ok(page(), [ins(0, "report-page", {}, { replace: "report-page", w: 1 })]).deck;
    const low = ok(page(), [ins(0, "report-page", {}, { replace: "report-page", y: 600 })]).deck;
    for (const d of [tiny, low]) { const r = ok(d, [ins(0, "metric-grid", { "metric-1": "1", "label-1": "a", "metric-2": "2", "label-2": "b" })]); expect(opens(r.deck)).toEqual(r.deck); }
  });

  describe("the net: an op that would write what a file cannot hold is refused", () => {
    const wide = () => ok(deckFor("ink", "pitch"), [ins(0, "statement", { claim: "책은 가까이" }, { x: 600, w: 1e308 })]).deck;
    const bad = { op: "insertComponent", slide: 0, component: "statement", replace: "statement" };
    it("with the element, the value and nothing changed", () => {
      const d = wide(), r = refused(d, [bad]);
      expect(r).toMatchObject({ index: 0 });
      expect(r.message).toMatch(/^this would leave 'statement' on slide 1 \[s_\w+\] index 0 with a value a saved deck cannot hold \(x NaN: .*\), so it was not done; try another place or size, or less content$/);
      expect(opens(d)).toBeTruthy();
    });
    it("in a batch, by the op that did it; one a later op mends is accepted", () => {
      const r = refused(wide(), [{ op: "addSlide" }, bad, { op: "addSlide" }]);
      expect(r.index).toBe(1);
      expect(ok(wide(), [bad, { op: "delete", target: "statement" }]).deck.slides[0].elements).toEqual([]);
    });
    it("in the editor's commit, which leaves the deck and the history as they were, so undo and redo hold sound decks", () => {
      setDeck(wide(), null);
      const was = getState();
      expect(commit([bad]).ok).toBe(false);
      expect(getState()).toBe(was);
      expect(commit([{ op: "addSlide" }]).ok).toBe(true);
      undo();
      expect(getState().history.future.every((d) => !!opens(d))).toBe(true);
    });
    it("not what came in so, which can still be mended", () => {
      const raw = structuredClone(page());
      (body(raw) as { h: number }).h = -8;
      const name = { op: "update", target: "title", props: { text: "새 제목" } };
      expect(applyOps(raw, [name]).ok).toBe(true);
      expect(opens(ok(raw, [{ op: "update", target: "body", props: { h: 100 } }]).deck)).toBeTruthy();
    });
    it("a theme a file cannot hold", () => {
      const d = deckFor("ink", "pitch");
      expect(applyOps({ ...d, minutes: 999 }, [{ op: "setTheme", recipe: "report" }]).ok).toBe(true); // came in so
    });
  });
  it("over previous on an empty slide is refused in words", () => {
    const d = ok(deckFor("ink", "pitch"), [{ op: "addSlide" }]).deck;
    expect(refused(d, [ins(1, "process", { "step-1": "가", "step-2": "나" }, { over: "previous" })]).message).toBe("insertComponent: over previous: the slide before this one has nothing on it");
  });

  describe("a file older builds wrote so opens, repaired", () => {
    it("bullets of a negative height are a line high, on the slide; all else is as it was", () => {
      for (const [y, h] of [[640, -8], [752, -120], [848, -216]]) {
        const d = page(), got = decodeDeck(file(d, ([g]) => { const b = g.children.find((e: Element) => e.name === "body"); Object.assign(b, { y, h }); g.h = 400; })).deck, b = body(got);
        expect(b.h).toBe(Math.ceil(Math.max(...b.paragraphs.flatMap((p) => p.runs.map((r) => r.size! * p.lineHeight!)))) + 4);
        expect(b.y).toBe(Math.min(y, 720 - b.h));
        const strip = (x: Deck) => JSON.stringify(walk(x.slides[0].elements).map((n) => n.el).filter((e) => e.type !== "group" && e.name !== "body"));
        expect(strip(got)).toBe(strip(d));
        expect(opens(got)).toEqual(got);
        expect(b.paragraphs).toEqual(body(d).paragraphs);
      }
    });
    it("numbers that came out as none, in boxes, runs and tracks", () => {
      const d = ok(page(), [ins(0, "table-clean", { table: rows(3) }), { op: "add", slide: 0, element: { type: "chart", kind: "bar", name: "c", categories: ["가"], series: [{ name: "s", values: [1] }] } }]).deck;
      const got = decodeDeck(file(d, (els) => {
        const [g] = els, b = g.children.find((e: Element) => e.name === "body"), t = walk(els).map((n) => n.el).find((e) => e.type === "table") as any, c = els.find((e) => e.name === "c");
        Object.assign(g, { y: null, h: null });
        Object.assign(b, { y: null, h: null });
        b.paragraphs[0].lineHeight = null; b.paragraphs[0].runs[0].size = null;
        Object.assign(t, { w: null, columns: t.columns.map(() => null) });
        Object.assign(c, { h: null });
      })).deck;
      expect(opens(got)).toEqual(got);
      const c = got.slides[0].elements.find((e) => e.name === "c")!;
      expect(c.h).toBeGreaterThan(100); // to be seen
      expect(mendedIn(got).join("\n")).toMatch(/slide 1 "body": its box was .*\n.*slide 1 "report-page"|"c": its box was/);
      const g = group(got, "report-page");
      expect([g.y, g.y + g.h]).toEqual([Math.min(...g.children.map((e) => e.y)), Math.max(...g.children.map((e) => e.y + e.h))]);
    });
    it("a recovery draft too", async () => {
      const bytes = zipSync({ "recovery.json": strToU8(JSON.stringify({ version: 1, filePath: null })), "document.colabo": file(page(), ([g]) => { g.children.find((e: Element) => e.name === "body").h = -48; }) });
      expect(body((await decodeRecovery(bytes)).deck).h).toBeGreaterThan(20);
    });
    it("opens with unsaved changes; a sound file does not", () => {
      const bad = decodeDeck(file(page(), ([g]) => { g.children.find((e: Element) => e.name === "body").h = -48; })).deck;
      expect(mendedIn(bad)).toEqual([expect.stringMatching(/^slide 1 "body": its box was 80,\d+,\d+,-48 \(x, y, w, h\) and is /)]);
      setDeck(bad, "/tmp/a.colabo");
      expect(getState().dirty).toBe(true);
      const good = decodeDeck(encodeDeck(page(), getAsset)).deck;
      setDeck(good, "/tmp/a.colabo");
      expect([getState().dirty, mendedIn(good)]).toEqual([false, []]);
    });
    it.each<[string, (els: any[]) => void]>([
      ["a figure that is none", (els) => { els.find((e) => e.name === "c").series[0].values[0] = null; }],
      ["a number written as text", (els) => { els.find((e) => e.name === "c").x = "300"; }],
      ["a chart of a negative height", (els) => { els.find((e) => e.name === "c").h = -300; }],
      ["a text of a height in words", (els) => { els[0].children.find((e: Element) => e.name === "body").h = "300"; }],
      ["rows written as text", (els) => { els.find((e) => e.name === "table-clean").children.find((e: Element) => e.type === "table").rows = ["48", "88", "88", "88"]; }],
      ["an option that is none", (els) => { els.find((e) => e.name === "c").opacity = null; }],
      ["an unknown key that is none", (els) => { els.find((e) => e.name === "c").glow = null; }],
    ])("what no Colabo wrote is refused, not guessed: %s", (_, change) => {
      const d = ok(page(), [ins(0, "table-clean", { table: rows(3) }), { op: "add", slide: 0, element: { type: "chart", kind: "bar", name: "c", categories: ["가"], series: [{ name: "s", values: [1] }] } }]).deck;
      expect(() => decodeDeck(file(d, change))).toThrow(/^invalid deck: slides\.0/);
    });
    it("what no repair mends is refused as before", () => {
      expect(() => decodeDeck(file(page(), ([g]) => { g.type = "blob"; }))).toThrow(/invalid deck/);
      expect(JSON.parse(strFromU8(unzipSync(encodeDeck(page(), getAsset))["deck.json"])).version).toBe(1);
    });
  });

  it.each([1, 2])("random inserts, replaces, moves and locks: every accepted op leaves a deck that opens (seed %i)", (seed0) => {
    let seed = seed0;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const W = ["이용", "강변관 대출이 두 해 이어 늘었다", "82%", "1,234,567억 원", "짧게\n두 줄\n세 줄\n네 줄"];
    const val = (s: string): string => s === "table" ? rows(pick([1, 3, 9, 20])) : /^chart/.test(s) && !/title/.test(s) ? "관\t수(건)\n" + Array.from({ length: pick([1, 3, 12]) }, (_, i) => `관${i}\t${pick([0, 5, 14, -3])}`).join("\n") : /^(focus|current|recommend|recommended|bar-\d|now-at|spec-\d-at)/.test(s) ? pick(["1", "2", "9"]) : s === "size" ? pick(["12", "64", "999"]) : s === "variant" ? pick(["rows", "columns"]) : /^(anchor|gradient|credit)$/.test(s) ? "" : pick(W);
    const bad: string[] = [];
    let n = 0;
    for (let t = 0; t < 400; t++) {
      const recipe = pick(["keynote", "pitch", "report", "ir", "review"]);
      let d = deckFor("ink", recipe);
      if (rnd() < 0.8) d = ok(d, [ins(0, "report-page", { ...PAGE, body: Array.from({ length: pick([1, 3, 8]) }, (_, i) => "줄 " + i).join("\n") })]).deck;
      const log = [recipe];
      for (let k = 0; k < 4; k++) {
        const c = rnd() < 0.4 ? getComponent(pick(["table-clean", "spec-list", "comparison", "chart-pair", "process", "pricing"]))! : pick(BUILTIN_COMPONENTS), slots = [...new Set(slotsOf(c, scaleOf(recipe as "report")) as string[])], text: Record<string, string> = {};
        for (const s of slots) if (rnd() < 0.7 && val(s)) text[s] = val(s) || W[0];
        for (const s of c.required ?? []) text[s] ??= val(s);
        const geo = Object.fromEntries(["x", "y", "w", "h"].flatMap((g) => (rnd() < 0.3 ? [[g, pick(g === "x" || g === "y" ? [-50, 0, 80, 244, 600, 900] : [1, 5, 40, 300, 560, 2000])]] : [])));
        const gs = d.slides[0].elements.filter((e) => e.type === "group"), rep = gs.length && rnd() < 0.4 ? pick(gs) as GroupEl : undefined, a = pick(["ins", "ins", "lock", "move"]);
        const op = a === "ins" || !gs.length ? ins(0, rep?.component?.id ?? c.id, rep ? {} : text, { ...geo, ...(rep && { replace: rep.id }) })
          : { op: "update", target: pick(gs).id, props: a === "lock" ? { locked: true } : { y: pick([0, 200, 390, 600]), ...(rnd() < 0.3 && { h: pick([1, 40, 900]) }) } };
        const r = applyOps(d, [op]);
        if (!r.ok) continue;
        d = r.deck; n++; log.push(JSON.stringify(op).slice(0, 120));
        try { opens(d); } catch (e) { bad.push(`${(e as Error).message} ${log.join(" > ")}`); break; }
      }
    }
    expect(n).toBeGreaterThan(400);
    expect(bad).toEqual([]);
  });
});

describe("r13 n1: the note on a focus is what is lit", () => {
  const chart = { "chart-focus": { takeaway: "늘었다" }, exhibit: { title: "대출이 늘었다" }, "kpi-verdict": { verdict: "대출이 늘었다" } };
  const DATA = "해\t건\n2024\t12\n2025\t19";
  it.each(Object.entries(chart))("%s: a number that lights a bar, by its name or its place, is no miss, and is recorded", (c, text) => {
    for (const [focus, lit] of [["2025", "2025"], ["2024", "2024"], ["1", "2024"], ["2", "2025"]]) {
      const r = ok(deckFor("ink", "report"), [ins(0, c, { ...text, chart: DATA, focus })]), g = group(r.deck, c);
      expect(part<ChartEl>(g, "chart").highlight, focus).toEqual([lit]);
      expect(notes(r), focus).not.toMatch(/names no/);
      expect(g.component!.options.focus).toBe(focus);
      const again = ok(r.deck, [ins(0, c, {}, { replace: c })]);
      expect(part<ChartEl>(group(again.deck, c), "chart").highlight, focus).toEqual([lit]);
      expect(notes(again), focus).not.toContain("dropped");
    }
    for (const focus of ["9", "2031", "없음"]) {
      const r = ok(deckFor("ink", "report"), [ins(0, c, { ...text, chart: DATA, focus })]);
      expect(part<ChartEl>(group(r.deck, c), "chart").highlight ?? []).toEqual([]);
      expect(notes(r)).toContain(`"focus":"${focus}" names nothing here, so nothing is lit by it (a row's number, 1–2, or a category's name: 2024, 2025)`);
    }
  });
  it("a pair's focus-1 and focus-2, a series by its name", () => {
    const r = ok(deckFor("ink", "report"), [ins(0, "chart-pair", { ...PAIR, "focus-1": "2", "focus-2": "8" })]);
    expect(notes(r)).not.toContain('"focus-1"');
    expect(notes(r)).toContain(`"focus-2":"8" names nothing here`);
    const s = ok(deckFor("ink", "report"), [ins(0, "exhibit", { title: "늘었다", chart: "관\t작년\t올해\n강변\t1\t2", focus: "작년" })]);
    expect(notes(s)).not.toMatch(/names no/);
    expect(notes(ok(deckFor("ink", "report"), [ins(0, "exhibit", { title: "늘었다", chart: "관\t작년\t올해\n강변\t1\t2", focus: "재작년" })]))).toContain("a category's or a series' name: 강변, 작년, 올해");
  });
  it("an item there is not: no claim that none is lit, for the layout lights its own", () => {
    const G = { "metric-1": "82%", "label-1": "이행률", "metric-2": "24분", "label-2": "대기", "metric-3": "3배", "label-3": "회전" };
    for (const focus of ["9", "이행률"]) {
      const r = ok(deckFor("ink", "report"), [ins(0, "metric-grid", { ...G, focus })]);
      expect(notes(r)).toContain(`"focus":"${focus}" names no item here (it takes an item's number: 1–3); what is lit, if anything, is the layout's choice`);
      expect(notes(r)).not.toContain("nothing is lit");
    }
    for (const focus of ["1", "3", "0", "none"]) expect(notes(ok(deckFor("ink", "report"), [ins(0, "metric-grid", { ...G, focus })])), focus).not.toMatch(/names no/);
    const cmp = (recommend: string) => notes(ok(deckFor("ink", "report"), [ins(0, "comparison", { "left-title": "지금", "left-1": "손으로", "right-title": "바꾼 뒤", "right-1": "자동", recommend })]));
    expect(cmp("2")).not.toMatch(/names no/);
    expect(cmp("3")).toContain('"recommend":"3" names no item here (it takes an item\'s number: 1, 2)');
  });
});

describe("r13 n2: a block over locked bullets", () => {
  const locked = () => ok(page(), [{ op: "update", target: "report-page", props: { locked: true } }]).deck;
  it("keeps out of the head message's band, and the bullets are as they were", () => {
    const d = locked(), r = ok(d, [ins(0, "chart-pair", PAIR)]), g = group(r.deck, "chart-pair");
    const top = Math.min(...walk(g.children).map((n) => n.el.y)), head = part(group(d, "report-page"), "headline");
    expect(top).toBeGreaterThanOrEqual(head.y + head.h);
    expect(group(r.deck, "report-page")).toEqual(group(d, "report-page"));
    expect(notes(r)).toContain("are locked by the user and stay where they are");
    expect(overlaps(r.deck).some((m) => m.includes('"headline"'))).toBe(false);
  });
  it("lint says so, also where the bullets lie inside a chart's box; a label put on a bar is none", () => {
    const { "chart-1-title": _a, "chart-2-title": _b, ...bare } = PAIR;
    const r = ok(locked(), [ins(0, "chart-pair", bare)]);
    expect(notes(r)).toContain("lint text-overlap says so");
    expect(overlaps(r.deck).some((m) => /^the chart "chart-1" .* and the text "body" .* overlap/.test(m))).toBe(true);
    const label = ok(deckFor("ink", "report"), [{ op: "add", slide: 0, element: { type: "chart", name: "c", kind: "bar", x: 80, y: 120, w: 1120, h: 480, categories: ["가", "나"], series: [{ name: "a", values: [1, 2] }] } }, { op: "add", slide: 0, element: { type: "text", name: "note", x: 200, y: 300, w: 200, h: 40, paragraphs: [{ runs: [{ text: "최고치", size: 20 }] }] } }]).deck;
    expect(overlaps(label)).toEqual([]);
  });
});

describe("r13 n3: labels are as wide as the font's own figures", () => {
  const chart = (w: number, v = 1234567) => {
    const d = ok(deckFor("ink", "report"), [{ op: "add", slide: 0, element: { type: "chart", name: "c", kind: "bar", x: 80, y: 120, w, h: 480, categories: Array.from({ length: 12 }, (_, i) => i + 1 + "월"), series: [{ name: "a", values: Array.from({ length: 12 }, (_, i) => v + i * 1000) }], labels: "all" } }]).deck;
    return touchingLabels(d.slides[0].elements[0] as ChartEl, d.theme);
  };
  it("twelve of nine figures 10px apart do not touch; 70px narrower they do", () => {
    expect(chart(1120)).toBeUndefined();
    expect(chart(960)).toMatchObject({ by: "label" });
    // Wide figures are no narrower than they are: 4s and 0s.
    expect(chart(1040, 4040400)).toMatchObject({ by: "label" });
  });
});

describe("r13 n6: the unit line is every series'", () => {
  const unit = (head: string) => { const r = ok(deckFor("ink", "report"), [ins(0, "chart-focus", { takeaway: "늘었다", chart: `해\t${head}\n2024\t${head.split("\t").map(() => 12).join("\t")}\n2025\t${head.split("\t").map(() => 19).join("\t")}` })]); return (part(group(r.deck, "chart-focus"), "unit")?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join("")).join(); };
  it("one heading with a unit and one without draws none", () => {
    expect(unit("올해(억 원)\t작년")).toBe("");
    expect(unit("작년\t올해(억 원)")).toBe("");
    expect(unit("올해(억 원)\t작년(연결)")).toBe("");
    expect(unit("올해(억 원)\t작년(억 원)")).toBe("단위: 억 원");
  });
  it.each([["매출(€ bn)", "단위: € bn"], ["단가(원/kg)", "단위: 원/kg"], ["단가(원/㎡)", "단위: 원/㎡"]])("%s: %s", (h, line) => expect(unit(h)).toBe(line));
  it.each(["무게(kg)", "속도(km/h)", "전력(kWh)", "금액(USD)", "금액(bn)"])("%s, which unit-missing does not know either: no line", (h) => expect(unit(h)).toBe(""));
});

describe("r13 n7: the lit row of a table is the one that looks lit", () => {
  const T = { title: "관별 수", table: "관\t수\n강변\t1\n중앙\t2\n북부\t3" };
  const lit = (d: Deck) => { const t = part<TableEl>(group(d, "table-clean"), "table"); return t.cells.map((r, i) => [i, r[0].fill, r[0].paragraphs[0].runs[0].text] as const).filter((x) => x[1] === "surface").map((x) => x[2]); };
  const at = (focus: string) => ok(deckFor("ink", "report"), [ins(0, "table-clean", { ...T, focus })]).deck;
  it("its name edited by hand, the next focus lights one row, and an empty replace keeps it lit", () => {
    const d = ok(at("중앙"), [{ op: "updateCell", target: "table", row: 2, col: 0, props: { paragraphs: [{ runs: [{ text: "중앙관" }] }] } }]).deck;
    expect(lit(ok(d, [ins(0, "table-clean", { focus: "북부" }, { replace: "table-clean" })]).deck)).toEqual(["북부"]);
    const again = ok(d, [ins(0, "table-clean", {}, { replace: "table-clean" })]);
    expect(lit(again.deck)).toEqual(["중앙관"]);
    expect(notes(again)).not.toContain("dropped");
  });
  it("a row put over it by hand, the same", () => {
    const d = at("2"), t = part<TableEl>(group(d, "table-clean"), "table"), plain = structuredClone(t.cells[1]).map((c, k) => ({ ...c, paragraphs: [{ ...c.paragraphs[0], runs: [{ ...c.paragraphs[0].runs[0], text: k ? "9" : "남부" }] }] }));
    const more = ok(d, [{ op: "update", target: t.id, props: { rows: [...t.rows, 40], cells: [t.cells[0], plain, ...t.cells.slice(1)] } }]).deck;
    expect(lit(more)).toEqual(["중앙"]);
    expect(lit(ok(more, [ins(0, "table-clean", { focus: "북부" }, { replace: "table-clean" })]).deck)).toEqual(["북부"]);
    expect(lit(ok(more, [ins(0, "table-clean", {}, { replace: "table-clean" })]).deck)).toEqual(["중앙"]);
  });
  it("a row made bold by hand, with no fill, is not taken for it when the lit one was set plain", () => {
    const d = at("1"), cell = (row: number, col: number, text: string, run: object) => ({ op: "updateCell", target: "table", row, col, props: { paragraphs: [{ runs: [{ text, ...run }] }] } });
    const hand = ok(d, [cell(1, 0, "강변", { weight: 400, color: "text" }), cell(1, 1, "1", { weight: 400 }), cell(3, 0, "북부", { weight: 700, color: "accent1" }), cell(3, 1, "3", { weight: 700 })]).deck;
    const row = part<TableEl>(group(ok(hand, [ins(0, "table-clean", { focus: "2" }, { replace: "table-clean" })]).deck, "table-clean"), "table").cells[3];
    expect([row[0].paragraphs[0].runs[0].weight, row[0].paragraphs[0].runs[0].color, row[1].paragraphs[0].runs[0].weight]).toEqual([700, "accent1", 700]);
  });
});

describe("W6 review 4: the lit row by its record", () => {
  const T = { title: "관별 수", table: "관\t수\n강변\t1\n중앙\t2\n북부\t3" };
  const at = (focus: string) => ok(deckFor("ink", "report"), [ins(0, "table-clean", { ...T, focus })]).deck;
  const cell = (row: number, col: number, text: string, run: object, more: object = {}) => ({ op: "updateCell", target: "table", row, col, props: { paragraphs: [{ runs: [{ text, ...run }] }], ...more } });
  const to = (d: Deck, focus: string) => part<TableEl>(group(ok(d, [ins(0, "table-clean", { focus }, { replace: "table-clean" })]).deck, "table-clean"), "table");
  const look = (t: TableEl, r: number) => [t.cells[r][0].fill, t.cells[r][0].paragraphs[0].runs[0].weight, t.cells[r][0].paragraphs[0].runs[0].color, t.cells[r][1].paragraphs[0].runs[0].weight];
  it.each(["1", "강변"])("n2: a row made bold, accent and filled by hand is the user's, the lit one (focus %s) set plain", (focus) => {
    const d = ok(at(focus), [cell(1, 0, "강변", { weight: 400, color: "text" }, { fill: null }), cell(1, 1, "1", { weight: 400 }, { fill: null }), cell(3, 0, "북부", { weight: 700, color: "accent1" }, { fill: "#ffeeaa" }), cell(3, 1, "3", { weight: 700 }, { fill: "#ffeeaa" })]).deck;
    expect(look(to(d, "2"), 3)).toEqual(["#ffeeaa", 700, "accent1", 700]);
  });
  it.each(["1", "강변"])("n3: a lit row (focus %s) renamed, its fill taken off, is not left bold beside the new one", (focus) => {
    const t = part<TableEl>(group(at(focus), "table-clean"), "table"), run = (k: number) => ({ weight: t.cells[1][k].paragraphs[0].runs[0].weight, color: t.cells[1][k].paragraphs[0].runs[0].color });
    const d = ok(at(focus), [cell(1, 0, "강변(신축)", run(0), { fill: null }), cell(1, 1, "1", run(1), { fill: null })]).deck, after = to(d, "2");
    expect(look(after, 1)).toEqual([undefined, undefined, undefined, undefined]);
    expect(look(after, 2)[0]).toBe("surface");
  });
  it("n3: nor in a deck an older build made, with no record of the row", () => {
    const d = structuredClone(ok(at("강변"), [{ op: "updateCell", target: "table", row: 1, col: 0, props: { paragraphs: [{ runs: [{ text: "강변(신축)", weight: 700, color: "accent1" }] }] } }]).deck);
    delete (group(d, "table-clean").component as { look?: object }).look;
    const after = to(d, "2");
    expect([look(after, 1)[0], look(after, 2)[0]]).toEqual([undefined, "surface"]);
  });
  it("a row moved by hand is found by its name, and one set plain is not lit again by an empty replace's note", () => {
    const d = at("2"), t = part<TableEl>(group(d, "table-clean"), "table");
    const swapped = ok(d, [{ op: "update", target: t.id, props: { cells: [t.cells[0], t.cells[2], t.cells[1], t.cells[3]] } }]).deck;
    const after = to(swapped, "3");
    expect([1, 2, 3].map((r) => look(after, r)[0])).toEqual([undefined, undefined, "surface"]);
  });
});

describe("W6 review 4 n1: a file broken in two places", () => {
  it.each([["a null child", [null]], ["a number", [7]], ["no children", undefined], ["words", "x"]])("a group with a null box and %s is refused with its path, as any broken file", (_, children) => {
    const d = ok(deckFor("ink", "report"), [ins(0, "table-clean", { title: "수", table: "관\t수\n강변\t1" })]).deck;
    expect(() => decodeDeck(file(d, (els) => Object.assign(els[0], { x: null, children })))).toThrow(/^invalid deck: slides\.0\.elements\.0\./);
  });
});

describe("W6 review 3 m3: an item's number written another way", () => {
  const two = { "left-title": "가", "left-1": "나", "right-title": "다", "right-1": "라" };
  it.each(["2.0", "02"])('comparison recommend:"%s" is 2, said', (recommend) => {
    const r = ok(deckFor("ink", "pitch"), [ins(0, "comparison", { ...two, recommend })]), plain = ok(deckFor("ink", "pitch"), [ins(0, "comparison", { ...two, recommend: "2" })]);
    expect(notes(r)).toContain(`"recommend":"${recommend}" is read as 2`);
    expect(group(r.deck, "comparison").children.length).toBe(group(plain.deck, "comparison").children.length);
    expect(group(r.deck, "comparison").component!.options.recommend).toBe("2");
  });
  it('timeline-years current:"02" marks the second', () => {
    const years = { "year-1": "2024", "event-1": "시작", "year-2": "2025", "event-2": "확장", "year-3": "2026", "event-3": "정착" };
    const draw = (current: string) => JSON.stringify(group(ok(deckFor("ink", "pitch"), [ins(0, "timeline-years", { ...years, current })]).deck, "timeline-years").children.map((e) => ({ ...e, id: "" })));
    expect(draw("02")).toBe(draw("2"));
    expect(draw("02")).not.toBe(draw("3"));
  });
  it("a table names its rows by their words: \"02\" is the row called that", () => {
    const r = ok(deckFor("ink", "report"), [ins(0, "table-clean", { title: "동", table: "동\t수\n01\t1\n02\t2\n2\t3", focus: "02" })]);
    expect(part<TableEl>(group(r.deck, "table-clean"), "table").cells.map((c) => c[0].fill === "surface")).toEqual([false, false, true, false]);
  });
});

describe("r13 n9: words' colours on a photo and off it", () => {
  const PX = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  async function photo(tone: string, n: number) { const id = await putAsset(new Uint8Array([...PX, ...Array(n).fill(0)])); Object.assign(getAsset(id)!, { width: 2560, height: 1440, grid: Array.from({ length: 64 }, () => tone), spread: undefined }); return id; }
  const claim = (d: Deck) => part(group(d, "statement-center"), "claim"), colours = (d: Deck) => claim(d).paragraphs.map((p) => p.runs.map((r) => r.color ?? null));
  const two = [{ runs: [{ text: "천천히 ", color: "muted" }, { text: "걸으면", color: "accent2" }] }, { runs: [{ text: "더 많이 보인다" }] }];
  const put = async () => ok(deckFor("ink", "keynote"), [{ ...ins(0, "statement-center", {}), text: { claim: two }, images: { image: await photo("#101010ff", 7) } }]).deck;
  const again = (d: Deck, more: object = {}) => ok(d, [{ ...ins(0, "statement-center", {}, { replace: "statement-center" }), ...more }]).deck;

  it("a two-tone claim has its own colours back with the photo gone", async () => {
    const d = await put();
    expect(colours(d)[0]).not.toEqual(["muted", "accent2"]);
    const off = again(d, { images: { image: "none" } });
    expect(colours(off)[0]).toEqual(["muted", "accent2"]);
    // And after re-runs, a move and another photo of its tone in between.
    const later = again(again(ok(d, [{ op: "update", target: "statement-center", props: { opacity: 1 } }]).deck), { images: { image: await photo("#141414ff", 8) } });
    expect(colours(again(later, { images: { image: "none" } }))[0]).toEqual(["muted", "accent2"]);
  });
  it("a run set to the ground's colour by hand stays while its photo does, and is none on no photo", async () => {
    const d0 = await put(), ps = structuredClone(claim(d0).paragraphs);
    const hand = ps[1].runs[0];
    expect(hand.color).not.toBe("bg"); // the payoff, in its accent
    hand.color = "bg";
    const d = ok(d0, [{ op: "update", target: claim(d0).id, props: { paragraphs: ps }, exact: true }]).deck;
    expect(colours(again(d))[1]).toEqual(["bg"]);
    expect(colours(again(again(d)))[1]).toEqual(["bg"]);
    expect(colours(again(d, { images: { image: "none" } }))[1]).not.toEqual(["bg"]);
  });
});
