// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { commit, getState, select, setAi, setDeck, setDragging, setEditing, setPresenting, setSlide } from "../editor/store";
import { pathExists, readDeckFile, writeBytes, writeDeckFile } from "../editor/fileio";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { flushRecovery } from "../editor/recovery-lifecycle";
import { agentName, enqueue, handleTool, startBridge } from "./bridge";
import { listen } from "@tauri-apps/api/event";
import { measureOverflow } from "../lint/measure";
import { lintDeck } from "../lint/rules";
import { pointer } from "./pointer";
import { captureSlide, captureViewport } from "./capture";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("../editor/recovery-lifecycle", () => ({ flushRecovery: vi.fn(async () => {}) }));
vi.mock("../editor/fileio", () => ({ readDeckFile: vi.fn(), writeDeckFile: vi.fn(), writeBytes: vi.fn(), pathExists: vi.fn(async () => false) }));
vi.mock("../export/pptx/package", () => ({ exportPptx: vi.fn(() => new Uint8Array([80, 75])) }));
vi.mock("../export/raster", () => ({ exportPdf: vi.fn(async () => new Uint8Array([37])), exportPng: vi.fn(async () => new Uint8Array([137])) }));
vi.mock("./capture", () => ({ captureSlide: vi.fn(), captureViewport: vi.fn() }));
vi.mock("./pointer", { spy: true });
vi.mock("../lint/measure", () => ({ measureOverflow: vi.fn(async () => []) }));
vi.mock("../lint/rules", async (orig) => {
  const real = await orig<typeof import("../lint/rules")>();
  return { ...real, lintDeck: vi.fn(real.lintDeck) };
});

const addText = (name = "Title") =>
  commit([{ op: "add", slide: 0, element: { type: "text", name } }]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(pathExists).mockResolvedValue(false);
  vi.mocked(measureOverflow).mockResolvedValue([]);
  setDeck(newDeck(), null); // also clears dirty (no separate setter exists)
  setEditing(null);
  setDragging([]);
  setAi({ paused: false, speed: "instant" });
  setPresenting(false);
  expect(getState().dirty).toBe(false);
});

describe("handleTool", () => {
  it("outline", async () => {
    const r = await handleTool("outline", {});
    expect(r).toEqual({ ok: true, text: expect.stringContaining("Slide 1 [") });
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
    expect(r.ok && r.text!.split("\n")[0]).toBe(`Viewing: slide 2 [${deck.slides[1].id}]; selected: "title" [${t.id}], "body" [${b.id}]; editing: "body" [${b.id}]`);
    expect(r.ok && r.text!.split("\n")[1]).toBe(`Slide 1 [${deck.slides[0].id}] bg=bg`);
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
      expect(text).toContain("\n\nDeck: 3 slides; unchanged slides omitted — call outline to see all\n");
      expect(slideLines(text)).toEqual([`Slide 2 [${b}] bg=bg`]);
    });

    it("created and moved slides are listed; deleted ones are named in the summary", async () => {
      threeSlides();
      commit([{ op: "addSlide" }]);
      const [a, b, c, d] = getState().deck.slides.map((s) => s.id);
      const r = await handleTool("apply", { ops: [{ op: "moveSlide", slide: d, index: 0 }, { op: "deleteSlide", slide: b }, { op: "addSlide" }], label: "x" });
      const text = (r.ok && r.text) || "";
      const added = getState().deck.slides.at(-1)!.id;
      expect(getState().deck.slides.map((s) => s.id)).toEqual([d, a, c, added]);
      expect(text).toContain(`Deck: 4 slides; unchanged slides omitted — call outline to see all; deleted: ${b}\n`);
      expect(slideLines(text)).toEqual([`Slide 1 [${d}] bg=bg`, `Slide 4 [${added}] bg=bg`]);
    });

    it("no omission note when every slide changed", async () => {
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "t" } }], label: "x" });
      expect(r.ok && r.text).toContain("\n\nDeck: 1 slide\nSlide 1 [");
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

    setDragging([id]);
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

  it("deck_new replaces the deck", async () => {
    const before = getState().deck;
    const r = await handleTool("deck_new", {});
    expect(getState().deck).not.toBe(before);
    expect(r.ok && r.text).toMatch(/^New deck created\.\nSlide 1 \[/);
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
    expect(writeDeckFile).toHaveBeenCalledWith("/tmp/b.colabo", deck);
    expect(getState().filePath).toBe("/tmp/b.colabo");
    expect(getState().dirty).toBe(false);
    expect(r).toEqual({ ok: true, text: "Saved to /tmp/b.colabo" });
    expect(await handleTool("deck_save", { path: 3 })).toEqual({ ok: false, error: "deck_save: path must be a string" });
  });

  it("deck_save to another path of a saved document writes a copy and keeps the user's file", async () => {
    setDeck(newDeck(), "/docs/mine.colabo");
    addText();
    const deck = getState().deck;
    const r = await handleTool("deck_save", { path: "/tmp/copy.colabo" });
    expect(writeDeckFile).toHaveBeenCalledWith("/tmp/copy.colabo", deck);
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: true });
    expect(flushRecovery).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true, text: "Saved a copy to /tmp/copy.colabo; the open document is still /docs/mine.colabo (unsaved changes kept)" });
    // Saving to its own path still saves the document.
    expect(await handleTool("deck_save", { path: "/docs/mine.colabo" })).toEqual({ ok: true, text: "Saved to /docs/mine.colabo" });
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: false });
    expect(await handleTool("deck_save", { path: "/tmp/copy2.colabo" })).toEqual({ ok: true, text: "Saved a copy to /tmp/copy2.colabo; the open document is still /docs/mine.colabo" });
    expect(getState()).toMatchObject({ filePath: "/docs/mine.colabo", dirty: false });
  });

  it("deck_save / deck_open only take .colabo paths", async () => {
    addText();
    expect(await handleTool("deck_save", { path: "/etc/passwd" })).toEqual({
      ok: false,
      error: "deck_save: path must end with .colabo",
    });
    expect(writeDeckFile).not.toHaveBeenCalled();
    expect((await handleTool("deck_save", { path: "/tmp/C.COLABO" })).ok).toBe(true);
    expect(await handleTool("deck_save", { path: null })).toEqual({ ok: true, text: "Saved to /tmp/C.COLABO" });
    vi.mocked(readDeckFile).mockResolvedValue(newDeck());
    expect(await handleTool("deck_open", { path: "/tmp/a.json" })).toEqual({
      ok: false,
      error: "deck_open: path must end with .colabo",
    });
    expect(readDeckFile).not.toHaveBeenCalled();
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
      setDragging([id]);
      for (const r of await tryReplace()) expect(r).toEqual(msg);
      expect(getState().deck).toBe(before);
    });

    it("dirty blocks deck_new/deck_open", async () => {
      addText();
      const before = getState().deck;
      for (const r of await tryReplace())
        expect(r).toEqual({
          ok: false,
          error: "unsaved_changes: the current deck has unsaved changes; call deck_save first or ask the user",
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
      expect(!r.ok && r.error).toMatch(/^op\[0\]: user_editing: the user is editing 'Title'/);
      setEditing(null);
      setDragging([id]);
      const r2 = await handleTool("apply", { ops: [{ op: "deleteSlide", slide: before.slides[0].id }], label: "x" });
      expect(!r2.ok && r2.error).toMatch(/^op\[0\]: user_editing:/);
      expect(getState().deck).toBe(before);
    });
  });

  it("enqueue runs calls one at a time", async () => {
    vi.useFakeTimers();
    try {
      setAi({ speed: "fast" });
      const applied = enqueue("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name: "Late" } }], label: "x" });
      let seen: string | undefined;
      const read = enqueue("outline", {}).then((r) => (seen = r.ok ? r.text : r.error));
      await vi.advanceTimersByTimeAsync(0);
      expect(seen).toBeUndefined(); // still waiting on the playback
      await vi.runAllTimersAsync();
      expect((await applied).ok).toBe(true);
      await read;
      expect(seen).toContain('"Late"');
    } finally {
      vi.useRealTimers();
    }
  });

  describe("render", () => {
    const twoSlides = () => commit([{ op: "addSlide" }]);

    it("defaults to the slide the user sees", async () => {
      twoSlides();
      setSlide(1);
      vi.mocked(captureSlide).mockResolvedValue("PNG");
      const { deck } = getState();
      const r = await handleTool("render", {});
      expect(r).toEqual({ ok: true, text: `Slide 2 of 2 [${deck.slides[1].id}], 1280×720`, image: "PNG" });
      expect(captureSlide).toHaveBeenCalledWith(deck.slides[1], deck.theme, { hidden: undefined });
    });

    it("renders an explicit index or id, even while paused", async () => {
      twoSlides();
      setAi({ paused: true });
      vi.mocked(captureSlide).mockResolvedValue("PNG");
      const { deck } = getState();
      expect(await handleTool("render", { slide: 0 })).toMatchObject({ ok: true, text: `Slide 1 of 2 [${deck.slides[0].id}], 1280×720` });
      expect(await handleTool("render", { slide: deck.slides[1].id })).toMatchObject({ ok: true, text: expect.stringContaining("Slide 2 of 2") });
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
        expect(r).toEqual({ ok: true, text: `Slide 1 of 1 [${s.id}], step 0 of 2 (clicks), 1280×720`, image: "PNG" });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: new Set([a, b]) });
        await handleTool("render", { slide: 0, step: 1 });
        expect(captureSlide).toHaveBeenLastCalledWith(s, getState().deck.theme, { hidden: new Set([b]) });
      });

      it("clamps to the last click", async () => {
        const { s } = animated();
        const r = await handleTool("render", { slide: 0, step: 9 });
        expect(r).toMatchObject({ ok: true, text: `Slide 1 of 1 [${s.id}], step 2 of 2 (clicks), 1280×720` });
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
        expect(r).toMatchObject({ ok: true, text: `Slide 1 of 1 [${s.id}], 1280×720, 2 click steps` });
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
      expect(lines).toContain(`- [off-canvas] slide 1 [${s.id}] "Title" [${s.elements[0].id}]: "Title" extends off the slide (left 50px); move or resize it to fit 0..1280×0..720`);
      expect(lines).toContain(`- [text-density] slide 1 [${s.id}]: 45 words; aim for ≤ 30 per slide, move detail to notes`);
    });

    it("No issues.", async () => {
      expect(await handleTool("lint", {})).toEqual({ ok: true, text: "No issues." });
    });

    it("reports measured overflow, by slide, even while paused", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "add", slide: 1, element: text("Body", 40) }]);
      commit([{ op: "add", slide: 0, element: text("Stray", -50) }]);
      const { deck } = getState();
      const body = deck.slides[1].elements[0];
      vi.mocked(measureOverflow).mockImplementation(async (s) => (s.id === deck.slides[1].id ? [body.id] : []));
      setAi({ paused: true });
      const r = await handleTool("lint", { slide: deck.slides[1].id });
      expect(r).toEqual({ ok: true, text: `- [text-overflow] slide 2 [${deck.slides[1].id}] "Body" [${body.id}]: "Body" text overflows its box; shorten it, lower the font size or enlarge the box` });
      expect(measureOverflow).toHaveBeenCalledTimes(1);
      expect(measureOverflow).toHaveBeenCalledWith(deck.slides[1], deck.theme);
      expect(await handleTool("lint", { slide: 9 })).toEqual({ ok: false, error: "slide not found: 9" });
    });

    it("apply appends a Lint block for the changed slides only", async () => {
      commit([{ op: "addSlide" }]);
      commit([{ op: "add", slide: 1, element: text("Stray", -50) }]);
      const clean = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Ok", 40) }], label: "x" });
      expect(clean.ok && clean.text).not.toContain("Lint:");
      expect(measureOverflow).toHaveBeenCalledTimes(1);
      const bad = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Off", -20) }], label: "y" });
      const s = getState().deck.slides[0];
      expect(bad.ok && bad.text).toContain(`\n\nLint:\n- [off-canvas] slide 1 [${s.id}] "Off" [${s.elements[1].id}]: "Off" extends off the slide (left 20px)`);
      expect(bad.ok && bad.text!.split("Lint:")[1]).not.toContain("Stray");
    });

    it("apply after a theme change lints every slide, deck-level rules included", async () => {
      commit([{ op: "addSlide" }]);
      const r = await handleTool("apply", { ops: [{ op: "setTheme", theme: { colors: { accent1: "#7c3aed" } } }], label: "x" });
      expect(r.ok && r.text!.split("Lint:")[1]).toContain(`- [ai-palette] slide 1 [${getState().deck.slides[0].id}]: theme accent1 #7c3aed`);
      expect(measureOverflow).toHaveBeenCalledTimes(2);
    });

    it("apply reports measured overflow in the Lint block", async () => {
      vi.mocked(measureOverflow).mockImplementation(async (s) => s.elements.map((e) => e.id));
      const r = await handleTool("apply", { ops: [{ op: "add", slide: 0, element: text("Long", 40) }], label: "x" });
      const s = getState().deck.slides[0];
      expect(r.ok && r.text).toContain(`\n\nLint:\n- [text-overflow] slide 1 [${s.id}] "Long" [${s.elements[0].id}]: "Long" text overflows its box`);
    });

    it("a measure failure keeps the other rules and says overflow was not checked", async () => {
      vi.mocked(measureOverflow).mockRejectedValue(new Error("boom"));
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
      expect(await bad({ format: "key", path: "/tmp/a.key" })).toEqual({ ok: false, error: "export: format must be pptx, pdf or png" });
      expect(await bad({ path: "/tmp/a.pdf" })).toEqual({ ok: false, error: "export: format must be pptx, pdf or png" });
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
    expect(await handleTool("apply",{ops:[{op:"add",slide:0,element:{type:"image",path:"x.png"}}]})).toEqual({ok:false,error:"op[0]: image path must be absolute"});
    expect(await handleTool("apply",{ops:[{op:"add",slide:0,element:{type:"image",path:"/tmp/secret.txt"}}]})).toEqual({ok:false,error:"op[0]: not an image: /tmp/secret.txt"});
    expect(getState().deck).toBe(before);
  });
});


it("a completed save never marks a replacement document saved", async () => {
  let finish!: () => void;
  vi.mocked(writeDeckFile).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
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
  it.each([{ extra: true }, [], "bad"])("rejects screenshot arguments %#", async args => {
    expect(await handleTool("screenshot", args)).toEqual({ ok: false, error: "invalid_request: screenshot takes no arguments" });
    expect(captureViewport).not.toHaveBeenCalled();
  });
  it("forwards capture failures in the existing result shape", async () => {
    vi.mocked(captureViewport).mockRejectedValueOnce(Error("capture failed"));
    expect(await handleTool("screenshot", {})).toEqual({ ok: false, error: "capture failed" });
  });
  it("finishes visible pointer work before a queued screenshot", async () => {
    let finish!: () => void;
    vi.mocked(pointer).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.mocked(captureViewport).mockResolvedValueOnce({ image: "after", width: 800, height: 600 });
    let done = false;
    const moving = enqueue("pointer", { action: "move", x: 1, y: 2 }).then(result => { done = true; return result; });
    const shot = enqueue("screenshot", {});
    await vi.waitFor(() => expect(pointer).toHaveBeenCalledOnce());
    expect(done).toBe(false); expect(captureViewport).not.toHaveBeenCalled();
    finish(); expect(await moving).toEqual({ ok: true, text: "Pointer action completed." });
    expect(await shot).toMatchObject({ ok: true, image: "after" });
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
    ["cursor", "AI"],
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

  it("opening a deck keeps the agent", () => {
    setAi({ agent: { name: "Claude" } });
    setDeck(newDeck(), null);
    expect(getState().ai.agent.name).toBe("Claude");
  });
});
