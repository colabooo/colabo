import type { Element, Slide, Theme } from "../core/model";
import { anchors, cellBox } from "../core/table";
import { leaves } from "../core/tree";
import { paragraphsToText } from "../core/text";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";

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
        const boxes=el.type === "table" ? anchors(el).map(({row,col,cell}) => ({id:`${el.id}:${row}:${col}`,ps:cell.paragraphs,h:cellBox(el,row,col).h-16,w:cellBox(el,row,col).w-16})) : [{id:el.id,ps:el.paragraphs??[],h:el.h,w:el.w}];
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
