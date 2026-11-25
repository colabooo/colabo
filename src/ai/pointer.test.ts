// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { walk } from "../core/tree";
import { Field } from "../editor/Field";
import { Num } from "../editor/Scrub";
import { commit, getState, select, setAi, setDeck, setEditing, setPresenting } from "../editor/store";
import { pointer, registerVirtualTarget } from "./pointer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
let hit: HTMLElement;
beforeEach(() => {
  setDeck(newDeck(), null); setAi({ paused: false, speed: "instant", cursor: null }); setPresenting(false);
  host = document.body.appendChild(document.createElement("div"));
  hit = host;
  vi.spyOn(document, "elementFromPoint").mockImplementation(() => hit);
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList);
});
afterEach(() => { act(() => root?.unmount()); host.remove(); vi.restoreAllMocks(); });
const mount = (el: ReturnType<typeof createElement>) => act(() => (root = createRoot(host)).render(el));
const click = () => act(() => pointer({ action: "click", x: 10, y: 10 }));

it.each(["draw", "marquee"])("protects an existing physical %s before the first virtual request and until release", async kind => {
  canvas(); HTMLElement.prototype.setPointerCapture = vi.fn();
  act(() => setTool(kind === "draw" ? "R" : "V"));
  hit = host.querySelector(".canvas")!;
  act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, button: 0, clientX: 200, clientY: 150 })));
  await act(async () => { await expect(pointer({ action: "click", x: 400, y: 300 })).rejects.toThrow("user_editing"); });
  act(() => hit.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 300, clientY: 250 })));
  const preview = host.querySelector(kind === "draw" ? ".overlay .sel" : ".marquee");
  expect(preview).not.toBeNull(); expect(getState().interaction).toBeNull();
  const deck = getState().deck;
  await act(async () => { await expect(pointer({ action: "click", x: 400, y: 300 })).rejects.toThrow("user_editing"); });
  expect(getState().deck).toBe(deck); expect(preview!.isConnected).toBe(true);
  act(() => hit.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: 300, clientY: 250 })));
  expect(getState().history.past).toHaveLength(kind === "draw" ? 1 : 0);
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
});
it("protects pending physical grid presses and lets their original reorder finish", async () => {
  const deck = newDeck(); deck.slides.push(newSlide()); const ids = deck.slides.map(s => s.id);
  setDeck(deck, null); canvas(); HTMLElement.prototype.setPointerCapture = vi.fn();
  act(() => setMode("grid")); act(() => setView({ x: 0, y: 0, zoom: 0.2 }));
  hit = host.querySelector(".grid-slide")!;
  act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, button: 0, clientX: 110, clientY: 60 })));
  await act(async () => { await expect(pointer({ action: "click", x: 400, y: 300 })).rejects.toThrow("user_editing"); });
  act(() => hit.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 100 + (gridRect(1).x + 100) * 0.2, clientY: 60 })));
  await act(async () => { await expect(pointer({ action: "move", x: 400, y: 300 })).rejects.toThrow("user_editing"); });
  act(() => hit.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7 })));
  expect(getState().deck.slides.map(s => s.id)).toEqual([...ids].reverse()); expect(getState().history.past).toHaveLength(1);
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
});

it.each([
  {}, { action: "move", x: NaN, y: 0 }, { action: "move", x: Infinity, y: 0 },
  { action: "move", x: -1, y: 0 }, { action: "move", x: 0, y: innerHeight },
  { action: "click", x: 1, y: 1, clicks: 3 }, { action: "move", x: 1, y: 1, extra: true },
  { action: "drag", from: { x: 1, y: 1 } }, { action: "type", text: "x", x: 1 },
  { action: "type", text: "x".repeat(8 * 1024 * 1024) },
])("rejects invalid request %# without changing the deck", async input => {
  const deck = getState().deck;
  await expect(pointer(input)).rejects.toThrow("invalid_request");
  expect(getState().deck).toBe(deck);
});
it("move changes only the virtual cursor, without hit-testing or physical focus", async () => {
  const before = getState();
  await pointer({ action: "move", x: 20, y: 30 });
  expect(getState().ai.cursor).toMatchObject({ x: 20, y: 30, space: "viewport" });
  expect(getState().deck).toBe(before.deck); expect(getState().selection).toBe(before.selection);
  expect(document.elementFromPoint).not.toHaveBeenCalled(); expect(document.activeElement).toBe(document.body);
});
it("does not press the pill's undo, which would take back whichever agent's apply is last", async () => {
  const { WorkPill } = await import("../editor/WorkPill");
  mount(createElement(WorkPill));
  act(() => { commit([{ op: "add", slide: 0, element: { type: "text" } }]); });
  const { deck, history } = getState();
  act(() => setAi({ lastJob: { changes: 1, outcome: "done", history, at: 1 } }));
  hit = host.querySelector<HTMLButtonElement>(".work-pill button:not(:disabled)")!;
  await act(async () => { await expect(pointer({ action: "click", x: 10, y: 10 })).rejects.toThrow("unsupported_target"); });
  expect(getState().deck).toBe(deck);
});
it("uses the actual Field apply action and a separate selected range", async () => {
  const apply = vi.fn(() => true);
  mount(createElement(Field, { label: "Name", value: "before", apply })); hit = host.querySelector("input")!;
  hit.setAttribute("value", "before");
  await click();
  await act(() => pointer({ action: "type", text: "<>&한글🙂\nnext" }));
  expect(apply).toHaveBeenLastCalledWith("<>&한글🙂\nnext");
  expect(document.activeElement).toBe(document.body);
});
it("rejects invalid numeric expressions through the real Num component", async () => {
  const r = commit([{ op: "add", slide: 0, element: { type: "shape", x: 10 } }]); if (!r.ok) throw Error(r.message);
  select(r.created);
  mount(createElement(Num, { label: "X", els: getState().deck.slides[0].elements, get: e => e.x, set: (e, f) => ({ x: f(e.x) }) }));
  hit = host.querySelector("input")!; await click(); const deck = getState().deck;
  await expect(pointer({ action: "type", text: "1/0" })).rejects.toThrow("invalid_value");
  expect(getState().deck).toBe(deck);
});
it("invalidates a text target on physical focus and on document replacement", async () => {
  const apply = vi.fn(() => true);
  mount(createElement(Field, { label: "Name", value: "before", apply })); hit = host.querySelector("input")!;
  await click(); host.dispatchEvent(new Event("focusin", { bubbles: true }));
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow();
  await click(); act(() => setDeck(newDeck(), null));
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow("stale_target");
  expect(apply).not.toHaveBeenCalled();
});
it("rejects paused, presenting and physical text editing", async () => {
  setAi({ paused: true }); await expect(pointer({ action: "move", x: 1, y: 1 })).rejects.toThrow("paused_by_user");
  setAi({ paused: false }); setPresenting(true); await expect(pointer({ action: "move", x: 1, y: 1 })).rejects.toThrow("presenting");
  setPresenting(false); setEditing("physical"); await expect(pointer({ action: "move", x: 1, y: 1 })).rejects.toThrow("user_editing");
});
it("physical intervention cancels an active adapter before commit", async () => {
  setAi({ speed: "watch" });
  const cancel = vi.fn(), end = vi.fn();
  const off = registerVirtualTarget(host, { begin: () => ({ move: () => host.dispatchEvent(new Event("pointerdown", { bubbles: true })), end, cancel }) });
  await expect(pointer({ action: "drag", from: { x: 1, y: 1 }, to: { x: 100, y: 100 } })).rejects.toThrow("interrupted");
  expect(cancel).toHaveBeenCalled(); expect(end).not.toHaveBeenCalled(); off();
});

it.each(["hidden", "disabled", "readonly", "detached", "rebound"])("rejects %s text targets", async kind => {
  const apply = vi.fn(() => true);
  mount(createElement(Field, { label: "Name", value: "before", apply })); hit = host.querySelector("input")!;
  await click();
  if (kind === "hidden") hit.hidden = true;
  if (kind === "disabled") hit.setAttribute("disabled", "");
  if (kind === "readonly") hit.setAttribute("readonly", "");
  if (kind === "detached") hit.remove();
  if (kind === "rebound") act(() => select(["another"]));
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow("stale_target");
  expect(apply).not.toHaveBeenCalled();
});
it("never activates native input pickers", async () => {
  for (const type of ["color", "file"]) {
    const input = host.appendChild(document.createElement("input")); input.type = type; hit = input;
    const clicked = vi.spyOn(input, "click");
    await expect(click()).rejects.toThrow("unsupported_target"); expect(clicked).not.toHaveBeenCalled();
  }
});

import { Canvas } from "../editor/Canvas";
import { Layers } from "../editor/Layers";
import { AnimatePanel } from "../editor/AnimatePanel";
import { TopBar } from "../editor/TopBar";
import { Toolbar } from "../editor/Toolbar";
import { setMode, setTool, setView } from "../editor/store";
import { newTable } from "../core/table";

function canvas() {
  setMode("single"); setTool("V"); mount(createElement(Canvas));
  vi.spyOn(host.querySelector(".canvas")!, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 50, 800, 600));
  act(() => setView({ x: 40, y: 20, zoom: 0.5 }));
  HTMLElement.prototype.setPointerCapture = vi.fn(() => { throw Error("synthetic pointer capture"); });
}
it("creates and types text through Canvas actions without physical focus", async () => {
  canvas(); act(() => setTool("T")); hit = host.querySelector(".canvas")!;
  await act(() => pointer({ action: "click", x: 200, y: 150 }));
  const id = getState().selection[0];
  expect(getState().editing).toBeNull();
  await act(() => pointer({ action: "type", text: "<>&한글🙂\nnext" }));
  await act(() => pointer({ action: "type", text: "!" }));
  const el = getState().deck.slides[0].elements.find(e => e.id === id)!;
  expect(el.x).toBe(120); expect(el.y).toBe(160);
  expect(el.paragraphs).toEqual([{ runs: [{ text: "<>&한글🙂", size: 32 }] }, { runs: [{ text: "next!", size: 32 }] }]);
  expect(document.activeElement).toBe(document.body); expect(host.querySelector("[contenteditable]")).toBeNull();
  expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
});
it("moves and resizes using Canvas geometry after zoom/pan, one undo per drag", async () => {
  const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "shape", geometry: "rect", x: 100, y: 100, w: 200, h: 100 }];
  setDeck(deck, null); canvas(); hit = host.querySelector('[data-el-id="a"]')!;
  await act(() => pointer({ action: "drag", from: { x: 200, y: 150 }, to: { x: 225, y: 175 } }));
  expect(getState().deck.slides[0].elements[0]).toMatchObject({ x: 150, y: 150 });
  expect(getState().history.past).toHaveLength(1);
  hit = [...host.querySelectorAll<HTMLElement>(".handle")].find(n => n.style.left === "100%" && n.style.top === "100%")!;
  await act(() => pointer({ action: "drag", from: { x: 315, y: 195 }, to: { x: 340, y: 220 } }));
  expect(getState().deck.slides[0].elements[0]).toMatchObject({ w: 250, h: 150 });
  expect(getState().history.past).toHaveLength(2); expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
});
it("table typing preserves styles and uses the cell commit action", async () => {
  const deck = newDeck(), table = newTable(2, 2, 400, 200);
  table.id = "table"; table.cells[0][0].paragraphs = [{ align: "right", runs: [{ text: "old", bold: true, color: "accent1" }] }];
  deck.slides[0].elements = [table]; setDeck(deck, null); canvas();
  hit = host.querySelector('[data-cell-row="0"][data-cell-col="0"]')!;
  await act(() => pointer({ action: "click", clicks: 2, x: 200, y: 150 }));
  await act(() => pointer({ action: "type", text: "한글🙂<>&\ncell" }));
  const updated = getState().deck.slides[0].elements[0]; if (updated.type !== "table") throw Error("not table");
  expect(updated.cells[0][0].paragraphs).toEqual([
    { align: "right", runs: [{ text: "한글🙂<>&", bold: true, color: "accent1" }] },
    { align: "right", runs: [{ text: "cell", bold: true, color: "accent1" }] },
  ]);
  expect(getState().history.past).toHaveLength(1); expect(getState().editing).toBeNull();
});
it("physical input midway through a Canvas move cancels preview and preserves user selection", async () => {
  const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "shape", geometry: "rect", x: 100, y: 100, w: 200, h: 100 }];
  setDeck(deck, null); canvas(); hit = host.querySelector('[data-el-id="a"]')!; setAi({ speed: "watch" });
  const timer = setTimeout(() => { document.dispatchEvent(new Event("pointerdown")); select([]); }, 70);
  await act(async () => { await expect(pointer({ action: "drag", from: { x: 200, y: 150 }, to: { x: 300, y: 250 } })).rejects.toThrow("interrupted"); });
  clearTimeout(timer);
  expect(getState().deck).toBe(deck); expect(getState().selection).toEqual([]); expect(getState().interaction).toBeNull();
  expect(host.querySelector(".marquee")).toBeNull(); expect(getState().history.past).toHaveLength(0);
});
it("uses the real scrub adapter and commits once", async () => {
  const r = commit([{ op: "add", slide: 0, element: { type: "shape", x: 10 } }]); if (!r.ok) throw Error(r.message);
  setDeck(getState().deck, null);
  mount(createElement(Num, { label: "X", els: getState().deck.slides[0].elements, get: e => e.x, set: (e, f) => ({ x: f(e.x) }) }));
  hit = host.querySelector(".scrub")!;
  await act(() => pointer({ action: "drag", from: { x: 10, y: 10 }, to: { x: 35, y: 10 } }));
  expect(getState().deck.slides[0].elements[0].x).toBe(35); expect(getState().history.past).toHaveLength(1); expect(getState().preview).toBeNull();
});
it("blocks actual native-dialog buttons before invoking their callbacks", async () => {
  const save = vi.fn(), discard = vi.fn();
  mount(createElement(TopBar, { error: null, recoveryError: "test", onSave: save, onSaveAs: save, onOpen: save, onDiscardRecovery: discard, run: vi.fn() }));
  hit = [...host.querySelectorAll("button")].find(n => n.textContent === "Discard stored recovery")!;
  await expect(click()).rejects.toThrow("unsupported_target");
  hit = host.querySelector('[aria-label="File menu"]')!;
  await click();
  const fileItems = [...host.querySelectorAll<HTMLElement>('.file-menu [role="menuitem"]')];
  for (const item of fileItems.slice(0, 3)) {
    hit = item;
    await expect(click()).rejects.toThrow("unsupported_target");
  }
  hit = [...host.querySelectorAll("button")].find(n => n.textContent?.includes("Export") && n.getAttribute("aria-haspopup"))!;
  await click();
  hit = host.querySelector('[role="menuitem"]')!;
  await expect(click()).rejects.toThrow("unsupported_target");
  expect(save).not.toHaveBeenCalled(); expect(discard).not.toHaveBeenCalled();
  act(() => root.render(createElement(Toolbar))); hit = host.querySelector('[aria-label="Insert image"]')!;
  await expect(click()).rejects.toThrow("unsupported_target");
});

import { newSlide } from "../core/model";
import { gridRect } from "../editor/viewport";
it("reorders real grid slides and opens a slide without physical pointer capture", async () => {
  const deck = newDeck(); deck.slides.push(newSlide()); const ids = deck.slides.map(s => s.id);
  setDeck(deck, null); canvas(); act(() => { setMode("grid"); }); act(() => setView({ x: 0, y: 0, zoom: 0.2 }));
  hit = host.querySelector(".grid-slide")!;
  await act(() => pointer({ action: "drag", from: { x: 110, y: 60 }, to: { x: 100 + (gridRect(1).x + 100) * 0.2, y: 60 } }));
  expect(getState().deck.slides.map(s => s.id)).toEqual([...ids].reverse()); expect(getState().history.past).toHaveLength(1);
  hit = host.querySelector(".grid-slide")!;
  await act(() => pointer({ action: "click", clicks: 2, x: 110, y: 60 }));
  expect(getState().mode).toBe("single"); expect(getState().slide).toBe(0);
  expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
});
it("reorders actual Layers and AnimatePanel through their shared actions", async () => {
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  const deck = newDeck(); deck.slides[0].elements = ["a", "b"].map(id => ({ id, name: id, type: "shape", geometry: "rect", x: 0, y: 0, w: 100, h: 100 }));
  setDeck(deck, null); mount(createElement(Layers));
  const from = host.querySelector<HTMLElement>('[data-layer-id="a"]')!, to = host.querySelector<HTMLElement>('[data-layer-id="b"]')!;
  vi.mocked(document.elementFromPoint).mockImplementation(x => x === 10 ? from : to);
  await act(() => pointer({ action: "drag", from: { x: 10, y: 10 }, to: { x: 50, y: 50 } }));
  expect(getState().deck.slides[0].elements.map(e => e.id)).toEqual(["b", "a"]); expect(getState().history.past).toHaveLength(1);
  act(() => commit([{ op: "setAnimations", slide: 0, animations: ["a", "b"].map(target => ({ target, kind: "entrance", effect: "fade" })) }]));
  act(() => root.render(createElement(AnimatePanel)));
  const handle = host.querySelector<HTMLElement>(".handle-drag")!, row = host.querySelectorAll<HTMLElement>(".anim")[1];
  vi.mocked(document.elementFromPoint).mockImplementation(x => x === 10 ? handle : row);
  const history = getState().history.past.length;
  await act(() => pointer({ action: "drag", from: { x: 10, y: 10 }, to: { x: 50, y: 50 } }));
  expect(getState().deck.slides[0].animations.map(a => a.target)).toEqual(["b", "a"]); expect(getState().history.past).toHaveLength(history + 1);
  expect(getState().interaction).toBeNull();
});
it("enforces the bridge limit in UTF-8 bytes", async () => {
  await expect(pointer({ action: "type", text: "한".repeat(3 * 1024 * 1024) })).rejects.toThrow("invalid_request");
});

it("does not type through a Field DOM node rebound to another field", async () => {
  const first = vi.fn(() => true), second = vi.fn(() => true);
  mount(createElement(Field, { label: "First", aria: "First", value: "same", apply: first })); hit = host.querySelector("input")!;
  await click();
  act(() => root.render(createElement(Field, { label: "Second", aria: "Second", value: "same", apply: second })));
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow("stale_target");
  expect(first).not.toHaveBeenCalled(); expect(second).not.toHaveBeenCalled();
});
it("rejects a text element hidden or replaced without transferring its logical caret", async () => {
  const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "text", x: 100, y: 100, w: 200, h: 100, paragraphs: [{ runs: [{ text: "before" }] }] }];
  setDeck(deck, null); canvas(); hit = host.querySelector('[data-el-id="a"]')!;
  await act(() => pointer({ action: "click", clicks: 2, x: 200, y: 150 }));
  hit.hidden = true;
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow("stale_target");
  expect(getState().deck).toBe(deck);
  hit.hidden = false; const replacement = hit.cloneNode(true); hit.replaceWith(replacement);
  await expect(pointer({ action: "type", text: "bad" })).rejects.toThrow("stale_target");
  expect(getState().deck).toBe(deck);
});

it("rejects empty numeric input but clears rich text through the same selected range", async () => {
  const r = commit([{ op: "add", slide: 0, element: { type: "shape", x: 10 } }]); if (!r.ok) throw Error(r.message);
  mount(createElement(Num, { label: "X", els: getState().deck.slides[0].elements, get: e => e.x, set: (e, f) => ({ x: f(e.x) }) }));
  hit = host.querySelector("input")!; await click();
  await expect(pointer({ action: "type", text: "" })).rejects.toThrow("invalid_value");
  act(() => root.unmount());
  const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "text", x: 100, y: 100, w: 200, h: 100, paragraphs: [{ runs: [{ text: "before", bold: true }] }] }];
  setDeck(deck, null); canvas(); hit = host.querySelector('[data-el-id="a"]')!;
  await act(() => pointer({ action: "click", clicks: 2, x: 200, y: 150 }));
  await act(() => pointer({ action: "type", text: "" }));
  expect(getState().deck.slides[0].elements[0].paragraphs).toEqual([{ runs: [{ text: "", bold: true }] }]);
  expect(getState().history.past).toHaveLength(1);
});
it("rotates through the actual Canvas rotation handle", async () => {
  const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "shape", geometry: "rect", x: 100, y: 100, w: 200, h: 100 }];
  setDeck(deck, null); canvas(); act(() => select(["a"])); hit = host.querySelector(".rotate-zone")!;
  await act(() => pointer({ action: "drag", from: { x: 190, y: 120 }, to: { x: 300, y: 200 } }));
  expect(getState().deck.slides[0].elements[0].rotation).not.toBe(0);
  expect(getState().history.past).toHaveLength(1); expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
});

import { Image as ImageInspector } from "../editor/design/Image";
it("rejects the actual image replacement dialog button", async () => {
  mount(createElement(ImageInspector, { els: [{ id: "image", name: "image", type: "image", assetId: "asset", fit: "cover", crop: { l: 0, t: 0, r: 0, b: 0 }, x: 0, y: 0, w: 100, h: 100 }] }));
  hit = host.querySelector("button")!;
  await expect(click()).rejects.toThrow("unsupported_target");
});

it.each(["draw", "pan", "grid", "scrub", "layer", "animation"])("releases pending physical %s ownership on blur and unmount", async kind => {
  const setup = () => {
    if (kind === "layer") {
      vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
      const deck = newDeck(); deck.slides[0].elements = [{ id: "a", name: "a", type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 }];
      setDeck(deck, null); mount(createElement(Layers)); hit = host.querySelector(".layer")!;
    } else if (kind === "animation") {
      const result = commit([{ op: "add", slide: 0, element: { type: "shape" } }]); if (!result.ok) throw Error(result.message);
      commit([{ op: "setAnimations", slide: 0, animations: [{ target: result.created[0], kind: "entrance", effect: "fade" }] }]);
      mount(createElement(AnimatePanel)); hit = host.querySelector(".handle-drag")!;
    } else if (kind === "scrub") {
      const result = commit([{ op: "add", slide: 0, element: { type: "shape" } }]); if (!result.ok) throw Error(result.message);
      mount(createElement(Num, { label: "X", els: getState().deck.slides[0].elements, get: e => e.x, set: (e, f) => ({ x: f(e.x) }) }));
      hit = host.querySelector(".scrub")!;
    } else {
      canvas();
      if (kind === "grid") act(() => setMode("grid"));
      if (kind === "draw") act(() => setTool("R"));
      hit = host.querySelector(kind === "grid" ? ".grid-slide" : ".canvas")!;
    }
    HTMLElement.prototype.setPointerCapture = vi.fn(); HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  };
  setup();
  const down = () => act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, button: kind === "pan" ? 1 : 0, clientX: 200, clientY: 150 })));
  down();
  await expect(pointer({ action: "move", x: 400, y: 300 })).rejects.toThrow("user_editing");
  const deck = getState().deck;
  act(() => window.dispatchEvent(new Event("blur")));
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
  expect(getState().deck).toBe(deck); expect(getState().interaction).toBeNull();
  down();
  await expect(pointer({ action: "move", x: 400, y: 300 })).rejects.toThrow("user_editing");
  act(() => root.render(createElement("div")));
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
  expect(getState().deck).toBe(deck); expect(getState().interaction).toBeNull();
});
it.each(["pointercancel", "lostpointercapture"])("releases a Canvas press on %s without committing", async event => {
  canvas(); act(() => setTool("R")); hit = host.querySelector(".canvas")!;
  act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, clientX: 200, clientY: 150 })));
  await expect(pointer({ action: "move", x: 400, y: 300 })).rejects.toThrow("user_editing");
  act(() => hit.dispatchEvent(new PointerEvent(event, { bubbles: true, pointerId: 7 })));
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
  expect(getState().history.past).toHaveLength(0);
});

it.each(["canvas", "grid"])("releases a pending %s press ended outside and ignores another pointer ID", async kind => {
  const deck = newDeck(); deck.slides.push(newSlide()); setDeck(deck, null); canvas();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  if (kind === "grid") act(() => setMode("grid")); else act(() => setTool("R"));
  hit = host.querySelector(kind === "grid" ? ".grid-slide" : ".canvas")!;
  for (const event of ["pointerup", "pointercancel"]) {
    act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, clientX: 799, clientY: 100 })));
    await act(async () => { document.body.dispatchEvent(new PointerEvent(event, { bubbles: true, pointerId: 8, clientX: 801, clientY: 100 })); await new Promise(resolve => setTimeout(resolve, 0)); });
    await expect(pointer({ action: "move", x: 400, y: 300 })).rejects.toThrow("user_editing");
    await act(async () => { document.body.dispatchEvent(new PointerEvent(event, { bubbles: true, pointerId: 7, clientX: 801, clientY: 100 })); await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(() => pointer({ action: "move", x: 400, y: 300 }));
    expect(getState().deck).toBe(deck); expect(getState().history.past).toHaveLength(0);
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
  }
});
it("window release fallback preserves a normal physical scrub completion", async () => {
  const result = commit([{ op: "add", slide: 0, element: { type: "shape", x: 10 } }]); if (!result.ok) throw Error(result.message);
  setDeck(getState().deck, null);
  mount(createElement(Num, { label: "X", els: getState().deck.slides[0].elements, get: e => e.x, set: (e, f) => ({ x: f(e.x) }) }));
  hit = host.querySelector(".scrub")!;
  act(() => hit.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, button: 0, clientX: 10, clientY: 10 })));
  act(() => window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, clientX: 30, clientY: 10 })));
  await act(async () => { window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7 })); });
  expect(getState().deck.slides[0].elements[0].x).toBe(30); expect(getState().history.past).toHaveLength(1);
  await act(() => pointer({ action: "move", x: 400, y: 300 }));
});

import { setSlide } from "../editor/store";
import { targetPoint } from "./pointer";
// An element on the canvas by id: pointed at where its box is on screen (happy-dom has no layout, so the box is set).
function targetCanvas() {
  const deck = newDeck(); deck.slides.push(newSlide());
  deck.slides[0].elements = [{ id: "a", name: "a", type: "shape", geometry: "rect", x: 100, y: 100, w: 200, h: 100 }, { id: "b", name: "cover", type: "shape", geometry: "rect", x: 100, y: 100, w: 50, h: 50 }];
  deck.slides[1].elements = [{ id: "c", name: "c", type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 }];
  setDeck(deck, null); canvas();
  const a = host.querySelector<HTMLElement>('[data-el-id="a"]')!;
  vi.spyOn(a, "getBoundingClientRect").mockReturnValue(new DOMRect(150, 100, 100, 50));
  hit = a;
  return a;
}
it("move and click a target element at its centre, or an anchor of its box, through the coordinate path", async () => {
  targetCanvas();
  expect(targetPoint({ element: "a" })).toEqual({ x: 200, y: 125 });
  expect(targetPoint({ element: "a", anchor: "top-left" })).toEqual({ x: 151, y: 101 });
  expect(targetPoint({ element: "a", anchor: "bottom" })).toEqual({ x: 200, y: 149 });
  expect(targetPoint({ element: "a", anchor: "right" })).toEqual({ x: 249, y: 125 });
  const at = vi.mocked(document.elementFromPoint);
  await act(() => pointer({ action: "move", target: { element: "a" } }));
  expect(getState().ai.cursor).toMatchObject({ x: 200, y: 125, space: "viewport" });
  await act(() => pointer({ action: "click", target: { element: "a" } }));
  expect(at).toHaveBeenLastCalledWith(200, 125);
  expect(getState().selection).toEqual(["a"]);
  // Coordinates still work as before.
  await act(() => pointer({ action: "click", x: 200, y: 125 }));
  expect(getState().selection).toEqual(["a"]);
});
it("a target that is missing, on another slide, in grid view, off screen or covered fails saying why", async () => {
  const a = targetCanvas();
  const why = (t: Parameters<typeof targetPoint>[0]) => { try { targetPoint(t); return "none"; } catch (e) { return (e as Error).message; } };
  expect(why({ element: "zz" })).toMatch(/^element_not_found: no element zz in the deck; call outline/);
  act(() => setAi({ follow: false }));
  expect(why({ element: "c" })).toBe("not_visible: c is on slide 2, and the user looks at slide 1 and is not following you; use apply and render there, or ask them");
  await expect(pointer({ action: "click", target: { element: "c" } })).rejects.toThrow("not_visible");
  hit = host.querySelector<HTMLElement>('[data-el-id="b"]')!;
  expect(why({ element: "a" })).toBe("not_visible: a's center is covered by 'cover'; try another anchor");
  hit = a;
  vi.mocked(a.getBoundingClientRect).mockReturnValue(new DOMRect(950, 100, 100, 50));
  expect(why({ element: "a" })).toMatch(/^not_visible: a's center is outside the visible canvas; fit the slide/);
  act(() => setSlide(1));
  expect(why({ element: "a" })).toMatch(/^not_visible: a is on slide 1, and the user looks at slide 2/);
  act(() => setAi({ follow: true }));
  act(() => setMode("grid"));
  expect(why({ element: "c" })).toMatch(/^not_visible: c is on slide 2 but the canvas shows the slide grid/);
  await expect(pointer({ action: "click", target: { element: "a" }, x: 1, y: 1 } as never)).rejects.toThrow("invalid_request");
});

describe("the click lands on the element named, or fails saying why", () => {
  // Each element's box on screen is its box in the deck at the canvas' 0.5 zoom (happy-dom has no layout).
  function stage(elements: unknown[]) {
    const deck = newDeck(); deck.slides.push(newSlide()); deck.slides[0].elements = elements as never;
    setDeck(deck, null); canvas(); act(() => setAi({ follow: true }));
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.matches(".canvas")) return new DOMRect(100, 50, 800, 600);
      const el = walk(getState().deck.slides[getState().slide].elements).find((n) => n.el.id === this.dataset.elId)?.el;
      if (!el) return new DOMRect();
      const t = ((el.rotation ?? 0) * Math.PI) / 180, w = (Math.abs(el.w * Math.cos(t)) + Math.abs(el.h * Math.sin(t))) / 2, h = (Math.abs(el.w * Math.sin(t)) + Math.abs(el.h * Math.cos(t))) / 2;
      return new DOMRect(140 + (el.x + el.w / 2) / 2 - w / 2, 70 + (el.y + el.h / 2) / 2 - h / 2, w, h);
    });
    // The topmost element whose own (turned) box holds the point; a line takes a press near it.
    vi.mocked(document.elementFromPoint).mockImplementation((x, y) => {
      const p = { x: (x - 140) * 2, y: (y - 70) * 2 };
      for (const n of walk(getState().deck.slides[getState().slide].elements).reverse()) {
        if (n.el.type === "group") continue;
        const t = (-(n.el.rotation ?? 0) * Math.PI) / 180, dx = p.x - n.el.x - n.el.w / 2, dy = p.y - n.el.y - n.el.h / 2, near = n.el.type === "shape" && n.el.geometry === "line" ? 5 : 0;
        if (Math.abs(dx * Math.cos(t) - dy * Math.sin(t)) <= n.el.w / 2 + near && Math.abs(dx * Math.sin(t) + dy * Math.cos(t)) <= n.el.h / 2 + near) return host.querySelector(`.stage [data-el-id="${n.el.id}"]`);
      }
      return host.querySelector(".canvas");
    });
  }
  const box = (id: string, x: number, y: number, w: number, h: number, more: object = {}) => ({ id, name: id, type: "shape", geometry: "rect", x, y, w, h, fill: "surface", ...more });
  const go = async (element: string, more: { anchor?: string; clicks?: 1 | 2 } = {}) => {
    const { anchor, clicks } = more;
    await act(() => pointer({ action: "click", target: { element, ...(anchor && { anchor }) }, ...(clicks && { clicks }) }));
    return getState().selection;
  };

  it("an element of a group, however deep, and the group itself, whatever group was entered before", async () => {
    stage([{ id: "g", name: "g", type: "group", x: 100, y: 100, w: 400, h: 100, children: [box("one", 100, 100, 100, 100), { id: "in", name: "in", type: "group", x: 400, y: 100, w: 100, h: 100, children: [box("deep", 400, 100, 100, 100)] }] }, box("out", 600, 400, 100, 100)]);
    expect(await go("one")).toEqual(["one"]);
    expect(await go("deep")).toEqual(["deep"]);
    expect(await go("in")).toEqual(["in"]);
    expect(await go("out")).toEqual(["out"]);
    // Nothing of the group is at its middle: one of its parts is pressed for it, unless its centre was asked for.
    expect(await go("g")).toEqual(["g"]);
    await expect(go("g", { anchor: "center" })).rejects.toThrow("not_visible: nothing of g is at its center");
  });

  it("the anchor of a turned element turns with it", async () => {
    stage([box("t", 300, 300, 300, 60, { rotation: 45 })]);
    for (const anchor of [undefined, "top-left", "right", "bottom-right", "bottom-left"]) expect(await go("t", { anchor }), anchor).toEqual(["t"]);
  });

  it("a flat line, and one 1 px high", async () => {
    stage([box("flat", 100, 200, 400, 0, { geometry: "line", stroke: { color: "text", width: 1 } }), box("thin", 100, 400, 400, 1)]);
    for (const id of ["flat", "thin"]) for (const anchor of [undefined, "left", "bottom-right", "top"]) expect(await go(id, { anchor }), `${id} ${anchor}`).toEqual([id]);
  });

  it("its own handles do not take the press; the app's controls are said", async () => {
    stage([box("a", 100, 100, 200, 100)]);
    act(() => select(["a"]));
    const handle = host.appendChild(document.createElement("div")); handle.className = "handle";
    const real = vi.mocked(document.elementFromPoint).getMockImplementation()!;
    vi.mocked(document.elementFromPoint).mockImplementation((x, y) => (getState().selection.length ? handle : real(x, y)));
    expect(await go("a")).toEqual(["a"]);
    const bar = host.appendChild(document.createElement("div"));
    vi.mocked(document.elementFromPoint).mockImplementation(() => bar);
    await expect(go("a")).rejects.toThrow("not_visible: a's center is under the app's own controls");
  });

  it("what is under another says which; a locked one is selected but not opened; a drawing tool draws nothing", async () => {
    stage([box("under", 100, 100, 200, 100), box("glass", 80, 80, 300, 200, { fill: undefined }), box("held", 500, 100, 100, 60, { locked: true, paragraphs: [{ runs: [{ text: "x" }] }] })]);
    await expect(go("under")).rejects.toThrow("not_visible: under's center is covered by 'glass'");
    expect(await go("held")).toEqual(["held"]);
    await expect(go("held", { clicks: 2 })).rejects.toThrow("locked: 'held' is locked by the user");
    act(() => setTool("R"));
    const { deck } = getState();
    await expect(go("glass", { anchor: "top-left" })).rejects.toThrow("wrong_tool");
    expect(getState().deck).toBe(deck);
    act(() => setTool("V"));
  });

  it("another slide is opened for it while the user follows, as an apply there would", async () => {
    stage([box("a", 100, 100, 200, 100)]);
    act(() => setSlide(1));
    expect(await go("a")).toEqual(["a"]);
    expect(getState().slide).toBe(0);
  });

  it("a request that is wrong says what is wrong with it, in a line", async () => {
    stage([box("a", 100, 100, 200, 100)]);
    for (const [bad, why] of [
      [{ action: "clik", x: 1, y: 1 }, 'invalid_request: pointer takes action "move", "click", "drag" or "type", not "clik"'],
      [{ action: "click", x: 1 }, "invalid_request: pointer click: y: Invalid input: expected number, received undefined (it takes x and y, or target {element, anchor})"],
      [{ action: "click", target: { element: "a" }, x: 1, y: 1 }, 'invalid_request: pointer click: Unrecognized keys: "x", "y" (a target goes without x and y)'],
      [{ action: "move", target: { element: "a", anchor: "middle" } }, "invalid_request: pointer move: target.anchor: Invalid option: expected one of"],
      [{ action: "drag", from: { x: 1, y: 1 } }, "invalid_request: pointer drag: to: Invalid input: expected object, received undefined"],
    ] as const) await expect(pointer(bad), JSON.stringify(bad)).rejects.toThrow(why);
  });
});
