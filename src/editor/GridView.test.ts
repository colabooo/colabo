// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { newDeck, newSlide } from "../core/model";
import { GridView } from "./GridView";
import { getState, setDeck, setMode, setSlide } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  const deck = newDeck();
  deck.slides.push(newSlide(), newSlide());
  setDeck(deck, null); setMode("grid");
  host = document.body.appendChild(document.createElement("div"));
  act(() => (root = createRoot(host)).render(createElement(GridView, { fitTo() {} })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); setMode("single"); });
const ids = () => getState().deck.slides.map((s) => s.id);
const key = (key: string, init: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })); });
const picked = () => [...host.querySelectorAll(".grid-slide")].map((n, i) => n.classList.contains("picked") ? i : -1).filter((i) => i >= 0);
const shiftClick = (i: number) => act(() => { host.querySelectorAll(".grid-slide")[i].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, shiftKey: true })); });

it("follows a slide chosen outside the grid, so Delete acts on it and not the first pick", () => {
  const [a, b, c] = ids();
  act(() => setSlide(2)); // e.g. clicked in the slide list
  expect(picked()).toEqual([2]);
  key("Delete");
  expect(ids()).toEqual([a, b]);
  expect(ids()).not.toContain(c);
});

it("keeps a Shift-click multi-pick built in the grid", () => {
  const [a, , c] = ids();
  shiftClick(2);
  expect(picked()).toEqual([0, 2]);
  key("Delete");
  expect(ids()).not.toContain(a); expect(ids()).not.toContain(c);
});
