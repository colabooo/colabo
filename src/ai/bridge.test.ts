import { beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { commit, getState, setAi, setDeck, setDragging, setEditing } from "../editor/store";
import { handleTool } from "./bridge";

vi.mock("../editor/fileio", () => ({ readDeckFile: vi.fn(), writeDeckFile: vi.fn() }));

const addText = (name = "Title") =>
  commit([{ op: "add", slide: 0, element: { type: "text", name } }]);

beforeEach(() => {
  setDeck(newDeck(), null);
  setAi({ paused: false });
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
    expect(!r.ok && r.error).toMatch(/^paused_by_user:/);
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
      error: "user_editing: the user is editing 'Title' right now; work on something else or retry shortly",
    });
    setEditing(null);

    setDragging([id]);
    const r2 = await handleTool("apply", { ops: [{ op: "delete", target: id }], label: "x" });
    expect(!r2.ok && r2.error).toMatch(/^user_editing:/);
    expect(getState().deck).toBe(before);
  });

  it("deck_save without path", async () => {
    expect(await handleTool("deck_save", {})).toEqual({ ok: false, error: "no file path: pass path" });
  });

  it("unknown tool", async () => {
    expect(await handleTool("nope", {})).toEqual({ ok: false, error: "unknown tool: nope" });
  });
});
