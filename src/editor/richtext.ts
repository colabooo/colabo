import type { Paragraph, Run, Theme } from "../core/model";
import { toDom } from "../render/paragraphDom";

type Style = Omit<Run, "text">;
type Align = Paragraph["align"];
/** Paragraph-level style carried down to the text in a block. */
type Block = { align?: Align; lineHeight?: number; list?: Paragraph["list"] };

const BLOCKS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE"]);
const ALIGNS = ["left", "center", "right"];

// Nearest ancestor that says anything wins, so <b> inside a span with font-weight: normal is bold, and vice versa.
function flag(node: Node, root: Node, tags: string[], css: (s: CSSStyleDeclaration) => boolean | undefined): boolean {
  for (let n = node.parentElement; n && n !== root; n = n.parentElement) {
    const v = css(n.style);
    if (v !== undefined) return v;
    if (tags.includes(n.tagName)) return true;
  }
  return false;
}

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
// Inline colours read back as rgb(); the model only takes tokens or hex.
function toHex(c: string): string | undefined {
  if (/^#[0-9a-f]{3,8}$/i.test(c)) return c;
  const m = c.match(/^rgba?\(([^)]+)\)$/);
  if (!m) return undefined;
  const [r, g, b, a] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if ([r, g, b].some(Number.isNaN)) return undefined;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a !== undefined && a < 1 ? hex2(a * 255) : ""}`;
}

const fromStyle = {
  color: (st: CSSStyleDeclaration) => (st.color ? toHex(st.color) : undefined),
  size: (st: CSSStyleDeclaration) => (st.fontSize.endsWith("px") ? parseFloat(st.fontSize) || undefined : undefined),
  font: (st: CSSStyleDeclaration) => st.fontFamily.split(",")[0]?.trim().replace(/^["']|["']$/g, "") || undefined,
};

function styleOf(node: Node, root: Node): Style {
  const s: Style = {};
  const chain: HTMLElement[] = [];
  for (let n = node.parentElement; n && n !== root; n = n.parentElement) chain.push(n);
  // Per property: nearest data-* first (keeps tokens), else nearest inline style, never computed style.
  for (const k of ["color", "size", "font"] as const) {
    const d = chain.find((n) => n.dataset[k] !== undefined)?.dataset[k];
    const v = d !== undefined ? (k === "size" ? Number(d) : d) : chain.map((n) => fromStyle[k](n.style)).find((x) => x !== undefined);
    // A gradient colour rides in data-color as its JSON.
    const val = k === "color" && typeof v === "string" && v.startsWith("{") ? JSON.parse(v) : v;
    if (v !== undefined && v !== "" && !Number.isNaN(v)) (s as Record<string, unknown>)[k] = val;
  }
  // Nearest says it: an exact weight (data-weight, from the model), else CSS bold or <b>; pasted CSS weights only mean bold.
  for (const n of chain) {
    const d = n.dataset.weight, w = n.style.fontWeight;
    if (n.dataset.themeWeight !== undefined) break; // the theme's heading weight, drawn but not the run's
    if (d !== undefined) {
      const v = Number(d);
      if (Number.isInteger(v) && v >= 100 && v <= 900 && v % 100 === 0) s.weight = v;
      break;
    }
    if (w) { if (w === "bold" || w === "bolder" || Number(w) >= 600) s.bold = true; break; }
    if (n.tagName === "B" || n.tagName === "STRONG") { s.bold = true; break; }
  }
  const tracking = Number(chain.find((n) => n.dataset.tracking !== undefined)?.dataset.tracking);
  if (tracking && tracking >= -100 && tracking <= 300) s.tracking = tracking;
  const italic = (st: CSSStyleDeclaration) => (st.fontStyle ? st.fontStyle === "italic" || st.fontStyle === "oblique" : undefined);
  const under = (st: CSSStyleDeclaration) => {
    const d = st.textDecorationLine || st.textDecoration;
    return d ? d.includes("underline") : undefined;
  };
  if (flag(node, root, ["I", "EM"], italic)) s.italic = true;
  if (flag(node, root, ["U"], under)) s.underline = true;
  return s;
}

const same = (a: Style, b: Style) =>
  a.bold === b.bold && a.weight === b.weight && a.tracking === b.tracking && a.italic === b.italic && a.underline === b.underline && JSON.stringify(a.color) === JSON.stringify(b.color) && a.size === b.size && a.font === b.font;

/** Reads the editor DOM back: blocks and <br>/newlines break paragraphs, adjacent runs with one style merge. */
export function fromDom(root: HTMLElement): Paragraph[] {
  const out: Paragraph[] = [];
  let cur: Paragraph | null = null;
  const open = ({ align, lineHeight, list }: Block) => (cur ??= (out.push({ ...(align && { align }), ...(lineHeight !== undefined && { lineHeight }), ...(list && { list }), runs: [] }), out[out.length - 1]));
  const add = (text: string, style: Style, align: Block) => {
    const p = open(align);
    const last = p.runs[p.runs.length - 1];
    if (last && !last.field && same(last, style)) last.text += text;
    else p.runs.push({ text, ...style });
  };
  const walk = (node: Node, align: Block) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.textContent) return; // editing leaves empty text nodes behind
      const style = styleOf(node, root);
      (node.textContent ?? "").replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
        if (i) cur = null;
        add(line, style, align);
      });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.field === "slideNumber") {
      open(align).runs.push({ text: node.textContent ?? "", ...styleOf(node.firstChild ?? node, root), field: "slideNumber" });
      return;
    }
    if (node.tagName === "BR") {
      add("", styleOf(node, root), align);
      cur = null;
      return;
    }
    const block = BLOCKS.has(node.tagName);
    const before = out.length;
    if (block) {
      cur = null;
      const a = node.dataset.align ?? node.style.textAlign;
      if (ALIGNS.includes(a)) align = { ...align, align: a as Align };
      const lh = Number(node.dataset.lineHeight);
      if (node.dataset.lineHeight !== undefined && lh >= 0.8 && lh <= 2.5) align = { ...align, lineHeight: lh };
      const list = node.dataset.list;
      if (list === "bullet" || list === "dash" || list === "number") align = { ...align, list };
    }
    node.childNodes.forEach((c) => walk(c, align));
    if (!block) return;
    // A block that held nothing (not even a <br>) is still an empty paragraph.
    if (out.length === before) add("", {}, align);
    cur = null;
  };
  root.childNodes.forEach((c) => walk(c, {}));
  if (!out.length) out.push({ runs: [] });
  for (const p of out) {
    const runs = p.runs.filter((r) => r.text);
    p.runs = runs.length ? runs : [p.runs[0] ?? { text: "" }];
  }
  return out;
}

/** Replace a logical UTF-16 range without using the user's DOM selection or interpreting HTML. */
export function replaceTextRange(ps: Paragraph[], theme: Theme, start: number, end: number, text: string): Paragraph[] {
  const source = ps.length ? ps : [{ runs: [{ text: "" }] }];
  const locate = (offset: number) => {
    for (let i = 0; i < source.length; i++) {
      const length = source[i].runs.reduce((n, r) => n + r.text.length, 0);
      if (offset <= length || i === source.length - 1) return { i, offset: Math.min(offset, length) };
      offset -= length + 1;
    }
    return { i: 0, offset: 0 };
  };
  const a = locate(start), b = locate(end);
  const slice = (runs: Run[], from: number, to = Infinity) => {
    let offset = 0;
    return runs.flatMap(r => {
      const text = r.text.slice(Math.max(0, from - offset), Math.max(0, to - offset));
      offset += r.text.length;
      return text ? [{ ...r, text }] : [];
    });
  };
  let offset = 0;
  // Typed text takes the style at the caret, never a slide-number field's role.
  const { field: _f, ...style } = source[a.i].runs.find(r => (offset += r.text.length) >= a.offset) ?? source[a.i].runs[0] ?? { text: "" };
  const lines = text.split("\n");
  const inserted = lines.map((text, i): Paragraph => ({
    ...source[a.i],
    runs: [...(i === 0 ? slice(source[a.i].runs, 0, a.offset) : []), { ...style, text }, ...(i === lines.length - 1 ? slice(source[b.i].runs, b.offset) : [])],
  }));
  const node = document.createElement("div");
  node.append(toDom([...source.slice(0, a.i), ...inserted, ...source.slice(b.i + 1)], theme));
  return fromDom(node);
}

/** Puts a slide-number field at the caret (over a selected range) of the text being typed in, in the style there, as
 * one atom like the ones toDom makes. False when no text editor has a caret. `n` is the slide's number. */
export function insertSlideNumber(n: number): boolean {
  const root = document.activeElement as HTMLElement | null, sel = getSelection();
  if (!root?.isContentEditable || !sel?.rangeCount || !root.contains(sel.getRangeAt(0).startContainer)) return false;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const span = document.createElement("span");
  span.dataset.field = "slideNumber";
  span.contentEditable = "false";
  span.textContent = String(n);
  range.insertNode(span);
  range.setStartAfter(span);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  root.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
