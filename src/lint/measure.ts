import type { Element, Paragraph, Slide, Theme } from "../core/model";
import { anchors, cellBox, cellKey } from "../core/table";
import { leaves } from "../core/tree";
import { paragraphsToText } from "../core/text";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";
import { toDom } from "../render/paragraphDom";
import { CELL_PAD, CELL_RUN_SIZE, LINE_HEIGHT, shapeInset } from "../core/textLayout";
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
  probe.replaceChildren(toDom(ps, theme));
  return probe.getBoundingClientRect().height;
}

// Ids of elements whose laid-out text is taller than their box (by more than 1px).
// The text holder is a flex item with min-height:auto, so it never shrinks below its content.
// Its bounding rect height is that content height (fractional, unlike offsetHeight); rotation is
// dropped first because it changes the rect but not the layout.
export const measureOverflow = (slide: Slide, theme: Theme) => {
  const level = (el: Element): Element => (el.type === "group" ? { ...el, children: el.children.map(level) } : { ...el, rotation: 0 });
  const upright = { ...slide, elements: slide.elements.map(level) };
  return withTimeout(
    withOffscreenSlide(upright, theme, async (root) =>
      leaves(slide).flatMap((el) => {
        const pad = shapeInset(el);
        const boxes=el.type === "table" ? anchors(el).map(({row,col,cell}) => ({id:cellKey(el.id,row,col),ps:cell.paragraphs,h:cellBox(el,row,col).h-2*CELL_PAD,w:cellBox(el,row,col).w-2*CELL_PAD})) : [{id:el.id,ps:el.paragraphs??[],h:el.h-2*pad.y,w:el.w-2*pad.x}];
        return boxes.filter((b) => {
          if (!paragraphsToText(b.ps).trim()) return false;
          const node = root.querySelector<HTMLElement>(`[data-text-for="${CSS.escape(b.id)}"]`);
          return !!node && (node.getBoundingClientRect().height > b.h+1 || node.scrollWidth > b.w+1);
        }).map((b) => b.id);
      }),
    ),
    10_000,
    "measure timed out",
  );
};
