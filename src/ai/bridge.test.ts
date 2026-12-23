// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { decodeDeck } from "../core/file";
import { DEFAULT_THEME, matchPreset, startingDeck } from "../core/themes";
import { commit, getState, select, setAi, setDeck, beginInteraction, endInteraction, restoreDeck, setEditing, setPresenting, setSlide, undo } from "../editor/store";
import { fileStamp, pathExists, readDeckFile, writeBytes, writeDeckFile } from "../editor/fileio";
import { exportPptx } from "../export/pptx/package";
import { putAsset } from "../core/assets";
import { exportPdf, exportPng } from "../export/raster";
import { flushRecovery } from "../editor/recovery-lifecycle";
import { agentName, enqueue, handleTool, RECYCLE_MB, recycleIfLarge, startBridge } from "./bridge";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { measureText } from "../lint/measure";
import { lintDeck } from "../lint/rules";
import { pointer } from "./pointer";
import { captureSlide, captureTransition } from "../render/capture";
import { captureViewport } from "./capture";
import { captureSheet } from "../render/sheet";
import { TOOLS } from "./tools";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("../editor/recovery-lifecycle", () => ({ flushRecovery: vi.fn(async () => {}) }));
vi.mock("../editor/fileio", async (orig) => ({ ...(await orig<typeof import("../editor/fileio")>()), readDeckFile: vi.fn(), writeDeckFile: vi.fn(), writeBytes: vi.fn(), pathExists: vi.fn(async () => false), fileStamp: vi.fn(async () => null) }));
vi.mock("../export/pptx/package", () => ({ exportPptx: vi.fn(() => new Uint8Array([80, 75])) }));
vi.mock("../export/video", () => ({ saveMp4: vi.fn(), videoJob: vi.fn(() => null) }));
vi.mock("../export/raster", () => ({ exportPdf: vi.fn(async () => new Uint8Array([37])), exportPng: vi.fn(async () => new Uint8Array([137])) }));
vi.mock("./capture", () => ({ captureViewport: vi.fn() }));
vi.mock("../render/capture", () => ({ captureSlide: vi.fn(), captureTransition: vi.fn(), toBytes: (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)) }));
vi.mock("../render/sheet", async (orig) => ({ ...(await orig<typeof import("../render/sheet")>()), captureSheet: vi.fn() }));
vi.mock("./pointer", { spy: true });
vi.mock("../lint/measure", () => ({ measureText: vi.fn(async () => ({ overflow: [], orphans: [] })), measureFit: vi.fn(async () => ({ overflow: new Set(), lines: new Map() })) }));
vi.mock("../lint/rules", async (orig) => {
  const real = await orig<typeof import("../lint/rules")>();
  return { ...real, lintDeck: vi.fn(real.lintDeck) };
});

const addText = (name = "Title") =>
  commit([{ op: "add", slide: 0, element: { type: "text", name } }]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(pathExists).mockResolvedValue(false);
  vi.mocked(measureText).mockResolvedValue({ overflow: [], orphans: [] });
  setDeck(newDeck(), null); // also clears dirty (no separate setter exists)
  setEditing(null);
  endInteraction(getState().interaction);
  setAi({ paused: false, speed: "instant" });
  setPresenting(false);
  expect(getState().dirty).toBe(false);
});

const walkAll = (els: import("../core/model").Element[]): import("../core/model").Element[] => els.flatMap((e) => (e.type === "group" ? [e, ...walkAll(e.children)] : [e]));
describe("handleTool", () => {
  it("outline", async () => {
    const r = await handleTool("outline", {});
    expect(r).toEqual({ ok: true, text: expect.stringContaining("Slide 1 [") });
  });

  it("outline ends with where the deck is saved and whether it changed since (round r1 A22)", async () => {
    const last = async () => ((await handleTool("outline", {})) as { text: string }).text.split("\n").at(-1);
    expect(await last()).toBe(`File: not saved yet (deck_save with a path); document ${getState().documentId}`);
    setDeck(newDeck(), "/docs/mine.colabo");
    expect(await last()).toBe(`File: /docs/mine.colabo; saved; document ${getState().documentId}`);
    addText();
    expect(await last()).toBe(`File: /docs/mine.colabo; unsaved changes; document ${getState().documentId}`);
    // A deck with no file says it too (round r7 A6, B1).
    setDeck(newDeck(), null);
    addText();
    expect(await last()).toBe(`File: not saved yet (deck_save with a path); unsaved changes; document ${getState().documentId}`);
  });

  it("apply names new slides with their index; a step run's copies too (round r1 A20)", async () => {
    commit([{ op: "addSlide" }, { op: "add", slide: 1, element: { type: "text", name: "item-1" } }, { op: "add", slide: 1, element: { type: "text", name: "item-2" } }]);
    const r = await handleTool("apply", { label: "Steps", ops: [{ op: "stepRun", slide: 1, steps: [{ focus: ["item-1"] }, { focus: ["item-2"] }] }] }) as { ok: true; text: string };
    const id = getState().deck.slides[2].id;
    expect(r.text).toContain(`Created: ${id} (slide index 2)`);
  });

  it("outline starts with what the user is viewing, selecting and editing", async () => {
    commit([{ op: "addSlide" }]);
    commit([{ op: "add", slide: 1, element: { type: "text", name: "title" } }, { op: "add", slide: 1, element: { type: "text", name: "body" } }]);
    setSlide(1);
    const { deck } = getState();
    const [t, b] = deck.slides[1].elements;
    select([t.id, b.id]);
    setEditing(b.id);
    const r = await handleTool("outline", {});
    expect(r.ok && r.text!.split("\n")[0]).toBe(`Viewing: slide 2 [${deck.slides[1].id}] index 1; selected: "title" [${t.id}], "body" [${b.id}]; editing: "body" [${b.id}]`);
    expect(r.ok && r.text!.split("\n")[1]).toBe(`Slide 1 [${deck.slides[0].id}] index 0 bg=bg`);
  });

  it("slide_get by index, id, unknown", async () => {
    const s = getState().deck.slides[0];
    const byIndex = await handleTool("slide_get", { slide: 0 });
    expect(byIndex.ok && JSON.parse(byIndex.text!)).toEqual(s);
    const byId = await handleTool("slide_get", { slide: s.id });
    expect(byId.ok && JSON.parse(byId.text!)).toEqual(s);
    expect(await handleTool("slide_get", { slide: 5 })).toEqual({ ok: false, error: "slide not found: 5" });
  });

  it("apply ok changes state and reports created id", async () => {
    const r = await handleTool("apply", {
      ops: [{ op: "add", slide: 0, element: { type: "text", name: "Hi" } }],
      label: "add title",
    });
    const el = getState().deck.slides[0].elements[0];
    expect(el.name).toBe("Hi");
    expect(r.ok).toBe(true);
    expect(r.ok && r.text).toContain(`Applied 1 ops (add title). Created: ${el.id}\n\n`);
  });

  // r5 B16, C10: the budget was seen only after apply, in lint; each changed slide's count comes with the result, and
  // where the words are once the budget is near.
  it("apply says each changed slide's words against its budget", async () => {
    commit([{ op: "setTheme", preset: "cobalt", recipe: "pitch" }]);
    const max = (await import("../kb")).num("words.max", "pitch");
    const words = (n: number) => Array.from({ length: n }, (_, i) => `ferry${i}`).join(" ");
    const r = await handleTool("apply", { label: "t", ops: [{ op: "add", slide: 0, element: { type: "text", name: "claim", x: 80, y: 200, w: 1120, h: 300, paragraphs: [{ runs: [{ text: `① ${words(max - 2)} (two more)` }] }] } }] });
    expect(r.ok && r.text).toContain(`Words (text-density, a pitch slide carries at most ${max}, aim `);
    // "①" is an item marker, not a word; "(two more)" is two. A claim is a statement too, with its own budget (r5 review:
    // the result never showed it while lint fired on it).
    const most = (await import("../kb")).num("words.statement.max", "latin");
    expect(r.ok && r.text).toContain(`- slide 1 (index 0): ${max} of ${max} (claim ${max}); statement "claim" ${max} of ${most}`);
  });
  // r5 review: the result counted a recap grid against the budget lint exempts it from.
  it("apply's word count follows lint: a recap grid has no budget", async () => {
    commit([{ op: "setTheme", preset: "cobalt", recipe: "pitch" }]);
    const max = (await import("../kb")).num("words.max", "pitch");
    const names = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`item-${i + 1}`, `Clinic ${i + 1} evening hours`]));
    const r = await handleTool("apply", { label: "t", ops: [{ op: "insertComponent", slide: 0, component: "recap-grid", text: names }] });
    const n = 12 * 4;
    expect(n).toBeGreaterThan(max);
    expect(r.ok && r.text).toContain(`- slide 1 (index 0): ${n} words (a recap grid names everything: no word budget)`);
    expect(lintDeck(getState().deck).filter((w) => w.rule === "text-density")).toEqual([]);
  });

  describe("apply outlines only what the batch touched", () => {
    const threeSlides = () => {
      commit([{ op: "addSlide" }, { op: "addSlide" }]);
      commit([{ op: "add", slide: 1, element: { type: "text", name: "b" } }]);
      return getState().deck.slides.map((s) => s.id);
    };
    const slideLines = (text: string) => text.split("\n").filter((l) => l.startsWith("Slide "));

    it("changed slides plus a deck summary", async () => {
      const [, b] = threeSlides();
      const r = await handleTool("apply", { ops: [{ op: "update", target: "b", props: { x: 10 } }], label: "x" });
      const text = (r.ok && r.text) || "";
      expect(text).toContain(`\n\nDeck: 3 slides; unchanged slides omitted — call outline to see all; document not saved yet [${getState().documentId}]\n`);
      expect(slideLines(text)).toEqual([`Slide 2 [${b}] index 1 bg=bg`]);
    });

    it("created and moved slides are listed; deleted ones are named in the summary", async () => {
      threeSlides();
      commit([{ op: "addSlide" }]);
      const [a, b, c, d] = getState().deck.slides.map((s) => s.id);
      const r = await handleTool("apply", { ops: [{ op: "moveSlide", slide: d, index: 0 }, { op: "deleteSlide", slide: b }, { op: "addSlide" }], label: "x" });
      const text = (r.ok && r.text) || "";
      const added = getState().deck.slides.at(-1)!.id;
      expect(getState().deck.slides.map((s) => s.id)).toEqual([d, a, c, added]);
      expect(text).toContain(`Deck: 4 slides; unchanged slides omitted — call outline to see all; document not saved yet [${getState().documentId}]; deleted: ${b}\n`);
      expect(slideLines(text)).toEqual([`Slide 1 [${d}] index 0 bg=bg`, `Slide 4 [${added}] index 3 bg=bg`]);
    });

    it("no omission note when every slide changed", async () => {
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "t" } }], label: "x" });
      expect(r.ok && r.text).toContain(`\n\nDeck: 1 slide; document not saved yet [${getState().documentId}]\nSlide 1 [`);
    });
  });

  it("apply error message format", async () => {
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "delete", target: "nope" }], label: "x" });
    expect(r).toEqual({ ok: false, error: "op[1]: no element 'nope'" });
    expect(getState().deck).toBe(before);
  });

  it("presenting -> presenting error, deck unchanged", async () => {
    setPresenting(true);
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }], label: "x" });
    expect(r).toEqual({ ok: false, error: "op[0]: presenting: the user is presenting; wait until they exit" });
    expect(getState().deck).toBe(before);
    expect((await handleTool("outline", {})).ok).toBe(true);
  });

  it("paused -> paused_by_user, deck unchanged", async () => {
    setAi({ paused: true });
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }], label: "x" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/^op\[0\]: paused_by_user:/);
    expect(getState().deck).toBe(before);
  });

  it("editing or dragging target -> user_editing, deck unchanged", async () => {
    addText("Title");
    const id = getState().deck.slides[0].elements[0].id;
    const before = getState().deck;
    const ops = [{ op: "update", target: "Title", props: { x: 10 } }];

    setEditing(id);
    const r1 = await handleTool("apply", { ops, label: "x" });
    expect(r1).toEqual({
      ok: false,
      error: "op[0]: user_editing: the user is editing 'Title' right now; work on something else or retry shortly",
    });
    setEditing(null);

    beginInteraction("drag", [id]);
    const r2 = await handleTool("apply", { ops: [{ op: "delete", target: id }], label: "x" });
    expect(!r2.ok && r2.error).toMatch(/^op\[0\]: user_editing:/);
    expect(getState().deck).toBe(before);
  });

  it("a locked target -> locked, deck unchanged", async () => {
    commit([{ op: "add", slide: 0, element: { type: "text", name: "Title", locked: true } }]);
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "update", target: "Title", props: { x: 10 } }], label: "x" });
    expect(r).toEqual({ ok: false, error: "op[1]: locked: 'Title' is locked by the user; leave it as is or ask the user to unlock it" });
    expect(getState().deck).toBe(before);
  });

  it("deck_save without path", async () => {
    expect(await handleTool("deck_save", {})).toEqual({ ok: false, error: "no file path: pass path" });
  });

  it("unknown tool", async () => {
    expect(await handleTool("nope", {})).toEqual({ ok: false, error: "unknown tool: nope" });
  });

  it("refuses a call missing any argument tools/list marks required", async () => {
    const full: Record<string, object> = {
      deck_open: { path: "/tmp/a.colabo" },
      slide_get: { slide: 0 },
      apply: { ops: [], label: "x" },
      export: { format: "pptx", path: "/tmp/a.pptx" },
      undo: { label: "x" },
    };
    for (const { name, inputSchema } of TOOLS) {
      // apply's label is advertised as required but only shown next to the cursor, so the bridge accepts it missing.
      for (const arg of inputSchema.required.filter((r) => !(name === "apply" && r === "label"))) {
        const { [arg]: _, ...rest } = full[name] as Record<string, unknown>;
        expect((await handleTool(name, rest)).ok, `${name} without ${arg}`).toBe(false);
      }
    }
  });

  it("deck_new replaces the deck", async () => {
    const before = getState().deck;
    const r = await handleTool("deck_new", {});
    expect(getState().deck).not.toBe(before);
    expect(matchPreset(getState().deck.theme)).toBe(DEFAULT_THEME);
    expect(r.ok && r.text).toMatch(/^New deck created: document not saved yet \[d_\w+\]\.\nSlide 1 \[/);
  });

  it("deck_open says what it mended in the file, and the deck has unsaved changes", async () => {
    const made = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "text", name: "t", x: 80, y: 100, w: 400, h: 60, paragraphs: [{ runs: [{ text: "글" }] }] } }]);
    const raw = structuredClone(made.ok && made.deck) as any;
    raw.slides[0].elements[0].h = -48;
    vi.mocked(readDeckFile).mockResolvedValue(decodeDeck(zipSync({ "deck.json": strToU8(JSON.stringify(raw)) })).deck);
    const r = await handleTool("deck_open", { path: "/tmp/a.colabo" });
    expect(r.ok && r.text).toMatch(/File: \/tmp\/a\.colabo; unsaved changes; .*\nThe file held numbers no element has, mended as it opened \(not saved yet; look at these\):\n- slide 1 "t": its box was 80,100,400,-48/);
  });

  it("deck_open reads the path and sets filePath", async () => {
    const deck = newDeck();
    vi.mocked(readDeckFile).mockResolvedValue(deck);
    const r = await handleTool("deck_open", { path: "/tmp/a.colabo" });
    expect(readDeckFile).toHaveBeenCalledWith("/tmp/a.colabo");
    expect(getState().deck).toBe(deck);
    expect(getState().filePath).toBe("/tmp/a.colabo");
    expect(r.ok && r.text).toContain(`[${deck.slides[0].id}]`);
    expect(await handleTool("deck_open", {})).toEqual({ ok: false, error: "deck_open: pass path" });
  });

  it("deck_save writes and marks saved", async () => {
    addText();
    const deck = getState().deck;
    const r = await handleTool("deck_save", { path: "/tmp/b.colabo" });
    expect(writeDeckFile).toHaveBeenCalledWith("/tmp/b.colabo", deck, null);
    expect(getState().filePath).toBe("/tmp/b.colabo");
    expect(getState().dirty).toBe(false);
    expect(r).toEqual({ ok: true, text: `Saved to /tmp/b.colabo [${getState().documentId}]` });
    expect(await handleTool("deck_save", { path: 3 })).toEqual({ ok: false, error: "deck_save: path must be a string" });
  });

  it("deck_save to another path of a saved document writes a copy and keeps the user's file", async () => {
    setDeck(newDeck(), "/docs/mine.colabo");
    addText();
    const deck = getState().deck;
    const r = await handleTool("deck_save", { path: "/tmp/copy.colabo" });
    expect(writeDeckFile).toHaveBeenCalledWith("/tmp/copy.colabo", deck, null);
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: true });
    expect(flushRecovery).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true, text: `Saved a COPY only: what was written to /tmp/copy.colabo is a copy of the open document, /docs/mine.colabo [${getState().documentId}] (1 slide). /docs/mine.colabo is still the open one (unsaved changes kept): apply, render and deck_save with no path go on working on it, not on /tmp/copy.colabo` });
    // Saving to its own path still saves the document.
    expect(await handleTool("deck_save", { path: "/docs/mine.colabo" })).toEqual({ ok: true, text: `Saved to /docs/mine.colabo [${getState().documentId}]` });
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: false });
    expect(await handleTool("deck_save", { path: "/tmp/copy2.colabo" })).toMatchObject({ ok: true, text: expect.stringMatching(/^Saved a COPY only: .*\/docs\/mine\.colabo is still the open one: /) });
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: false });
  });

  it("deck_save to the open file refuses when another program changed it, unless overwrite: true", async () => {
    vi.mocked(fileStamp).mockResolvedValueOnce("1:10");
    await handleTool("deck_open", { path: "/docs/mine.colabo" });
    expect(getState().fileStamp).toBe("1:10");
    let onDisk = "1:10", n = 1;
    vi.mocked(writeDeckFile).mockImplementation(async (_p, _d, expect) => {
      if (expect && expect !== onDisk) throw "file_changed: /docs/mine.colabo: changed";
      return (onDisk = `${++n}:10`);
    });
    // Twice in a row with no outside change.
    expect((await handleTool("deck_save", {})).ok).toBe(true);
    expect((await handleTool("deck_save", {})).ok).toBe(true);
    onDisk = "9:99"; addText();
    expect(await handleTool("deck_save", {})).toEqual({ ok: false, error: "file_changed: /docs/mine.colabo changed on disk since it was opened or last saved; save under another path, or pass overwrite: true to replace it" });
    expect(getState().dirty).toBe(true);
    expect((await handleTool("deck_save", { overwrite: true })).ok).toBe(true);
    expect(getState()).toMatchObject({ dirty: false, fileStamp: onDisk });
    expect((await handleTool("deck_save", {})).ok).toBe(true);
  });

  it("deck_save / deck_open only take .colabo paths", async () => {
    addText();
    expect(await handleTool("deck_save", { path: "/etc/passwd" })).toEqual({
      ok: false,
      error: "deck_save: path must end with .colabo",
    });
    expect(writeDeckFile).not.toHaveBeenCalled();
    expect((await handleTool("deck_save", { path: "/tmp/C.COLABO" })).ok).toBe(true);
    expect(await handleTool("deck_save", { path: null })).toEqual({ ok: true, text: `Saved to /tmp/C.COLABO [${getState().documentId}]` });
    vi.mocked(readDeckFile).mockResolvedValue(newDeck());
    expect(await handleTool("deck_open", { path: "/tmp/a.json" })).toEqual({
      ok: false,
      error: "deck_open: path must end with .colabo",
    });
    expect(readDeckFile).not.toHaveBeenCalled();
  });

  describe("which document a call works on (round r7 A6, B1, B2, C1)", () => {
    const title = { op: "add", slide: 0, element: { type: "text", name: "t" } };

    it("apply, render, deck_save, export and undo take the document they expect, by path or id, and do nothing on another", async () => {
      setDeck(newDeck(), "C:\\docs\\Mine.colabo");
      const id = getState().documentId, before = getState().deck;
      for (const deck of ["C:\\docs\\Other.colabo", "d_000000"])
        for (const [tool, args] of [["apply", { ops: [title], label: "x" }], ["render", { slide: 0 }], ["deck_save", { path: "/tmp/b.colabo" }], ["export", { format: "pptx", path: "/tmp/b.pptx" }], ["undo", { label: "x" }]] as const) {
          const r = await handleTool(tool, { ...args, deck });
          expect(!r.ok && r.error, tool).toBe(`wrong_deck: the open document is C:\\docs\\Mine.colabo [${id}], not ${deck}; nothing was done. The user or another agent opened it: run outline, and open yours (deck_open) only once outline says this one is saved, or ask the user`);
        }
      expect(getState().deck).toBe(before);
      expect(writeDeckFile).not.toHaveBeenCalled();
      expect(writeBytes).not.toHaveBeenCalled();
      expect(captureSlide).not.toHaveBeenCalled();
      for (const [i, deck] of [id, "C:\\docs\\Mine.colabo", "c:/docs/mine.colabo"].entries()) expect((await handleTool("apply", { ops: [{ ...title, element: { type: "text", name: `t${i}` } }], label: "x", deck })).ok, deck).toBe(true);
      expect((await handleTool("apply", { ops: [title], label: "x", deck: 3 })).ok).toBe(false);
    });

    it("the id stays with the document through its first save, and another document has another", async () => {
      const id = getState().documentId;
      expect((await handleTool("apply", { ops: [title], label: "x", deck: id })).ok).toBe(true);
      await handleTool("deck_save", { path: "/tmp/b.colabo", deck: id });
      expect(getState().documentId).toBe(id);
      const r = await handleTool("deck_new", {});
      expect(getState().documentId).not.toBe(id);
      expect(r.ok && r.text).toContain(getState().documentId);
      const late = await handleTool("apply", { ops: [title], label: "x", deck: id });
      expect(!late.ok && late.error).toMatch(/^wrong_deck: the open document is not saved yet \[d_/);
    });

    it("deck_new and deck_open take a never-saved deck with only its theme set", async () => {
      for (const tool of ["deck_new", "deck_open"]) {
        setDeck(startingDeck(), null);
        expect((await handleTool("apply", { ops: [{ op: "setTheme", preset: "forest", recipe: "pitch", minutes: 20 }], label: "x" })).ok).toBe(true);
        expect(getState().dirty).toBe(true);
        vi.mocked(readDeckFile).mockResolvedValue(newDeck());
        expect((await handleTool(tool, { path: "/tmp/a.colabo" })).ok).toBe(true);
        expect(getState().dirty).toBe(false);
      }
      // A slide, a background, a note, or a file of its own is something to keep.
      for (const op of [{ op: "addSlide" }, { op: "updateSlide", slide: 0, props: { background: "surface" } }, { op: "updateSlide", slide: 0, props: { notes: "x" } }]) {
        setDeck(startingDeck(), null);
        expect(commit([op]).ok).toBe(true);
        expect((await handleTool("deck_new", {})).ok, op.op).toBe(false);
      }
      setDeck(startingDeck(), "/docs/mine.colabo");
      commit([{ op: "setTheme", preset: "forest" }]);
      const r = await handleTool("deck_new", {});
      expect(!r.ok && r.error).toMatch(/^unsaved_changes: the open document \(mine\.colabo \[d_\w+\]\) .*deck_save \(no path: it has one\)/);
    });

    it("undo takes back the last apply, by its label, and nothing else", async () => {
      const undoes = async (label: unknown) => handleTool("undo", { label });
      expect(await undoes("x")).toMatchObject({ ok: false, error: expect.stringContaining("not an apply") });
      const start = getState().deck;
      await handleTool("apply", { ops: [title], label: "one" });
      const one = getState().deck;
      await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "update", target: "t", props: { x: 10 } }], label: "two" });
      expect(await undoes("one")).toMatchObject({ ok: false, error: expect.stringContaining('the last apply is "two", not "one"') });
      const r = await undoes("two");
      expect(r.ok && r.text).toMatch(/^Undid "two" \(the user can redo it\) in document not saved yet \[d_\w+\]: slide s_\w+ it had added removed; slides it changed are as they were:\nSlide 1 \[/);
      expect(getState().deck).toBe(one);
      expect((await undoes("one")).ok).toBe(true);
      expect(getState().deck).toBe(start);
      // After a user's edit there is nothing of the agent's to take back.
      await handleTool("apply", { ops: [title], label: "three" });
      addText("mine");
      const mine = getState().deck;
      expect((await undoes("three")).ok).toBe(false);
      expect(getState().deck).toBe(mine);
      undo();
      setAi({ paused: true });
      expect(await undoes("three")).toMatchObject({ ok: false, error: expect.stringMatching(/^paused_by_user/) });
      setAi({ paused: false });
      expect((await undoes("three")).ok).toBe(true);
    });
  });

  describe("a never-saved document is replaced only when nothing in it, its undo or its redo is work (W6 review M1)", () => {
    const refused = async () => {
      for (const tool of ["deck_new", "deck_open"]) {
        vi.mocked(readDeckFile).mockResolvedValue(newDeck());
        const before = getState(), r = await handleTool(tool, { path: "/tmp/a.colabo" });
        expect(!r.ok && r.error, tool).toMatch(/^unsaved_changes: the open document \(not saved yet \[d_\w+\]\) (has (unsaved changes|work in its undo history)|is empty but has work in its undo history, which deck_save does not keep .*ask the user)/);
        expect(getState()).toBe(before);
      }
    };
    beforeEach(() => setDeck(startingDeck(), null));

    it("work the user deleted is one Ctrl+Z away", async () => {
      addText("a");
      commit([{ op: "delete", target: "a" }]);
      await refused();
      // So is work under a theme set after it.
      commit([{ op: "setTheme", preset: "forest" }]);
      await refused();
    });

    it("work undone is one redo away, though the document reads as clean", async () => {
      addText("a");
      undo();
      expect(getState().dirty).toBe(false);
      await refused();
    });

    it("a deleted slide, a note typed and removed", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "deleteSlide", slide: 1 }]);
      await refused();
      setDeck(startingDeck(), null);
      commit([{ op: "updateSlide", slide: 0, props: { notes: "x" } }]);
      commit([{ op: "updateSlide", slide: 0, props: { notes: "" } }]);
      await refused();
    });

    it("a recovered draft, and a theme set by hand that no preset gives back", async () => {
      restoreDeck({ ...startingDeck() }, null);
      await refused();
      setDeck(startingDeck(), null);
      commit([{ op: "setTheme", theme: { colors: { accent1: "#c0392b" } } }]);
      await refused();
      setDeck(startingDeck(), null);
      commit([{ op: "setTheme", preset: "forest" }]);
      expect((await handleTool("deck_new", {})).ok).toBe(true);
    });

    it("work pushed off the end of the history counts still", async () => {
      addText("a");
      commit([{ op: "delete", target: "a" }]);
      for (let i = 0; i < 120; i++) commit([{ op: "setTheme", preset: i % 2 ? "forest" : "ink" }]);
      await refused();
    });

    it("a file of the empty deck keeps none of it: the work is still refused after deck_save (W6 re-review n5)", async () => {
      addText("a");
      commit([{ op: "delete", target: "a" }]);
      expect((await handleTool("deck_save", { path: "/tmp/empty.colabo" })).ok).toBe(true);
      expect(getState()).toMatchObject({ dirty: false, filePath: "/tmp/empty.colabo" });
      for (const tool of ["deck_new", "deck_open"]) {
        const r = await handleTool(tool, { path: "/tmp/a.colabo" });
        expect(!r.ok && r.error, tool).toMatch(/^unsaved_changes: the open document \(empty\.colabo \[d_\w+\]\) is empty but has work in its undo history, which deck_save does not keep \(a file holds the slides as they are, not the undo history\): ask the user/);
      }
      // Undone by the user, saved with its content: a document like any other.
      undo();
      expect((await handleTool("deck_save", {})).ok).toBe(true);
      expect((await handleTool("deck_new", {})).ok).toBe(true);
    });

    it("themes an apply set, undone or not, are nothing to keep", async () => {
      await handleTool("apply", { ops: [{ op: "setTheme", preset: "ink", theme: { colors: { accent1: "#c0392b" } }, recipe: "pitch" }], label: "x" });
      await handleTool("apply", { ops: [{ op: "setTheme", minutes: 20 }], label: "y" });
      undo();
      expect((await handleTool("deck_new", {})).ok).toBe(true);
    });
  });

  describe("undo knows its caller and says what it did (W6 review m11)", () => {
    const [a, b] = [{ key: "session-a", name: "Claude" }, { key: "session-b", name: "Claude" }], label = "Add a slide";

    it("another session's apply is not undone under the same label, its own is", async () => {
      await handleTool("apply", { ops: [{ op: "addSlide" }], label }, a);
      const after = getState().deck, r = await handleTool("undo", { label }, b);
      expect(!r.ok && r.error).toBe(`undo: the last apply, "${label}", was made in another session (a reconnect counts as another); nothing was undone`);
      expect((await handleTool("undo", { label })).ok).toBe(false);
      expect(getState().deck).toBe(after);
      expect((await handleTool("undo", { label }, a)).ok).toBe(true);
    });

    it("a label given as a number is the label (W6 re-review n10)", async () => {
      await handleTool("apply", { ops: [{ op: "addSlide" }], label: 5 }, a);
      const none = await handleTool("undo", {}, a);
      expect(!none.ok && none.error).toContain('the last apply is "5"');
      expect((await handleTool("undo", { label: 5 }, a)).ok).toBe(true);
    });

    it("an apply with no label cannot be undone", async () => {
      await handleTool("apply", { ops: [{ op: "addSlide" }] }, a);
      for (const args of [{}, { label: "" }]) expect((await handleTool("undo", args, a)).ok).toBe(false);
      expect(getState().deck.slides).toHaveLength(2);
    });

    it("the session comes with the request, the client's name where an older mcp sends none", async () => {
      vi.stubGlobal("__TAURI_INTERNALS__", {});
      vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "ai_start" ? true : undefined));
      await startBridge();
      const send = vi.mocked(listen).mock.calls.at(-1)![1] as (e: { payload: object }) => Promise<void>;
      const call = async (tool: string, args: object, who: object) => {
        await send({ payload: { rid: "r", tool, args, ...who } });
        await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.at(-1)?.[0]).toBe("ai_respond"));
        const result = (vi.mocked(invoke).mock.calls.at(-1)![1] as { result: { ok: boolean } }).result;
        vi.mocked(invoke).mockClear();
        return result.ok;
      };
      const one = { client: "claude-code", session: "1" }, two = { client: "claude-code", session: "2" };
      expect(await call("apply", { ops: [{ op: "addSlide" }], label }, one)).toBe(true);
      expect(await call("undo", { label }, two)).toBe(false);
      expect(await call("undo", { label }, one)).toBe(true);
      expect(await call("apply", { ops: [{ op: "addSlide" }], label }, { client: "codex" })).toBe(true);
      expect(await call("undo", { label }, { client: "claude-code" })).toBe(false);
      expect(await call("undo", { label }, { client: "codex" })).toBe(true);
      vi.mocked(invoke).mockImplementation(async () => {});
      vi.unstubAllGlobals();
    });

    it("says the slides gone and back, their order, and the theme", async () => {
      const text = async (ops: unknown[]) => { await handleTool("apply", { ops, label }, a); const r = await handleTool("undo", { label }, a); return (r as { text: string }).text.split("\n")[0].replace(/^.*\[d_\w+\]/, ""); };
      expect(await text([{ op: "addSlide" }, { op: "addSlide" }])).toMatch(/^: slides s_\w+, s_\w+ it had added removed$/);
      expect(await text([{ op: "setTheme", preset: "ink", recipe: "pitch", minutes: 20 }])).toBe(": the theme as it was (no preset); the recipe as it was (none); the minutes as it was (none)");
      await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "addSlide" }], label: "start" }, a);
      const [, two, three] = getState().deck.slides.map((s) => s.id);
      expect(await text([{ op: "deleteSlide", slide: 1 }])).toBe(`: slide ${two} it had deleted put back; slides it changed are as they were:`);
      expect(await text([{ op: "moveSlide", slide: 2, index: 0 }])).toBe(`: slide ${three} moved back`);
    });
  });

  describe("a file is compared as the OS does (W6 review m12)", () => {
    const P = "/Users/kim/발표.colabo", NFD = P.normalize("NFD");
    afterEach(() => void vi.mocked(invoke).mockImplementation(async () => {}));

    it("the guard takes another Unicode form, and what the file system says is the open file", async () => {
      setDeck(startingDeck(), P);
      expect((await handleTool("render", { slide: 0, deck: NFD })).ok).toBe(true);
      expect(vi.mocked(invoke)).not.toHaveBeenCalled();
      expect((await handleTool("render", { slide: 0, deck: "/users/KIM/발표.colabo" })).ok).toBe(false);
      vi.mocked(invoke).mockImplementation(async (cmd, args) => cmd === "same_file" && (args as { a: string }).a === "/users/KIM/발표.colabo");
      expect((await handleTool("render", { slide: 0, deck: "/users/KIM/발표.colabo" })).ok).toBe(true);
      expect((await handleTool("render", { slide: 0, deck: "/Users/kim/other.colabo" })).ok).toBe(false);
      // A network path is never looked up: that would reach out to its host.
      vi.mocked(invoke).mockClear();
      for (const deck of ["//host/share/a.colabo", "\\\\host\\share\\a.colabo"]) expect((await handleTool("render", { slide: 0, deck })).ok).toBe(false);
      expect(vi.mocked(invoke)).not.toHaveBeenCalled();
    });

    it("on Windows two Unicode forms of a name are two files: one is no other spelling of the open one (W6 re-review n8)", async () => {
      const open = "C:/docs/발표.colabo", other = open.normalize("NFD");
      setDeck(startingDeck(), open);
      addText("t");
      vi.mocked(pathExists).mockResolvedValue(false);
      const r = await handleTool("deck_save", { path: other });
      expect(r.ok && r.text).toContain(`Saved a COPY only: what was written to ${other}`);
      expect(vi.mocked(writeDeckFile).mock.calls.at(-1)![0]).toBe(other);
      expect(getState()).toMatchObject({ filePath: open, dirty: true });
      expect((await handleTool("render", { slide: 0, deck: other })).ok).toBe(false);
      // So is a letter only a lower-casing makes another.
      expect((await handleTool("render", { slide: 0, deck: "C:/docs/발표.colabo".replace("docs", "DOCS") })).ok).toBe(true);
      setDeck(startingDeck(), "C:/docs/ẞ.colabo");
      expect((await handleTool("render", { slide: 0, deck: "C:/docs/ß.colabo" })).ok).toBe(false);
    });

    it("another document opened while the file system answered is not the one expected", async () => {
      setDeck(startingDeck(), P);
      vi.mocked(invoke).mockImplementation(async () => { setDeck(startingDeck(), "/Users/kim/other.colabo"); return true; });
      expect((await handleTool("apply", { ops: [{ op: "addSlide" }], label: "x", deck: "/users/KIM/발표.colabo" })).ok).toBe(false);
      expect(getState().deck.slides).toHaveLength(1);
    });

    it("deck_save under another spelling of the open file saves that file, not a copy", async () => {
      for (const [open, spelt] of [[P, NFD], ["C:\\docs\\Mine.colabo", "c:/docs/mine.colabo"]]) {
        setDeck(startingDeck(), open);
        addText("t");
        vi.mocked(pathExists).mockResolvedValue(true);
        expect(await handleTool("deck_save", { path: spelt })).toEqual({ ok: true, text: `Saved to ${open} [${getState().documentId}]` });
        expect(vi.mocked(writeDeckFile).mock.calls.at(-1)![0]).toBe(open);
        expect(getState().dirty).toBe(false);
      }
    });
  });

  it("images none removes a placed photo, a relative path is still refused (W6b item 4)", async () => {
    setDeck(startingDeck(), null);
    const id = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    const photo = (images: object, more: object = {}) => handleTool("apply", { label: "p", ops: [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "천천히 걸으면\n더 많이 보인다" }, images, ...more }] });
    expect((await photo({ image: id })).ok).toBe(true);
    const has = () => walkAll(getState().deck.slides[0].elements).some((e) => e.type === "image");
    expect(has()).toBe(true);
    expect(await photo({ image: "photo.jpg" }, { replace: "statement-center" })).toMatchObject({ ok: false, error: expect.stringContaining("image path must be absolute") });
    expect((await photo({ image: "none" }, { replace: "statement-center" })).ok).toBe(true);
    expect(has()).toBe(false);
  });

  describe("a user's edit around a batch stays theirs", () => {
    it("undo refuses when the user edited, with or without an undo step, in the batch's last glide", async () => {
      vi.useFakeTimers();
      try {
        for (const opts of [undefined, { history: false }]) {
          setDeck(newDeck(), null);
          setAi({ speed: "fast" });
          const p = handleTool("apply", { label: "glide", ops: [{ op: "add", slide: 0, element: { type: "text", name: "t" } }] });
          while (!getState().deck.slides[0].elements.length) await vi.advanceTimersByTimeAsync(10);
          commit([{ op: "add", slide: 0, element: { type: "text", name: "mine" } }], opts); // the op is in, its glide still runs
          await vi.advanceTimersByTimeAsync(5000);
          expect((await p).ok).toBe(true);
          const before = getState().deck, r = await handleTool("undo", { label: "glide" });
          expect(!r.ok && r.error).toContain("the last change is not an apply");
          expect(getState().deck).toBe(before);
        }
      } finally { vi.useRealTimers(); }
    });

    it("an animated batch nothing followed is undone", async () => {
      vi.useFakeTimers();
      try {
        setAi({ speed: "fast" });
        const p = handleTool("apply", { label: "glide", ops: [{ op: "add", slide: 0, element: { type: "text", name: "t" } }] });
        await vi.advanceTimersByTimeAsync(5000);
        expect((await p).ok).toBe(true);
        expect((await handleTool("undo", { label: "glide" })).ok).toBe(true);
        expect(getState().deck.slides[0].elements).toEqual([]);
      } finally { vi.useRealTimers(); }
    });

    it("a replace, and each re-run holdSizes stands for, is stale when the user changed the group since the agent read it", async () => {
      const claim = (slide: number, claim: string, more = {}) => ({ op: "insertComponent", slide, component: "statement-center", text: { claim, ...more } });
      const build = { label: "b", ops: [{ op: "setTheme", preset: "forest", recipe: "pitch" }, claim(0, "접수는 짧게"), { op: "addSlide" }, claim(1, "진료는 길게", { size: "64" })] };
      for (const op of [{ op: "holdSizes" }, { op: "insertComponent", slide: 0, component: "statement-center", replace: "statement-center" }]) {
        setDeck(newDeck(), null);
        expect((await handleTool("apply", build)).ok).toBe(true);
        const g = getState().deck.slides[0].elements[0] as import("../core/model").GroupEl;
        commit([{ op: "update", target: g.children[0].id, props: { x: g.children[0].x + 30 } }]); // the user nudges the claim
        const before = getState().deck, r = await handleTool("apply", { label: "h", ops: [op] });
        expect(!r.ok && r.error, op.op).toMatch(/^op\[0\]( slide \d+)?: stale: 'statement-center' changed since you last read it/);
        expect(getState().deck).toBe(before);
        await handleTool("outline", {});
        expect((await handleTool("apply", { label: "h", ops: [op] })).ok, op.op).toBe(true);
      }
    });
  });

  describe("mutating tools respect the user", () => {
    const tryReplace = async () => {
      vi.mocked(readDeckFile).mockResolvedValue(newDeck());
      return [await handleTool("deck_new", {}), await handleTool("deck_open", { path: "/tmp/a.colabo" })];
    };

    it("paused blocks deck_new/deck_open", async () => {
      setAi({ paused: true });
      const before = getState().deck;
      for (const r of await tryReplace()) expect(!r.ok && r.error).toMatch(/^paused_by_user:/);
      expect(getState().deck).toBe(before);
      expect((await handleTool("outline", {})).ok).toBe(true);
    });

    it("presenting blocks deck_new/deck_open", async () => {
      setPresenting(true);
      const before = getState().deck;
      for (const r of await tryReplace()) expect(!r.ok && r.error).toBe("presenting: the user is presenting; wait until they exit");
      expect(getState().deck).toBe(before);
    });

    it("editing or dragging blocks deck_new/deck_open", async () => {
      addText();
      const id = getState().deck.slides[0].elements[0].id;
      setDeck(getState().deck, null); // clean, so only the editing guard can fire
      const before = getState().deck;
      const msg = { ok: false, error: "user_editing: the user is editing right now; retry shortly" };
      setEditing(id);
      for (const r of await tryReplace()) expect(r).toEqual(msg);
      setEditing(null);
      beginInteraction("drag", [id]);
      for (const r of await tryReplace()) expect(r).toEqual(msg);
      expect(getState().deck).toBe(before);
    });

    it("dirty blocks deck_new/deck_open", async () => {
      addText();
      const before = getState().deck;
      for (const r of await tryReplace())
        expect(r).toEqual({
          ok: false,
          error: `unsaved_changes: the open document (not saved yet [${getState().documentId}]) has unsaved changes; if it is yours keep them with deck_save (with a path to a new file: it has none yet), which keeps the slides as they are, not the undo history; else ask the user`,
        });
      expect(getState().deck).toBe(before);
      expect(readDeckFile).not.toHaveBeenCalled();
    });

    it("deleteSlide of a slide holding the edited element -> user_editing", async () => {
      addText("Title");
      const { id } = getState().deck.slides[0].elements[0];
      const before = getState().deck;
      setEditing(id);
      const r = await handleTool("apply", { ops: [{ op: "deleteSlide", slide: 0 }], label: "x" });
      expect(!r.ok && r.error).toMatch(/^op\[0\] slide 1: user_editing: the user is editing 'Title'/);
      setEditing(null);
      beginInteraction("drag", [id]);
      const r2 = await handleTool("apply", { ops: [{ op: "deleteSlide", slide: before.slides[0].id }], label: "x" });
      expect(!r2.ok && r2.error).toMatch(/^op\[0\] slide 1: user_editing:/);
      expect(getState().deck).toBe(before);
    });
  });

  it("enqueue runs calls one at a time", async () => {
    vi.useFakeTimers();
    try {
      setAi({ speed: "fast" });
      vi.mocked(captureSlide).mockImplementation(async (s) => JSON.stringify(s.elements.map((e) => e.name)));
      const applied = enqueue("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "Late" } }], label: "x" });
      let seen: string | undefined;
      const read = enqueue("render", {}).then((r) => (seen = r?.ok ? r.image : r?.error));
      await vi.advanceTimersByTimeAsync(0);
      expect(seen).toBeUndefined(); // still waiting on the playback
      await vi.runAllTimersAsync();
      expect((await applied)?.ok).toBe(true);
      await read;
      expect(seen).toContain('"Late"');
    } finally {
      vi.useRealTimers();
    }
  });

  it("read-only calls do not wait for a running apply, and outline says what is running", async () => {
    vi.useFakeTimers();
    try {
      setAi({ speed: "watch" });
      vi.mocked(captureViewport).mockResolvedValue({ image: "shot", width: 800, height: 600 });
      const ops = [1, 2, 3].map((n) => ({ op: "add", slide: 0, element: { type: "text", name: `T${n}` } }));
      const applied = enqueue("apply", { ops, label: "Adding three" });
      await vi.advanceTimersByTimeAsync(300); // into the playback
      const view = await enqueue("outline", {});
      expect(view?.ok && view.text).toMatch(/^Viewing: slide 1 \[.*\] index 0\nRunning: apply "Adding three" \(\d of 3 ops\), started 0 s ago\nSlide 1/);
      expect((await enqueue("slide_get", { slide: 0 }))?.ok).toBe(true);
      expect((await enqueue("lint", {}))?.ok).toBe(true);
      expect(await enqueue("screenshot", {})).toMatchObject({ ok: true, image: "shot" });
      await vi.runAllTimersAsync();
      expect((await applied)?.ok).toBe(true);
      const after = await enqueue("outline", {});
      expect(after?.ok && after.text).not.toContain("Running:");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a call the bridge stopped waiting for before it started is dropped, and the queue goes on", async () => {
    const start = vi.fn(async () => false);
    expect(await enqueue("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "Never" } }], label: "x" }, start)).toBeNull();
    expect(start).toHaveBeenCalledOnce();
    expect(getState().deck.slides[0].elements).toHaveLength(0);
    expect((await enqueue("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "Next" } }], label: "x" }))?.ok).toBe(true);
  });

  describe("render", () => {
    const twoSlides = () => commit([{ op: "addSlide" }]);

    it("also writes the PNG to an absolute path when asked, refusing to replace a file without overwrite", async () => {
      vi.mocked(captureSlide).mockResolvedValue("AAH/");
      const r = await handleTool("render", { path: "/tmp/slide.png" });
      expect(r).toMatchObject({ ok: true, image: "AAH/", text: expect.stringMatching(/1280×720; saved to \/tmp\/slide\.png$/) });
      expect(writeBytes).toHaveBeenCalledWith("/tmp/slide.png", new Uint8Array([0, 1, 255]));
      vi.mocked(pathExists).mockResolvedValue(true);
      expect(await handleTool("render", { path: "/tmp/slide.png" })).toEqual({ ok: false, error: "render: /tmp/slide.png exists; pass overwrite: true to replace it" });
      expect(await handleTool("render", { path: "\\\\server\\share\\slide.png" })).toMatchObject({ ok: false, error: expect.stringContaining("network") });
      vi.mocked(writeBytes).mockRejectedValueOnce(Error("disk full"));
      expect(await handleTool("render", { path: "/tmp/slide.png", overwrite: true })).toEqual({ ok: false, error: "render_failed: disk full" });
    });

    it("refuses overwrite without path, in screenshot's words", async () => {
      vi.mocked(captureSlide).mockResolvedValue("PNG");
      expect(await handleTool("render", { overwrite: true })).toEqual({ ok: false, error: "invalid_request: render: overwrite goes only with path" });
      expect(await handleTool("screenshot", { overwrite: true })).toEqual({ ok: false, error: "invalid_request: screenshot: overwrite goes only with path" });
      expect(captureSlide).not.toHaveBeenCalled();
    });

    describe("transition", () => {
      const morphed = () => {
        twoSlides();
        commit([{ op: "setTransition", slide: 1, transition: { effect: "morph", duration: 700 } }]);
        vi.mocked(captureTransition).mockResolvedValue("MID");
        return getState().deck;
      };

      it("captures the transition into the slide, from the slide before it, at the given progress", async () => {
        const deck = morphed();
        const r = await handleTool("render", { slide: 1, transition: 0.25 });
        expect(r).toEqual({ ok: true, text: `Slide 2 of 2 [${deck.slides[1].id}] index 1, document not saved yet [${getState().documentId}], morph 700 ms from slide 1 at 0.25, 1280×720`, image: "MID" });
        expect(captureTransition).toHaveBeenCalledWith(deck.slides[0], deck.slides[1], deck.theme, 0.25);
        expect(captureSlide).not.toHaveBeenCalled();
      });

      it("refuses a progress outside 0–1, with step, on the first slide or a slide without a transition", async () => {
        morphed();
        for (const transition of [-0.1, 1.5, "0.5", Number.NaN])
          expect(await handleTool("render", { slide: 1, transition })).toEqual({ ok: false, error: "render: transition must be a number from 0 to 1" });
        expect(await handleTool("render", { slide: 1, transition: 0.5, step: 0 })).toEqual({ ok: false, error: "render: pass step or transition, not both" });
        expect(await handleTool("render", { slide: 0, transition: 0.5 })).toEqual({ ok: false, error: "render: slide 1 is the first slide; nothing transitions into it" });
        commit([{ op: "setTransition", slide: 1, transition: { effect: "none" } }]);
        expect(await handleTool("render", { slide: 1, transition: 0.5 })).toEqual({ ok: false, error: `render: slide 2 [${getState().deck.slides[1].id}] index 1 has no transition (effect none)` });
        expect(captureTransition).not.toHaveBeenCalled();
      });
    });

    it("defaults to the slide the user sees", async () => {
      twoSlides();
      setSlide(1);
      vi.mocked(captureSlide).mockResolvedValue("PNG");
      const { deck } = getState();
      const r = await handleTool("render", {});
      expect(r).toEqual({ ok: true, text: `Slide 2 of 2 [${deck.slides[1].id}] index 1, document not saved yet [${getState().documentId}], 1280×720`, image: "PNG" });
      expect(captureSlide).toHaveBeenCalledWith(deck.slides[1], deck.theme, { hidden: undefined });
    });

    it("renders an explicit index or id, even while paused", async () => {
      twoSlides();
      setAi({ paused: true });
      vi.mocked(captureSlide).mockResolvedValue("PNG");
      const { deck } = getState();
      expect(await handleTool("render", { slide: 0 })).toMatchObject({ ok: true, text: `Slide 1 of 2 [${deck.slides[0].id}] index 0, document not saved yet [${getState().documentId}], 1280×720` });
      expect(await handleTool("render", { slide: deck.slides[1].id })).toMatchObject({ ok: true, text: expect.stringContaining("Slide 2 of 2") });
    });

    describe("sheet", () => {
      const slides = (n: number) => commit(Array.from({ length: n - 1 }, () => ({ op: "addSlide" })));

      it("puts the deck from the first slide on one image, whichever slide the user sees, and says where to go on", async () => {
        slides(30);
        setSlide(5);
        vi.mocked(captureSheet).mockResolvedValue("SHEET");
        const { deck } = getState();
        expect(await handleTool("render", { sheet: true })).toEqual({ ok: true, text: 'Sheet: slides 1–24 of 30, 4 columns\nnext: render {"sheet":true,"slide":24}', image: "SHEET" });
        expect(captureSheet).toHaveBeenLastCalledWith(deck.slides, deck.theme, expect.objectContaining({ cols: 4, end: 24, next: 24 }));
        expect(await handleTool("render", { sheet: true, slide: 24 })).toEqual({ ok: true, text: "Sheet: slides 25–30 of 30, 3 columns", image: "SHEET" });
        expect(await handleTool("render", { sheet: true, slide: deck.slides[29].id })).toMatchObject({ text: "Sheet: slides 30–30 of 30, 3 columns" });
        expect(captureSlide).not.toHaveBeenCalled();
      });

      it("writes the sheet to path under the same rules", async () => {
        vi.mocked(captureSheet).mockResolvedValue("AAH/");
        expect(await handleTool("render", { sheet: true, path: "/tmp/sheet.png" })).toMatchObject({ ok: true, text: "Sheet: slides 1–1 of 1, 3 columns; saved to /tmp/sheet.png" });
        expect(writeBytes).toHaveBeenCalledWith("/tmp/sheet.png", new Uint8Array([0, 1, 255]));
        expect(await handleTool("render", { sheet: true, overwrite: true })).toEqual({ ok: false, error: "invalid_request: render: overwrite goes only with path" });
      });

      it("refuses step, transition, a non-boolean and an unknown slide; a slide that does not paint fails it all", async () => {
        slides(2);
        const no = "render: a sheet shows each slide with every element; pass step or transition without sheet";
        expect(await handleTool("render", { sheet: true, step: 0 })).toEqual({ ok: false, error: no });
        expect(await handleTool("render", { sheet: true, transition: 0.5 })).toEqual({ ok: false, error: no });
        expect(await handleTool("render", { sheet: "yes" })).toEqual({ ok: false, error: "render: sheet must be a boolean" });
        expect(await handleTool("render", { sheet: true, slide: 9 })).toEqual({ ok: false, error: "slide not found: 9" });
        expect(captureSheet).not.toHaveBeenCalled();
        vi.mocked(captureSheet).mockRejectedValue(Error("render_incomplete: x"));
        expect(await handleTool("render", { sheet: true })).toEqual({ ok: false, error: "render_failed: render_incomplete: x" });
      });

      it("apply with sheet: true answers with the sheet of the deck from its first slide; a refused batch with none", async () => {
        slides(2);
        setSlide(1);
        vi.mocked(captureSheet).mockResolvedValue("SHEET");
        const r = await handleTool("apply", { ops: [{ op: "addSlide" }], label: "a", sheet: true });
        expect(r).toMatchObject({ ok: true, image: "SHEET", text: expect.stringMatching(/^Applied 1 ops \(a\)[\s\S]*\n\nSheet: slides 1–3 of 3, 3 columns$/) });
        expect(captureSheet).toHaveBeenLastCalledWith(getState().deck.slides, getState().deck.theme, expect.objectContaining({ end: 3 }));
        vi.mocked(captureSheet).mockClear();
        expect(await handleTool("apply", { ops: [{ op: "delete", target: "nope" }], label: "b", sheet: true })).toEqual({ ok: false, error: "op[0]: no element 'nope'" });
        expect(await handleTool("apply", { ops: [], label: "c", sheet: "yes" })).toEqual({ ok: false, error: "apply: sheet must be a boolean" });
        expect(captureSheet).not.toHaveBeenCalled();
        // A capture that fails leaves the batch standing.
        vi.mocked(captureSheet).mockRejectedValue(Error("render_incomplete: x"));
        const kept = await handleTool("apply", { ops: [{ op: "addSlide" }], label: "d", sheet: true });
        expect(kept).toMatchObject({ ok: true, text: expect.stringMatching(/\n\nSheet not captured \(render_incomplete: x\): call render \{"sheet":true\}$/) });
        expect(kept).not.toHaveProperty("image");
        expect(getState().deck.slides).toHaveLength(4);
      });
    });

    it("unknown slide", async () => {
      expect(await handleTool("render", { slide: 9 })).toEqual({ ok: false, error: "slide not found: 9" });
      expect(captureSlide).not.toHaveBeenCalled();
    });

    describe("step", () => {
      // Two clicks: "A" on click 1, "B" on click 2.
      const animated = () => {
        commit([
          { op: "add", slide: 0, element: { type: "text", name: "A" } },
          { op: "add", slide: 0, element: { type: "text", name: "B" } },
        ]);
        commit([{ op: "setAnimations", slide: 0, animations: [
          { target: "A", kind: "entrance", effect: "fade" },
          { target: "B", kind: "entrance", effect: "fade" },
        ] }]);
        vi.mocked(captureSlide).mockResolvedValue("PNG");
        const s = getState().deck.slides[0];
        const id = (name: string) => s.elements.find((e) => e.name === name)!.id;
        return { s, a: id("A"), b: id("B") };
      };

      it("captures the click state with the hidden set", async () => {
        const { s, a, b } = animated();
        const r = await handleTool("render", { slide: 0, step: 0 });
        expect(r).toEqual({ ok: true, text: `Slide 1 of 1 [${s.id}] index 0, document not saved yet [${getState().documentId}], step 0 of 2 (clicks), 1280×720`, image: "PNG" });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: new Set([a, b]) });
        await handleTool("render", { slide: 0, step: 1 });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: new Set([b]) });
      });

      it("clamps to the last click", async () => {
        const { s } = animated();
        const r = await handleTool("render", { slide: 0, step: 9 });
        expect(r).toMatchObject({ ok: true, text: `Slide 1 of 1 [${s.id}] index 0, document not saved yet [${getState().documentId}], step 2 of 2 (clicks), 1280×720` });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: new Set() });
      });

      it("rejects a step that is not a non-negative integer", async () => {
        animated();
        for (const step of [-1, 1.5, "1"]) {
          expect(await handleTool("render", { slide: 0, step })).toEqual({ ok: false, error: "render: step must be a non-negative integer" });
        }
        expect(captureSlide).not.toHaveBeenCalled();
      });

      it("without step, shows everything and counts the clicks", async () => {
        const { s } = animated();
        const r = await handleTool("render", { slide: 0 });
        expect(r).toMatchObject({ ok: true, text: `Slide 1 of 1 [${s.id}] index 0, document not saved yet [${getState().documentId}], 1280×720, 2 click steps` });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: undefined });
      });
    });

    it("maps capture failure", async () => {
      vi.mocked(captureSlide).mockRejectedValue(new Error("boom"));
      expect(await handleTool("render", {})).toEqual({ ok: false, error: "render_failed: boom" });
    });
  });

  describe("lint", () => {
    const text = (name: string, x: number, words = "Hi") =>
      ({ type: "text", name, x, y: 40, w: 300, h: 100, paragraphs: [{ runs: [{ text: words }] }] });
    const many = Array.from({ length: 45 }, (_, i) => `w${i}`).join(" ");

    it("formats element and slide-level lines", async () => {
      commit([{ op: "add", slide: 0, element: text("Title", -50, many) }]);
      const r = await handleTool("lint", {});
      expect(r.ok).toBe(true);
      const lines = (r.ok && r.text!.split("\n")) || [];
      const s = getState().deck.slides[0];
      expect(lines).toContain(`- [off-canvas] slide 1 [${s.id}] index 0 "Title" [${s.elements[0].id}]: "Title" extends off the slide (left 50px); move or resize it to fit 0..1280×0..720`);
      expect(lines).toContain(`- [text-density] slide 1 [${s.id}] index 0: 45 words (Title 45); aim for ≤ 30 per slide, move detail to notes`);
    });

    it("No issues.", async () => {
      // One line, and it says lint is not the render check.
      const r = await handleTool("lint", {}) as { ok: true; text: string };
      expect(r.ok).toBe(true);
      expect(r.text).toMatch(/^No issues\. Lint reads the deck's data, not the picture: render every slide and look/);
      expect(r.text).not.toContain("\n");
    });

    it("prints info findings and does not say No issues. when there are some (r3 B12)", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "add", slide: 0, element: { ...text("cover", 40, "표지"), y: 300 } }, { op: "add", slide: 1, element: { type: "text", name: "number", x: 80, y: 200, w: 1120, h: 240, paragraphs: [{ runs: [{ text: "83%", size: 200 }] }] } }]);
      const r = await handleTool("lint", {}) as { ok: true; text: string };
      expect(r.text).toContain("[missing-source] slide 2");
      expect(r.text).toContain("(info) a chart or key number with no source");
      expect(r.text).not.toContain("No issues");
    });

    it("an agent's group move keeps its source in the foot band and says so under Notes (r3 C8)", async () => {
      const r = await handleTool("apply", { ops: [{ op: "insertComponent", slide: 0, component: "metric-grid", text: { "metric-1": "87%", "label-1": "정시 배송률", "metric-2": "142km", "label-2": "주행", source: "자료: 물류팀" } }], label: "grid" }) as { ok: true; text: string };
      expect(r.ok).toBe(true);
      const g = getState().deck.slides[0].elements.at(-1)!;
      const moved = await handleTool("apply", { ops: [{ op: "update", target: g.id, props: { y: g.y + 48 } }], label: "move" }) as { ok: true; text: string };
      expect(moved.text).toMatch(/Notes:\n- op\[0\] update "metric-grid": "source" stayed in its band/);
      const src = walkAll(getState().deck.slides[0].elements).find((e) => e.name === "source")!;
      expect(src.y).toBe(664);
    });

    it("reports measured overflow, by slide, even while paused", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "add", slide: 1, element: text("Body", 40) }]);
      commit([{ op: "add", slide: 0, element: text("Stray", -50) }]);
      const { deck } = getState();
      const body = deck.slides[1].elements[0];
      vi.mocked(measureText).mockImplementation(async (s) => ({ overflow: s.id === deck.slides[1].id ? [body.id] : [], orphans: [] }));
      setAi({ paused: true });
      const r = await handleTool("lint", { slide: deck.slides[1].id });
      expect(r).toEqual({ ok: true, text: `- [text-overflow] slide 2 [${deck.slides[1].id}] index 1 "Body" [${body.id}]: "Body" text overflows its box; shorten it, lower the font size or enlarge the box` });
      expect(measureText).toHaveBeenCalledTimes(1);
      expect(measureText).toHaveBeenCalledWith(deck.slides[1], deck.theme);
      expect(await handleTool("lint", { slide: 9 })).toEqual({ ok: false, error: "slide not found: 9" });
    });

    it("apply appends a Lint block for the changed slides only", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "add", slide: 1, element: text("Stray", -50) }]);
      const clean = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Ok", 40) }], label: "x" });
      expect(clean.ok && clean.text).not.toContain("Lint:");
      expect(measureText).toHaveBeenCalledTimes(1);
      const bad = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Off", -20) }], label: "y" });
      const s = getState().deck.slides[0];
      expect(bad.ok && bad.text).toContain(`\n\nLint:\n- [off-canvas] slide 1 [${s.id}] index 0 "Off" [${s.elements[1].id}]: "Off" extends off the slide (left 20px)`);
      expect(bad.ok && bad.text!.split("Lint:")[1]).not.toContain("Stray");
    });

    it("apply after a theme change lints every slide, deck-level rules included", async () => {
      commit([{ op: "addSlide" }]);
      const r = await handleTool("apply", { ops: [{ op: "setTheme", theme: { colors: { accent1: "#7c3aed" } } }], label: "x" });
      expect(r.ok && r.text!.split("Lint:")[1]).toContain(`- [ai-palette] slide 1 [${getState().deck.slides[0].id}] index 0: theme accent1 #7c3aed`);
      expect(measureText).toHaveBeenCalledTimes(2);
    });

    it("apply reports measured overflow in the Lint block", async () => {
      vi.mocked(measureText).mockImplementation(async (s) => ({ overflow: s.elements.map((e) => e.id), orphans: [] }));
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Long", 40) }], label: "x" });
      const s = getState().deck.slides[0];
      expect(r.ok && r.text).toContain(`\n\nLint:\n- [text-overflow] slide 1 [${s.id}] index 0 "Long" [${s.elements[0].id}]: "Long" text overflows its box`);
    });

    it("a measure failure keeps the other rules and says overflow was not checked", async () => {
      vi.mocked(measureText).mockRejectedValue(new Error("boom"));
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Off", -20) }], label: "x" });
      expect(r.ok).toBe(true);
      const block = (r.ok && r.text!.split("\n\nLint:\n")[1]) || "";
      expect(block).toContain("- [off-canvas] slide 1 [");
      expect(block.split("\n").at(-1)).toBe("- [text-overflow] not checked: boom");
    });

    it("apply still succeeds when linting itself fails", async () => {
      vi.mocked(lintDeck).mockImplementationOnce(() => { throw new Error("boom"); });
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Ok", 40) }], label: "x" });
      expect(r.ok).toBe(true);
      expect(r.ok && r.text).toMatch(/\n\nLint: unavailable \(boom\)$/);
    });

    it("lint errors are prefixed lint_failed", async () => {
      vi.mocked(lintDeck).mockImplementationOnce(() => { throw new Error("boom"); });
      expect(await handleTool("lint", {})).toEqual({ ok: false, error: "lint_failed: boom" });
    });
  });

  describe("agent paths must be absolute", () => {
    for (const [tool, extra, ext] of [["export", { format: "pptx" }, "pptx"], ["deck_open", {}, "colabo"], ["deck_save", {}, "colabo"]] as const)
      it(tool, async () => {
        for (const path of [`a.${ext}`, `./a.${ext}`, `../x/a.${ext}`, `~/a.${ext}`, `C:a.${ext}`])
          expect(await handleTool(tool, { ...extra, path })).toEqual({ ok: false, error: `${tool}: path must be absolute` });
        for (const path of [`\\\\server\\share\\a.${ext}`, `\\\\?\\C:\\a.${ext}`, `\\\\.\\C:\\a.${ext}`, `//server/share/a.${ext}`, `/\\server\\a.${ext}`])
          expect(await handleTool(tool, { ...extra, path })).toEqual({ ok: false, error: `${tool}: network and device paths are not allowed; use a local absolute path` });
        expect(readDeckFile).not.toHaveBeenCalled();
        expect(writeDeckFile).not.toHaveBeenCalled();
        expect(writeBytes).not.toHaveBeenCalled();
        expect(pathExists).not.toHaveBeenCalled();
        vi.mocked(readDeckFile).mockResolvedValue(newDeck());
        for (const path of [`/tmp/a.${ext}`, `C:\\x\\a.${ext}`, `d:/x/a.${ext}`])
          expect((await handleTool(tool, { ...extra, path })).ok).toBe(true);
      });
  });

  describe("export", () => {
    const WARN = "Fonts not embedded: Pretendard. PCs without them will substitute another font.";
    const plainFonts = () => commit([{ op: "setTheme", theme: { fonts: { heading: "Arial", body: "Arial" } } }]);

    it("pptx writes the bytes and reports slides plus the font warning", async () => {
      const r = await handleTool("export", { format: "pptx", path: "/tmp/a.pptx" });
      expect(r).toEqual({ ok: true, text: `Exported 1 slide to /tmp/a.pptx\n${WARN}` });
      expect(exportPptx).toHaveBeenCalledWith(getState().deck);
      expect(writeBytes).toHaveBeenCalledWith("/tmp/a.pptx", new Uint8Array([80, 75]));
    });

    it("writes a path again that it wrote for the open document; any other existing file, or after deck_new, needs overwrite", async () => {
      const disk = new Set(["/tmp/theirs.pdf"]);
      vi.mocked(pathExists).mockImplementation(async (p) => disk.has(p));
      vi.mocked(writeBytes).mockImplementation(async (p) => { disk.add(p); return null; });
      const refused = (p: string) => ({ ok: false, error: `export: ${p} exists; pass overwrite: true to replace it` });
      expect((await handleTool("export", { format: "pdf", path: "/tmp/new.pdf" })).ok).toBe(true);
      expect(await handleTool("export", { format: "pdf", path: "/tmp/new.pdf" })).toEqual({ ok: true, text: "Exported 1 slide to /tmp/new.pdf" });
      expect(await handleTool("export", { format: "pdf", path: "/tmp/theirs.pdf" })).toEqual(refused("/tmp/theirs.pdf"));
      expect((await handleTool("deck_new", {})).ok).toBe(true);
      expect(await handleTool("export", { format: "pdf", path: "/tmp/new.pdf" })).toEqual(refused("/tmp/new.pdf"));
      expect(writeBytes).toHaveBeenCalledTimes(2);
    });

    it("pdf and png bake the fonts in, so no font warning", async () => {
      expect(await handleTool("export", { format: "pdf", path: "/tmp/a.pdf" })).toEqual({ ok: true, text: "Exported 1 slide to /tmp/a.pdf" });
      expect(await handleTool("export", { format: "png", path: "/tmp/a.png" })).toEqual({ ok: true, text: "Exported 1 slide to /tmp/a.png" });
    });

    it("no warning line with common fonts; plural slides", async () => {
      plainFonts();
      commit([{ op: "addSlide" }]);
      expect(await handleTool("export", { format: "pptx", path: "/tmp/A.PPTX" })).toEqual({ ok: true, text: "Exported 2 slides to /tmp/A.PPTX" });
    });

    it("pdf passes steps and reports the page count only with steps", async () => {
      plainFonts();
      commit([{ op: "add", slide: 0, element: { type: "text", name: "t" } }]);
      commit([{ op: "setAnimations", slide: 0, animations: [{ target: "t", kind: "entrance", effect: "fade" }] }]);
      expect(await handleTool("export", { format: "pdf", path: "/tmp/a.pdf" })).toEqual({ ok: true, text: "Exported 1 slide to /tmp/a.pdf" });
      expect(exportPdf).toHaveBeenLastCalledWith(getState().deck, { steps: false });
      expect(await handleTool("export", { format: "pdf", path: "/tmp/a.pdf", steps: true })).toEqual({
        ok: true,
        text: "Exported 1 slide to /tmp/a.pdf (2 pages)",
      });
      expect(exportPdf).toHaveBeenLastCalledWith(getState().deck, { steps: true });
      expect(writeBytes).toHaveBeenLastCalledWith("/tmp/a.pdf", new Uint8Array([37]));
    });

    it("png exports one slide: default current, by index or id, unknown", async () => {
      plainFonts();
      commit([{ op: "addSlide" }]);
      setSlide(1);
      expect(await handleTool("export", { format: "png", path: "/tmp/a.png" })).toEqual({ ok: true, text: "Exported 1 slide to /tmp/a.png" });
      expect(exportPng).toHaveBeenLastCalledWith(getState().deck, 1);
      await handleTool("export", { format: "png", path: "/tmp/a.png", slide: getState().deck.slides[0].id });
      expect(exportPng).toHaveBeenLastCalledWith(getState().deck, 0);
      await handleTool("export", { format: "png", path: "/tmp/a.png", slide: 1, steps: true });
      expect(exportPng).toHaveBeenLastCalledWith(getState().deck, 1);
      expect(await handleTool("export", { format: "png", path: "/tmp/a.png", slide: 9 })).toEqual({ ok: false, error: "slide not found: 9" });
    });

    it("validates format and path extension", async () => {
      const bad = (args: unknown) => handleTool("export", args);
      expect(await bad({ format: "key", path: "/tmp/a.key" })).toEqual({ ok: false, error: "export: format must be pptx, pdf, png or mp4" });
      expect(await bad({ path: "/tmp/a.pdf" })).toEqual({ ok: false, error: "export: format must be pptx, pdf, png or mp4" });
      expect(await bad({ format: "pdf", path: "/tmp/a.pptx" })).toEqual({ ok: false, error: "export: path must end with .pdf" });
      expect(await bad({ format: "png" })).toEqual({ ok: false, error: "export: path must end with .png" });
      expect(await bad({ format: "pptx", path: "/tmp/pptx" })).toEqual({ ok: false, error: "export: path must end with .pptx" });
      expect(writeBytes).not.toHaveBeenCalled();
    });

    it("is allowed while paused or presenting and leaves the deck alone", async () => {
      const before = getState().deck;
      setAi({ paused: true });
      expect((await handleTool("export", { format: "pptx", path: "/tmp/a.pptx" })).ok).toBe(true);
      setAi({ paused: false });
      setPresenting(true);
      expect((await handleTool("export", { format: "pdf", path: "/tmp/a.pdf" })).ok).toBe(true);
      expect(getState().deck).toBe(before);
      expect(getState().dirty).toBe(false);
    });

    it("refuses to overwrite an existing file unless overwrite: true", async () => {
      vi.mocked(pathExists).mockResolvedValue(true);
      expect(await handleTool("export", { format: "pdf", path: "/tmp/a.pdf" })).toEqual({
        ok: false,
        error: "export: /tmp/a.pdf exists; pass overwrite: true to replace it",
      });
      expect(writeBytes).not.toHaveBeenCalled();
      expect(pathExists).toHaveBeenCalledWith("/tmp/a.pdf");
      expect((await handleTool("export", { format: "pdf", path: "/tmp/a.pdf", overwrite: true })).ok).toBe(true);
      expect(writeBytes).toHaveBeenCalledWith("/tmp/a.pdf", new Uint8Array([37]));
      vi.mocked(pathExists).mockResolvedValue(false);
    });

    it("maps exporter and write failures to export_failed", async () => {
      vi.mocked(exportPptx).mockImplementationOnce(() => {
        throw new Error("zip broke");
      });
      expect(await handleTool("export", { format: "pptx", path: "/tmp/a.pptx" })).toEqual({ ok: false, error: "export_failed: zip broke" });
      vi.mocked(writeBytes).mockRejectedValueOnce("permission denied");
      expect(await handleTool("export", { format: "png", path: "/tmp/a.png" })).toEqual({ ok: false, error: "export_failed: permission denied" });
    });
  });
});

// Disk reads stay restricted to supported image paths, even for nested group additions.
describe("image paths", () => {
  it("rejects relative and unsupported paths before any disk read", async () => {
    const before=getState().deck;
    expect(await handleTool("apply",{ops:[{op:"add",slide:0,element:{type:"image",path:"x.png"}}]})).toEqual({ok:false,error:"op[0] slide 1: image path must be absolute"});
    expect(await handleTool("apply",{ops:[{op:"add",slide:0,element:{type:"image",path:"/tmp/secret.txt"}}]})).toEqual({ok:false,error:"op[0] slide 1: not an image: /tmp/secret.txt"});
    expect(getState().deck).toBe(before);
  });
});


it("a completed save never marks a replacement document saved", async () => {
  let finish!: () => void;
  vi.mocked(writeDeckFile).mockImplementationOnce(() => new Promise<string | null>(resolve => { finish = () => resolve(null); }));
  addText();
  const saving = handleTool("deck_save", { path: "/old.colabo" });
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  setDeck(newDeck(), null); addText("replacement");
  const replacement = getState().deck;
  finish(); await saving;
  expect(getState()).toMatchObject({deck: replacement, filePath:null, dirty:true});
});

it("a pending open cannot replace a different clean document", async () => {
  let finish!: (deck: ReturnType<typeof newDeck>) => void;
  vi.mocked(readDeckFile).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const opening = handleTool("deck_open", { path:"/old.colabo" });
  const replacement = newDeck(); setDeck(replacement, "/current.colabo");
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  finish(newDeck());
  expect((await opening).ok).toBe(false);
  expect(getState().deck).toBe(replacement);
});


it("does not report a completed save until its recovery state is synchronized", async () => {
  let finish!: () => void;
  vi.mocked(flushRecovery).mockReturnValueOnce(new Promise<void>(resolve => {finish=resolve;}));
  addText(); let done=false;
  const saving=handleTool("deck_save",{path:"/saved.colabo"}).then(()=>{done=true;});
  await vi.waitFor(() => expect(flushRecovery).toHaveBeenCalledOnce());
  expect(done).toBe(false);
  finish(); await saving; expect(done).toBe(true);
});


describe("viewport tools", () => {
  it.each([{}, { action: "unknown" }, { action: "move", x: -1, y: 0 }, { action: "click", x: 1, y: 1, clicks: 3 }, { action: "type", text: "x", extra: true }, { action: "drag", from: { x: 1, y: 1 }, to: { x: 2, y: 2, extra: true } }])("forwards strict controller validation %#", async args => {
    const before = getState().deck;
    const result = await handleTool("pointer", args);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("invalid_request:") });
    expect(getState().deck).toBe(before);
  });
  it("keeps the real pause guard and does not mutate the deck", async () => {
    setAi({ paused: true });
    const before = getState().deck;
    expect(await handleTool("pointer", { action: "type", text: "blocked" })).toEqual({ ok: false, error: expect.stringMatching(/^paused_by_user:/) });
    expect(getState().deck).toBe(before);
  });
  it("awaits the controller and forwards its errors", async () => {
    vi.mocked(pointer).mockRejectedValueOnce(Error("user_editing: busy"));
    expect(await handleTool("pointer", { action: "move", x: 1, y: 2 })).toEqual({ ok: false, error: "user_editing: busy" });
    expect(pointer).toHaveBeenLastCalledWith({ action: "move", x: 1, y: 2 });
  });
  it("captures while paused or presenting without mutating document state", async () => {
    setAi({ paused: true }); setPresenting(true);
    vi.mocked(captureViewport).mockResolvedValueOnce({ image: "base64-png", width: 1440, height: 900 });
    const before = getState();
    expect(await handleTool("screenshot", {})).toEqual({ ok: true, image: "base64-png", text: "Viewport 1440×900 CSS px; origin top-left; native title bar excluded" });
    expect(getState()).toBe(before);
  });
  it.each([{ extra: true }, [], "bad", { chrome: "no" }, { path: 7 }, { path: "/tmp/a.png", overwrite: "yes" }])("rejects screenshot arguments %#", async args => {
    expect(await handleTool("screenshot", args)).toEqual({ ok: false, error: expect.stringMatching(/^invalid_request: screenshot takes only path, overwrite and chrome/) });
    expect(captureViewport).not.toHaveBeenCalled();
  });
  it("can leave out the selection chrome and also write the PNG to an absolute path, under export's rules", async () => {
    vi.mocked(captureViewport).mockResolvedValue({ image: "AAH/", width: 10, height: 20 });
    const r = await handleTool("screenshot", { path: "/tmp/shot.png", chrome: false });
    expect(r).toEqual({ ok: true, image: "AAH/", text: "Viewport 10×20 CSS px; origin top-left; native title bar excluded; saved to /tmp/shot.png" });
    expect(captureViewport).toHaveBeenLastCalledWith({ chrome: false });
    expect(writeBytes).toHaveBeenCalledWith("/tmp/shot.png", new Uint8Array([0, 1, 255]));
    expect(await handleTool("screenshot", { path: "shot.png" })).toEqual({ ok: false, error: "screenshot: path must be absolute" });
    expect(await handleTool("screenshot", { path: "/tmp/shot.jpg" })).toEqual({ ok: false, error: "screenshot: path must end with .png" });
    vi.mocked(pathExists).mockResolvedValue(true);
    expect(await handleTool("screenshot", { path: "/tmp/shot.png" })).toEqual({ ok: false, error: "screenshot: /tmp/shot.png exists; pass overwrite: true to replace it" });
    expect((await handleTool("screenshot", { path: "/tmp/shot.png", overwrite: true })).ok).toBe(true);
    expect(writeBytes).toHaveBeenCalledTimes(2);
  });
  it("forwards capture failures in the existing result shape", async () => {
    vi.mocked(captureViewport).mockRejectedValueOnce(Error("capture failed"));
    expect(await handleTool("screenshot", {})).toEqual({ ok: false, error: "capture failed" });
  });
  it("finishes visible pointer work before a queued render; a screenshot does not wait for it", async () => {
    let finish!: () => void;
    vi.mocked(pointer).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.mocked(captureViewport).mockResolvedValueOnce({ image: "now", width: 800, height: 600 });
    vi.mocked(captureSlide).mockResolvedValueOnce("after");
    let done = false;
    const moving = enqueue("pointer", { action: "move", x: 1, y: 2 }).then(result => { done = true; return result; });
    const rendered = enqueue("render", {});
    await vi.waitFor(() => expect(pointer).toHaveBeenCalledOnce());
    expect(await enqueue("screenshot", {})).toMatchObject({ ok: true, image: "now" });
    expect(done).toBe(false); expect(captureSlide).not.toHaveBeenCalled();
    finish(); expect(await moving).toEqual({ ok: true, text: "Pointer action completed." });
    expect(await rendered).toMatchObject({ ok: true, image: "after" });
  });
});

it("requires explicit overwrite for another existing deck but allows saving the current path", async () => {
  vi.mocked(pathExists).mockResolvedValue(true);
  addText();
  expect(await handleTool("deck_save", {path:"/other.colabo"})).toEqual({ok:false,error:expect.stringContaining("overwrite: true")});
  expect(writeDeckFile).not.toHaveBeenCalled();
  expect(getState().dirty).toBe(true);
  expect((await handleTool("deck_save", {path:"/other.colabo",overwrite:"true"})).ok).toBe(false);
  expect((await handleTool("deck_save", {path:"/other.colabo",overwrite:true})).ok).toBe(true);
  expect((await handleTool("deck_save", {})).ok).toBe(true);
  expect((await handleTool("deck_save", {path:"/other.colabo"})).ok).toBe(true);
});

it("does not save the old document if it changes during the overwrite check", async () => {
  let finish!: (exists: boolean) => void;
  vi.mocked(pathExists).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const saving = handleTool("deck_save", {path:"/pending.colabo"});
  setDeck(newDeck(), null);
  finish(false);
  expect(await saving).toEqual({ok:false,error:expect.stringContaining("interrupted")});
  expect(writeDeckFile).not.toHaveBeenCalled();
});

describe("agent name", () => {
  it.each([
    ["claude-code", "Claude"],
    ["Claude Desktop", "Claude"],
    ["codex-mcp-client", "Codex"],
    ["CODEX", "Codex"],
    ["cursor", "cursor"],
    ["  my agent with a very long client name  ", "my agent with a very lon"],
    ["", null],
    [undefined, null],
  ])("%s -> %s", (client, name) => expect(agentName(client)).toBe(name));

  it("the ai-request listener sets the agent from the payload's client, keeping a known name when absent", async () => {
    (window as any).__TAURI_INTERNALS__ = {};
    try {
      await startBridge();
    } finally {
      delete (window as any).__TAURI_INTERNALS__;
    }
    const handler = vi.mocked(listen).mock.calls[0][1] as (e: { payload: unknown }) => void;
    setAi({ agent: { name: null } });
    handler({ payload: { rid: "r1", tool: "outline", args: {}, client: "codex" } });
    expect(getState().ai.agent.name).toBe("Codex");
    handler({ payload: { rid: "r2", tool: "outline", args: {} } });
    expect(getState().ai.agent.name).toBe("Codex");
  });

  it("asks the bridge before running a call, and outline reports once a result the bridge no longer waited for", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    (window as any).__TAURI_INTERNALS__ = {};
    try {
      await startBridge();
    } finally {
      delete (window as any).__TAURI_INTERNALS__;
    }
    const handler = vi.mocked(listen).mock.calls[0][1] as (e: { payload: unknown }) => void;
    vi.mocked(invoke).mockImplementation(async (cmd: string, a?: any) => (cmd === "ai_start" ? a.rid !== "gone" : cmd === "ai_respond" ? a.rid !== "late" : undefined));
    handler({ payload: { rid: "gone", tool: "apply", args: { ops: [{ op: "addSlide" }], label: "x" } } });
    handler({ payload: { rid: "late", tool: "apply", args: { ops: [{ op: "add", slide: 0, element: { type: "text", name: "A" } }], label: "Adding A" } } });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("ai_respond", expect.objectContaining({ rid: "late" })));
    expect(invoke).not.toHaveBeenCalledWith("ai_respond", expect.objectContaining({ rid: "gone" }));
    expect(getState().deck.slides).toHaveLength(1);
    const first = await handleTool("outline", {});
    expect(first.ok && first.text?.split("\n")[1]).toBe("Finished after app_timeout: apply ok: Applied 1 ops (Adding A). Created: " + getState().deck.slides[0].elements[0].id);
    const again = await handleTool("outline", {});
    expect(again.ok && again.text).not.toContain("app_timeout");
    vi.mocked(invoke).mockReset();
  });

  it("opening a deck keeps the agent", () => {
    setAi({ agent: { name: "Claude" } });
    setDeck(newDeck(), null);
    expect(getState().ai.agent.name).toBe("Claude");
  });
});

describe("user_editing resolves each op against the deck the earlier ops leave", () => {
  const apply = (...ops: unknown[]) => handleTool("apply", { ops, label: "x" });

  it("an op that only addresses the dragged element's old slide index goes through, leaving it alone", async () => {
    addText("A");
    const slide = getState().deck.slides[0];
    const a = slide.elements[0];
    beginInteraction("drag", [a.id]);
    const past = getState().history.past.length;
    expect(await apply({ op: "addSlide", index: 0 }, { op: "deleteSlide", slide: 0 })).toMatchObject({ ok: true });
    const { deck, history } = getState();
    expect(deck.slides).toHaveLength(1);
    expect(deck.slides[0]).toBe(slide);
    expect(deck.slides[0].elements[0]).toBe(a);
    expect(history.past).toHaveLength(past + 1);
  });

  it("an op that reaches the dragged element's slide by its new index is refused before anything changes", async () => {
    addText("A");
    commit([{ op: "addSlide" }]);
    beginInteraction("drag", [getState().deck.slides[0].elements[0].id]);
    const before = getState().deck;
    expect(await apply({ op: "moveSlide", slide: 0, index: 1 }, { op: "deleteSlide", slide: 1 })).toEqual({
      ok: false,
      error: "op[1] slide 2: user_editing: the user is editing 'A' right now; work on something else or retry shortly",
    });
    expect(getState().deck).toBe(before);
  });
});

// As at aafc668: the busy and lock checks read `targets`, else `target`, whatever the op kind, ahead of the schema error.
it("busy and lock checks still come before the schema error of a malformed group", async () => {
  const a = addText("A");
  if (!a.ok) throw new Error();
  const apply = (op: unknown) => handleTool("apply", { ops: [op], label: "x" });
  beginInteraction("drag", [a.created[0]]);
  expect(await apply({ op: "group", target: "A" })).toEqual({ ok: false, error: "op[0]: user_editing: the user is editing 'A' right now; work on something else or retry shortly" });
  endInteraction(getState().interaction);
  commit([{ op: "update", target: "A", props: { locked: true } }]);
  expect(await apply({ op: "group", target: "A" })).toEqual({ ok: false, error: "op[0]: locked: 'A' is locked by the user; leave it as is or ask the user to unlock it" });
  commit([{ op: "update", target: "A", props: { locked: false } }]);
  expect(await apply({ op: "group", target: "A" })).toEqual({ ok: false, error: "op[0]: op has no prop 'target' (did you mean 'targets'?)" });
});

describe("stale reads", () => {
  const stale = (what: string) => `stale: ${what} changed since you last read it (the user edited it); call outline or slide_get and retry`;
  const read = () => handleTool("outline", {});
  const apply = (...ops: unknown[]) => handleTool("apply", { ops, label: "x" });
  const ok = { ok: true };
  const user = (...ops: unknown[]) => expect(commit(ops).ok).toBe(true);

  it("a user edit after the read refuses the whole batch, until the agent reads again", async () => {
    addText("Title");
    addText("Body");
    await read();
    user({ op: "update", target: "Title", props: { x: 300 } });
    const before = getState().deck;
    const ops = [{ op: "update", target: "Body", props: { y: 5 } }, { op: "update", target: "Title", props: { paragraphs: [{ runs: [{ text: "AI" }] }] } }];
    expect(await apply(...ops)).toEqual({ ok: false, error: `op[1]: ${stale("'Title'")}` });
    expect(getState().deck).toBe(before);
    await read();
    expect(await apply(...ops)).toMatchObject(ok);
  });

  it("an element the agent never read is not guarded", async () => {
    addText("Title");
    user({ op: "update", target: "Title", props: { x: 300 } });
    expect(await apply({ op: "update", target: "Title", props: { y: 5 } })).toMatchObject(ok);
  });

  it("the agent's own applies do not count as user edits", async () => {
    addText("Title");
    await read();
    expect(await apply({ op: "update", target: "Title", props: { x: 300 } })).toMatchObject(ok);
    expect(await apply({ op: "update", target: "Title", props: { name: "Head" } }, { op: "update", target: "Head", props: { y: 5 } })).toMatchObject(ok);
    expect(await apply({ op: "delete", target: "Head" })).toMatchObject(ok);
  });

  it("an element copied unchanged by another edit on its slide is still the one read", async () => {
    addText("Title");
    addText("Body");
    await read();
    const title = getState().deck.slides[0].elements[0];
    user({ op: "update", target: "Body", props: { x: 300 } });
    expect(getState().deck.slides[0].elements[0]).not.toBe(title);
    expect(await apply({ op: "update", target: "Title", props: { y: 5 } })).toMatchObject(ok);
  });

  it("slide_get counts as a read of that slide only", async () => {
    commit([{ op: "addSlide" }]);
    commit([{ op: "add", slide: 0, element: { type: "text", name: "a" } }, { op: "add", slide: 1, element: { type: "text", name: "b" } }]);
    await handleTool("slide_get", { slide: 1 });
    user({ op: "update", target: "a", props: { x: 300 } }, { op: "update", target: "b", props: { x: 300 } });
    expect(await apply({ op: "update", target: "a", props: { y: 5 } })).toMatchObject(ok);
    expect(await apply({ op: "update", target: "b", props: { y: 5 } })).toEqual({ ok: false, error: `op[0]: ${stale("'b'")}` });
  });

  it("the outline apply returns counts as a read of the slides it lists", async () => {
    commit([{ op: "addSlide" }]);
    commit([
      { op: "add", slide: 0, element: { type: "text", name: "a" } },
      { op: "add", slide: 1, element: { type: "text", name: "b" } },
      { op: "add", slide: 1, element: { type: "text", name: "c" } },
    ]);
    await read();
    user({ op: "update", target: "a", props: { x: 300 } }, { op: "update", target: "b", props: { x: 300 } });
    expect(await apply({ op: "update", target: "c", props: { y: 5 } })).toMatchObject(ok); // lists slide 2, b's new box included
    expect(await apply({ op: "update", target: "b", props: { y: 5 } })).toMatchObject(ok);
    expect(await apply({ op: "update", target: "a", props: { y: 5 } })).toEqual({ ok: false, error: `op[0]: ${stale("'a'")}` });
  });

  describe("every op that changes or removes a read element is checked", () => {
    beforeEach(async () => {
      commit([{ op: "addSlide" }]);
      commit([
        { op: "add", slide: 0, element: { type: "group", name: "g", children: [{ type: "shape", name: "A" }, { type: "shape", name: "B", x: 600 }] } },
        { op: "add", slide: 0, element: { type: "table", name: "T" } },
        { op: "add", slide: 0, element: { type: "text", name: "X" } },
      ]);
      await read();
      user(
        { op: "update", target: "B", props: { y: 300 } },
        { op: "updateCell", target: "T", row: 0, col: 0, props: { fill: "#ff0000" } },
        { op: "update", target: "X", props: { x: 500 } },
      );
    });

    it.each([
      [{ op: "update", target: "g", props: { x: 0 } }, "g"], // a child changed
      [{ op: "update", target: "B", props: { x: 0 } }, "B"],
      [{ op: "delete", target: "B" }, "B"],
      [{ op: "reorder", target: "X", index: 0 }, "X"],
      [{ op: "ungroup", target: "g" }, "g"],
      [{ op: "group", targets: ["X"] }, "X"],
      [{ op: "updateCell", target: "T", row: 1, col: 1, props: { fill: "#00ff00" } }, "T"],
      [{ op: "deleteSlide", slide: 0 }, "g"],
    ])("%j -> stale '%s'", async (op, name) => {
      const before = getState().deck;
      expect(await apply(op)).toEqual({ ok: false, error: `op[0]${typeof (op as { slide?: unknown }).slide === "number" ? ` slide ${(op as { slide: number }).slide + 1}` : ""}: ${stale(`'${name}'`)}` });
      expect(getState().deck).toBe(before);
    });

    it("an unchanged child of a changed group is fine", async () =>
      expect(await apply({ op: "update", target: "A", props: { x: 0 } })).toMatchObject(ok));
  });

  it("an element the user added after the read is guarded: deleting its slide is stale", async () => {
    commit([{ op: "addSlide" }]);
    await read();
    user({ op: "add", slide: 1, element: { type: "text", name: "mine" } });
    expect(await apply({ op: "deleteSlide", slide: 1 })).toEqual({ ok: false, error: `op[0] slide 2: ${stale("'mine'")}` });
    expect(getState().deck.slides).toHaveLength(2);
  });

  it("after the user reorders slides, an op naming a slide by number is stale; by id it is fine", async () => {
    commit([{ op: "addSlide" }, { op: "addSlide" }]);
    await read();
    user({ op: "moveSlide", slide: 2, index: 0 });
    const moved = getState().deck.slides[0].id;
    expect(await apply({ op: "deleteSlide", slide: 0 })).toEqual({ ok: false, error: `op[0] slide 1: ${stale(`slide 1 [${moved}] index 0`)}` });
    expect(getState().deck.slides[0].id).toBe(moved);
    expect(await apply({ op: "updateSlide", slide: moved, props: { notes: "ai" } })).toMatchObject(ok);
  });

  it("targets resolve as the batch goes: slide indexes shifted by earlier ops", async () => {
    commit([{ op: "addSlide" }]);
    commit([{ op: "add", slide: 0, element: { type: "text", name: "a" } }, { op: "add", slide: 1, element: { type: "text", name: "b" } }]);
    await read();
    user({ op: "update", target: "a", props: { x: 300 } });
    expect(await apply({ op: "addSlide", index: 0 }, { op: "deleteSlide", slide: 1 })).toEqual({ ok: false, error: `op[1] slide 2: ${stale("'a'")}` });
    expect(await apply({ op: "addSlide", index: 0 }, { op: "deleteSlide", slide: 2 })).toMatchObject(ok);
  });

  it("a user undo of the agent's change is a user edit", async () => {
    addText("Title");
    await read();
    expect(await apply({ op: "update", target: "Title", props: { x: 300 } })).toMatchObject(ok);
    undo();
    expect(await apply({ op: "update", target: "Title", props: { y: 5 } })).toEqual({ ok: false, error: `op[0]: ${stale("'Title'")}` });
  });

  it("slide notes, background and transition the user changed since the read", async () => {
    await read();
    const id = getState().deck.slides[0].id;
    user({ op: "updateSlide", slide: 0, props: { notes: "mine" } }, { op: "setTransition", slide: 0, transition: { effect: "fade" } });
    const err = { ok: false, error: `op[0] slide 1: ${stale(`slide 1 [${id}] index 0`)}` };
    expect(await apply({ op: "updateSlide", slide: 0, props: { notes: "ai" } })).toEqual(err);
    expect(await apply({ op: "setTransition", slide: id, transition: { effect: "push" } })).toEqual(err);
    expect(await apply({ op: "updateSlide", slide: 0, props: { background: "#000000" } })).toMatchObject(ok); // not changed by the user
    expect(await apply({ op: "updateSlide", slide: 0, props: { notes: "ai" } })).toMatchObject(ok); // read in apply's outline
  });

  it("a newly opened document forgets the old reads; deck_open's outline is a read", async () => {
    addText("Title");
    await read();
    user({ op: "update", target: "Title", props: { x: 300 } });
    setDeck(getState().deck, null); // the user opens a file holding the same ids
    expect(await apply({ op: "update", target: "Title", props: { y: 5 } })).toMatchObject(ok);
    vi.mocked(readDeckFile).mockResolvedValue(getState().deck);
    setDeck(newDeck(), null);
    expect(await handleTool("deck_open", { path: "/tmp/a.colabo" })).toMatchObject(ok);
    user({ op: "update", target: "Title", props: { x: 10 } });
    expect(await apply({ op: "update", target: "Title", props: { y: 6 } })).toEqual({ ok: false, error: `op[0]: ${stale("'Title'")}` });
  });

  it("a malformed op reports its schema error, not stale, for a field its kind does not have", async () => {
    addText("A");
    await read();
    user({ op: "update", target: "A", props: { x: 300 } });
    expect(await apply({ op: "group", target: "A" })).toEqual({ ok: false, error: "op[0]: op has no prop 'target' (did you mean 'targets'?)" });
  });

  it("a stale element touched by the 3rd op of 5, resolved after the slide an earlier op inserted", async () => {
    addText("a");
    addText("c");
    await read();
    user({ op: "update", target: "c", props: { x: 300 } });
    const before = getState().deck;
    const ops = [
      { op: "update", target: "a", props: { y: 5 } },
      { op: "addSlide", index: 0 },
      { op: "update", target: "c", slide: 1, props: { y: 5 } },
      { op: "update", target: "a", props: { y: 6 } },
      { op: "addSlide" },
    ];
    expect(await apply(...ops)).toEqual({ ok: false, error: `op[2] slide 2: ${stale("'c'")}` });
    expect(getState().deck).toBe(before);
  });

  it("a batch stopped after op 2 of 4: a follow-up apply may touch the applied ops' elements, not the user's", async () => {
    vi.useFakeTimers();
    try {
      for (const n of ["A", "B", "C", "D"]) addText(n);
      await read();
      setAi({ speed: "fast" });
      const p = handleTool("apply", { ops: ["A", "B", "C", "D"].map((target) => ({ op: "update", target, props: { x: 300 } })), label: "x" });
      await vi.advanceTimersByTimeAsync(240); // ops 0 and 1 applied
      user({ op: "update", target: "C", props: { y: 5 } });
      await vi.runAllTimersAsync();
      expect(await p).toMatchObject({ ok: false, error: expect.stringMatching(/^op\[2\]: interrupted:.*ops 0\.\.1 were already applied/) });
      setAi({ speed: "instant" });
      expect(await apply({ op: "update", target: "D", props: { y: 9 } }, { op: "update", target: "C", props: { y: 9 } })).toEqual({ ok: false, error: `op[1]: ${stale("'C'")}` });
      expect(await apply({ op: "update", target: "A", props: { y: 9 } }, { op: "update", target: "B", props: { y: 9 } })).toMatchObject(ok);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a batch stopped midway keeps the agent's applied ops as read, not the user's interrupting edit", async () => {
    vi.useFakeTimers();
    try {
      addText("A");
      addText("B");
      await read();
      setAi({ speed: "fast" });
      const p = handleTool("apply", { ops: [{ op: "update", target: "A", props: { x: 300 } }, { op: "update", target: "B", props: { x: 300 } }], label: "x" });
      await vi.advanceTimersByTimeAsync(80); // op 0 applied
      user({ op: "update", target: "B", props: { y: 5 } });
      await vi.runAllTimersAsync();
      expect(await p).toMatchObject({ ok: false, error: expect.stringMatching(/^op\[1\]: interrupted:/) });
      setAi({ speed: "instant" });
      expect(await apply({ op: "update", target: "B", props: { y: 9 } })).toEqual({ ok: false, error: `op[0]: ${stale("'B'")}` });
      expect(await apply({ op: "update", target: "A", props: { y: 9 } })).toMatchObject(ok);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("recycling the page between calls (r2: WebKit keeps every distinct SVG a capture draws)", () => {
  const app = async (mb: number | null, recycle = true, onRecycle = () => {}) => {
    const { invoke } = await import("@tauri-apps/api/core");
    vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "web_footprint" ? mb : cmd === "ai_recycle" ? (onRecycle(), recycle) : undefined));
    return vi.mocked(invoke);
  };
  it("reloads only past the limit, idle, and only once the app took the state with no call waiting", async () => {
    const reload = vi.fn();
    let invoke = await app(RECYCLE_MB - 1);
    expect(await recycleIfLarge(reload)).toBe(false);
    expect(invoke).not.toHaveBeenCalledWith("ai_recycle", expect.anything());
    invoke = await app(RECYCLE_MB);
    setEditing("x"); // the user is typing: their pending text lives only in the page
    expect(await recycleIfLarge(reload)).toBe(false);
    setEditing(null);
    invoke = await app(RECYCLE_MB, false); // the app refused: a call arrived meanwhile
    expect(await recycleIfLarge(reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    invoke = await app(RECYCLE_MB);
    expect(await recycleIfLarge(reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("ai_recycle", expect.any(Uint8Array));
  });
  it("a call in flight holds it off; an edit made while the state was handed over cancels it", async () => {
    const reload = vi.fn();
    await app(RECYCLE_MB * 2);
    let release!: () => void;
    vi.mocked(captureSlide).mockImplementation(() => new Promise((r) => (release = () => r("AAH/"))));
    const call = enqueue("render", {});
    await vi.waitFor(() => expect(captureSlide).toHaveBeenCalled());
    expect(await recycleIfLarge(reload)).toBe(false);
    release(); await call;
    const invoke = await app(RECYCLE_MB * 2, true, () => addText());
    expect(await recycleIfLarge(reload)).toBe(false);
    expect(invoke).toHaveBeenCalledWith("ai_ready");
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a call that arrives when the page is past the limit (r2)", () => {
  it("reloads the page first and leaves the call unstarted, for the app to send to the new page", async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    (window as any).__TAURI_INTERNALS__ = {};
    try { await startBridge(); } finally { delete (window as any).__TAURI_INTERNALS__; }
    const handler = vi.mocked(listen).mock.calls.at(-1)![1] as (e: { payload: unknown }) => Promise<void>;
    let mb = RECYCLE_MB - 1;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "web_footprint" ? mb : cmd === "ai_recycle" || cmd === "web_restart" || cmd === "ai_start" ? true : undefined));
    await handler({ payload: { rid: "small", tool: "outline", args: {} } });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("ai_respond", expect.objectContaining({ rid: "small" })));
    expect(reload).not.toHaveBeenCalled();
    mb = RECYCLE_MB;
    await handler({ payload: { rid: "big", tool: "outline", args: {} } });
    // The app ends the web process (a reload alone would keep it and its memory); the page reloads itself only when
    // the app cannot.
    expect(invoke).toHaveBeenCalledWith("ai_recycle", expect.any(Uint8Array));
    expect(invoke).toHaveBeenCalledWith("web_restart");
    expect(reload).not.toHaveBeenCalled();
    // Nothing more starts on the page that is going (the app sends this call to the new page).
    await handler({ payload: { rid: "after", tool: "outline", args: {} } });
    expect(invoke).not.toHaveBeenCalledWith("ai_start", { rid: "big" });
    expect(invoke).not.toHaveBeenCalledWith("ai_start", { rid: "after" });
    vi.mocked(invoke).mockReset();
    reload.mockRestore();
  });
});

it("a footprint reading that never comes back holds no call: it counts as none after 3 s (r2)", async () => {
  const { invoke } = await import("@tauri-apps/api/core");
  vi.useFakeTimers();
  try {
    vi.mocked(invoke).mockImplementation((cmd: string) => (cmd === "web_footprint" ? new Promise(() => {}) : Promise.resolve(undefined)) as never);
    const reload = vi.fn();
    const r = recycleIfLarge(reload);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await r).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    vi.mocked(invoke).mockReset();
  }
});

describe("export mp4", () => {
  it("takes hold only with mp4, in range, and an .mp4 path", async () => {
    const bad = (args: unknown) => handleTool("export", args);
    expect(await bad({ format: "pdf", path: "/tmp/a.pdf", hold: 2 })).toEqual({ ok: false, error: "export: hold (0.5 to 30 seconds) goes only with format mp4" });
    for (const hold of [0.4, 31, "3", null, -1])
      expect(await bad({ format: "mp4", path: "/tmp/a.mp4", hold })).toEqual({ ok: false, error: `export: hold must be a number of seconds from 0.5 to 30, not ${JSON.stringify(hold)}` });
    expect(await bad({ format: "mp4", path: "/tmp/a.mov" })).toEqual({ ok: false, error: "export: path must end with .mp4" });
    vi.mocked(pathExists).mockResolvedValue(true);
    expect(await bad({ format: "mp4", path: "/tmp/a.mp4" })).toEqual({ ok: false, error: "export: /tmp/a.mp4 exists; pass overwrite: true to replace it" });
    vi.mocked(pathExists).mockResolvedValue(false);
  });

  // It takes minutes, and every call waits for the one before it.
  it("holds no call behind it once it has its deck: they run while it is drawn, and it is of the deck as it was", async () => {
    const { saveMp4 } = await import("../export/video");
    let end!: (r: { seconds: number; encoder: string }) => void;
    vi.mocked(saveMp4).mockImplementationOnce(() => new Promise((r) => (end = r)));
    vi.mocked(pathExists).mockResolvedValue(false);
    const deck = getState().deck;
    const video = enqueue("export", { format: "mp4", path: "/tmp/a.mp4" });
    const added = await enqueue("apply", { ops: [{ op: "addSlide" }], label: "x" });
    expect(added?.ok).toBe(true);
    expect(vi.mocked(saveMp4).mock.calls[0][0]).toBe(deck);
    const { before } = vi.mocked(saveMp4).mock.calls[0][2]!;
    await before!();
    vi.mocked(pathExists).mockResolvedValue(true); // someone made the file meanwhile
    await expect(before!()).rejects.toThrow("export: /tmp/a.mp4 exists; pass overwrite: true to replace it");
    vi.mocked(pathExists).mockResolvedValue(false);
    end({ seconds: 3, encoder: "x" });
    expect(await video).toMatchObject({ ok: true, text: expect.stringContaining("(3.00 s") });
  });

  it("outline says how far it is", async () => {
    const { videoJob } = await import("../export/video");
    vi.mocked(videoJob).mockReturnValue({ path: "/tmp/a.mp4", done: 3, total: 40, at: Date.now() });
    const r = await handleTool("outline", {});
    expect(r.ok && r.text).toContain("Exporting /tmp/a.mp4: 3 of 40 frames drawn, started 0 s ago (other calls run meanwhile)");
    vi.mocked(videoJob).mockReturnValue(null);
  });
});
