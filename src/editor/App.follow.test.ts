// @vitest-environment happy-dom
// Esc order with the real App, Canvas and Inspector: exit text editing or a field first, then stop following.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { newTable } from "../core/table";
import { App } from "./App";
import { getState, select, setAi, setDeck, setEditing, setTableCell } from "./store";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
const esc = (target: EventTarget = window) =>
  act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
const cell = () => act(() => { select(["table"]); setTableCell({ id: "table", row: 0, col: 0, endRow: 0, endCol: 0 }); });
const follow = () => act(() => setAi({ follow: true, job: { label: "", slide: 0, done: 0, total: 1 } }));

beforeEach(async () => {
  const d = newDeck(), t = newTable(2, 2, 300, 100); t.id = "table"; d.slides[0].elements = [t];
  setDeck(d, null); setEditing(null);
  host = document.body.appendChild(document.createElement("div"));
  await act(async () => { root = createRoot(host); root.render(createElement(App)); });
});
afterEach(() => { act(() => setAi({ follow: false, job: null })); act(() => root.unmount()); host.remove(); });

it("stops following on one Esc with a table cell selected, before clearing the cell", async () => {
  cell(); follow();
  expect(document.querySelector(".follow-frame")).not.toBe(null);
  await esc();
  expect(getState().ai.follow).toBe(false); expect(getState().tableCell).not.toBe(null);
  await esc();
  expect(getState().tableCell).toBe(null);
});

it("ends table text editing on the first Esc and stops following on the second", async () => {
  cell(); act(() => setEditing("table")); follow();
  await esc(document.querySelector<HTMLElement>("[contenteditable]")!);
  expect(getState().editing).toBe(null); expect(getState().ai.follow).toBe(true);
  await esc();
  expect(getState().ai.follow).toBe(false); expect(getState().tableCell).not.toBe(null);
});

it("blurs a focused inspector field on the first Esc and stops following on the second", async () => {
  cell(); follow();
  const size = document.querySelector<HTMLInputElement>('[aria-label="Font size"]')!;
  act(() => size.focus()); expect(document.activeElement).toBe(size);
  await esc(size);
  expect(document.activeElement).not.toBe(size); expect(getState().ai.follow).toBe(true); expect(getState().tableCell).not.toBe(null);
  await esc(document.activeElement ?? window);
  expect(getState().ai.follow).toBe(false);
});
