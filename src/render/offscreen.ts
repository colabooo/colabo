import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { SlideView } from "./SlideView";

// WKWebView stops firing requestAnimationFrame while the window is hidden or minimized,
// so a frame wait alone can hang forever; the timer still fires there.
export const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, 50);
  });

export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)));
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Renders the slide at 1280×720 off screen, laid out and with fonts loaded, then hands fn the SlideView root.
export async function withOffscreenSlide<T>(slide: Slide, theme: Theme, fn: (root: HTMLElement) => Promise<T>, hidden?: Set<string>): Promise<T> {
  const box = document.createElement("div");
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none`;
  document.body.appendChild(box);
  const root = createRoot(box);
  try {
    flushSync(() => root.render(createElement(SlideView, { slide, theme, scale: 1, hidden })));
    await document.fonts.ready;
    await nextFrame();
    return await fn(box.firstElementChild as HTMLElement);
  } finally {
    root.unmount();
    box.remove();
  }
}
