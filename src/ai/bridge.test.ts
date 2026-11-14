import { beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { commit, getState, setAi, setDeck, setDragging, setEditing, setSlide } from "../editor/store";
import { readDeckFile, writeDeckFile } from "../editor/fileio";
import { enqueue, handleTool } from "./bridge";
import { captureSlide } from "./capture";

vi.mock("../editor/fileio", () => ({ readDeckFile: vi.fn(), writeDeckFile: vi.fn() }));
vi.mock("./capture", () => ({ captureSlide: vi.fn() }));

const addText = (name = "Title") =>
  commit([{ op: "add", slide: 0, element: { type: "text", name } }]);

beforeEach(() => {
  vi.clearAllMocks();
  setDeck(newDeck(), null); // also clears dirty (no separate setter exists)
  setEditing(null);
  setDragging([]);
  setAi({ paused: false, speed: "instant" });
  expect(getState().dirty).toBe(false);
});

describe("handleTool", () => {
  it("outline", async () => {
    const r = await handleTool("outline", {});
    expect(r).toEqual({ ok: true, text: expect.stringContaining("Slide 1 [") });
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

  it("apply error message format", async () => {
    const before = getState().deck;
    const r = await handleTool("apply", { ops: [{ op: "addSlide" }, { op: "delete", target: "nope" }], label: "x" });
    expect(r).toEqual({ ok: false, error: "op[1]: no element 'nope'" });
    expect(getState().deck).toBe(before);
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
      expect(captureSlide).toHaveBeenCalledWith(deck.slides[1], deck.theme);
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

    it("maps capture failure", async () => {
      vi.mocked(captureSlide).mockRejectedValue(new Error("boom"));
      expect(await handleTool("render", {})).toEqual({ ok: false, error: "render_failed: boom" });
    });
  });
});
