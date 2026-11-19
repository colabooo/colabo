// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ask } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { BUILTIN_COMPONENTS, dropUserComponent, getComponent, userComponents } from "../core/components";
import { newDeck, type GroupEl } from "../core/model";
import { presetTheme } from "../core/themes";
import { t, type Key } from "../i18n";
import { ComponentsMenu, GROUPS, thumbSlide } from "./ComponentsMenu";
import { commit, getState, select, setDeck } from "./store";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(async () => true) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>, host: HTMLDivElement, canvas: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  setDeck(newDeck(), null);
  canvas = document.body.appendChild(Object.assign(document.createElement("div"), { className: "canvas", tabIndex: -1 }));
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  act(() => root.render(createElement(ComponentsMenu, { disabled: false })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); canvas.remove(); for (const c of userComponents()) dropUserComponent(c.id); });

const trigger = () => host.querySelector<HTMLButtonElement>(`[aria-label="${t("components")}"][aria-haspopup]`)!;
const pop = () => host.querySelector<HTMLElement>('[role="dialog"]');
const search = () => host.querySelector<HTMLInputElement>(`input[aria-label="${t("componentSearch")}"]`)!;
const key = (el: Element, key: string, init: KeyboardEventInit = {}) => act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init })); });
const tiles = () => [...host.querySelectorAll<HTMLButtonElement>(".component-tile")];
const names = () => tiles().map((b) => b.lastElementChild!.textContent);
const type = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const saveSelection = async (name?: string) => {
  act(() => host.querySelector<HTMLButtonElement>(".component-save")!.click());
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${t("componentName")}"]`)!;
  if (name !== undefined) type(input, name);
  key(input, "Enter");
  await flush();
};

it("groups every built-in once, in the order of the layout guide, with headings", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  expect(GROUPS.flatMap(([, ids]) => ids).sort()).toEqual(BUILTIN_COMPONENTS.map((c) => c.id).sort());
  act(() => trigger().click());
  expect(names()).toEqual(GROUPS.flatMap(([, ids]) => ids.map((id) => t(`component.${id}` as Key))));
  expect([...host.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual([t("componentsMine"), ...GROUPS.map(([k]) => t(k))]);
  expect(host.querySelectorAll(".component-thumb > span").length).toBe(BUILTIN_COMPONENTS.length); // drawn at once without IntersectionObserver
  vi.unstubAllGlobals();
});

it("opens on the search field and moves through the grid by row and column, keeping keys from the app", () => {
  act(() => trigger().click());
  expect(document.activeElement).toBe(search());
  expect(host.querySelector<HTMLButtonElement>(".component-save")!.disabled).toBe(true); // nothing selected
  const all = tiles();
  key(search(), "ArrowDown"); expect(document.activeElement).toBe(all[0]);
  key(all[0], "ArrowRight"); expect(document.activeElement).toBe(all[1]);
  key(all[1], "ArrowDown"); expect(document.activeElement).toBe(all[3]); // big-number | metric-grid-2 / metric-grid | metric-grid-4
  key(all[3], "ArrowLeft"); expect(document.activeElement).toBe(all[2]);
  key(all[2], "ArrowUp"); expect(document.activeElement).toBe(all[0]);
  key(all[0], "ArrowUp"); expect(document.activeElement).toBe(search());
  key(search(), "ArrowDown"); key(all[0], "End"); expect(document.activeElement).toBe(all.at(-1));
  key(all.at(-1)!, "Home"); expect(document.activeElement).toBe(all[0]);
  // a short last row: down from the right column lands on its only tile
  const statements = all.findIndex((b) => b.title === t("component.statement"));
  act(() => all[statements - 1].focus());
  key(all[statements - 1], "ArrowDown"); expect(document.activeElement).toBe(all[statements + 1]);
  const outer = vi.fn();
  window.addEventListener("keydown", outer); // where App's shortcuts listen
  key(document.activeElement!, "Delete");
  expect(outer).not.toHaveBeenCalled();
  key(document.activeElement!, "z", { metaKey: true, code: "KeyZ" }); // undo still reaches the app
  key(document.activeElement!, "Tab");
  expect(outer).toHaveBeenCalledTimes(2);
  window.removeEventListener("keydown", outer);
  key(document.activeElement!, "Escape");
  expect(pop()).toBeNull(); expect(document.activeElement).toBe(trigger());
});

it("leaves the keys to the input method while Hangul is being composed: no insert, no move, no clear", () => {
  act(() => trigger().click());
  type(search(), "타임");
  const count = getState().deck.slides[0].elements.length;
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) { // WebKit marks the key that ends a composition with 229
    key(search(), "Enter", init);
    expect(getState().deck.slides[0].elements.length).toBe(count);
    key(search(), "ArrowDown", init);
    expect(document.activeElement).toBe(search());
    key(search(), "Escape", init);
    expect(search().value).toBe("타임");
    expect(pop()).not.toBeNull();
  }
  key(search(), "Enter"); // composed: Enter inserts the first match
  expect(getState().deck.slides[0].elements.length).toBe(count + 1);
});

it("searches Korean and English names and group names; Enter inserts the first match; Esc clears, then closes", () => {
  act(() => trigger().click());
  type(search(), "타임라인"); // the Korean name, whatever the UI language
  expect(tiles().map((b) => b.title)).toEqual([t("component.process"), t("component.timeline-years")]); // the group "단계·타임라인" too
  type(search(), "Bento");
  expect(tiles().map((b) => b.title)).toEqual([t("component.bento")]);
  type(search(), "Steps and"); // the group's English name
  expect(tiles().map((b) => b.title)).toEqual([t("component.process"), t("component.timeline-years")]);
  type(search(), "BIG number");
  expect(tiles().map((b) => b.title)).toEqual([t("component.big-number")]);
  type(search(), "없는 이름");
  expect(host.querySelector(".component-empty")!.textContent).toBe(t("componentsNoMatch", { q: "없는 이름" }));
  key(search(), "Escape");
  expect(search().value).toBe("");
  expect(pop()).not.toBeNull();
  type(search(), "quote");
  key(search(), "Enter");
  expect((getState().deck.slides[0].elements[0] as GroupEl).name).toBe("quote");
  expect(pop()).toBeNull();
});

it("inserts a component on the current slide as one undo step, selects it whole and gives the canvas the keyboard", () => {
  act(() => trigger().click());
  act(() => tiles()[1].click());
  const [g] = getState().deck.slides[0].elements as GroupEl[];
  expect(g).toMatchObject({ type: "group", name: GROUPS[0][1][1] });
  expect(getState().selection).toEqual([g.id]);
  expect(getState().scope).toBeNull();
  expect(getState().history.past).toHaveLength(1);
  expect(pop()).toBeNull();
  expect(document.activeElement).toBe(canvas);
});

it("computes a thumbnail once per component and theme", () => {
  const c = BUILTIN_COMPONENTS[0], ink = presetTheme("ink");
  const a = thumbSlide(c, ink);
  expect(a).not.toBeNull();
  expect(thumbSlide(c, ink)).toBe(a);
  const noir = thumbSlide(c, presetTheme("noir"));
  expect(noir).not.toBe(a);
  expect(thumbSlide(c, ink)).not.toBe(noir); // back to ink: drawn again for it
});

it("draws thumbnails only once they scroll into view", () => {
  const seen: Element[] = [];
  let report: (es: { isIntersecting: boolean; target: Element }[]) => void = () => {};
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: typeof report) { report = cb; }
    observe(el: Element) { seen.push(el); }
    disconnect() {}
  });
  try {
    act(() => trigger().click());
    expect(host.querySelectorAll(".component-thumb > span").length).toBe(0);
    act(() => report([{ isIntersecting: true, target: seen[0] }]));
    expect(host.querySelectorAll(".component-thumb > span").length).toBeGreaterThan(0);
  } finally { vi.unstubAllGlobals(); }
});

it("saves the selection under a typed name, then renames and deletes it (F2 and Delete too)", async () => {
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
  expect(names()[0]).toBe("Status badge");

  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${t("renameComponent", { name: "Status badge" })}"]`)!.click());
  const rename = host.querySelector<HTMLInputElement>(".component-cell input")!;
  expect(document.activeElement).toBe(rename);
  type(rename, "배지");
  key(rename, "Enter");
  await flush();
  expect(getComponent("my-status-badge")?.name).toBe("배지");
  key(tiles()[0], "F2");
  expect(document.activeElement).toBe(host.querySelector(".component-cell input"));
  key(document.activeElement!, "Escape");

  key(tiles()[0], "Delete");
  await flush();
  expect(ask).toHaveBeenCalledOnce();
  expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("component_delete", { id: "my-status-badge" });
  expect(getComponent("my-status-badge")).toBeUndefined();
});

it("keeps the keyboard in the popover after a delete removes the focused tile", async () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }]);
  act(() => select([getState().deck.slides[0].elements[0].id]));
  act(() => trigger().click());
  await saveSelection();
  const del = host.querySelector<HTMLButtonElement>(`[aria-label="${t("deleteComponent", { name: "s" })}"]`)!;
  act(() => { del.focus(); del.click(); });
  await flush();
  expect(getComponent("my-s")).toBeUndefined();
  expect(document.activeElement).toBe(search());
  key(document.activeElement!, "Escape");
  expect(pop()).toBeNull();
});

it("keeps a component when the delete is not confirmed", async () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "s" } }]);
  act(() => select([getState().deck.slides[0].elements[0].id]));
  act(() => trigger().click());
  await saveSelection();
  vi.mocked(ask).mockResolvedValueOnce(false);
  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${t("deleteComponent", { name: "s" })}"]`)!.click());
  await flush();
  expect(getComponent("my-s")).toBeDefined();
});
