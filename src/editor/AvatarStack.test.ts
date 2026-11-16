// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AvatarStack } from "./AvatarStack";
import { getState, setAi } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  setAi({ paused: false, speed: "watch", follow: true, agent: { name: null }, job: null });
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  act(() => root.render(createElement(AvatarStack)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const q = <T extends HTMLElement = HTMLButtonElement>(sel: string) => host.querySelector<T>(sel)!;
const click = (el: HTMLElement) => act(() => el.click());
const item = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].find((b) => b.getAttribute("aria-label") === name || b.textContent?.includes(name))!;

it("shows the agent's first letter and its state", () => {
  const ai = q(".avatar.ai");
  expect(ai.textContent).toBe("A"); expect(ai.classList.contains("idle")).toBe(true);
  act(() => setAi({ agent: { name: "Claude" } }));
  expect(ai.textContent).toBe("C"); expect(ai.getAttribute("aria-label")).toBe("Follow Claude");
  act(() => setAi({ job: { label: "Restyle", slide: 0, done: 1, total: 3 } }));
  expect(ai.classList.contains("working")).toBe(true); expect(ai.classList.contains("idle")).toBe(false);
  act(() => setAi({ paused: true }));
  expect(ai.classList.contains("paused")).toBe(true);
  // The pause badge is hidden from assistive tech, so the name says it.
  expect(ai.getAttribute("aria-label")).toBe("Follow Claude (paused)");
});

it("toggles follow from the avatar", () => {
  const ai = q(".avatar.ai");
  expect(ai.getAttribute("aria-pressed")).toBe("true");
  click(ai); expect(getState().ai.follow).toBe(false); expect(ai.getAttribute("aria-pressed")).toBe("false");
});

it("pauses and changes speed from the agent menu", () => {
  const trigger = q('[aria-label="Agent menu"]');
  click(trigger);
  expect(document.activeElement).toBe(host.querySelector('[role^="menuitem"]'));
  click(item("Pause AI")); expect(getState().ai.paused).toBe(true);
  expect(q('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
  click(trigger);
  expect(item("Pause AI").getAttribute("aria-checked")).toBe("true");
  expect(item("Watch").getAttribute("aria-checked")).toBe("true");
  const heading = q<HTMLElement>(".menu-heading");
  expect(heading.textContent).toBe("Playback speed"); expect(heading.getAttribute("aria-hidden")).toBe("true");
  click(item("Fast")); expect(getState().ai.speed).toBe("fast");
  click(trigger); expect(item("Fast").getAttribute("aria-checked")).toBe("true");
});

it("sets the theme from the me menu", () => {
  const me = q(".avatar.me");
  expect(me.textContent).toBe("M");
  click(me); click(item("Dark"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  click(me); expect(item("Dark").getAttribute("aria-checked")).toBe("true");
});

it("moves through the agent menu with the keyboard and returns focus on Escape", () => {
  const trigger = q('[aria-label="Agent menu"]');
  const press = (key: string) => act(() => {
    const el = document.activeElement as HTMLElement;
    const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    // happy-dom has no native button activation: Enter clicks the button unless a handler took the key, as in browsers.
    if (el.dispatchEvent(e) && key === "Enter") el.click();
  });
  const focused = () => document.activeElement!.textContent;
  click(trigger);
  expect(focused()).toContain("Follow AI");
  press("ArrowDown"); expect(focused()).toContain("Pause AI");
  press("ArrowDown"); expect(focused()).toContain("Watch");
  press("ArrowDown"); expect(focused()).toContain("Fast");
  press("Enter");
  expect(getState().ai.speed).toBe("fast");
  expect(document.activeElement).toBe(trigger);
  click(trigger); expect(focused()).toContain("Follow AI");
  press("Escape");
  expect(q('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
});
