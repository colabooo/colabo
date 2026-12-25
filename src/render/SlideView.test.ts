import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { putAsset } from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck, type Element } from "../core/model";
import { SlideView } from "./SlideView";
import { linePx } from "../core/textLayout";

const render = (el: Element) => {
  const deck = newDeck();
  return renderToStaticMarkup(createElement(SlideView, { slide: { ...deck.slides[0], elements: [el] }, theme: deck.theme }));
};
const line = (w: number, h: number): Element => ({ id: "e1", name: "line", type: "shape", geometry: "line", x: 10, y: 10, w, h });

describe("SlideView shape text", () => {
  const box = (extra: object): Element => ({ id: "e1", name: "box", type: "shape", geometry: "rect", x: 0, y: 0, w: 200, h: 100, paragraphs: [{ runs: [{ text: "A" }] }], ...extra }) as Element;
  it("places text by verticalAlign, centred by default; a line's label stays centred", () => {
    expect(render(box({}))).toContain("justify-content:center");
    expect(render(box({ verticalAlign: "top" }))).toContain("justify-content:flex-start");
    expect(render(box({ verticalAlign: "bottom" }))).toContain("justify-content:flex-end");
    expect(render(box({ geometry: "line", verticalAlign: "top" }))).toContain("justify-content:center");
  });
  it("insets shape text by PowerPoint's default 9.6px left/right, 4.8px top/bottom; text boxes have none", () => {
    expect(render(box({}))).toMatch(/data-anim-for="e1" style="[^"]*padding:4.8px 9.6px;box-sizing:border-box/);
    expect(render({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [] })).not.toContain("padding");
    expect(render(box({ geometry: "line" }))).not.toContain("padding"); // centred on the line, which may be flat
    // A shape smaller than the insets keeps its own size (round r7 A7, A12: a 5×5 ellipse was drawn 19×10).
    expect(render(box({ geometry: "ellipse", w: 5, h: 5 }))).toContain("padding:2.5px 2.5px;box-sizing:border-box");
    expect(render(box({ w: 10, h: 120 }))).toContain("padding:4.8px 5px;box-sizing:border-box");
  });
});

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

describe("SlideView arrowheads", () => {
  const arrowed = (w: number, h: number, arrow: string, width?: number) => render({ ...line(w, h), arrow, ...(width && { stroke: { color: "text", width } }) } as Element);
  it("draws a filled head in the line's colour, its tip on the end, the stroke stopping half a head inside it", () => {
    // Horizontal, 2px: a head 12 long and 10 wide at (200, 0); the stroke ends 6px in, at x 194.
    const flat = arrowed(200, 0, "end");
    expect(flat).toContain('points="200,0 188,5 188,-5"');
    expect(flat).toContain('x1="0" y1="0" x2="194" y2="0"');
    // Vertical, head at the start (0, 0), pointing up: base 12 below the tip.
    const up = arrowed(0, 120, "start");
    expect(up).toContain('points="0,0 5,12 -5,12"');
    expect(up).toContain('x1="0" y1="6" x2="0" y2="120"');
    // Diagonal 30 × 40 (length 50, direction 0.6, 0.8), 4px: a head 24 long, 20 wide; base centre (15.6, 20.8).
    const diag = arrowed(30, 40, "end", 4);
    expect(diag).toContain('points="30,40 7.6,26.8 23.6,14.8"');
    expect(diag).toContain('x2="22.8" y2="30.4"');
    expect(arrowed(200, 0, "both").match(/<polygon/g)).toHaveLength(2);
  });
  it("draws no head without the field, and none on other geometries", () => {
    expect(render(line(200, 0))).not.toContain("<polygon");
    expect(render({ id: "e1", name: "r", type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10, arrow: "end" })).not.toContain("<polygon");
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
it("lets the rows of the table being typed in grow with its text until the commit fits them", () => {
  const t=newTable(2,1,100,100), deck=newDeck(), slide={...deck.slides[0],elements:[t]};
  const grid=(html:string)=>html.match(new RegExp(`data-anim-for="${t.id}" style="([^"]*)"`))![1];
  const typing=grid(renderToStaticMarkup(createElement(SlideView,{slide,theme:deck.theme,edit:{id:t.id,cell:{row:0,col:0},field:()=>null}})));
  expect(typing).toContain('grid-template-rows:minmax(50px, auto) minmax(50px, auto)');
  expect(typing).not.toContain('bottom'); // the grid's height follows its rows
  const shown=grid(render(t));
  expect(shown).toContain('grid-template-rows:50px 50px'); expect(shown).toContain('bottom:0');
});

// PPTX export spaces lines exactly 1.2 × the paragraph's largest run (default size when it has none), so each
// paragraph's own font size (its CSS strut) must be that size, not the container's inherited one.
describe("SlideView paragraph line box", () => {
  const text = (paragraphs: import("../core/model").Paragraph[]): Element => ({ id: "t", name: "t", type: "text", x: 0, y: 0, w: 300, h: 100, paragraphs });
  const pSizes = (html: string) => [...html.matchAll(/<p style="([^"]*)"/g)].map((m) => m[1].match(/font-size:([\d.]+)px/)?.[1]);

  it("sizes each text paragraph to its largest run, the 24px default for unsized runs and empty paragraphs", () => {
    const html = render(text([
      { runs: [{ text: "small", size: 10 }] },
      { runs: [{ text: "a", size: 12 }, { text: "b", size: 40 }] },
      { runs: [{ text: "plain" }, { text: "tiny", size: 8 }] },
      { runs: [] },
    ]));
    expect(pSizes(html)).toEqual(["10", "40", "24", "24"]);
  });

  it("uses the 18px cell default in tables", () => {
    const t = newTable(1, 2, 200, 50);
    t.cells[0][0].paragraphs = [{ runs: [{ text: "x", size: 11 }] }];
    t.cells[0][1].paragraphs = [{ runs: [{ text: "y" }] }, { runs: [] }];
    expect(pSizes(render(t))).toEqual(["11", "18", "18"]);
  });

  it("wraps a word too long for its box in text, shapes and table cells", () => {
    const long = [{ runs: [{ text: "x".repeat(200) }] }];
    expect(render(text(long))).toMatch(/data-anim-for="t" style="[^"]*overflow-wrap:anywhere/);
    expect(render({ id: "s", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 50, h: 50, paragraphs: long })).toMatch(/data-anim-for="s" style="[^"]*overflow-wrap:anywhere/);
    expect(render(newTable(1, 1, 100, 50))).toContain("overflow-wrap:anywhere");
  });

  it("breaks Korean between words, as PowerPoint does with latinLnBrk=\"0\", in text, shapes and table cells", () => {
    const ko = [{ runs: [{ text: "끼어드는 문장이 있다" }] }];
    expect(render(text(ko))).toMatch(/data-anim-for="t" style="[^"]*word-break:keep-all/);
    expect(render({ id: "s", name: "s", type: "shape", geometry: "rect", x: 0, y: 0, w: 50, h: 50, paragraphs: ko })).toMatch(/data-anim-for="s" style="[^"]*word-break:keep-all/);
    expect(render(newTable(1, 1, 100, 50))).toMatch(/data-text-for="[^"]*" style="[^"]*word-break:keep-all/);
  });
});

describe("SlideView image corners, stroke and empty slots", () => {
  let assetId = "";
  beforeAll(async () => { assetId = await putAsset(WIDE_PNG); });
  const image = (extra: object): Element => ({ id: "i", name: "photo", type: "image", fit: "cover", x: 0, y: 0, w: 200, h: 100, assetId, ...extra }) as Element;
  it("clips the picture box to the radius or an ellipse, cropped and fitted as before", () => {
    expect(render(image({ radius: 12, crop: { l: 0.1, t: 0, r: 0, b: 0 } }))).toMatch(/data-anim-for="i" style="[^"]*overflow:hidden;border-radius:12px"/);
    expect(render(image({ radius: 12, mask: "ellipse" }))).toMatch(/data-anim-for="i" style="[^"]*overflow:hidden;border-radius:50%"/);
    expect(render(image({}))).not.toContain("border-radius");
  });
  it("draws a stroke centred on the picture edge, over the picture", () => {
    const html = render(image({ radius: 12, stroke: { color: "muted", width: 2 } }));
    expect(html).toMatch(/data-anim-for="i" style="position:absolute;left:0;top:0;width:200px;height:100px"><div style="position:absolute;inset:0;overflow:hidden;border-radius:12px"><img/);
    expect(html).toMatch(/<div style="position:absolute;inset:-1px;border:2px solid #71717a;border-radius:13px;pointer-events:none"><\/div>/);
  });
  it("draws an empty slot as a surface panel with a dashed muted outline in the slot's shape", () => {
    const html = render(image({ assetId: undefined, mask: "ellipse" }));
    expect(html).not.toContain("<img");
    expect(html).toMatch(/data-image-slot="" style="position:absolute;inset:0;overflow:hidden;border-radius:50%;background:#f4f4f5"/);
    expect(html).toMatch(/border:1px dashed #71717a;border-radius:50%/);
  });
});

describe("SlideView line height", () => {
  it("spaces lines in whole px as WebKit does (measured in WKWebView), so WebView2 and PPTX lay out the same lines", () => {
    // [size, factor, WebKit's line px]: WebKit truncates; its font size is in 1/64 px.
    for (const [s, m, px] of [[24, 1.4, 33], [22.5, 1.8, 40], [80, 1.15, 92], [120, 1.05, 126], [200, 1.15, 229], [33.6, 1.25, 41], [62.4, 1.25, 77], [18, 1.2, 21]])
      expect(linePx(m, s)).toBe(px);
    // Measured again in a plain WKWebView (Helvetica <p>, 2394 sizes × factors, all equal to linePx), the cases that
    // tell the formula from its neighbours: 100 × 1.15 is 115 exactly but WebKit draws 114 (no rounding to the
    // decimal); 10 × 1.4 draws 14 (WebKit does not take the factor as a 32-bit float, which would give 13).
    for (const [s, m, px] of [[100, 1.15, 114], [100, 2.05, 204], [25, 1.16, 28], [10, 1.4, 14], [20, 0.9, 18], [62.4, 1.17, 72]])
      expect(linePx(m, s), `${s}px × ${m}`).toBe(px);
    const html = render({ id: "e1", name: "t", type: "text", x: 0, y: 0, w: 300, h: 32, paragraphs: [{ lineHeight: 1.4, runs: [{ text: "이수민 대표", size: 24 }, { text: "x", size: 12 }] }] });
    expect(html).toContain("line-height:33px"); // the strut and the 24px run, whole px
    expect(html).toContain("line-height:16px;"); // the 12px run: 1.4 × 12 = 16.8, drawn 16
  });
});
