// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { newDeck, type ShapeEl } from "../../core/model";
import { putAsset } from "../../core/assets";
import { WIDE_PNG } from "../../core/fixtures/images";
import { AnimatePanel } from "../AnimatePanel";
import { Inspector } from "../Inspector";
import { commit, getState, select, setDeck } from "../store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
const shapes = () => getState().deck.slides[0].elements as ShapeEl[];
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const click = (label: string) => act(() => q(`button[aria-label="${label}"]`)!.click());

/** Adds shapes with the given props, selects them and renders `panel`. */
function show(panel: typeof Inspector | typeof AnimatePanel, ...props: Record<string, unknown>[]) {
  // A new shape gets fill accent1; `null` props are cleared by an update after the add.
  const r = commit(props.map((p) => ({ op: "add", slide: 0, element: { type: "shape", ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null)) } })));
  if (!r.ok) throw new Error(r.message);
  const cleared = commit(props.flatMap((p, i) => Object.entries(p).filter(([, v]) => v === null).map(([k]) => ({ op: "update", target: r.created[i], props: { [k]: null } }))));
  if (props.some((p) => Object.values(p).includes(null)) && !cleared.ok) throw new Error(cleared.message);
  act(() => root.render(createElement(panel)));
  act(() => select(r.created));
}

beforeEach(() => {
  setDeck(newDeck(), null);
  try { localStorage.removeItem("colabo.inspectorTab"); } catch {}
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("Fill + adds accent1, − removes it, and the colour field hides while there is no fill", () => {
  show(Inspector, { fill: null });
  expect(q('button[aria-label="Fill"]')).toBe(null);
  click("Add fill");
  expect(shapes()[0].fill).toBe("accent1");
  expect(q('button[aria-label="Fill"]')).not.toBe(null);
  click("Remove fill");
  expect(shapes()[0].fill).toBeUndefined();
});

it("a mixed fill shows the field and − clears every shape", () => {
  show(Inspector, { fill: "muted" }, { fill: null });
  expect(q('button[aria-label="Fill"]')).not.toBe(null);
  expect(q('button[aria-label="Add fill"]')).toBe(null);
  click("Remove fill");
  expect(shapes().map((s) => s.fill)).toEqual([undefined, undefined]);
});

it("Stroke + adds a 1px text stroke (2px for lines), − removes it", () => {
  show(Inspector, {});
  expect(q('[aria-label="Stroke width"]')).toBe(null);
  click("Add stroke");
  expect(shapes()[0].stroke).toEqual({ color: "text", width: 1 });
  click("Remove stroke");
  expect(shapes()[0].stroke).toBeUndefined();
});

it("a line's − leaves a 0-wide stroke and + brings back 2px", () => {
  show(Inspector, { geometry: "line", h: 0, fill: null });
  click("Remove stroke");
  expect(shapes()[0].stroke).toEqual({ color: "text", width: 0 });
  click("Add stroke");
  expect(shapes()[0].stroke).toEqual({ color: "text", width: 2 });
});

it("Effects + adds the default shadow, − removes it", () => {
  show(Inspector, {});
  expect(q('[aria-label="Shadow X"]')).toBe(null);
  click("Add effect");
  expect(shapes()[0].shadow).toEqual({ color: "#00000040", blur: 8, x: 0, y: 4 });
  click("Remove effect");
  expect(shapes()[0].shadow).toBeUndefined();
});

it("Num keeps its label inside the same grey box as the input", () => {
  show(Inspector, {});
  const x = q('input[aria-label="X"]')!;
  expect(x.parentElement!.classList.contains("num")).toBe(true);
  const label = x.previousElementSibling as HTMLElement;
  expect(label.classList.contains("scrub")).toBe(true);
  expect(label.textContent).toBe("X");
  expect(label.getAttribute("aria-hidden")).toBe("true");
  // Opacity shows an icon, not "%".
  const op = q('input[aria-label="Opacity"]')!;
  expect(op.previousElementSibling!.querySelector("svg")).not.toBe(null);
});

it("the Animations heading + adds an animation for the selected element", () => {
  show(AnimatePanel, {});
  click("Add animation");
  const s = getState().deck.slides[0];
  expect(s.animations).toHaveLength(1);
  expect(s.animations[0]).toMatchObject({ target: s.elements[0].id, kind: "entrance", effect: "fade", trigger: "onClick" });
  expect([...host.querySelectorAll("button")].some((b) => b.textContent?.includes("Add animation"))).toBe(false);
  expect(q('button[aria-label="Preview animations"]')).not.toBe(null);
});

it("Text sets a shape's vertical align, middle by default; a line has none", () => {
  show(Inspector, { paragraphs: [{ runs: [{ text: "Label" }] }] });
  const valign = () => q('select[aria-label="Vertical align"]') as HTMLSelectElement | null;
  expect(valign()!.value).toBe("middle");
  act(() => { valign()!.value = "top"; valign()!.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(shapes()[0].verticalAlign).toBe("top");
  expect(valign()!.value).toBe("top");
  act(() => root.unmount()); root = createRoot(host);
  setDeck(newDeck(), null);
  show(Inspector, { geometry: "line", paragraphs: [{ runs: [{ text: "Label" }] }] });
  expect(q('select[aria-label="Vertical align"]')).toBeNull();
});

const choose = (label: string, value: string) => act(() => {
  const s = q(`select[aria-label="${label}"]`) as HTMLSelectElement;
  s.value = value; s.dispatchEvent(new Event("change", { bubbles: true }));
});
const typeInto = (label: string, value: string) => act(() => {
  const i = q(`input[aria-label="${label}"]`) as HTMLInputElement;
  i.focus(); i.value = value; i.blur();
});
function showOne(element: Record<string, unknown>) {
  const r = commit([{ op: "add", slide: 0, element }]);
  if (!r.ok) throw new Error(r.message);
  act(() => root.render(createElement(Inspector)));
  act(() => select(r.created));
  return () => getState().deck.slides[0].elements[0] as unknown as Record<string, unknown>;
}

it("an image's Shape sets the ellipse mask; Radius (beside the box, as for shapes) rounds it; Stroke + outlines it", async () => {
  const el = showOne({ type: "image", assetId: await putAsset(WIDE_PNG) });
  typeInto("Radius", "12");
  expect(el().radius).toBe(12);
  choose("Image shape", "ellipse");
  expect(el().mask).toBe("ellipse");
  expect(q('input[aria-label="Radius"]')).toBe(null);
  choose("Image shape", "rect");
  expect(el().mask).toBeUndefined();
  click("Add stroke");
  expect(el().stroke).toEqual({ color: "text", width: 1 });
});

it("an empty image slot offers Choose… instead of Replace…", () => {
  showOne({ type: "image", name: "photo" });
  const buttons = [...host.querySelectorAll("button")].map((b) => b.textContent);
  expect(buttons).toContain("Choose…");
  expect(buttons).not.toContain("Replace…");
});

it("a bar chart's Highlight picks one category or, with several series, one series; None clears it", () => {
  const el = showOne({ type: "chart", categories: ["Q1", "Q2", "Q3"], series: [{ name: "s", values: [1, 2, 3] }, { name: "t", values: [3, 2, 1] }] });
  choose("Highlighted category or series", "c2");
  expect(el().highlight).toEqual(["Q3"]);
  choose("Highlighted category or series", "s1");
  expect(el().highlight).toEqual(["t"]);
  choose("Highlighted category or series", "none");
  expect(el().highlight).toBeUndefined();
});

it("a table's Lines switch between the grid and the ruled presets; Header and Total rows toggle", () => {
  const el = showOne({ type: "table", stroke: { color: "muted", width: 1 } });
  expect((q('select[aria-label="Lines"]') as HTMLSelectElement).value).toBe("grid");
  choose("Lines", "rows");
  expect(el()).toMatchObject({ rules: { header: { color: "text", width: 2 }, rows: { color: "surface", width: 1 }, bottom: { color: "text", width: 1 } } });
  expect(el().stroke).toBeUndefined();
  choose("Lines", "frame");
  expect(el().rules).not.toHaveProperty("rows");
  choose("Lines", "grid");
  expect(el()).toMatchObject({ stroke: { color: "muted", width: 1 } });
  expect(el().rules).toBeUndefined();
  act(() => [...host.querySelectorAll("label.check")].find((l) => l.textContent === "Header row")!.querySelector("input")!.click());
  expect(el().header).toBe(true);
});
