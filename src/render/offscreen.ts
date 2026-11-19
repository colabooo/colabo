import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { SlideView } from "./SlideView";

/** The window is covered, minimized or the screen is locked. WKWebView and WebView2 then stop firing
 * requestAnimationFrame and throttle timers (to a second, later a minute), so nothing may wait on either. */
export const pageHidden = () => globalThis.document?.visibilityState === "hidden";

// A message-port task is not throttled on a hidden page; it lets pending work (image decodes, layout) run.
const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => (port1.close(), resolve());
    port2.postMessage(null);
  });

/** Waits `ms` to pace something the user watches; ends at once on a hidden page, or when it turns hidden. */
export function pause(ms: number): Promise<void> {
  if (ms <= 0 || pageHidden()) return Promise.resolve();
  const doc = globalThis.document as Document | undefined; // absent in node tests
  return new Promise((resolve) => {
    const done = () => (clearTimeout(timer), doc?.removeEventListener("visibilitychange", done), resolve());
    const timer = setTimeout(done, ms);
    doc?.addEventListener("visibilitychange", done);
  });
}

// WKWebView stops firing requestAnimationFrame while the window is hidden or minimized,
// so a frame wait alone can hang forever; the timer still fires there while visible.
export const nextFrame = () =>
  pageHidden()
    ? nextTask()
    : new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
        void pause(50).then(resolve);
      });

export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)));
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Loads every font face the text under `root` asks for. Faces load only once text is laid out in them, so
 * `document.fonts.ready` alone can resolve before a face the new DOM needs has even started loading. The text goes
 * with each request: without it only the faces for a space load, and a later family in the stack (the Hangul face
 * of a Latin heading) would stay unloaded and its glyphs blank (font-display: block). */
export async function loadFonts(root: HTMLElement): Promise<boolean> {
  const fonts = document.fonts as FontFaceSet | undefined;
  if (!fonts?.load) return false;
  const want = new Map<string, Set<string>>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent?.trim()) continue;
    const s = getComputedStyle(el), key = `${s.fontStyle} ${s.fontWeight} 16px ${s.fontFamily}`;
    const chars = want.get(key) ?? new Set<string>();
    for (const c of n.textContent) chars.add(c);
    want.set(key, chars);
  }
  await Promise.all([...want].map(([f, chars]) => fonts.load(f, [...chars].join("")).catch(() => [])));
  // Whether every face the text needs is in (a face that failed to load leaves its text in a fallback).
  return [...want].every(([f, chars]) => { try { return fonts.check(f, [...chars].join("")); } catch { return false; } });
}

// Renders the slide at 1280×720 off screen, laid out and with fonts loaded, then hands fn the SlideView root.
export const withOffscreenSlide = <T>(slide: Slide, theme: Theme, fn: (root: HTMLElement, fontsLoaded: boolean) => Promise<T>, hidden?: Set<string>): Promise<T> =>
  withOffscreen(createElement(SlideView, { slide, theme, scale: 1, hidden }), fn);

// Renders `element` in a 1280×720 box off screen, laid out and with fonts loaded, then hands fn its root node.
export async function withOffscreen<T>(element: ReactElement, fn: (root: HTMLElement, fontsLoaded: boolean) => Promise<T>): Promise<T> {
  const box = document.createElement("div");
  box.style.cssText = `position:fixed;left:-20000px;top:0;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none`;
  document.body.appendChild(box);
  const root = createRoot(box);
  try {
    flushSync(() => root.render(element));
    const loaded = await loadFonts(box);
    await document.fonts.ready;
    await nextFrame();
    return await fn(box.firstElementChild as HTMLElement, loaded);
  } finally {
    root.unmount();
    box.remove();
  }
}
