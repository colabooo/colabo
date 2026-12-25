// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { dropUserComponent, getComponent, userComponents } from "../core/components";
import { newDeck, type GroupEl } from "../core/model";
import { startingDeck } from "../core/themes";
import { commit, getState, setAi, setDeck, setEditing, undo } from "../editor/store";
import { handleTool } from "./bridge";
import { measureFit } from "../lint/measure";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("../editor/recovery-lifecycle", () => ({ flushRecovery: vi.fn(async () => {}) }));
vi.mock("../lint/measure", () => ({ measureText: vi.fn(async () => ({ overflow: [], orphans: [] })), measureFit: vi.fn(async () => ({ overflow: new Set(), lines: new Map() })) }));

const card = () => commit([
  { op: "add", slide: 0, element: { type: "shape", name: "box", fill: "surface" } },
  { op: "add", slide: 0, element: { type: "text", name: "label", paragraphs: [{ runs: [{ text: "Plan" }] }] } },
  { op: "group", targets: ["box", "label"], name: "card" },
]);

beforeEach(() => {
  vi.clearAllMocks();
  setDeck(newDeck(), null);
  setEditing(null);
  setAi({ paused: false, speed: "instant" });
});
afterEach(() => { for (const c of userComponents()) dropUserComponent(c.id); });

for (const speed of ["instant", "fast"] as const) {
  it(`inserting a component is one undo step (${speed})`, async () => {
    setAi({ speed });
    const r = await handleTool("apply", { ops: [
      { op: "insertComponent", slide: 0, component: "steps" },
      { op: "insertComponent", slide: 0, component: "quote", x: 80, y: 40, w: 560, text: { "quote-text": "짧게" } },
    ], label: "components" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const els = getState().deck.slides[0].elements as GroupEl[];
    expect(els.map((e) => e.name)).toEqual(["process", "quote"]); // "steps" was redrawn as process
    expect(r.ok && r.text).toContain(`Created: ${els[0].id}, ${els[1].id}`);
    expect(getState().history.past).toHaveLength(1);
    undo();
    expect(getState().deck.slides[0].elements).toEqual([]);
  });

  it(`saving a component writes its file, leaves the deck and makes no undo step (${speed})`, async () => {
    setAi({ speed });
    card();
    const before = getState();
    const r = await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Plan card" }], label: "save" });
    expect(r.ok && r.text).toContain('saved component my-plan-card ("Plan card")');
    expect(getState().deck).toBe(before.deck);
    expect(getState().history).toBe(before.history);
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("component_write", expect.any(Uint8Array), { headers: { "x-colabo-component": "my-plan-card" } });
    expect(getComponent("my-plan-card")?.elements.map((e) => e.name)).toEqual(["box", "label"]);
  });
}

it("a batch may build a group, then save it and insert it again", async () => {
  const r = await handleTool("apply", { ops: [
    { op: "add", slide: 0, element: { type: "group", name: "pair", children: [{ type: "shape", name: "a" }, { type: "shape", name: "b", x: 500 }] } },
    { op: "saveComponent", target: "pair", name: "Pair" },
    { op: "addSlide" },
  ], label: "save" });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(getState().history.past).toHaveLength(1);
  const again = await handleTool("apply", { ops: [{ op: "insertComponent", slide: 1, component: "my-pair" }], label: "again" });
  expect(again.ok, JSON.stringify(again)).toBe(true);
  expect(getState().deck.slides[1].elements[0]).toMatchObject({ type: "group", name: "Pair", x: 64, w: 836 });
});

it("saving a locked group is allowed (a copy, unlocked); one the user is editing is refused", async () => {
  card();
  const g = getState().deck.slides[0].elements[0];
  commit([{ op: "update", target: g.id, props: { locked: true } }]);
  const r = await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Locked" }], label: "save" });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(getComponent("my-locked")!.elements.every((e) => !e.locked)).toBe(true);
  const label = (getState().deck.slides[0].elements[0] as GroupEl).children[1];
  setEditing(label.id);
  expect(await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Busy" }], label: "save" }))
    .toEqual({ ok: false, error: "op[0]: user_editing: the user is editing 'label' right now; work on something else or retry shortly" });
});

it("a failed write is reported, the edits stay applied", async () => {
  card();
  vi.mocked(invoke).mockRejectedValueOnce("disk full");
  const r = await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Card" }, { op: "addSlide" }], label: "save" });
  expect(r.ok && r.text).toContain('component "Card" not saved: disk full');
  expect(getState().deck.slides).toHaveLength(2);
  expect(getComponent("my-card")).toBeUndefined();
});

it("outline with components: true lists the library; other values are refused", async () => {
  card();
  await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Card" }], label: "save" });
  const r = await handleTool("outline", { components: true });
  expect(r.ok && r.text).toMatch(/^Components\. Insert: /);
  expect(r.ok && r.text).toContain("built-in before-after");
  expect(r.ok && r.text).toContain('mine my-card "Card" at 64,64 400×100; text slots: label');
  expect(await handleTool("outline", { components: "yes" })).toEqual({ ok: false, error: "invalid_request: outline: components must be a boolean" });
  expect((await handleTool("outline", { components: false })).ok && true).toBe(true);
});

it("outline with components: true in a plain deck lists the plain layouts and the user's in full, the other built-ins by id; all: true lists all", async () => {
  card();
  await handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Card" }], label: "save" });
  const full = await handleTool("outline", { components: true });
  commit([{ op: "setTheme", recipe: "plain" }]);
  const r = await handleTool("outline", { components: true }), text = (r.ok && r.text) || "";
  expect(text).toMatch(/^Components\. Insert: /);
  expect(text).toMatch(/^built-in plain-cover "Plain cover" at .*text slots: /m);
  expect(text.match(/^built-in /gm)).toHaveLength(11);
  expect(text).toContain('mine my-card "Card" at 64,64 400×100; text slots: label');
  expect(text).toMatch(/^other built-ins \(all: true lists their slots\): cover, .*before-after/m);
  expect(text).not.toContain("plain-cover,");
  expect(await handleTool("outline", { components: true, all: true })).toEqual(full);
  expect(text.length).toBeLessThan(((full.ok && full.text) || "").length / 2);
  commit([{ op: "setTheme", recipe: "keynote" }]);
  expect(await handleTool("outline", { components: true })).toEqual(full);
  expect(await handleTool("outline", { all: true })).toEqual({ ok: false, error: "invalid_request: outline: all (a boolean) goes only with components: true" });
  expect(await handleTool("outline", { components: true, all: 1 })).toMatchObject({ ok: false });
});

it("validation errors name the op and list the valid ids", async () => {
  const r = await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "insertComponent", slide: 0, component: "hero" }], label: "x" });
  expect(r).toEqual({ ok: false, error: expect.stringMatching(/^op\[1\] slide 1: insertComponent: unknown component 'hero'; use one of plain-cover, .*, cover, cover-image, /) });
  expect(getState().deck.slides).toHaveLength(1);
});

it("a save before the op the user interrupts is still written", async () => {
  card();
  setAi({ speed: "fast" });
  const run = handleTool("apply", { ops: [{ op: "saveComponent", target: "card", name: "Early" }, { op: "update", target: "card", props: { x: 10 } }], label: "x" });
  await new Promise((r) => setTimeout(r, 120)); // during op 0's glides (80 ms each)
  commit([{ op: "addSlide" }]);
  const r = await run;
  expect(r).toEqual({ ok: false, error: expect.stringMatching(/^op\[1\]: interrupted: .*\nsaved component my-early \("Early"\)$/s) });
  expect(getComponent("my-early")).toBeDefined();
});

it("an insert whose text still overflows in real layout is not applied: the result names it, as a plain layout's", async () => {
  // Every measured part overflows: each family steps to the smallest size, and the insert is refused (legacy sweep).
  vi.mocked(measureFit).mockImplementation(async (_s, _t, ids) => ({ overflow: new Set(ids), lines: new Map(), orphans: new Set() }));
  const r = await handleTool("apply", { ops: [{ op: "insertComponent", slide: 0, component: "callout", text: { heading: "줄일 수 없을 만큼 긴 한 문장", body: "설명" } }], label: "callout" });
  expect(r.ok && r.text).toContain('Not applied, the text does not fit (send only these ops again, corrected):\nop[0] slide 1: insertComponent "callout": slot "heading" still overflows its box at the smallest size; shorten its text');
  expect(r.ok && r.text).not.toContain("Text fit:");
  expect(getState().deck.slides[0].elements).toEqual([]);
});

it("a replace whose new text still overflows leaves the slide as it was", async () => {
  vi.mocked(measureFit).mockImplementation(async () => ({ overflow: new Set(), lines: new Map(), orphans: new Set() }));
  await handleTool("apply", { ops: [{ op: "insertComponent", slide: 0, component: "callout", text: { heading: "짧은 제목", body: "설명" } }], label: "callout" });
  const before = JSON.stringify(getState().deck.slides[0]);
  vi.mocked(measureFit).mockImplementation(async (_s, _t, ids) => ({ overflow: new Set(ids), lines: new Map(), orphans: new Set() }));
  const r = await handleTool("apply", { ops: [{ op: "insertComponent", slide: 0, component: "callout", replace: "callout", text: { heading: "줄일 수 없을 만큼 긴 한 문장", body: "설명" } }], label: "callout" });
  expect(r.ok && r.text).toContain('op[0] slide 1: insertComponent "callout": slot "heading" still overflows');
  expect(JSON.stringify(getState().deck.slides[0])).toBe(before);
});

describe("the answer to a batch over many slides", () => {
  const plainDeck = (n: number, extra: (i: number) => Record<string, string> = () => ({})) => [
    ...Array.from({ length: n - 1 }, () => ({ op: "addSlide" })),
    ...Array.from({ length: n }, (_, i) => ({ op: "insertComponent", slide: i, component: "plain-list", text: { title: `제목 ${i + 1}`, explain: "한 문장으로 설명한다.", "item-1": "첫째 항목", "item-2": "둘째 항목", ...extra(i) } })),
  ];
  const body = (t: string) => t.split("\n\nLint:")[0];
  beforeEach(() => { setDeck(startingDeck(), null); vi.mocked(measureFit).mockResolvedValue({ overflow: new Set(), lines: new Map() } as never); });

  it("13 slides: a line a slide with its groups and words, the created ids only counted", async () => {
    const r = await handleTool("apply", { ops: plainDeck(13), label: "deck" });
    const text = (r.ok && r.text) || "";
    const { slides } = getState().deck;
    expect(body(text).length).toBeLessThanOrEqual(3000);
    expect(text).toContain("Created: 12 slides, 13 groups");
    slides.forEach((s, i) => expect(text).toMatch(new RegExp(`^Slide ${i + 1} \\[${s.id}\\] index ${i}: plain-list, \\d+ of 70 words$`, "m")));
    expect(text).toContain("outline or slide_get lists a slide's elements");
    expect(text).not.toMatch(/^Words |^ {2}text "/m);
    expect(text).not.toMatch(/"title" \d+px/);
  });

  it("3 slides: the element listing and the Words section, as before", async () => {
    const r = await handleTool("apply", { ops: plainDeck(3), label: "deck" });
    const text = (r.ok && r.text) || "";
    expect(text).toMatch(/Created: s_\w+ \(slide index 1\)/);
    expect(text).toContain("\n\nWords (text-density");
    expect(text).toMatch(/^ {4}text "item-1" \[e_\w+\]/m);
    expect(text).not.toContain("outline or slide_get lists");
  });

  it("texts left for the user to write are one lint line naming the slides", async () => {
    const r = await handleTool("apply", { ops: plainDeck(5, (i): Record<string, string> => (i % 2 ? { explain: "[직접 작성] 생각을 한 문장으로", "item-2": "[직접 작성] 둘째" } : {})), label: "deck" });
    const lines = ((r.ok && r.text) || "").split("\n").filter((l) => l.startsWith("- [placeholder-text]"));
    expect(lines).toEqual(['- [placeholder-text] 4 texts are still marked "[직접 작성]" for the user to write, on slides 2, 4: tell the user which slides']);
    const lint = await handleTool("lint", {});
    expect(((lint.ok && lint.text) || "").split("\n").filter((l) => l.startsWith("- [placeholder-text]"))).toEqual(lines);
  });

  it("after a fix on one slide, the [직접 작성] line still counts the whole deck", async () => {
    await handleTool("apply", { ops: plainDeck(5, (i): Record<string, string> => (i % 2 ? { explain: "[직접 작성] 생각을 한 문장으로", "item-2": "[직접 작성] 둘째" } : {})), label: "deck" });
    const r = await handleTool("apply", { ops: [{ op: "update", slide: 1, target: "item-2", props: { text: "둘째 항목" } }], label: "fix" });
    expect(((r.ok && r.text) || "").split("\n").filter((l) => l.startsWith("- [placeholder-text]"))).toEqual(['- [placeholder-text] 3 texts are still marked "[직접 작성]" for the user to write, on slides 2, 4: tell the user which slides']);
  });

  const wide = "가나다라마바사아자차카타파하 가나다라마바사아자차카타파하 가나다라마바사";
  const table = (i: number, head = wide) => ({ op: "insertComponent", slide: i, component: "plain-table", text: { title: "표", table: `구분\t${head}\t${head}\n가\t1\t2\n나\t3\t4` } });
  const section = (t: string) => t.split("Not applied, the text does not fit (send only these ops again, corrected):\n")[1]?.split("\n\n")[0].split("\n") ?? [];

  it("a whole deck with two inserts whose text does not fit applies the rest as one undo step, and names those two", async () => {
    const ops = plainDeck(13).map((op, k) => (k === 12 + 4 ? table(4) : k === 12 + 9 ? table(9) : op));
    ops.push(...Array.from({ length: 13 }, (_, i) => ({ op: "updateSlide", slide: i, props: { notes: `출처 ${i + 1}` } })) as never[]);
    const r = await handleTool("apply", { ops, label: "deck" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const text = (r.ok && r.text) || "", { slides } = getState().deck;
    expect(slides).toHaveLength(13);
    expect(slides.map((s) => s.elements.map((e) => e.name).join())).toEqual(slides.map((_, i) => (i === 4 || i === 9 ? "" : "plain-list")));
    expect(slides.map((s) => s.notes)).toEqual(slides.map((_, i) => `출처 ${i + 1}`));
    expect(section(text).map((l) => /^(op\[\d+\] slide \d+): insertComponent "plain-table": its cells need/.exec(l)?.[1])).toEqual(["op[16] slide 5", "op[21] slide 10"]);
    expect(text).toMatch(new RegExp(`^Slide 5 \\[${slides[4].id}\\] index 4: empty$`, "m"));
    expect(text).toMatch(new RegExp(`^Slide 10 \\[${slides[9].id}\\] index 9: empty$`, "m"));
    expect(text).not.toContain("Also not applied");
    expect(getState().history.past).toHaveLength(1);
    // Only the two corrected inserts are sent again.
    const again = await handleTool("apply", { ops: [table(4, "가"), table(9, "나")], label: "fix" });
    expect(again.ok && again.text).not.toContain("Not applied");
    expect(getState().deck.slides.map((s) => s.elements.map((e) => e.name).join())).toEqual(slides.map((_, i) => (i === 4 || i === 9 ? "plain-table" : "plain-list")));
  });

  it("an op that needs what a skipped insert would have made is skipped too, by index", async () => {
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }, table(0), table(1, "가"), { op: "update", slide: 0, target: "plain-table", props: { x: 100 } }, { op: "updateSlide", slide: 0, props: { notes: "n" } }], label: "deck" });
    const text = (r.ok && r.text) || "";
    expect(section(text)).toEqual([expect.stringMatching(/^op\[1\] slide 1: insertComponent "plain-table": its cells need/), "Also not applied, as they need what those inserts make: op[3]"]);
    expect(getState().deck.slides.map((s) => s.elements.length)).toEqual([0, 1]);
    expect(getState().deck.slides[0].notes).toBe("n");
  });

  it("any other error refuses the whole batch and names the inserts that do not fit too", async () => {
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }, table(0), { op: "insertComponent", slide: 1, component: "plain-nope" }, table(1)], label: "deck" });
    expect(r.ok).toBe(false);
    const lines = ((!r.ok && r.error) || "").split("\n");
    expect(lines[0]).toMatch(/^op\[2\] slide 2: insertComponent: unknown component 'plain-nope'/);
    expect(lines[1]).toBe("Nor does the text of these inserts fit:");
    expect(lines.slice(2).map((l) => /^(op\[\d+\] slide \d+): insertComponent "plain-table"/.exec(l)?.[1])).toEqual(["op[1] slide 1", "op[3] slide 2"]);
    expect(getState().deck).toBe(before);
  });
});
