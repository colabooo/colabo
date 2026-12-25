// @vitest-environment happy-dom
// What applyOps accepts and refuses: no accepted call leaves a deck that does not open again, a bad slot never blocks a
// deck from opening, a broken file is read, errors count slides as results do. Titles keep their round and item ids (r4
// B8, r10 M2, …): item numbers are the friction logs' and the reviews'. Examples are from other trades (a clinic
// network, a ferry line, a city library, a hospital), never the test briefs.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync, strFromU8, unzipSync } from "fflate";
import { DeckSchema, newDeck, slotOf, type Deck, type Element, type GroupEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { ok, deckFor, els, notes, ins } from "./fixtures/deck";
import { decodeDeck, encodeDeck, mendedIn } from "./file";
import { getAsset } from "./assets";
import { BUILTIN_COMPONENTS, getComponent, slotsOf } from "./components";
import { lintDeck } from "../lint/rules";
import { scaleOf } from "../kb";
import { decodeRecovery } from "../editor/recovery";
import { commit, getState, setDeck, undo } from "../editor/store";

const failure = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); return r.ok ? "" : r.message; };
const refused = (d: Deck, ops: unknown[]) => { const r = applyOps(d, ops); if (r.ok) throw new Error("accepted"); return r; };
const group = (d: Deck, name: string) => d.slides[0].elements.find((e) => e.name === name) as GroupEl;
const part = <T extends Element = TextEl>(g: GroupEl, slot: string) => walk(g.children).map((n) => n.el).find((e) => slotOf(e) === slot) as T;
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

describe("r10 M1: a bad slot never blocks a deck from opening", () => {
  // One element of every type at the top level, and the same inside a group inside a group.
  const each = (): Record<string, unknown>[] => [
    { type: "text", paragraphs: [{ runs: [{ text: "예약" }] }] },
    { type: "shape", geometry: "rect" },
    { type: "image", fit: "cover" },
    { type: "table", columns: [100], rows: [40], cells: [[{ paragraphs: [{ runs: [{ text: "x" }] }] }]], w: 100, h: 40 },
    { type: "chart", kind: "bar", categories: ["a"], series: [{ name: "s", values: [1] }] },
  ];
  const rawDeck = (slot: unknown) => {
    let k = 0;
    const el = (e: Record<string, unknown>) => ({ x: 0, y: 0, w: 100, h: 40, ...e, id: `e${++k}`, name: `part-${k}`, slot });
    const g = (children: unknown[]) => el({ type: "group", children });
    return { ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [...each().map(el), g([...each().map(el), g(each().map(el))])] }] };
  };
  const open = (raw: unknown) => decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck;
  for (const bad of ["", "  ", 5, 0, null, true, ["x"], {}, { a: 1 }])
    it(`${JSON.stringify(bad)} is dropped on every element type, nested too, and the part reads by its name`, () => {
      const d = open(rawDeck(bad)), all = els(d);
      expect(all).toHaveLength(17);
      expect(new Set(all.map((e) => e.type)).size).toBe(6);
      expect(all.every((e) => e.slot === undefined && slotOf(e) === e.name)).toBe(true);
      // What is saved again has no slot left.
      expect(JSON.stringify(d)).not.toContain('"slot"');
    });
  it("a slot that is a name is kept through a save", () => {
    const d = open(rawDeck("metric-1"));
    expect(els(decodeDeck(encodeDeck(d, getAsset)).deck).every((e) => e.slot === "metric-1")).toBe(true);
  });
  it("a deck without slots reads as it was (no key is added)", () => {
    const { slot: _s, ...e } = rawDeck("x").slides[0].elements[0] as Record<string, unknown>;
    const d = open({ ...newDeck(), slides: [{ ...newDeck().slides[0], elements: [e] }] });
    expect("slot" in d.slides[0].elements[0]).toBe(false);
  });
  it("an op still cannot write one that is no name", () => {
    for (const slot of ["", 5, null]) expect(failure(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "t", slot } }])).toMatch(/slot/);
  });
  it("a file of a later version, or with a part this build does not know, says a newer Colabo made it", () => {
    expect(() => open({ ...newDeck(), version: 2 })).toThrow(/invalid deck: .*newer Colabo \(file version 2; this one reads version 1\)/);
    const raw = rawDeck("x") as unknown as { slides: { elements: Record<string, unknown>[] }[] };
    raw.slides[0].elements[0].glow = 1;
    expect(() => open(raw)).toThrow(/invalid deck: slides\.0\.elements\.0: Unrecognized key: "glow".*newer Colabo/);
    expect(() => open({ ...newDeck(), version: "1" })).toThrow(/invalid deck: version/);
  });
  it("DeckSchema alone takes it too (recovery, undo)", () => expect(DeckSchema.safeParse(rawDeck("")).success).toBe(true));
});

describe("r10 m6: an error counts slides as results do: the number from 1, the id, the index an op takes", () => {
  const deck = () => ok(deckFor("forest", "pitch"), [{ op: "addSlide" }, { op: "addSlide" }, ins(2, "statement", { claim: "한 문장" }), { op: "add", slide: 1, element: { type: "text", name: "note" } }]).deck;
  const says = (op: unknown, i: number, d = deck()) => { const m = failure(d, [op]); expect([op, m]).toEqual([op, expect.stringContaining(`slide ${i + 1} [${d.slides[i].id}] index ${i}`)]); };
  it("stepRun, add to a parent, a replace on another slide, setAnimations (there, and where it is)", () => {
    says({ op: "stepRun", slide: 2, steps: [{ focus: ["nope"] }] }, 2);
    says({ op: "add", slide: 2, parent: "nope", element: { type: "text" } }, 2);
    says(ins(1, "statement", { claim: "x" }, { replace: "claim" }), 1, ok(deck(), [{ op: "add", slide: 1, element: { type: "group", name: "box", children: [{ type: "text", name: "claim" }] } }]).deck);
    const d = deck(), anim = { op: "setAnimations", slide: 2, animations: [{ target: "note", kind: "entrance", effect: "fade" }] };
    says(anim, 2, d);
    says(anim, 1, d);
    says({ op: "setAnimations", slide: 0, animations: [{ target: "ghost", kind: "entrance", effect: "fade" }] }, 0);
    const run = ok(deck(), [{ op: "stepRun", slide: 2, steps: [{ focus: ["claim"] }, { focus: ["claim"] }] }]).deck;
    says({ op: "stepRun", slide: 3, steps: [{ focus: ["claim"] }] }, 3, run);
    says({ op: "stepRun", slide: 3, steps: [{ focus: ["claim"] }] }, 2, run);
  });
  it("no error message of the core or the bridge names a slide by its index alone", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/core/ops.ts", "src/core/draft.ts", "src/core/record.ts", "src/core/holdSizes.ts", "src/core/insert.ts", "src/ai/bridge.ts", "src/ai/apply.ts", "src/ai/exportTool.ts", "src/ai/result.ts", "src/ai/seen.ts", "src/ai/player.ts", "src/ai/images.ts", "src/ai/fit.ts"])
      expect([f, readFileSync(f, "utf8").split("\n").filter((l) => /slide \$\{(?:si|op\.slide|hit\.slideIndex|deck\.slides\.indexOf\([a-z0-9]+\))\}/.test(l))]).toEqual([f, []]);
  });
});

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
  }, 60_000);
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

describe("W6 review 4 n1: a file broken in two places", () => {
  it.each([["a null child", [null]], ["a number", [7]], ["no children", undefined], ["words", "x"]])("a group with a null box and %s is refused with its path, as any broken file", (_, children) => {
    const d = ok(deckFor("ink", "report"), [ins(0, "table-clean", { title: "수", table: "관\t수\n강변\t1" })]).deck;
    expect(() => decodeDeck(file(d, (els) => Object.assign(els[0], { x: null, children })))).toThrow(/^invalid deck: slides\.0\.elements\.0\./);
  });
});
