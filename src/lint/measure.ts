import type { Slide, Theme } from "../core/model";
import { paragraphsToText } from "../core/text";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";

// Ids of elements whose laid-out text is taller than their box (by more than 1px).
// The text holder is a flex item with min-height:auto, so it never shrinks below its content.
// Its bounding rect height is that content height (fractional, unlike offsetHeight); rotation is
// dropped first because it changes the rect but not the layout.
export const measureOverflow = (slide: Slide, theme: Theme) => {
  const upright = { ...slide, elements: slide.elements.map((el) => ({ ...el, rotation: 0 })) };
  return withTimeout(
    withOffscreenSlide(upright, theme, async (root) =>
      slide.elements
        .filter((el) => {
          if (!paragraphsToText(el.paragraphs ?? []).trim()) return false;
          const node = root.querySelector(`[data-text-for="${el.id}"]`);
          return !!node && node.getBoundingClientRect().height > el.h + 1;
        })
        .map((el) => el.id),
    ),
    10_000,
    "measure timed out",
  );
};
