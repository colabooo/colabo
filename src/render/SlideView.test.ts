import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newDeck, type Element } from "../core/model";
import { SlideView } from "./SlideView";

const render = (el: Element) => {
  const deck = newDeck();
  return renderToStaticMarkup(createElement(SlideView, { slide: { ...deck.slides[0], elements: [el] }, theme: deck.theme }));
};
const line = (w: number, h: number): Element => ({ id: "e1", name: "line", type: "shape", geometry: "line", x: 10, y: 10, w, h });

describe("SlideView line", () => {
  // A zero-height viewBox disables SVG rendering, so a flat line must be drawn in px without one.
  it("draws a flat line", () => {
    const html = render(line(200, 0));
    expect(html).not.toMatch(/viewBox="[^"]* 0"/);
    expect(html).toContain('x2="200" y2="0"');
    // Chromium does not paint an outer <svg> whose used width or height is 0.
    expect(html).toMatch(/<svg[^>]*min-width:1px;min-height:1px/);
  });

  it("draws a vertical line", () => {
    const html = render(line(0, 120));
    expect(html).toContain('x2="0" y2="120"');
    expect(html).toMatch(/<svg[^>]*min-width:1px;min-height:1px/);
  });

  it("draws a diagonal line corner to corner and gives it a wide hit stroke", () => {
    const html = render(line(100, 50));
    expect(html).toContain('x2="100" y2="50"');
    expect(html).toMatch(/pointer-events:stroke/);
  });
});

describe("SlideView shadow", () => {
  const shadow = { color: "accent1", blur: 8, x: 2, y: 4 };
  it("uses box-shadow for boxes and drop-shadow for SVG shapes", () => {
    const box = render({ id: "e1", name: "b", type: "shape", geometry: "roundRect", x: 0, y: 0, w: 10, h: 10, shadow });
    expect(box).toContain("box-shadow:2px 4px 8px #2563eb");
    const tri = render({ id: "e1", name: "t", type: "shape", geometry: "triangle", x: 0, y: 0, w: 10, h: 10, shadow });
    expect(tri).toContain("filter:drop-shadow(2px 4px 8px #2563eb)");
    expect(render({ ...line(10, 0), shadow } as Element)).toContain("filter:drop-shadow(2px 4px 8px #2563eb)");
  });
});

describe("SlideView group", () => {
  it("places the group at its box and children relative to it; only leaves take pointer events", () => {
    const child: Element = { id: "c", name: "c", type: "shape", geometry: "rect", x: 150, y: 120, w: 10, h: 10 };
    const html = render({ id: "g", name: "g", type: "group", x: 100, y: 100, w: 60, h: 30, children: [child] });
    expect(html).toMatch(/data-el-id="g" style="[^"]*left:100px;top:100px;width:60px;height:30px;pointer-events:none/);
    expect(html).toMatch(/data-anim-for="g"[\s\S]*data-el-id="c" style="[^"]*left:50px;top:20px;[^"]*pointer-events:auto/);
  });
});

import { merge, newTable } from "../core/table";
it("renders table anchors as a pixel grid with cell measurement ids and 18px text", () => {
  const t=newTable(2,2,200,100); t.cells[0][0].paragraphs=[{runs:[{text:"cell"}]}];
  const html=render(merge(t,0,0,1,1));
  expect(html).toContain('grid-template-columns:100px 100px');
  expect(html).toContain('grid-template-rows:50px 50px');
  expect(html).toContain(`data-text-for="${t.id}:0:0"`);
  expect(html).toContain('font-size:18px'); expect(html).toContain('padding:8px');
  expect(html).toContain('grid-row:1 / span 2');
  expect(html).not.toContain(`data-text-for="${t.id}:1:1"`);
});
