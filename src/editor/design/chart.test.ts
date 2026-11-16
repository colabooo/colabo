import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { newDeck, type ChartEl } from "../../core/model";
import { addCategory, setValue } from "../../core/chart";
import { getState, setDeck, undo } from "../store";
import { updateEach } from "../Scrub";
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
  });
});
