import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { newDeck, newSlide, type Element, type ShapeEl } from "../../core/model";
import { SlideView } from "../../render/SlideView";
import { slideXml } from "../../export/pptx/slide";
import { commit, getState, setDeck } from "../store";
import { strokeColor } from "./Stroke";
import { flagState, toggleFlag } from "./Text";

const line: ShapeEl = { id: "l", name: "l", type: "shape", geometry: "line", x: 0, y: 0, w: 100, h: 0, stroke: { color: "accent1", width: 4 } };

describe("stroke colour", () => {
  it("clearing a line's colour leaves it invisible, not the default 2px text stroke", () => {
    const props = strokeColor(line, "");
    expect(props).toEqual({ stroke: { color: "accent1", width: 0 } });
    const cleared = { ...line, ...props } as Element;
    const theme = newDeck().theme;
    const html = renderToStaticMarkup(createElement(SlideView, { slide: { ...newSlide(), elements: [cleared] }, theme }));
    expect(html).toMatch(/<line[^>]*stroke="#2563eb" stroke-width="0"/);
    expect(slideXml({ ...newSlide(), elements: [cleared] }, theme)).toContain('<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln><a:noFill/></a:ln>');
  });

  it("clearing a box's colour removes the stroke; a colour starts a missing stroke at 1px", () => {
    const rect: ShapeEl = { ...line, geometry: "rect", stroke: undefined };
    expect(strokeColor({ ...rect, stroke: { color: "text", width: 3 } }, "")).toEqual({ stroke: null });
    expect(strokeColor(rect, "accent1")).toEqual({ stroke: { color: "accent1", width: 1 } });
    // A cleared (0-wide) line given a colour again shows its default 2px.
    expect(strokeColor({ ...line, stroke: { color: "text", width: 0 } }, "muted")).toEqual({ stroke: { color: "muted", width: 2 } });
  });
});

describe("text flags", () => {
  const run = (bold?: boolean) => ({ text: "x", ...(bold && { bold }) });
  beforeEach(() => setDeck(newDeck(), null));

  it("is on, off or mixed over every run of the selection", () => {
    const t = (...bs: (boolean | undefined)[]): Element => ({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [{ runs: bs.map(run) }] });
    expect(flagState([t(true, true)], "bold")).toBe(true);
    expect(flagState([t(undefined)], "bold")).toBe(false);
    expect(flagState([t(true, undefined)], "bold")).toBe("mixed");
    expect(flagState([t(true), t(undefined)], "bold")).toBe("mixed");
  });

  it("a click on mixed turns it on for all in one commit", () => {
    const r = commit([
      { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [run(true)] }] } },
      { op: "add", slide: 0, element: { type: "text", paragraphs: [{ runs: [run(), run(true)] }] } },
    ]);
    if (!r.ok) throw new Error(r.message);
    const els = () => getState().deck.slides[0].elements;
    const steps = getState().history.past.length;
    toggleFlag(els(), "bold");
    expect(getState().history.past.length).toBe(steps + 1);
    expect(flagState(els(), "bold")).toBe(true);
    toggleFlag(els(), "bold");
    expect(flagState(els(), "bold")).toBe(false);
    expect(els().flatMap((e) => e.paragraphs!.flatMap((p) => p.runs)).some((x) => "bold" in x)).toBe(false);
  });
});
