// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, newSlide } from "../core/model";
import { SlideList } from "./SlideList";
import { Inspector } from "./Inspector";
import { ExportMenu } from "./ExportMenu";
import { Field } from "./Field";
import { Toolbar } from "./Toolbar";
import { TopBar } from "./TopBar";
import { commit, getState, markSaved, setDeck, setMode, setTool } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear(); setDeck(newDeck(), null); setMode("single"); setTool("V");
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const mount = (element: Parameters<typeof root.render>[0]) => act(() => root.render(element));
const key = (el: HTMLElement, key: string) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

it("navigates slides with arrows and keeps focus on the selected slide", () => {
  const deck = newDeck(); deck.slides.push(newSlide(), newSlide()); setDeck(deck, null);
  mount(createElement(SlideList));
  const first = host.querySelector<HTMLButtonElement>('[aria-label="Slide 1"]')!;
  expect(first?.tagName).toBe("BUTTON"); first.focus(); key(first, "ArrowDown");
  expect(getState().slide).toBe(1);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Slide 2");
  key(document.activeElement as HTMLElement, "ArrowRight"); expect(getState().slide).toBe(2);
  key(document.activeElement as HTMLElement, "ArrowLeft"); expect(getState().slide).toBe(1);
  key(document.activeElement as HTMLElement, "End"); expect(getState().slide).toBe(2);
  key(document.activeElement as HTMLElement, "Home"); expect(getState().slide).toBe(0);
  expect(host.querySelectorAll('.thumb[tabindex="0"]')).toHaveLength(1);
});

it("provides named tools and exposes selected and disabled states", () => {
  mount(createElement(Toolbar));
  const rectangle = host.querySelector<HTMLButtonElement>('[aria-label="Rectangle"]')!;
  expect(rectangle).not.toBeNull(); act(() => rectangle.click());
  expect(getState().tool).toBe("R"); expect(rectangle.getAttribute("aria-pressed")).toBe("true");
  act(() => setMode("grid")); expect(rectangle.disabled).toBe(true);
  expect(host.querySelector('[aria-label="Grid view"]')?.getAttribute("aria-pressed")).toBe("true");
});

it("supports arrow navigation and tab panel relationships in the Inspector", () => {
  mount(createElement(Inspector));
  const design = host.querySelector<HTMLElement>('[role="tab"]')!;
  design.focus(); key(design, "ArrowRight");
  expect(document.activeElement?.textContent).toBe("Animate");
  expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
  const panel = host.querySelector('[role="tabpanel"]');
  expect(panel?.id).toBe(document.activeElement?.getAttribute("aria-controls"));
  key(document.activeElement as HTMLElement, "Home"); expect(document.activeElement?.textContent).toBe("Design");
});

it("distinguishes unsaved documents, edits, and completed saves", () => {
  mount(createElement(TopBar, { error: null, recoveryError: null, onSave: vi.fn(), onOpen: vi.fn(), onDiscardRecovery: vi.fn(), run: vi.fn() }));
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Not saved yet");
  act(() => { commit([{op:"add",slide:0,element:{type:"text"}}]); });
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Unsaved changes");
  act(() => markSaved("/saved.colabo", getState().deck));
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Saved");
  const agentMenu = host.querySelector<HTMLButtonElement>('[aria-label="Agent menu"]')!;
  act(() => agentMenu.click());
  expect(host.querySelector('[role="group"][aria-label="Agent playback speed"]')?.querySelectorAll('[role="menuitemradio"]')).toHaveLength(3);
});

it("opens the export menu with focused items and supports arrows, Home, End and Escape", () => {
  mount(createElement(ExportMenu, {run:vi.fn(),setStatus:vi.fn()}));
  const trigger = host.querySelector<HTMLButtonElement>("button")!;
  act(() => trigger.click());
  const items = host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
  expect(document.activeElement).toBe(items[0]);
  key(items[0], "ArrowDown"); expect(document.activeElement).toBe(items[1]);
  key(items[1], "End"); expect(document.activeElement).toBe(items[items.length - 1]);
  key(document.activeElement as HTMLElement, "Home"); expect(document.activeElement).toBe(items[0]);
  key(items[0], "Escape"); expect(host.querySelector('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
});

it("cancels an Inspector field edit on Escape without applying it", () => {
  const apply = vi.fn(() => true);
  mount(createElement(Field, {label:"Width",value:"100",apply}));
  const input = host.querySelector("input")!; input.focus(); input.value = "500";
  key(input, "Escape");
  expect(input.value).toBe("100"); expect(apply).not.toHaveBeenCalled(); expect(document.activeElement).not.toBe(input);
});
