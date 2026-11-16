// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, newSlide, type Slide } from "../core/model";
import { SlideList } from "./SlideList";
import { commit, getState, setAi, setDeck, setSlide, undo } from "./store";

// Counts thumbnail renders per slide id: a commit or a slide switch must re-render only changed thumbnails.
const renders = new Map<string, number>();
vi.mock("../render/SlideView", () => ({
  SlideView: ({ slide }: { slide: Slide }) => {
    renders.set(slide.id, (renders.get(slide.id) ?? 0) + 1);
    return null;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
let ids: string[];
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  const deck = newDeck();
  deck.slides.push(newSlide(), newSlide(), newSlide());
  ids = deck.slides.map((s) => s.id);
  setDeck(deck, null);
  setAi({ agent: { name: "Claude" }, job: null });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement(SlideList)));
  renders.clear();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it("re-renders only the thumbnail of the slide a commit changed", () => {
  act(() => { commit([{ op: "add", slide: 2, element: { type: "shape" } }]); });
  expect([...renders.keys()]).toEqual([ids[2]]);
});

it("does not re-render thumbnails when the current slide or the agent's job changes", () => {
  act(() => setSlide(2));
  act(() => setAi({ job: { label: "Restyle", slide: 1, done: 0, total: 2 } }));
  expect(host.querySelectorAll(".thumb")[1].querySelector(".thumb-ai")).not.toBeNull();
  act(() => setAi({ job: { label: "Restyle", slide: 3, done: 1, total: 2 } }));
  expect(host.querySelectorAll(".thumb")[3].querySelector(".thumb-ai")).not.toBeNull();
  expect(host.querySelectorAll(".thumb-ai")).toHaveLength(1);
  expect(renders.size).toBe(0);
});

it("moving a slide re-renders no thumbnail", () => {
  act(() => { commit([{ op: "moveSlide", slide: 0, index: 3 }]); });
  expect(renders.size).toBe(0);
  expect([...host.querySelectorAll(".thumb-number")].map((n) => n.textContent)).toEqual(["1", "2", "3", "4"]);
});

const thumbs = () => [...host.querySelectorAll<HTMLButtonElement>(".thumb")];
const order = () => getState().deck.slides.map((s) => s.id);
// Presses a key on the focused thumbnail; the event tells whether the list kept it.
function press(key: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => { document.activeElement!.dispatchEvent(e); });
  return e;
}
const focusThumb = (i: number) => act(() => { setSlide(i); thumbs()[i].focus(); });
const focused = () => thumbs().indexOf(document.activeElement as HTMLButtonElement);

it.each(["Delete", "Backspace"])("%s deletes the focused slide in one undo step and focuses its neighbour", (key) => {
  const reached = vi.fn();
  window.addEventListener("keydown", reached);
  focusThumb(1);
  expect(press(key).defaultPrevented).toBe(true);
  window.removeEventListener("keydown", reached);
  expect(reached).not.toHaveBeenCalled(); // never reaches the canvas's element Delete
  expect(order()).toEqual([ids[0], ids[2], ids[3]]);
  expect(getState().slide).toBe(1);
  expect(focused()).toBe(1);
  act(() => undo());
  expect(order()).toEqual(ids);
});

it("deleting the bottom slide focuses the one above, and the only slide is never deleted", () => {
  focusThumb(3);
  press("Delete");
  expect(order()).toEqual(ids.slice(0, 3));
  expect(getState().slide).toBe(2);
  expect(focused()).toBe(2);
  act(() => setDeck(newDeck(), null));
  const only = order();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  focusThumb(0);
  expect(press("Delete").defaultPrevented).toBe(true);
  expect(order()).toEqual(only);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("last slide"));
});

it.each([{ ctrlKey: true }, { metaKey: true }])("Ctrl/Cmd+D duplicates the focused slide and focuses the copy (%j)", (mod) => {
  focusThumb(1);
  expect(press("d", mod).defaultPrevented).toBe(true);
  const now = order();
  expect(now).toHaveLength(5);
  expect(now.filter((id) => !ids.includes(id))).toEqual([now[2]]);
  expect(getState().slide).toBe(2);
  expect(focused()).toBe(2);
  act(() => undo());
  expect(order()).toEqual(ids);
});

it("Ctrl+D works on a Hangul layout (physical key)", () => {
  focusThumb(0);
  press("ㅇ", { code: "KeyD", ctrlKey: true });
  expect(order()).toHaveLength(5);
});

it.each([
  ["ArrowDown", { altKey: true }, 2],
  ["ArrowUp", { altKey: true }, 0],
  ["ArrowDown", { ctrlKey: true, shiftKey: true }, 2],
  ["ArrowUp", { metaKey: true, shiftKey: true }, 0],
] as const)("%s with %j moves the focused slide one place, keeping it current and focused", (key, mod, to) => {
  focusThumb(1);
  expect(press(key, mod).defaultPrevented).toBe(true);
  expect(order().indexOf(ids[1])).toBe(to);
  expect(getState().slide).toBe(to);
  expect(focused()).toBe(to);
  act(() => undo());
  expect(order()).toEqual(ids);
});

it("moving past either end changes nothing but still keeps the key", () => {
  focusThumb(0);
  expect(press("ArrowUp", { altKey: true }).defaultPrevented).toBe(true);
  focusThumb(3);
  expect(press("ArrowDown", { altKey: true }).defaultPrevented).toBe(true);
  expect(order()).toEqual(ids);
  expect(getState().history.past).toHaveLength(0);
});
