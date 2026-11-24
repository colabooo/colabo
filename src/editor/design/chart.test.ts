// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newDeck, type ChartEl } from "../../core/model";
import { addCategory, addSeries, removeCategory, setValue } from "../../core/chart";
import { Inspector } from "../Inspector";
import { commit, getState, setDeck, undo } from "../store";
import { updateEach } from "../policy";
import { Chart, insertChart } from "./Chart";

const only = () => getState().deck.slides[0].elements[0] as ChartEl;

describe("chart editing", () => {
  beforeEach(() => setDeck(newDeck(), null));

  it("inserts a selected default bar chart", () => {
    insertChart();
    expect(only()).toMatchObject({ type: "chart", kind: "bar", x: 320, y: 180, w: 640, h: 360 });
    expect(getState().selection).toEqual([only().id]);
  });

  it("one cell edit is one undo step; adding a row pads every series", () => {
    insertChart();
    updateEach([only()], (el) => setValue(el as ChartEl, 0, 1, 9));
    expect(only().series[0].values).toEqual([1, 9, 3]);
    updateEach([only()], (el) => addCategory(el as ChartEl));
    expect(only().series[0].values).toEqual([1, 9, 3, 0]);
    undo();
    expect(only().series[0].values).toEqual([1, 9, 3]);
    undo();
    expect(only().series[0].values).toEqual([1, 2, 3]);
  });

  it("renders a data grid with one input per category and value", () => {
    insertChart();
    const html = renderToStaticMarkup(createElement(Chart, { els: [only()], theme: getState().deck.theme }));
    expect(html).toContain('aria-label="Category 1"');
    expect(html).toContain('aria-label="Series 1 Category 3"');
    expect(html).toContain("Add series");
  });

  it("hides the panel for other elements and multiple charts", () => {
    insertChart();
    const theme = getState().deck.theme;
    expect(renderToStaticMarkup(createElement(Chart, { els: [only(), { ...only(), id: "x" }], theme }))).toBe("");
    const shape = { id: "s", name: "s", type: "shape", x: 0, y: 0, w: 10, h: 10 } as never;
    expect(renderToStaticMarkup(createElement(Chart, { els: [shape], theme }))).toBe("");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
describe("chart data grid in the DOM", () => {
  let root: ReturnType<typeof createRoot>;
  const cell = (aria: string) => document.querySelector<HTMLInputElement>(`[aria-label="${aria}"]`)!;
  const key = (i: HTMLInputElement, k: string) => act(() => { i.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); });
  const type = (i: HTMLInputElement, text: string) => act(() => { i.focus(); i.value = text; });
  beforeEach(() => {
    setDeck(newDeck(), null);
    insertChart();
    const host = document.body.appendChild(document.createElement("div"));
    act(() => (root = createRoot(host)).render(createElement(Inspector)));
  });
  afterEach(() => act(() => root.unmount()));

  it("drops a pending value when the agent changes the chart's categories", () => {
    type(cell("Series 1 Category 2"), "99");
    act(() => { commit([{ op: "update", target: only().id, props: removeCategory(only(), 0) }]); });
    expect(only().series[0].values).toEqual([2, 3]);
    const now = cell("Series 1 Category 2"); // the field that used to be Category 3
    key(now, "Enter");
    act(() => now.blur());
    expect(only().series[0].values).toEqual([2, 3]);
  });

  it("ignores a non-number value and steps with the arrow keys", () => {
    const i = cell("Series 1 Category 1");
    type(i, "abc");
    key(i, "Enter");
    expect(only().series[0].values).toEqual([1, 2, 3]);
    act(() => i.focus());
    key(i, "ArrowUp");
    expect(only().series[0].values).toEqual([2, 2, 3]);
  });

  it("the values select's All labels every point of every series, as the recipe's \"all\" does", () => {
    updateEach([only()], (el) => addSeries(el as ChartEl));
    act(() => { commit([{ op: "update", target: only().id, props: { highlight: ["Series 1"] } }]); });
    const field = [...document.querySelectorAll("label.field")].find((l) => l.querySelector("span")?.textContent === "Values")!;
    const select = field.querySelector("select")!;
    act(() => { select.value = "all"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(only().labels).toBe("all");
    expect(select.value).toBe("all");
  });
});
