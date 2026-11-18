// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ask } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { BUILTIN_COMPONENTS, dropUserComponent, getComponent, userComponents } from "../core/components";
import { newDeck, type GroupEl } from "../core/model";
import { t } from "../i18n";
import { ComponentsMenu } from "./ComponentsMenu";
import { commit, getState, select, setDeck } from "./store";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(async () => true) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  setDeck(newDeck(), null);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  act(() => root.render(createElement(ComponentsMenu, { disabled: false })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); for (const c of userComponents()) dropUserComponent(c.id); });

const trigger = () => host.querySelector<HTMLButtonElement>(`[aria-label="${t("components")}"][aria-haspopup]`)!;
const pop = () => host.querySelector<HTMLElement>('[role="dialog"]');
const key = (el: Element, key: string, init: KeyboardEventInit = {}) => act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init })); });
const items = () => [...host.querySelectorAll<HTMLButtonElement>(".component-item")];
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

it("lists every built-in with its name, moves with arrows, keeps keys from the app, closes on Escape", () => {
  act(() => trigger().click());
  expect(items().map((b) => b.lastElementChild!.textContent)).toEqual(BUILTIN_COMPONENTS.map((c) => t(`component.${c.id}` as never)));
  expect(host.querySelectorAll(".component-thumb > span").length).toBe(BUILTIN_COMPONENTS.length); // each drawn
  const save = host.querySelector<HTMLButtonElement>(".component-save")!;
  expect(save.disabled).toBe(true); // nothing selected
  expect(document.activeElement).toBe(items()[0]);
  const outer = vi.fn();
  window.addEventListener("keydown", outer); // where App's shortcuts listen
  key(items()[0], "ArrowDown"); expect(document.activeElement).toBe(items()[1]);
  key(items()[1], "End"); expect(document.activeElement).toBe(items().at(-1));
  key(document.activeElement!, "Delete");
  expect(outer).not.toHaveBeenCalled();
  key(document.activeElement!, "z", { metaKey: true, code: "KeyZ" }); // undo still reaches the app
  key(document.activeElement!, "Tab");
  expect(outer).toHaveBeenCalledTimes(2);
  window.removeEventListener("keydown", outer);
  key(document.activeElement!, "Escape");
  expect(pop()).toBeNull(); expect(document.activeElement).toBe(trigger());
});

it("inserts a component on the current slide as one undo step and selects it", () => {
  act(() => trigger().click());
  act(() => items()[1].click());
  const [g] = getState().deck.slides[0].elements as GroupEl[];
  expect(g).toMatchObject({ type: "group", name: BUILTIN_COMPONENTS[1].id });
  expect(getState().selection).toEqual([g.id]);
  expect(getState().history.past).toHaveLength(1);
  expect(pop()).toBeNull();
});

it("saves the selection under a typed name, then renames and deletes it", async () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "badge" } }]);
  act(() => select([getState().deck.slides[0].elements[0].id]));
  act(() => trigger().click());
  act(() => host.querySelector<HTMLButtonElement>(".component-save")!.click());
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${t("componentName")}"]`)!;
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("badge");
  type(input, "\t");
  key(input, "Enter");
  await flush();
  expect(userComponents()).toEqual([]); // a blank name is refused
  type(input, "Status badge");
  key(input, "Enter");
  await flush();
  expect(getComponent("my-status-badge")?.name).toBe("Status badge");
  expect(vi.mocked(invoke)).toHaveBeenCalledWith("component_write", expect.any(Uint8Array), { headers: { "x-colabo-component": "my-status-badge" } });
  expect(getState().history.past).toHaveLength(1); // saving is no edit
  expect(items()[0].lastElementChild!.textContent).toBe("Status badge");

  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${t("renameComponent", { name: "Status badge" })}"]`)!.click());
  const rename = host.querySelector<HTMLInputElement>(".component-row input")!;
  expect(document.activeElement).toBe(rename);
  type(rename, "배지");
  key(rename, "Enter");
  await flush();
  expect(getComponent("my-status-badge")?.name).toBe("배지");

  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${t("deleteComponent", { name: "배지" })}"]`)!.click());
  await flush();
  expect(ask).toHaveBeenCalledOnce();
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("component_delete", { id: "my-status-badge" });
  expect(getComponent("my-status-badge")).toBeUndefined();
});

it("keeps the keyboard in the popover after a delete removes the focused row", async () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }]);
  act(() => select([getState().deck.slides[0].elements[0].id]));
  act(() => trigger().click());
  act(() => host.querySelector<HTMLButtonElement>(".component-save")!.click());
  key(host.querySelector("input")!, "Enter");
  await flush();
  const del = host.querySelector<HTMLButtonElement>(`[aria-label="${t("deleteComponent", { name: "s" })}"]`)!;
  act(() => { del.focus(); del.click(); });
  await flush();
  expect(getComponent("my-s")).toBeUndefined();
  expect(pop()!.contains(document.activeElement)).toBe(true);
  key(document.activeElement!, "Escape");
  expect(pop()).toBeNull();
});

it("keeps a component when the delete is not confirmed", async () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }]);
  act(() => select([getState().deck.slides[0].elements[0].id]));
  act(() => trigger().click());
  act(() => host.querySelector<HTMLButtonElement>(".component-save")!.click());
  key(host.querySelector("input")!, "Enter");
  await flush();
  vi.mocked(ask).mockResolvedValueOnce(false);
  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${t("deleteComponent", { name: "s" })}"]`)!.click());
  await flush();
  expect(getComponent("my-s")).toBeDefined();
});
