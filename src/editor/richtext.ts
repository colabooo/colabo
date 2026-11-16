import { resolveColor, type Paragraph, type Run, type Theme } from "../core/model";

type Style = Omit<Run, "text">;
type Align = Paragraph["align"];

/** Editor DOM for paragraphs: a div per paragraph, a span per run. Spans keep the raw colour/size/font in data-*. */
export function toDom(ps: Paragraph[], theme: Theme): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const p of ps) {
    const block = document.createElement("div");
    // The block's size is its line strut, as SlideView's <p>: the largest run when every run has a size.
    // With an unsized run the editor's default (inherited) is already one of the run sizes, so no strut is taller.
    // fromDom reads sizes from the nearest span's data-size first, so this never becomes a run's size.
    if (p.runs.length && p.runs.every((r) => r.size !== undefined)) block.style.fontSize = `${Math.max(...p.runs.map((r) => r.size!))}px`;
    if (p.align) {
      block.dataset.align = p.align;
      block.style.textAlign = p.align;
    }
    const runs = p.runs.filter((r) => r.text);
    for (const r of runs.length ? runs : [p.runs[0] ?? { text: "" }]) {
      const span = document.createElement("span");
      if (r.color) {
        span.dataset.color = r.color;
        span.style.color = resolveColor(theme, r.color);
      }
      if (r.size !== undefined) {
        span.dataset.size = String(r.size);
        span.style.fontSize = `${r.size}px`;
      }
      if (r.font) {
        span.dataset.font = r.font;
        span.style.fontFamily = `${r.font}, sans-serif`;
      }
      if (r.bold) span.style.fontWeight = "700";
      if (r.italic) span.style.fontStyle = "italic";
      if (r.underline) span.style.textDecoration = "underline";
      span.append(r.text || document.createElement("br"));
      block.append(span);
    }
    frag.append(block);
  }
  return frag;
}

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
    if (v !== undefined && v !== "" && !Number.isNaN(v)) (s as Record<string, unknown>)[k] = v;
  }
  const weight = (st: CSSStyleDeclaration) => {
    const w = st.fontWeight;
    return w ? w === "bold" || w === "bolder" || Number(w) >= 600 : undefined;
  };
  const italic = (st: CSSStyleDeclaration) => (st.fontStyle ? st.fontStyle === "italic" || st.fontStyle === "oblique" : undefined);
  const under = (st: CSSStyleDeclaration) => {
    const d = st.textDecorationLine || st.textDecoration;
    return d ? d.includes("underline") : undefined;
  };
  if (flag(node, root, ["B", "STRONG"], weight)) s.bold = true;
  if (flag(node, root, ["I", "EM"], italic)) s.italic = true;
  if (flag(node, root, ["U"], under)) s.underline = true;
  return s;
}

const same = (a: Style, b: Style) =>
  a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color && a.size === b.size && a.font === b.font;

/** Reads the editor DOM back: blocks and <br>/newlines break paragraphs, adjacent runs with one style merge. */
export function fromDom(root: HTMLElement): Paragraph[] {
  const out: Paragraph[] = [];
  let cur: Paragraph | null = null;
  const open = (align: Align) => (cur ??= (out.push({ ...(align && { align }), runs: [] }), out[out.length - 1]));
  const add = (text: string, style: Style, align: Align) => {
    const p = open(align);
    const last = p.runs[p.runs.length - 1];
    if (last && same(last, style)) last.text += text;
    else p.runs.push({ text, ...style });
  };
  const walk = (node: Node, align: Align) => {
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
      if (ALIGNS.includes(a)) align = a as Align;
    }
    node.childNodes.forEach((c) => walk(c, align));
    if (!block) return;
    // A block that held nothing (not even a <br>) is still an empty paragraph.
    if (out.length === before) add("", {}, align);
    cur = null;
  };
  root.childNodes.forEach((c) => walk(c, undefined));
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
  const style = source[a.i].runs.find(r => (offset += r.text.length) >= a.offset) ?? source[a.i].runs[0] ?? { text: "" };
  const lines = text.split("\n");
  const inserted = lines.map((text, i): Paragraph => ({
    ...source[a.i],
    runs: [...(i === 0 ? slice(source[a.i].runs, 0, a.offset) : []), { ...style, text }, ...(i === lines.length - 1 ? slice(source[b.i].runs, b.offset) : [])],
  }));
  const node = document.createElement("div");
  node.append(toDom([...source.slice(0, a.i), ...inserted, ...source.slice(b.i + 1)], theme));
  return fromDom(node);
}
