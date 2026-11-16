// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { SlideView } from "../render/SlideView";
import { collectText, type Box, type Measure } from "./textLayer";

// The off-screen slide sits at left -20000 px; measurements are viewport rects, as getClientRects returns them.
const X0 = -20000;
let chars = new Map<Text, (Box | undefined)[]>();
let boxes = new Map<Element, Box>();
let onMeasure = () => {};
afterEach(() => {
  document.body.replaceChildren();
  chars = new Map();
  boxes = new Map();
  onMeasure = () => {};
});

const union = (bs: Box[]): Box => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
};
const measure: Measure = {
  range(node, start, end) {
    onMeasure();
    const lines = new Map<number, Box[]>();
    for (const b of (chars.get(node) ?? []).slice(start, end)) if (b) lines.set(b.y, [...(lines.get(b.y) ?? []), b]);
    return [...lines.values()].map(union);
  },
  box: (el) => boxes.get(el) ?? { x: 0, y: 0, w: 0, h: 0 },
};

// Lays the text out left to right from (x, y) in slide px: cw per UTF-16 unit, h high; from index `wrap` on, on the next line (1.2 h down).
function lay(sel: string, x: number, y: number, { cw = 10, h = 20, wrap = Infinity } = {}) {
  const node = document.querySelector(sel)!.firstChild as Text;
  chars.set(node, Array.from(node.data, (_, i) => (i < wrap ? { x: X0 + x + i * cw, y, w: cw, h } : { x: X0 + x + (i - wrap) * cw, y: y + h * 1.2, w: cw, h })));
}
const at = (sel: string, b: Box) => boxes.set(document.querySelector(sel)!, { ...b, x: X0 + b.x });
function slide(html: string) {
  document.body.innerHTML = `<div id="root">${html}</div>`;
  at("#root", { x: 0, y: 0, w: 1280, h: 720 });
  return document.querySelector<HTMLElement>("#root")!;
}
const text = (id: string, ps: string) => `<div data-el-id="${id}"><div data-anim-for="${id}"><div data-text-for="${id}">${ps}</div></div></div>`;

it("reads each visual line of a text box, joining runs and splitting wrapped text", () => {
  const root = slide(text("a", '<p><span id="r1">Hello </span><span id="r2">세계</span></p><p><span id="r3">abc def</span></p>'));
  lay("#r1", 100, 50);
  lay("#r2", 160, 50, { cw: 20 });
  lay("#r3", 100, 80, { wrap: 4 });
  expect(collectText(root, measure)).toEqual([
    { str: "Hello 세계", x: 100, y: 50, w: 100, h: 20 },
    { str: "abc", x: 100, y: 80, w: 30, h: 20 },
    { str: "def", x: 100, y: 104, w: 30, h: 20 },
  ]);
});

it("joins runs that touch without a space", () => {
  const root = slide(text("a", '<p><span id="r1">Bo</span><span id="r2">ld</span></p>'));
  lay("#r1", 10, 10);
  lay("#r2", 30, 10);
  expect(collectText(root, measure)).toEqual([{ str: "Bold", x: 10, y: 10, w: 40, h: 20 }]);
});

it("leaves out hidden, transparent, excluded, empty and off-slide text", () => {
  const root = slide([
    text("v", '<p><span id="v">shown</span></p>'),
    `<div style="visibility:hidden">${text("h", '<p><span id="h">later</span></p>')}</div>`,
    `<div style="opacity:0">${text("o", '<p><span id="o">clear</span></p>')}</div>`,
    `<div data-capture-exclude>${text("x", '<p><span id="x">ui</span></p>')}</div>`,
    text("e", '<p id="e">​</p>'),
    text("f", '<p><span id="f">far</span></p>'),
  ].join(""));
  ["#v", "#h", "#o", "#x", "#e"].forEach((s, i) => lay(s, 10, 10 + i * 30));
  lay("#f", 1400, 10);
  expect(collectText(root, measure)).toEqual([{ str: "shown", x: 10, y: 10, w: 50, h: 20 }]);
});

it("reads chart labels from their SVG text boxes", () => {
  const root = slide('<div data-el-id="c"><svg><text id="t1">12%</text><text id="t2">매출</text></svg></div>');
  at("#t1", { x: 300, y: 400, w: 30, h: 14 });
  at("#t2", { x: 300, y: 420, w: 28, h: 14 });
  expect(collectText(root, measure)).toEqual([
    { str: "12%", x: 300, y: 400, w: 30, h: 14 },
    { str: "매출", x: 300, y: 420, w: 28, h: 14 },
  ]);
});

it("measures rotated elements unrotated, then turns each line about the element's center", () => {
  const root = slide(`<div data-el-id="r" style="transform: rotate(90deg)"><div data-text-for="r"><p><span id="s">ab</span></p></div></div>`);
  const el = root.querySelector<HTMLElement>("[data-el-id=r]")!;
  at("[data-el-id=r]", { x: 100, y: 100, w: 200, h: 100 });
  lay("#s", 100, 140);
  const seen: string[] = [];
  onMeasure = () => seen.push(el.style.transform);
  // Corner (100, 140) about center (200, 150) by 90° clockwise → (210, 50).
  expect(collectText(root, measure)).toEqual([{ str: "ab", x: 210, y: 50, w: 20, h: 20, angle: 90 }]);
  expect(new Set(seen)).toEqual(new Set(["none"]));
  expect(el.style.transform).toBe("rotate(90deg)");
});

it("composes a rotated group with a rotated child", () => {
  const root = slide(`<div data-el-id="g" style="transform: rotate(180deg)"><div data-el-id="r" style="transform: rotate(90deg)"><div data-text-for="r"><p><span id="s">ab</span></p></div></div></div>`);
  at("[data-el-id=g]", { x: 0, y: 0, w: 400, h: 400 });
  at("[data-el-id=r]", { x: 100, y: 100, w: 200, h: 100 });
  lay("#s", 100, 140);
  // (210, 50) at 90°, then 180° about (200, 200) → (190, 350) at 270°.
  expect(collectText(root, measure)).toEqual([{ str: "ab", x: 190, y: 350, w: 20, h: 20, angle: 270 }]);
});

describe("on SlideView's markup", () => {
  // Every text node and SVG label gets its own row, in document order.
  const rows = (): Measure => {
    const seen = new Map<Node, Box>();
    const row = (n: Node) => seen.get(n) ?? seen.set(n, { x: X0 + 10, y: 10 + seen.size * 30, w: 50, h: 20 }).get(n)!;
    return { range: (node) => [row(node)], box: (el) => (el.id === "root" ? { x: X0, y: 0, w: 1280, h: 720 } : row(el)) };
  };
  function render(hidden?: Set<string>) {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "text", name: "t", rotation: 30, paragraphs: [{ runs: [{ text: "제목" }] }, { runs: [{ text: "Title", bold: true }] }] } },
      { op: "add", slide: 0, element: { type: "table", name: "tb" } },
      { op: "updateCell", target: "tb", row: 0, col: 0, props: { paragraphs: [{ runs: [{ text: "셀" }] }] } },
      { op: "add", slide: 0, element: { type: "chart", name: "c" } },
    ]);
    if (!r.ok) throw Error(r.message);
    const slide = r.deck.slides[0];
    const ids = Object.fromEntries(slide.elements.map((e) => [e.name, e.id]));
    document.body.innerHTML = `<div id="root">${renderToStaticMarkup(createElement(SlideView, { slide, theme: r.deck.theme, hidden: hidden && new Set([...hidden].map((n) => ids[n])) }))}</div>`;
    return document.querySelector<HTMLElement>("#root")!;
  }

  it("reads text boxes, table cells and chart labels, turning rotated text", () => {
    const root = render();
    const lines = collectText(root, rows());
    expect(lines.slice(0, 3).map((l) => [l.str, l.angle])).toEqual([["제목", 30], ["Title", 30], ["셀", undefined]]);
    const labels = Array.from(root.querySelectorAll("svg text"), (t) => t.textContent);
    expect(labels).toContain("Category 1");
    expect(lines.slice(3).map((l) => l.str)).toEqual(labels);
    expect(root.querySelector<HTMLElement>("[data-el-id]")!.style.transform).toBe("rotate(30deg)");
  });

  it("leaves out elements hidden at this click step", () => {
    expect(collectText(render(new Set(["tb", "c"])), rows()).map((l) => l.str)).toEqual(["제목", "Title"]);
  });
});

it("orders text boxes top to bottom, then left to right within a row", () => {
  const root = slide([
    text("low", '<p><span id="low">footer</span></p>'),
    text("right", '<p><span id="right">오른쪽</span></p>'),
    text("left", '<p><span id="left">left</span></p>'),
  ].join(""));
  lay("#low", 60, 600);
  lay("#right", 700, 104);
  lay("#left", 60, 100);
  expect(collectText(root, measure).map((l) => l.str)).toEqual(["left", "오른쪽", "footer"]);
});
