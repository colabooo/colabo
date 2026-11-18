// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newDeck, newSlide, type Deck } from "../core/model";
import { Canvas } from "./Canvas";
import { GridView } from "./GridView";
import { App } from "./App";
import { commit, getState, select, setDeck, beginInteraction, setMode, setSlide, setTool, setView, undo } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
const shape = (x = 10) => ({ id: "a", name: "a", type: "shape" as const, geometry: "rect" as const, x, y: 20, w: 100, h: 100 });
function setup(Component = Canvas, deck: Deck = newDeck()) {
  setDeck(deck, null); setMode("single"); setTool("V");
  host = document.body.appendChild(document.createElement("div")); host.className = "canvas";
  HTMLElement.prototype.setPointerCapture = () => {};
  act(() => (root = createRoot(host)).render(createElement(Component)));
  act(() => setView({ zoom: 1, x: 0, y: 0 }));
  return host.querySelector(".canvas")!;
}
function pointer(el: Element, kind: string, x = 15, y = 25) {
  act(() => el.dispatchEvent(new PointerEvent(kind, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y, ctrlKey: true })));
}
afterEach(() => { act(() => root?.unmount()); root = undefined; host?.remove(); vi.restoreAllMocks(); });

for (const change of ["replacement", "slide", "mode"] as const) it(`Canvas abandons a press before its first move on ${change}`, () => {
  const d = newDeck(); d.slides[0].elements = [shape()]; d.slides.push(newSlide());
  const canvas = setup(Canvas, d);
  pointer(host.querySelector('[data-el-id="a"]')!, "pointerdown");
  act(() => {
    if (change === "replacement") { const next = structuredClone(d); next.slides[0].elements[0].x = 500; setDeck(next, "/replacement.colabo"); }
    else if (change === "slide") { setSlide(1); setSlide(0); }
    else { setMode("grid"); setMode("single"); }
  });
  pointer(canvas, "pointermove", 115); pointer(canvas, "pointerup", 115);
  expect(getState().deck.slides[0].elements[0].x).toBe(change === "replacement" ? 500 : 10);
  expect(getState().history.past).toHaveLength(0);
  expect(getState().interaction).toBeNull();
});
for (const cancel of ["pointercancel", "Escape", "V", "O"] as const) it(`Canvas cancels drawing on ${cancel}`, () => {
  const canvas = setup(); act(() => setTool("R"));
  pointer(canvas, "pointerdown", 100, 100); pointer(canvas, "pointermove", 200, 200);
  const error = vi.fn((e: ErrorEvent) => e.preventDefault()); window.addEventListener("error", error);
  if (cancel === "Escape") act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  if (cancel === "V" || cancel === "O") act(() => setTool(cancel));
  pointer(canvas, cancel === "pointercancel" ? cancel : "pointerup", 200, 200);
  window.removeEventListener("error", error);
  expect(error).not.toHaveBeenCalled(); expect(getState().deck.slides[0].elements).toEqual([]);
  expect(getState().history.past).toHaveLength(0); expect(getState().interaction).toBeNull();
  expect(host.querySelector(".overlay .sel")).toBeNull();
});
it("pointercancel abandons a move and leaves a newer busy owner untouched", () => {
  const d = newDeck(); d.slides[0].elements = [shape()]; const canvas = setup(Canvas, d);
  pointer(host.querySelector('[data-el-id="a"]')!, "pointerdown"); pointer(canvas, "pointermove", 115);
  let newer; act(() => { newer = beginInteraction("drag", ["newer"]); }); pointer(canvas, "pointercancel", 115);
  expect(getState().deck.slides[0].elements[0].x).toBe(10); expect(getState().history.past).toHaveLength(0);
  expect(getState().interaction).toBe(newer);
});
it("a canvas drag replaced by another interaction commits nothing on release", () => {
  const d = newDeck(); d.slides[0].elements = [shape()]; const canvas = setup(Canvas, d);
  pointer(host.querySelector('[data-el-id="a"]')!, "pointerdown"); pointer(canvas, "pointermove", 115);
  let newer; act(() => { newer = beginInteraction("reorder", ["a"]); }); pointer(canvas, "pointerup", 115);
  expect(getState().deck.slides[0].elements[0].x).toBe(10); expect(getState().history.past).toHaveLength(0);
  expect(getState().interaction).toBe(newer);
});
it("completed move preserves an unrelated edit and has one user undo", () => {
  const d = newDeck(); d.slides[0].elements = [shape()]; const canvas = setup(Canvas, d);
  pointer(host.querySelector('[data-el-id="a"]')!, "pointerdown");
  act(() => commit([{ op: "updateSlide", slide: 0, props: { background: "#123456" } }]));
  pointer(canvas, "pointermove", 115); pointer(canvas, "pointerup", 115);
  expect(getState().deck.slides[0].elements[0].x).toBe(110); expect(getState().history.past).toHaveLength(2);
  act(() => undo()); expect(getState().deck.slides[0].elements[0].x).toBe(10); expect(getState().deck.slides[0].background).toBe("#123456");
});
for (const change of ["delete", "replacement", "ids", "content"] as const) it(`grid validates drag ownership on ${change}`, () => {
  const d = newDeck(); d.slides.push(newSlide()); setDeck(d, null); setMode("grid");
  host = document.body.appendChild(document.createElement("div")); host.className = "canvas";
  HTMLElement.prototype.setPointerCapture = () => {};
  act(() => (root = createRoot(host)).render(createElement(GridView, { fitTo() {} })));
  act(() => setView({ zoom: 1, x: 0, y: 0 }));
  const node = host.querySelector(".grid-slide")!; pointer(node, "pointerdown"); pointer(node, "pointermove", 1500);
  expect(() => act(() => {
    if (change === "delete") commit([{ op: "deleteSlide", slide: d.slides[0].id }]);
    else if (change === "replacement") setDeck(structuredClone(d), "/replacement.colabo");
    else if (change === "ids") commit([{ op: "addSlide" }]);
    else commit([{ op: "updateSlide", slide: 0, props: { background: "#123456" } }]);
  })).not.toThrow();
  pointer(node.isConnected ? node : host.querySelector(".grid-slide")!, "pointerup", 1500);
  const slides = getState().deck.slides;
  expect(slides.map(s => s.id)).toEqual(change === "delete" ? [d.slides[1].id] : change === "content" ? [d.slides[1].id, d.slides[0].id] : expect.arrayContaining(d.slides.map(s => s.id)));
  if (change !== "content") expect(slides[0].id).toBe(change === "delete" ? d.slides[1].id : d.slides[0].id);
  else expect(slides[1].background).toBe("#123456");
});
for (const locked of [false, true]) it(`Enter on a blank shape respects locked=${locked}`, () => {
  const d = newDeck(); d.slides[0].elements = [{ ...shape(), locked }]; setup(App, d);
  act(() => select(["a"])); act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(getState().editing).toBe(locked ? null : "a");
});

it("completed drawing and resize each commit once and undo independently", () => {
  const canvas = setup(); act(() => setTool("R"));
  pointer(canvas, "pointerdown", 100, 100); pointer(canvas, "pointermove", 200, 200); pointer(canvas, "pointerup", 200, 200);
  const drawn = getState().deck.slides[0].elements[0]; expect(drawn).toMatchObject({type:"shape",geometry:"rect",x:100,y:100,w:100,h:100});
  expect(getState().tool).toBe("V"); expect(getState().history.past).toHaveLength(1);
  pointer(host.querySelectorAll(".handle")[4], "pointerdown", 200, 200);
  pointer(canvas, "pointermove", 250, 250); pointer(canvas, "pointerup", 250, 250);
  expect(getState().deck.slides[0].elements[0]).toMatchObject({w:150,h:150}); expect(getState().history.past).toHaveLength(2);
  act(() => undo()); expect(getState().deck.slides[0].elements[0]).toMatchObject({w:100,h:100});
  act(() => undo()); expect(getState().deck.slides[0].elements).toEqual([]);
});

for (const when of ["pending", "previewed"] as const) for (const change of ["self lock", "ancestor lock", "delete"] as const)
it(`Canvas abandons a ${when} transform after ${change}`, () => {
  const d = newDeck();
  d.slides[0].elements = change === "ancestor lock"
    ? [{id:"g",name:"g",type:"group",x:10,y:20,w:100,h:100,children:[shape()]}]
    : [shape()];
  const canvas = setup(Canvas, d);
  // Ctrl-pick selects the child inside the group, so the captured target is the same shape in every case.
  pointer(host.querySelector('[data-el-id="a"]')!, "pointerdown");
  if (when === "previewed") pointer(canvas, "pointermove", 115);
  act(() => commit(change === "delete" ? [{op:"delete",target:"a"}] : [{op:"update",target:change === "ancestor lock"?"g":"a",props:{locked:true}}]));
  const after = getState().deck; expect(getState().interaction).toBeNull();
  const error = vi.fn((e: ErrorEvent) => e.preventDefault()); window.addEventListener("error", error);
  pointer(canvas, "pointermove", 215); pointer(canvas, "pointerup", 215);
  window.removeEventListener("error", error);
  expect(error).not.toHaveBeenCalled(); expect(getState().deck).toBe(after); expect(getState().history.past).toHaveLength(1);
  expect(getState().interaction).toBeNull();
});
it("locking an unrelated selected shape does not cancel drawing", () => {
  const d = newDeck(); d.slides[0].elements = [shape()]; const canvas = setup(Canvas, d);
  act(() => {select(["a"]);setTool("R");}); pointer(canvas, "pointerdown", 300, 300);
  act(() => commit([{op:"update",target:"a",props:{locked:true}}]));
  pointer(canvas, "pointermove", 400, 400); pointer(canvas, "pointerup", 400, 400);
  expect(getState().deck.slides[0].elements).toHaveLength(2); expect(getState().deck.slides[0].elements[1]).toMatchObject({x:300,y:300,w:100,h:100});
});
