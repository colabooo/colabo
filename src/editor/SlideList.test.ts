// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, newSlide, type Slide } from "../core/model";
import { SlideList } from "./SlideList";
import { commit, setAi, setDeck, setSlide } from "./store";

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
