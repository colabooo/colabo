import type { Element, Paragraph, Slide, Theme } from "../core/model";
import { anchors, cellBox, cellKey, cellStyle } from "../core/table";
import { leaves } from "../core/tree";
import { paragraphsToText } from "../core/text";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";
import { toDom } from "../render/paragraphDom";
import { CELL_RUN_SIZE, LINE_HEIGHT, shapeInset } from "../core/textLayout";
import { cssFamily } from "../fonts/registry";

let probe: HTMLDivElement | null = null;
// Height of cell text as a table cell lays it out (18px, line-height 1.2 unless a paragraph sets its own, wrapping as
// SlideView); the editor DOM sizes lines, weights and letter spacing as SlideView's paragraphs do. Synchronous, so a commit can grow rows in its own undo step;
// a font still loading measures with its fallback.
export function cellTextHeight(ps: Paragraph[], width: number, theme: Theme): number {
  if (!probe?.isConnected) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    Object.assign(probe.style, { position: "fixed", left: "-20000px", top: "0", visibility: "hidden", pointerEvents: "none", whiteSpace: "pre-wrap", overflowWrap: "anywhere", wordBreak: "keep-all", lineHeight: String(LINE_HEIGHT), fontSize: `${CELL_RUN_SIZE}px` });
    document.body.appendChild(probe);
  }
  probe.style.width = `${width}px`;
  probe.style.fontFamily = cssFamily(theme.fonts.body);
  probe.replaceChildren(toDom(ps, theme, CELL_RUN_SIZE));
  return probe.getBoundingClientRect().height;
}

// Ids of elements whose laid-out text is taller than their box (by more than 1px).
// The text holder is a flex item with min-height:auto, so it never shrinks below its content.
// Its bounding rect height is that content height (fractional, unlike offsetHeight); rotation is
// dropped first because it changes the rect but not the layout.
export const measureOverflow = (slide: Slide, theme: Theme) => measureText(slide, theme).then((r) => r.overflow);

const upright = (slide: Slide): Slide => {
  const level = (el: Element): Element => (el.type === "group" ? { ...el, children: el.children.map(level) } : { ...el, rotation: 0 });
  return { ...slide, elements: slide.elements.map(level) };
};
// Ids (element, or table cell key) among `els` whose laid-out text is taller or wider than its box.
const overflowIn = (root: HTMLElement, els: Element[]) => els.flatMap((el) => {
  const pad = shapeInset(el);
  const boxes=el.type === "table" ? anchors(el).map(({row,col,cell}) => { const p=cellStyle(el,row,col).pad, b=cellBox(el,row,col); return {id:cellKey(el.id,row,col),ps:cell.paragraphs,h:b.h-p.t-p.b,w:b.w-p.l-p.r}; }) : [{id:el.id,ps:el.paragraphs??[],h:el.h-2*pad.y,w:el.w-2*pad.x}];
  return boxes.filter((b) => {
    if (!paragraphsToText(b.ps).trim()) return false;
    const node = root.querySelector<HTMLElement>(`[data-text-for="${CSS.escape(b.id)}"]`);
    return !!node && (node.getBoundingClientRect().height > b.h+1 || node.scrollWidth > b.w+1);
  }).map((b) => b.id);
});

/** For an insert's measuring pass (ai/fit.ts): of the elements `ids` on `slide`, the ones whose text overflows (a table
 * when any cell does), and how many lines each text lays out in. Null when a face the text needs did not load (the
 * measure would be the fallback font's). */
export const measureFit = (slide: Slide, theme: Theme, ids: string[]): Promise<{ overflow: Set<string>; lines: Map<string, number>; orphans: Set<string> } | null> =>
  withTimeout(
    withOffscreenSlide(upright(slide), theme, async (root, loaded) => {
      if (!loaded) return null;
      const els = leaves(slide).filter((el) => ids.includes(el.id));
      const overflow = new Set(overflowIn(root, els).map((k) => k.split(":")[0]));
      const lines = new Map(els.flatMap((el) => {
        const node = root.querySelector<HTMLElement>(`[data-text-for="${CSS.escape(el.id)}"]`);
        if (!node || el.type === "table") return [];
        const n = [...node.children].reduce((sum, p) => {
          const cs = getComputedStyle(p), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
          return sum + Math.max(1, Math.round(p.getBoundingClientRect().height / lh));
        }, 0);
        return [[el.id, n] as const];
      }));
      const orphans = new Set(orphansIn(root, els));
      return { overflow, lines, orphans };
    }),
    10_000,
    "measure timed out",
  );

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
/** Whether a laid-out paragraph's last line wrapped and left one word (a Korean 어절: what lies between spaces) alone:
 * the top of the last character differs from the top of the character before the last space. Only the text after the
 * author's own last line break ("\n") counts: a line the author broke there is not an orphan, and its last 어절 must
 * have been carried down by the wrap from a line that starts after that break. Titles and statements only (Hangul, 32px
 * and up). */
export function lastWordAlone(p: HTMLElement): boolean {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  const text = nodes.map((n) => n.data).join("").trimEnd();
  const start = text.lastIndexOf("\n") + 1, space = text.lastIndexOf(" ");
  if (space <= start || !HANGUL.test(text.slice(start))) return false;
  const top = (i: number) => {
    let k = i;
    for (const n of nodes) {
      if (k < n.data.length) {
        const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1);
        // WebKit gives a character that starts a line a second, empty rect at the end of the line before (the wrap
        // point), and its bounding rect spans both: the character's own line is its rect with width (r1b: "오늘
        // 말씀드릴\n네 가지" read as an orphan in the app, not in Chrome).
        const own = [...r.getClientRects()].filter((x) => x.width > 0);
        return (own.at(-1) ?? r.getBoundingClientRect()).top;
      }
      k -= n.data.length;
    }
    return NaN;
  };
  const last = top(text.length - 1), before = top(space - 1);
  return Math.abs(last - before) > 2 && Math.abs(top(start) - last) > 2;
}

// Ids among `els` of display text (32px and up) whose laid-out paragraphs end in one Korean word alone (ko-orphan).
const orphansIn = (root: HTMLElement, els: Element[]) => els.filter((el) => (el.type === "text" || el.type === "shape") && (el.paragraphs ?? []).some((p) => p.runs.some((r) => (r.size ?? 24) >= 32)))
  .filter((el) => [...(root.querySelector(`[data-text-for="${CSS.escape(el.id)}"]`)?.children ?? [])].some((p) => lastWordAlone(p as HTMLElement)))
  .map((el) => el.id);

/** Overflowing text (by element or cell key) and Korean titles whose last line is one word (ko-orphan). */
export const measureText = (slide: Slide, theme: Theme): Promise<{ overflow: string[]; orphans: string[] }> => {
  return withTimeout(
    withOffscreenSlide(upright(slide), theme, async (root) => {
      const overflow = overflowIn(root, leaves(slide));
      const orphans = orphansIn(root, leaves(slide));
      return { overflow, orphans };
    }),
    10_000,
    "measure timed out",
  );
};
