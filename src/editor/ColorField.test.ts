// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { setLang } from "../i18n";
import { ColorField } from "./ColorField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const theme = newDeck().theme;
let root: ReturnType<typeof createRoot> | undefined, host: HTMLDivElement;
afterEach(() => { act(() => root?.unmount()); host?.remove(); setLang("en"); });

function mount(values: (string | undefined)[], apply = vi.fn(() => true)) {
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  act(() => root!.render(createElement(ColorField, { name: "Fill", values, theme, apply })));
  return apply;
}
const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="Fill"]')!;
const options = () => [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')];
const open = () => act(() => trigger().click());

it("shows the token's display name and theme colour when closed", () => {
  mount(["accent1"]);
  expect(trigger().textContent).toBe("Accent 1");
  expect(trigger().querySelector<HTMLElement>(".swatch")!.style.background).toBe(theme.colors.accent1);
  expect(trigger().getAttribute("aria-haspopup")).toBe("dialog");
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it("lists every theme token, focuses the list and applies a picked token", () => {
  const apply = mount(["accent1"]);
  open();
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  expect(host.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Fill");
  expect(options()).toHaveLength(Object.keys(theme.colors).length);
  const selected = options().filter((o) => o.getAttribute("aria-selected") === "true");
  expect(selected.map((o) => o.textContent)).toEqual(["✓Accent 1"]);
  expect(options().filter((o) => o.querySelector(".check")!.textContent === "✓")).toEqual(selected);
  expect(host.querySelector('[role="listbox"]')!.contains(document.activeElement)).toBe(true);
  act(() => options().find((o) => o.textContent === "Background")!.click());
  expect(apply).toHaveBeenCalledWith("bg");
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
});

it("moves between options with the arrow keys", () => {
  mount(["bg"]);
  open();
  const key = (k: string) => act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
  expect(document.activeElement).toBe(options()[0]);
  key("ArrowDown"); expect(document.activeElement).toBe(options()[1]);
  key("ArrowUp"); key("ArrowUp"); expect(document.activeElement).toBe(options().at(-1));
});

it("applies a typed hex as typed", () => {
  const apply = mount(["accent1"]);
  open();
  const hex = host.querySelector<HTMLInputElement>('input[aria-label="Fill hex"]')!;
  act(() => { hex.focus(); hex.value = "#ff0000"; hex.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(apply).toHaveBeenCalledWith("#ff0000");
});

it("keeps the old alpha when a colour is picked natively", () => {
  const apply = mount(["#00000040"]);
  open();
  const picker = host.querySelector<HTMLInputElement>('input[type="color"]')!;
  act(() => { picker.value = "#ff0000"; picker.dispatchEvent(new Event("change")); });
  expect(apply).toHaveBeenCalledWith("#ff000040");
});

it("clears with the remove button", () => {
  const apply = mount(["accent1"]);
  open();
  act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "Remove colour")!.click());
  expect(apply).toHaveBeenCalledWith("");
});

it("closes on Escape without letting it reach the app, and returns focus", () => {
  mount(["accent1"]);
  open();
  const app = vi.fn();
  document.addEventListener("keydown", app);
  act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  document.removeEventListener("keydown", app);
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(app).not.toHaveBeenCalled();
});

it("closes on an outside pointerdown", () => {
  mount(["accent1"]);
  open();
  act(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
});

it("names hex with alpha, mixed and none", () => {
  mount(["#00000040"]);
  expect(trigger().textContent).toBe("#000000 · 25%");
  act(() => root!.render(createElement(ColorField, { name: "Fill", values: ["bg", "text"], theme, apply: () => true })));
  expect(trigger().textContent).toBe("Mixed");
  act(() => root!.render(createElement(ColorField, { name: "Fill", values: [undefined], theme, apply: () => true })));
  expect(trigger().textContent).toBe("None");
});

it("uses Korean token names", () => {
  setLang("ko");
  mount(["accent2"]);
  expect(trigger().textContent).toBe("강조 2");
});

it("closes when Tab leaves the popover, without taking focus back", () => {
  mount(["accent1"]);
  open();
  const remove = [...host.querySelectorAll<HTMLButtonElement>(".color-remove")][0];
  const after = host.appendChild(document.createElement("button"));
  act(() => remove.focus());
  act(() => after.focus());
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(after);
});

it("one Escape in the hex field resets it and closes the popover with focus on the trigger", () => {
  const apply = mount(["accent1"]);
  open();
  const hex = host.querySelector<HTMLInputElement>('input[aria-label="Fill hex"]')!;
  act(() => hex.focus());
  hex.value = "#123456";
  const app = vi.fn();
  document.addEventListener("keydown", app);
  act(() => hex.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  document.removeEventListener("keydown", app);
  expect(apply).not.toHaveBeenCalled();
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(app).not.toHaveBeenCalled();
});
