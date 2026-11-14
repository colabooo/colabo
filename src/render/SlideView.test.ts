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
  });

  it("draws a diagonal line corner to corner and gives it a wide hit stroke", () => {
    const html = render(line(100, 50));
    expect(html).toContain('x2="100" y2="50"');
    expect(html).toMatch(/pointer-events:stroke/);
  });
});
