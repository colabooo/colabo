// Visible text of a rendered slide as line boxes (slide px from its top-left), for the PDF's invisible text layer.
export type Box = { x: number; y: number; w: number; h: number };
export type TextLine = Box & { str: string; angle?: number };
// Viewport rects of a character range in a text node, and of an element's border box. Injected by tests.
export type Measure = { range(node: Text, start: number, end: number): Box[]; box(el: Element): Box };

const fromRect = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });
export const domMeasure: Measure = {
  range(node, start, end) {
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    return Array.from(r.getClientRects(), fromRect).filter((b) => b.w > 0 && b.h > 0);
  },
  box: (el) => fromRect(el.getBoundingClientRect()),
};

const join = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const sameLine = (a: Box, b: Box) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) / 2;
const round = (v: number) => Math.round(v * 100) / 100;
const ROTATE = /^rotate\((-?[\d.]+(?:e-?\d+)?)deg\)$/;

// A text node's visual lines: one rect when it fits on one, else character by character (spaces only join a line).
function lines(node: Text, measure: Measure): { str: string; box: Box }[] {
  const text = node.data;
  const whole = measure.range(node, 0, text.length);
  if (!whole.length) return [];
  if (whole.length === 1 && text === text.trim()) return [{ str: text, box: whole[0] }];
  const out: { str: string; box?: Box }[] = [];
  let cur: { str: string; box?: Box } = { str: "" };
  for (let i = 0; i < text.length; ) {
    const n = text.codePointAt(i)! > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + n);
    const rects = ch.trim() ? measure.range(node, i, i + n) : [];
    const b = rects.length ? rects.reduce(join) : undefined;
    if (b && cur.box && !sameLine(cur.box, b)) out.push(cur), (cur = { str: "" });
    cur.str += ch;
    if (b) cur.box = cur.box ? join(cur.box, b) : b;
    i += n;
  }
  out.push(cur);
  return out.flatMap((l) => (l.box ? [{ str: l.str, box: l.box }] : []));
}

function shown(el: Element | null, root: Element) {
  for (; el && el !== root.parentElement; el = el.parentElement) {
    if (el.hasAttribute("data-capture-exclude")) return false;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.visibility === "collapse" || s.display === "none" || s.opacity === "0") return false;
  }
  return true;
}

// Text boxes (and chart labels) in reading order: top to bottom, left to right within a row; lines in order within
// each. Runs on one line are joined, with a space where the gap between them is one. Hidden (a later click step),
// transparent and off-slide text is left out. Rotated elements are measured unrotated (rotation does not change
// layout) and each line is then turned about the element centers, innermost first. Changes the DOM while measuring.
export function collectText(root: HTMLElement, measure: Measure = domMeasure): TextLine[] {
  const turned = Array.from(root.querySelectorAll<HTMLElement>("[data-el-id]"), (el) => ({ el, prev: el.style.transform, deg: Number(ROTATE.exec(el.style.transform)?.[1]) }))
    .filter((t) => t.deg);
  for (const t of turned) t.el.style.transform = "none";
  try {
    const origin = measure.box(root);
    const rel = (b: Box): Box => ({ ...b, x: b.x - origin.x, y: b.y - origin.y });
    const pivots = turned.map(({ el, deg }) => {
      const b = rel(measure.box(el));
      return { el, deg, cx: b.x + b.w / 2, cy: b.y + b.h / 2 };
    }).reverse();

    const blocks = new Map<Element, { str: string; box: Box }[]>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const parent = node.parentElement;
      if (!parent || !node.data.trim() || !shown(parent, root)) continue;
      const label = parent.closest("text"); // SVG text: one line per element
      if (label) {
        if (!blocks.has(label)) blocks.set(label, [{ str: label.textContent ?? "", box: rel(measure.box(label)) }]);
        continue;
      }
      const block = parent.closest("[data-text-for]") ?? parent;
      blocks.set(block, [...(blocks.get(block) ?? []), ...lines(node, measure).map((l) => ({ str: l.str, box: rel(l.box) }))]);
    }

    const turn = (block: Element, { x, y, w, h }: Box) => {
      let angle = 0, cx = x + w / 2, cy = y + h / 2;
      for (const p of pivots) if (p.el.contains(block)) {
        const a = (p.deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
        const rot = (px: number, py: number) => [p.cx + (px - p.cx) * cos - (py - p.cy) * sin, p.cy + (px - p.cx) * sin + (py - p.cy) * cos];
        [x, y] = rot(x, y);
        [cx, cy] = rot(cx, cy);
        angle += p.deg;
      }
      angle = round(((angle % 360) + 360) % 360);
      const inside = cx >= 0 && cy >= 0 && cx <= origin.w && cy <= origin.h;
      return inside ? [{ x: round(x), y: round(y), w: round(w), h: round(h), ...(angle && { angle }) }] : [];
    };
    const out = [...blocks].map(([block, ls]) => {
      const merged: { str: string; box: Box }[] = [];
      for (const l of ls) {
        const str = l.str.replace(/[​﻿]/g, "").trim();
        if (!str) continue;
        const prev = merged.at(-1), h = prev && Math.min(prev.box.h, l.box.h);
        const gap = prev ? l.box.x - (prev.box.x + prev.box.w) : 0;
        if (prev && h && sameLine(prev.box, l.box) && gap > -h / 2) {
          prev.str += (gap > 0.15 * h ? " " : "") + str;
          prev.box = join(prev.box, l.box);
        } else merged.push({ str, box: l.box });
      }
      return merged.flatMap(({ str, box }) => turn(block, box).map((b) => ({ str, ...b })));
    }).filter((ls) => ls.length);
    out.sort(([a], [b]) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
    return out.flat();
  } finally {
    for (const t of turned) t.el.style.transform = t.prev;
  }
}
