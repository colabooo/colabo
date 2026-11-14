import { toPng } from "html-to-image";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { SlideView } from "../render/SlideView";

// Base64 PNG (no data: prefix) of the slide at 1280×720, rendered off screen.
export async function captureSlide(slide: Slide, theme: Theme): Promise<string> {
  const box = document.createElement("div");
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none`;
  document.body.appendChild(box);
  const root = createRoot(box);
  try {
    flushSync(() => root.render(createElement(SlideView, { slide, theme, scale: 1 })));
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    const node = box.firstElementChild as HTMLElement;
    const opts = { width: SLIDE_W, height: SLIDE_H, pixelRatio: 1, cacheBust: true };
    const url = await toPng(node, opts);
    return url.slice(url.indexOf(",") + 1);
  } finally {
    root.unmount();
    box.remove();
  }
}
