// @vitest-environment happy-dom
// In the macOS app, ⇧⌘S belongs to the native menu (which emits `menu: saveAs`); keydown must not save as well.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { save } from "@tauri-apps/plugin-dialog";
import { App } from "./App";
import { writeDeckFile } from "./fileio";
import { listen } from "@tauri-apps/api/event";
import { commit, getState } from "./store";

vi.mock("../env", async (original) => ({ ...(await original<typeof import("../env")>()), inTauri: () => true, isMac: () => true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn(async () => "/copy.colabo") }));
vi.mock("./fileio", () => ({ readDeckFile: vi.fn(), writeDeckFile: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("leaves ⇧⌘S to the native menu", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(App)));
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "S", code: "KeyS", metaKey: true, shiftKey: true, bubbles: true })); });
  expect(save).not.toHaveBeenCalled(); expect(writeDeckFile).not.toHaveBeenCalled();
  act(() => root.unmount()); host.remove();
});

it("the menu's Undo / Redo with a select focused undo and redo the deck", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(App)));
  const menu = vi.mocked(listen).mock.calls.find(([name]) => name === "menu")![1] as (e: { payload: string }) => void;
  act(() => { commit([{ op: "add", slide: 0, element: { type: "text", name: "t", paragraphs: [{ runs: [{ text: "a" }] }] } }]); });
  const n = () => getState().deck.slides[0].elements.length;
  const select = document.body.appendChild(document.createElement("select"));
  select.focus();
  act(() => menu({ payload: "undo" })); expect(n()).toBe(0);
  act(() => menu({ payload: "redo" })); expect(n()).toBe(1);
  select.remove(); act(() => root.unmount()); host.remove();
});

it("Cmd+Z / Shift+Cmd+Z on a focused select undo and redo once each, cancelling the key so the menu does not run it again", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(App)));
  act(() => { commit([{ op: "add", slide: 0, element: { type: "text", name: "t", paragraphs: [{ runs: [{ text: "a" }] }] } }]); });
  const n = () => getState().deck.slides[0].elements.length;
  const select = document.body.appendChild(document.createElement("select"));
  select.focus();
  const key = (shiftKey: boolean) => { const e = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, shiftKey, bubbles: true, cancelable: true }); act(() => { select.dispatchEvent(e); }); return e.defaultPrevented; };
  expect(key(false)).toBe(true); expect(n()).toBe(0);
  expect(key(true)).toBe(true); expect(n()).toBe(1);
  // Outside a field the key stays the menu's.
  select.remove();
  const e = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, bubbles: true, cancelable: true });
  act(() => { window.dispatchEvent(e); });
  expect(e.defaultPrevented).toBe(false); expect(n()).toBe(1);
  act(() => root.unmount()); host.remove();
});
