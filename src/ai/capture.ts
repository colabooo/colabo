import { toSvg } from "html-to-image";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { SlideView } from "../render/SlideView";

// WKWebView stops firing requestAnimationFrame while the window is hidden or minimized,
// so a frame wait alone can hang forever; the timer still fires there. html-to-image's
// toPng also waits on a bare rAF, so we only take its SVG and rasterize it ourselves.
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

// Base64 PNG (no data: prefix) of the slide at 1280×720, rendered off screen.
export const captureSlide = (slide: Slide, theme: Theme) => withTimeout(capture(slide, theme), 10_000, "capture timed out");

async function capture(slide: Slide, theme: Theme): Promise<string> {
  const box = document.createElement("div");
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none`;
  document.body.appendChild(box);
  const root = createRoot(box);
  try {
    flushSync(() => root.render(createElement(SlideView, { slide, theme, scale: 1 })));
    await document.fonts.ready;
    await nextFrame();
    const node = box.firstElementChild as HTMLElement;
    const svg = await toSvg(node, { width: SLIDE_W, height: SLIDE_H, cacheBust: true });
    const img = new Image();
    img.src = svg;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = SLIDE_W;
    canvas.height = SLIDE_H;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
    const url = canvas.toDataURL("image/png");
    return url.slice(url.indexOf(",") + 1);
  } finally {
    root.unmount();
    box.remove();
  }
}
