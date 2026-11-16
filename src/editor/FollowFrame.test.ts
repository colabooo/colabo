// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, newSlide } from "../core/model";
import { AiCursor } from "../ai/AiCursor";
import { FollowFrame } from "./FollowFrame";
import { SlideList } from "./SlideList";
import { getState, setAi, setDeck, setSlide } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  setAi({ follow: true, agent: { name: "Claude" }, job: null, cursor: null });
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });
const mount = (el: Parameters<typeof root.render>[0]) => act(() => root.render(el));
const tag = () => host.querySelector<HTMLElement>(".follow-tag");
const job = { label: "Restyle", slide: 1, done: 1, total: 3 };

it("frames the canvas while following a running batch", () => {
  mount(createElement(FollowFrame));
  expect(host.innerHTML).toBe("");
  act(() => setAi({ job }));
  expect(tag()!.textContent).toContain("Following Claude");
  expect(tag()!.textContent).toContain("Esc to stop");
  act(() => setAi({ follow: false })); expect(host.innerHTML).toBe("");
});

it("shows for 5s after the cursor moved without a job", () => {
  mount(createElement(FollowFrame));
  act(() => setAi({ cursor: { x: 0, y: 0, slide: "s", label: "", at: Date.now() } }));
  expect(tag()).not.toBeNull();
  act(() => { vi.advanceTimersByTime(5000); });
  expect(tag()).toBeNull();
});

it("marks the slide the agent works on unless it is the current one", () => {
  const deck = newDeck(); deck.slides.push(newSlide()); setDeck(deck, null); setSlide(0);
  mount(createElement(SlideList));
  const dot = () => host.querySelectorAll(".thumb")[1].querySelector<HTMLElement>(".thumb-ai");
  expect(dot()).toBeNull();
  act(() => setAi({ job }));
  expect(dot()!.title).toBe("Claude is here");
  expect(host.querySelectorAll(".thumb")[1].getAttribute("aria-label")).toContain("Claude is here");
  act(() => setSlide(1)); expect(host.querySelector(".thumb-ai")).toBeNull();
});

it("names the cursor after the agent without the label bubble", () => {
  const deck = newDeck(); setDeck(deck, null);
  mount(createElement(AiCursor, { view: { x: 0, y: 0, zoom: 1 }, grid: false }));
  act(() => setAi({ cursor: { x: 1, y: 2, slide: getState().deck.slides[0].id, label: "Restyling", at: Date.now() } }));
  expect(host.querySelector(".ai-name")!.textContent).toBe("Claude");
  expect(host.textContent).not.toContain("Restyling");
});
