// @vitest-environment happy-dom
// Keys inside the colour popover stay there: App's arrow nudge, Delete and Enter shortcuts must not fire.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, type ShapeEl } from "../core/model";
import { App } from "./App";
import { getState, select, setDeck, setEditing, setTableCell } from "./store";
import { newTable } from "../core/table";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), open: vi.fn(), save: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
const shape = () => getState().deck.slides[0].elements.find((e) => e.id === "box") as ShapeEl | undefined;
const key = (k: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
const openFill = () => act(() => document.querySelector<HTMLButtonElement>('.inspector button[aria-label="Fill"]')!.click());
const options = () => [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];

beforeEach(async () => {
  const d = newDeck();
  d.slides[0].elements = [{ id: "box", name: "box", type: "shape", geometry: "rect", x: 100, y: 100, w: 200, h: 100, fill: "bg" }];
  setDeck(d, null); setEditing(null);
  host = document.body.appendChild(document.createElement("div"));
  await act(async () => { root = createRoot(host); root.render(createElement(App)); });
  act(() => select(["box"]));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("arrows move between options, Enter applies, Delete leaves the shape alone", () => {
  openFill();
  expect(document.activeElement).toBe(options()[0]);
  key("ArrowDown");
  expect(shape()).toMatchObject({ x: 100, y: 100 });
  expect(document.activeElement).toBe(options()[1]);
  key("Enter");
  expect(getState().editing).toBe(null);
  // happy-dom does not turn Enter on a button into a click as browsers do.
  act(() => (document.activeElement as HTMLButtonElement).click());
  expect(shape()!.fill).toBe(Object.keys(getState().deck.theme.colors)[1]);
  openFill();
  key("Delete"); key("Backspace");
  expect(shape()).toBeDefined();
  expect(getState().selection).toEqual(["box"]);
});

it("Escape in a table's cell-fill popover closes it and keeps the cell selection", () => {
  const d = newDeck(), table = newTable(2, 2, 200, 100); table.id = "table";
  act(() => { d.slides[0].elements = [table]; setDeck(d, null); select(["table"]); });
  const cell = { id: "table", row: 0, col: 1, endRow: 0, endCol: 1 };
  act(() => setTableCell(cell));
  act(() => document.querySelector<HTMLButtonElement>('.inspector button[aria-label="Cell fill"]')!.click());
  expect(document.activeElement).toBe(options()[0]);
  key("Escape");
  expect(document.querySelector('[role="dialog"][aria-label="Cell fill"]')).toBeNull();
  expect(getState().tableCell).toEqual(cell);
});

it("Escape in the file menu closes it and keeps the table cell selection", () => {
  const d = newDeck(), table = newTable(2, 2, 200, 100); table.id = "table";
  act(() => { d.slides[0].elements = [table]; setDeck(d, null); select(["table"]); });
  const cell = { id: "table", row: 1, col: 0, endRow: 1, endCol: 0 };
  act(() => setTableCell(cell));
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="File menu"]')!.click());
  expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
  key("Escape");
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(getState().tableCell).toEqual(cell);
});

// Windows / Linux: Ctrl+Z arrives as keydown (no menu bar), so these lists must let undo and redo through.
const ctrl = (k: string, shiftKey = false) =>
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: `Key${k.toUpperCase()}`, ctrlKey: true, shiftKey, bubbles: true })); });

it("Ctrl+Z and Ctrl+Shift+Z in the colour popover undo and redo the deck; other keys stay in it", () => {
  openFill();
  act(() => options()[1].click());
  const picked = shape()!.fill;
  expect(picked).not.toBe("bg");
  openFill();
  ctrl("z");
  expect(shape()!.fill).toBe("bg");
  ctrl("z", true);
  expect(shape()!.fill).toBe(picked);
  key("Delete");
  expect(shape()).toBeDefined();
});

it("Ctrl+Z in the theme list undoes a theme change; Delete and letters do not reach the editor", () => {
  act(() => select([]));
  const before = getState().deck.theme;
  const themes = () => [...document.querySelectorAll<HTMLButtonElement>('.theme-list [role="option"]')];
  act(() => themes()[1].click());
  expect(getState().deck.theme).not.toBe(before);
  act(() => themes()[1].focus());
  key("Delete"); key("r");
  expect(getState().deck.slides).toHaveLength(1);
  expect(getState().tool).toBe("V"); // "r" would pick the rectangle tool
  ctrl("z");
  expect(getState().deck.theme).toEqual(before);
});

it("Ctrl+Y redoes on Windows / Linux, also from the theme list and the colour popover; not Cmd+Y on macOS", () => {
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  act(() => select([]));
  const themes = () => [...document.querySelectorAll<HTMLButtonElement>('.theme-list [role="option"]')];
  act(() => themes()[1].click());
  const picked = getState().deck.theme;
  act(() => themes()[1].focus());
  ctrl("z");
  expect(getState().deck.theme).not.toEqual(picked);
  ctrl("y");
  expect(getState().deck.theme).toEqual(picked);

  act(() => select(["box"]));
  openFill();
  act(() => options()[1].click());
  const fill = shape()!.fill;
  openFill();
  ctrl("z");
  expect(shape()!.fill).toBe("bg");
  ctrl("y");
  expect(shape()!.fill).toBe(fill);

  platform.mockReturnValue("MacIntel");
  act(() => (document.activeElement as HTMLElement).blur());
  ctrl("z");
  expect(shape()!.fill).toBe("bg");
  act(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "y", code: "KeyY", metaKey: true, bubbles: true })); });
  expect(shape()!.fill).toBe("bg");
  platform.mockRestore();
});
