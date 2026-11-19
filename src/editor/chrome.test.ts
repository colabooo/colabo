// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, newSlide } from "../core/model";
import { THEMES, matchPreset } from "../core/themes";
import { t } from "../i18n";
import { SlideList } from "./SlideList";
import { Inspector } from "./Inspector";
import { Field } from "./Field";
import { Toolbar } from "./Toolbar";
import { TopBar } from "./TopBar";
import { Text } from "./design/Text";
import type { Element } from "../core/model";
import { commit, getState, markSaved, select, setDeck, setMode, setTool, undo } from "./store";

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

it("locks and unlocks the selection from the Inspector, one undo step each", () => {
  commit([{ op: "add", slide: 0, element: { type: "shape", name: "a" } }, { op: "add", slide: 0, element: { type: "shape", name: "b", locked: true } }]);
  act(() => select(getState().deck.slides[0].elements.map((e) => e.id)));
  mount(createElement(Inspector));
  act(() => host.querySelector<HTMLButtonElement>('[aria-label^="Lock"]')!.click());
  expect(getState().deck.slides[0].elements.map((e) => e.locked)).toEqual([true, true]);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label^="Unlock"]')!.click());
  expect(getState().deck.slides[0].elements.map((e) => e.locked)).toEqual([undefined, undefined]);
  expect(getState().history.past).toHaveLength(3);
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
  mount(createElement(TopBar, { error: null, recoveryError: null, onSave: vi.fn(), onSaveAs: vi.fn(), onOpen: vi.fn(), onDiscardRecovery: vi.fn(), run: vi.fn() }));
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Not saved yet");
  act(() => { commit([{op:"add",slide:0,element:{type:"text"}}]); });
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Unsaved changes");
  expect(host.querySelector(".document-info")?.textContent).toContain("●Unsaved changes");
  act(() => markSaved("/saved.colabo", getState().deck));
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Saved");
  expect(host.querySelector(".document-info")?.textContent).not.toContain("●");
  expect(host.querySelector(".title")?.getAttribute("title")).toBe("/saved.colabo");
  const agentMenu = host.querySelector<HTMLButtonElement>('[aria-label="Agent menu"]')!;
  act(() => agentMenu.click());
  expect(host.querySelector('[role="group"][aria-label="Agent playback speed"]')?.querySelectorAll('[role="menuitemradio"]')).toHaveLength(3);
});

it("keeps file actions in the file menu with shortcut hints, not as top bar buttons", () => {
  const onOpen = vi.fn(), onSave = vi.fn(), onSaveAs = vi.fn();
  mount(createElement(TopBar, { error: null, recoveryError: null, onSave, onSaveAs, onOpen, onDiscardRecovery: vi.fn(), run: vi.fn() }));
  const labels = () => [...host.querySelectorAll("button")].map((b) => b.textContent);
  expect(labels()).not.toContain("Open");
  expect(labels()).not.toContain("Save");
  const trigger = host.querySelector<HTMLButtonElement>('[aria-label="File menu"]')!;
  act(() => trigger.click());
  const items = [...host.querySelectorAll<HTMLButtonElement>('.file-menu [role="menuitem"]')];
  expect(items.map((b) => b.querySelector(".label")?.textContent)).toEqual(["Open…", "Save", "Save as…", "Export…"]);
  expect(items.map((b) => b.querySelector(".shortcut")?.textContent ?? "")).toEqual(["Ctrl+O", "Ctrl+S", "Ctrl+Shift+S", ""]);
  expect(document.activeElement).toBe(items[0]);
  act(() => items[2].click()); expect(onSaveAs).toHaveBeenCalledOnce();
  expect(host.querySelector(".file-menu [role='menu']")).toBeNull();
  act(() => trigger.click());
  act(() => host.querySelectorAll<HTMLButtonElement>('.file-menu [role="menuitem"]')[3].click());
  expect(host.querySelector(".file-menu [role='menu']")).toBeNull();
  const exportItems = host.querySelectorAll<HTMLButtonElement>('.export-menu [role="menuitem"]');
  expect(exportItems.length).toBeGreaterThan(0); expect(document.activeElement).toBe(exportItems[0]);
  expect(onOpen).not.toHaveBeenCalled(); expect(onSave).not.toHaveBeenCalled();
});

it("opens the export menu with focused items and supports arrows, Home, End and Escape", () => {
  mount(createElement(TopBar, { error: null, recoveryError: null, onSave: vi.fn(), onSaveAs: vi.fn(), onOpen: vi.fn(), onDiscardRecovery: vi.fn(), run: vi.fn() }));
  const trigger = host.querySelector<HTMLButtonElement>(".export-menu > button")!;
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

it("picks the font from the theme font, the bundled ones and a custom one the text names", () => {
  const deck = newDeck(); deck.theme.fonts.body = "Noto Sans";
  const el = (font?: string): Element => ({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [{ runs: [{ text: "x", ...(font && { font }) }] }] });
  const field = () => host.querySelector<HTMLSelectElement>('select[aria-label="Font"]')!;
  mount(createElement(Text, { els: [el()], theme: deck.theme }));
  expect(field().selectedOptions[0].textContent).toBe("Theme body (Noto Sans)");
  // the theme's roles under one heading (mono falls back to the body), the fonts Colabo ships under another
  expect([...field().querySelectorAll("optgroup")].map((g) => [g.label, [...g.querySelectorAll("option")].length])).toEqual([["Theme", 3], ["Fonts", 8]]);
  expect(field().querySelector<HTMLOptionElement>('option[value="mono"]')!.textContent).toBe("Theme mono (Noto Sans)");
  // Viewport captures serialise the DOM as XML, where control characters are not allowed.
  expect([...field().options].every((o) => !/[\u0000-\u001f]/.test(o.value))).toBe(true);
  expect([...field().options].map((o) => o.textContent)).toContain("Black Han Sans");
  mount(createElement(Text, { els: [el("Comic Neue")], theme: deck.theme }));
  expect(field().value).toBe("Comic Neue");
  mount(createElement(Text, { els: [el(), { ...el("Inter"), id: "u" }], theme: deck.theme }));
  expect(field().selectedOptions[0].textContent).toBe("Mixed");
});

it("offers the weights of the run's font, and shows line height and letter spacing in %", () => {
  const deck = newDeck();
  const el = (run: object, lineHeight?: number): Element => ({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [{ ...(lineHeight && { lineHeight }), runs: [{ text: "x", ...run }] }] });
  const weight = () => host.querySelector<HTMLSelectElement>('select[aria-label="Font weight"]')!;
  const input = (name: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
  mount(createElement(Text, { els: [el({ font: "Inter", weight: 300, tracking: -20 }, 0.95)], theme: deck.theme }));
  expect([...weight().options].map((o) => o.value)).toEqual(["300", "400", "500", "600", "700"]);
  expect(weight().value).toBe("300");
  expect(input("Line height (%)").value).toBe("95");
  expect(input("Letter spacing (%)").value).toBe("-2");
  mount(createElement(Text, { els: [el({ bold: true })], theme: deck.theme }));
  expect(weight().value).toBe("700");
  expect([...weight().options].map((o) => o.value)).toEqual(["400", "500", "600", "700", "800"]);
  expect(input("Line height (%)").value).toBe("120");
  expect(input("Letter spacing (%)").value).toBe("0");
});

it("offers the weights every selected font has, and moves a weight a new font lacks to its nearest face", () => {
  const deck = newDeck();
  const el = (id: string, run: object): Element => ({ id, name: id, type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [{ runs: [{ text: "x", ...run }] }] });
  act(() => setDeck({ ...deck, slides: [{ ...deck.slides[0], elements: [el("a", { font: "Inter", weight: 300 }), el("b", { font: "JetBrains Mono" })] }] }, null));
  const els = () => getState().deck.slides[0].elements;
  const weight = () => host.querySelector<HTMLSelectElement>('select[aria-label="Font weight"]')!;
  mount(createElement(Text, { els: els(), theme: deck.theme }));
  expect([...weight().options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(["400", "500", "700"]); // Inter ∩ JetBrains Mono
  mount(createElement(Text, { els: [els()[0]], theme: deck.theme }));
  const font = host.querySelector<HTMLSelectElement>('select[aria-label="Font"]')!;
  act(() => { font.value = "Paperlogy"; font.dispatchEvent(new Event("change", { bubbles: true })); });
  expect((els()[0] as import("../core/model").TextEl).paragraphs[0].runs[0]).toEqual({ text: "x", font: "Paperlogy" }); // 300 → 400
  expect(getState().history.past).toHaveLength(1);
});

it("picks a built-in deck theme from the Inspector when nothing is selected, one undo step per choice", () => {
  mount(createElement(Inspector));
  const group = host.querySelector<HTMLElement>('[role="listbox"][aria-label="Deck theme"]')!;
  const options = () => [...group.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  expect(options().map((o) => o.getAttribute("aria-label")!.split(",")[0])).toEqual(THEMES.map((p) => t(`theme.${p.id}`)));
  expect(options()[9].getAttribute("aria-label")).toBe("Cobalt poster, Black Han Sans · Pretendard"); // its faces, named
  expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toEqual([]); // newDeck's plain palette
  act(() => options()[1].click());
  expect(matchPreset(getState().deck.theme)).toBe(THEMES[1].id);
  expect(getState().history.past).toHaveLength(1);
  expect(options().filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.getAttribute("aria-label")!.split(",")[0])).toEqual([t(`theme.${THEMES[1].id}`)]);
  act(() => options()[1].click()); // the current one again: nothing to undo
  expect(getState().history.past).toHaveLength(1);
  // Keys stay in the list (App must not act on them), except Tab; arrows move focus without applying.
  const seen = vi.fn(); window.addEventListener("keydown", seen);
  options()[1].focus(); key(options()[1], "ArrowDown"); // two to a row
  expect(document.activeElement).toBe(options()[3]);
  key(options()[3], "ArrowLeft");
  expect(document.activeElement).toBe(options()[2]);
  key(options()[2], "Delete");
  expect(seen).not.toHaveBeenCalled();
  key(options()[2], "Tab"); expect(seen).toHaveBeenCalledOnce();
  window.removeEventListener("keydown", seen);
  expect(matchPreset(getState().deck.theme)).toBe(THEMES[1].id);
});

it("shows the deck's recipe beside its theme and changes it as one undo step", () => {
  mount(createElement(Inspector));
  const recipe = () => host.querySelector<HTMLSelectElement>('select[aria-label="Recipe"]') ?? [...host.querySelectorAll<HTMLSelectElement>("select")].find((s) => s.closest("label")?.textContent?.startsWith("Recipe"))!;
  expect(recipe().value).toBe("none");
  expect(recipe().selectedOptions[0].textContent).toBe("None");
  act(() => { recipe().value = "pitch"; recipe().dispatchEvent(new Event("change", { bubbles: true })); });
  expect(getState().deck.recipe).toBe("pitch");
  expect(getState().history.past).toHaveLength(1);
  expect(host.querySelector(".recipe-use")!.textContent).toBe(t("recipe.pitch.use"));
  // "None" is a real choice: back to no recipe, one more undo step
  expect([...recipe().options].map((o) => [o.value, o.textContent, o.disabled])[0]).toEqual(["none", "None", false]);
  act(() => { recipe().value = "none"; recipe().dispatchEvent(new Event("change", { bubbles: true })); });
  expect(getState().deck).not.toHaveProperty("recipe");
  expect(getState().history.past).toHaveLength(2);
  expect(host.querySelector(".recipe-use")).toBeNull();
  act(() => undo());
  expect(getState().deck.recipe).toBe("pitch");
  act(() => undo());
  expect(getState().deck.recipe).toBeUndefined();
});

it("adds a slide number to the selected texts, shows it pressed when they hold one, and takes it out again", () => {
  const deck = newDeck();
  const el = (id: string, text: string): Element => ({ id, name: id, type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [{ align: "right", runs: [{ text, size: 14, color: "muted" }] }] });
  act(() => setDeck({ ...deck, slides: [{ ...deck.slides[0], elements: [el("a", ""), el("b", "p. ")] }] }, null));
  const els = () => getState().deck.slides[0].elements as import("../core/model").TextEl[];
  const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="Slide number"]')!;
  mount(createElement(Text, { els: els(), theme: deck.theme }));
  expect(button().getAttribute("aria-pressed")).toBe("false");
  act(() => button().click());
  expect(els().map((e) => e.paragraphs[0].runs)).toEqual([
    [{ text: "1", size: 14, color: "muted", field: "slideNumber" }],
    [{ text: "p. ", size: 14, color: "muted" }, { text: "1", size: 14, color: "muted", field: "slideNumber" }],
  ]);
  expect(getState().history.past).toHaveLength(1);
  mount(createElement(Text, { els: els(), theme: deck.theme }));
  expect(button().getAttribute("aria-pressed")).toBe("true");
  mount(createElement(Text, { els: [els()[1], { ...el("c", "x"), id: "c" }], theme: deck.theme }));
  expect(button().getAttribute("aria-pressed")).toBe("mixed");
  mount(createElement(Text, { els: els(), theme: deck.theme }));
  act(() => button().click());
  expect(els().map((e) => e.paragraphs[0].runs)).toEqual([[{ text: "", size: 14, color: "muted" }], [{ text: "p. ", size: 14, color: "muted" }]]);
});
