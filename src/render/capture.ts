import { createElement } from "react";
import { getFontEmbedCSS, toSvg } from "html-to-image";
import { getAsset } from "../core/assets";
import { paintColor, SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { playTransition } from "../motion/play";
import { hiddenAt } from "../motion/timeline";
import { nextFrame, pageHidden, withOffscreen, withOffscreenSlide, withTimeout } from "./offscreen";
import { SlideView } from "./SlideView";
import { collectText, type TextLine } from "./textLayer";

export type CaptureOpts = {
  hidden?: Set<string>; // element ids to leave out (a click state); omit to show everything
  pixelRatio?: number; // canvas = 1280×720 × pixelRatio
  format?: "png" | "jpeg";
  quality?: number; // jpeg only
};

// Base64 image (no data: prefix) of the slide at 1280×720 logical size, rendered off screen.
export const captureSlide = (slide: Slide, theme: Theme, opts: CaptureOpts = {}) =>
  withTimeout(capture(slide, theme, opts, false).then((r) => r.image), 10_000, "capture timed out");

/** The slide image plus its visible text lines (slide px, see collectText), for a PDF text layer. Order: the image
 * is taken first, then the text is measured from the same rendered DOM (measuring briefly un-rotates elements).
 * A measuring failure leaves `text` empty and is returned as `textError`; the image still stands. */
export const captureSlideWithText = (slide: Slide, theme: Theme, opts: CaptureOpts = {}) =>
  withTimeout(capture(slide, theme, opts, true), 10_000, "capture timed out");

/** The frame `at` (0–1) of the transition into `next` from `prev`: the presenter's two layers (Presenter.tsx), `prev`
 * with every click done and `next` before its first, under the presenter's own animations, paused at that point. */
export const captureTransition = (prev: Slide, next: Slide, theme: Theme, at: number) =>
  withTimeout(
    withOffscreen(
      createElement("div", { style: { position: "relative", width: SLIDE_W, height: SLIDE_H, overflow: "hidden" } },
        [prev, next].map((slide, i) =>
          createElement("div", { key: i, style: { position: "absolute", inset: 0 } },
            createElement(SlideView, { slide, theme, scale: 1, hidden: hiddenAt(slide, i ? -1 : Infinity) })))),
      async (root) => {
        const [from, to] = Array.from(root.children) as HTMLElement[];
        await playTransition({ from, to }, next.transition, prev, next, { at });
        return rasterize(root, SLIDE_W, SLIDE_H);
      },
    ),
    10_000,
    "capture timed out",
  );

export const toBytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

type Captured = { image: string; text: TextLine[]; textError?: unknown };

// html-to-image's toPng waits on a bare rAF (see nextFrame), so we only take its SVG and rasterize it ourselves.
const capture = (slide: Slide, theme: Theme, { hidden, pixelRatio = 1, format = "png", quality = 0.92 }: CaptureOpts, withText: boolean) =>
  withOffscreenSlide(
    slide,
    theme,
    async (node): Promise<Captured> => {
      const image = await rasterize(node, SLIDE_W, SLIDE_H, pixelRatio, format, quality, format === "jpeg" ? paintColor(theme, slide.background) : undefined);
      if (!withText) return { image, text: [] };
      try {
        return { image, text: collectText(node) };
      } catch (textError) {
        return { image, text: [], textError };
      }
    },
    hidden,
  );

// Web font embed CSS (the bundled Pretendard is ~2 MB of base64): html-to-image would re-read every
// stylesheet and rebuild it on each capture. Built for the font families the captured node uses (their every face),
// cached per family set, so a Pretendard-only slide embeds Pretendard alone however many fonts the app bundles.
const fontCss = new Map<string, Promise<string | undefined>>();
function fontEmbedCSS(node: HTMLElement): Promise<string | undefined> {
  const fonts = (document as { fonts?: Iterable<FontFace> }).fonts;
  const declared = new Set(fonts && Symbol.iterator in fonts ? Array.from(fonts, (f) => f.family.replace(/^["']|["']$/g, "")) : []);
  if (!declared.size) return Promise.resolve(undefined); // nothing known: html-to-image finds them itself
  const families = [...usedFamilies(node)].filter((f) => declared.has(f)).sort();
  const key = `${document.styleSheets.length}|${families.join("|")}`;
  let css = fontCss.get(key);
  if (!css) {
    // getFontEmbedCSS embeds the @font-face rules of the families its node uses; this probe uses exactly these.
    const probe = document.createElement("div");
    probe.style.fontFamily = families.map((f) => JSON.stringify(f)).join(", ") || "serif";
    css = getFontEmbedCSS(probe).catch(() => {
      fontCss.delete(key); // try again next capture
      return undefined;
    });
    fontCss.set(key, css);
  }
  return css;
}

/** Font families named by the computed style of every element holding text under `node`. */
function usedFamilies(node: HTMLElement): Set<string> {
  const out = new Set<string>();
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent?.trim()) continue;
    for (const f of getComputedStyle(el).fontFamily.split(",")) out.add(f.trim().replace(/^["']|["']$/g, ""));
  }
  return out;
}

// Asset ids are content hashes, so an id's data URL never changes; entries for removed assets are dropped.
const dataUrls = new Map<string, Promise<string>>();
function assetDataUrl(id: string): Promise<string> {
  for (const k of dataUrls.keys()) if (!getAsset(k)) dataUrls.delete(k);
  const asset = getAsset(id);
  if (!asset) return Promise.reject(Error(`no image asset '${id}'`));
  let url = dataUrls.get(id);
  if (!url) {
    const blob = new Blob([new Uint8Array(asset.bytes)], { type: asset.mime });
    url = new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    dataUrls.set(id, url);
    url.catch(() => dataUrls.delete(id));
  }
  return url;
}

const loadImage = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

// Areas (node-relative, in whole canvas px at scale k, inside width×height) where a visible <img> shows, clipped by its crop wrapper and the node.
function imageAreas(node: HTMLElement, k: number, width: number, height: number) {
  const root = node.getBoundingClientRect();
  return Array.from(node.querySelectorAll("img")).flatMap((img) => {
    for (let n: HTMLElement | null = img; n && n !== node.parentElement; n = n.parentElement) {
      const css = getComputedStyle(n);
      if (css.visibility === "hidden" || css.display === "none" || css.opacity === "0") return [];
    }
    const [a, b] = [img.getBoundingClientRect(), img.parentElement!.getBoundingClientRect()];
    const x = Math.max(0, Math.ceil((Math.max(a.left, b.left) - root.left) * k)), y = Math.max(0, Math.ceil((Math.max(a.top, b.top) - root.top) * k));
    const w = Math.min(width, Math.floor((Math.min(a.right, b.right) - root.left) * k)) - x, h = Math.min(height, Math.floor((Math.min(a.bottom, b.bottom) - root.top) * k)) - y;
    return w >= 1 && h >= 1 ? [{ img, x, y, w, h }] : [];
  });
}

/** WebKit paints a foreignObject's images some time after the SVG itself decodes (about 20 ms for a small
 * image, 150 ms for 25 MB) and draws them blank until then, again for every new drawing size. So at the output
 * size, wait until every visible image area differs from the same area of its blank: the capture without any
 * images, or, for an image overlapping another one, the capture without only that image (an already painted
 * image underneath would otherwise pass for the new one). Blanks are re-read every frame, as their other images
 * paint late too. An image that matches what is behind it (or is covered) ends the wait at the timeout, which
 * still yields the right pixels.
 * ponytail: a fully covered image now always waits for the timeout, and a per-image blank whose other images are
 * still unpainted in that same frame can end the wait early; compare against painted blanks if either bites.
 * False when the wait ended without seeing every image painted. On a hidden page, where WebKit may never paint them,
 * an image still blank at the timeout is redrawn as a solid box (which paints at once): if that leaves its area as
 * blank too, the image is covered and the picture is right; else the image is shown but unpainted (false). */
async function imagesPainted(node: HTMLElement, img: HTMLImageElement, width: number, height: number, svgWithout: (hide: (img: HTMLImageElement) => boolean) => Promise<string>, svgBoxes: () => Promise<string>): Promise<boolean> {
  const areas = imageAreas(node, width / node.getBoundingClientRect().width, width, height);
  if (!areas.length) return true;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const read = (source: HTMLImageElement, which: number[]) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return which.map((i) => { const { x, y, w, h } = areas[i]; return ctx.getImageData(x, y, w, h).data; });
  };
  type Area = (typeof areas)[number];
  const overlaps = (a: Area, b: Area) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  let shared: Promise<HTMLImageElement> | undefined;
  const pending = areas.map((a) => areas.some((b) => b !== a && overlaps(a, b))
    ? svgWithout((n) => n === a.img).then(loadImage)
    : (shared ??= svgWithout(() => true).then(loadImage)));
  // A blank that fails or takes too long ends the wait; the capture goes on as at the timeout. The paint wait starts
  // only once the blanks exist: cloning a whole window (a grid of slides) for them can take seconds.
  const blanks = await withTimeout(Promise.all(pending), 5000, "blank capture timed out").catch(() => null);
  if (!blanks) return false;
  const until = performance.now() + 3000;
  const groups = new Map<HTMLImageElement, number[]>(); // each blank → the areas compared against it
  blanks.forEach((b, i) => groups.set(b, [...(groups.get(b) ?? []), i]));
  const all = areas.map((_, i) => i);
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.some((v, i) => v !== b[i]);
  let real = read(img, all);
  while (performance.now() < until) {
    real = read(img, all);
    if ([...groups].every(([b, which]) => read(b, which).every((d, j) => differs(real[which[j]], d)))) return true;
    await nextFrame();
  }
  if (!pageHidden()) return false;
  const boxes = await withTimeout(svgBoxes().then(loadImage), 5000, "box capture timed out").catch(() => null);
  if (!boxes) return false;
  const solid = read(boxes, all);
  return all.every((i) => { const [blank] = read(blanks[i], [i]); return differs(real[i], blank) || !differs(solid[i], blank); });
}

/** Elements holding visible text under `node` (HTML and SVG text), and the areas their lines cover (node-relative,
 * whole canvas px at scale k, inside width×height). */
function textAreas(node: HTMLElement, k: number, width: number, height: number) {
  const root = node.getBoundingClientRect(), holders = new Set<Element>();
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  // Ink only (an empty paragraph holds a zero-width space), and not a form control's own text (an option or a
  // textarea is drawn by the control, which hiding the node does not change).
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if (n.parentElement && /[^\s\u200b]/.test(n.textContent ?? "") && !n.parentElement.closest("select, option, textarea, button, input")) holders.add(n.parentElement);
  // Where an element can show: null when it is hidden or left out of the capture, else the box its ancestors clip it to.
  const clipOf = (el: Element) => {
    let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    for (let n: Element | null = el; n && n !== node.parentElement; n = n.parentElement) {
      const css = getComputedStyle(n);
      if (css.visibility === "hidden" || css.display === "none" || css.opacity === "0" || n.hasAttribute("data-capture-exclude")) return null;
      if (n !== el && (css.overflowX !== "visible" || css.overflowY !== "visible")) {
        const b = n.getBoundingClientRect();
        clip = { left: Math.max(clip.left, b.left), top: Math.max(clip.top, b.top), right: Math.min(clip.right, b.right), bottom: Math.min(clip.bottom, b.bottom) };
      }
    }
    return clip;
  };
  // Each area's face (style, weight, family stack): a face is in once any of its text shows.
  const faces: string[] = [];
  const faceOf = (el: Element) => { const css = getComputedStyle(el), k = `${css.fontStyle} ${css.fontWeight} ${css.fontFamily}`; const i = faces.indexOf(k); return i < 0 ? faces.push(k) - 1 : i; };
  const areas = [...holders].flatMap((el) => {
    const c = clipOf(el);
    if (!c) return [];
    const face = faceOf(el);
    return Array.from(el.getClientRects()).flatMap((r) => {
      const x = Math.max(0, Math.ceil((Math.max(r.left, c.left) - root.left) * k)), y = Math.max(0, Math.ceil((Math.max(r.top, c.top) - root.top) * k));
      const w = Math.min(width, Math.floor((Math.min(r.right, c.right) - root.left) * k)) - x, h = Math.min(height, Math.floor((Math.min(r.bottom, c.bottom) - root.top) * k)) - y;
      return w >= 1 && h >= 1 ? [{ x, y, w, h, face }] : [];
    });
  });
  return { holders: [...holders], areas };
}

/** The root cause of captures with blank text: an SVG image loads the @font-face data URLs of its own document after
 * img.decode() resolves, and draws text in a face it has not loaded yet as nothing (font-display: block). Whether a
 * capture's first draw already has them depended on WebKit's memory cache still holding the decoded face from an
 * earlier image, which no wait or "same fonts as last time" guess can know. So, as for images: wait until, for every
 * face, some text area in it differs from the same area of the drawing with the text hidden (re-read each frame, as
 * the image repaints once its faces are in). A face loads whole, so covered text in a face shown elsewhere does not
 * hold the wait; a face whose every line is covered or matches what is behind it ends it at the timeout, which still
 * yields the right pixels. False when the wait ended without seeing every face painted. */
async function textPainted(img: HTMLImageElement, blank: HTMLImageElement, areas: { x: number; y: number; w: number; h: number; face: number }[], width: number, height: number): Promise<boolean> {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const read = (source: HTMLImageElement) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return areas.map(({ x, y, w, h }) => ctx.getImageData(x, y, w, h).data);
  };
  return untilEveryFaceDiffers(() => [read(img), read(blank)], areas.map((a) => a.face), 2000);
}

/** Re-reads both drawings each frame until, for every face, some area of the first in that face differs from the same
 * area of the second; false at the timeout. */
export async function untilEveryFaceDiffers(read: () => [Uint8ClampedArray[], Uint8ClampedArray[]], faces: number[], ms: number, frame = nextFrame): Promise<boolean> {
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.some((v, i) => v !== b[i]);
  const all = new Set(faces);
  for (const until = performance.now() + ms; performance.now() < until; await frame()) {
    const [real, none] = read(), shown = new Set(faces.filter((_, i) => differs(real[i], none[i])));
    if (shown.size === all.size) return true;
  }
  return false;
}

/** Runs `fn` with `els` hidden (their text, not their layout), then shows them again. */
async function withHidden<T>(els: Element[], fn: () => Promise<T>): Promise<T> {
  const was = els.map((e) => (e as HTMLElement).style.visibility);
  els.forEach((e) => ((e as HTMLElement).style.visibility = "hidden"));
  try { return await fn(); } finally { els.forEach((e, i) => ((e as HTMLElement).style.visibility = was[i])); }
}

export const HIDDEN_CAPTURE =
  "window_hidden: the slide's images could not be drawn while the Colabo window is covered, minimized or the screen is locked; ask the user to bring the Colabo window to the front, then retry";

export async function rasterize(node: HTMLElement, width: number, height: number, pixelRatio = 1, format: "png" | "jpeg" = "png", quality = 0.92, background?: string) {
  // Inline stored bytes: WebKit cannot rasterize blob URLs, and CSP blocks fetching them.
  await Promise.all(Array.from(node.querySelectorAll("img")).map(async (img) => {
    if (!img.src.startsWith("blob:")) return;
    img.src = await assetDataUrl(img.dataset.assetId ?? "");
    await img.decode();
  }));
  const fontEmbed = await fontEmbedCSS(node);
  const keep = (n: Node) => !(n instanceof HTMLElement && n.hasAttribute("data-capture-exclude"));
  const options = { width, height, cacheBust: true, ...(fontEmbed !== undefined && { fontEmbedCSS: fontEmbed }), filter: keep };
  const svg = await toSvg(node, options);
  const img = await loadImage(svg);
  const W = Math.round(width * pixelRatio), H = Math.round(height * pixelRatio);
  const text = textAreas(node, W / node.getBoundingClientRect().width, W, H);
  // The drawing and the same drawing with the text hidden: with or without some images, and with them as solid boxes.
  const svgOf = (hideText: boolean, hide: (img: HTMLImageElement) => boolean = () => false) =>
    withHidden(hideText ? text.holders : [], () => toSvg(node, { ...options, filter: (n) => keep(n) && !(n instanceof HTMLImageElement && hide(n)) }));
  const boxes = (hideText: boolean) => async () => {
    const imgs = Array.from(node.querySelectorAll("img")), was = imgs.map((i) => i.style.background);
    imgs.forEach((i) => (i.style.background = "#f0f")); // a probe, never shown
    try { return await svgOf(hideText); } finally { imgs.forEach((i, k) => (i.style.background = was[k])); }
  };
  const painted = await imagesPainted(node, img, W, H, (hide) => svgOf(false, hide), boxes(false));
  // WebKit may not paint them at all for a hidden page: fail rather than return a picture with blank images.
  if (!painted && pageHidden()) throw Error(HIDDEN_CAPTURE);
  if (text.areas.length) {
    const blank = await loadImage(await svgOf(true));
    // Text over a picture is compared with a blank whose pictures are in too.
    const k = W / node.getBoundingClientRect().width, under = imageAreas(node, k, W, H).some((i) => text.areas.some((a) => a.x < i.x + i.w && i.x < a.x + a.w && a.y < i.y + i.h && i.y < a.y + a.h));
    if (under) await imagesPainted(node, blank, W, H, (hide) => svgOf(true, hide), boxes(true));
    await textPainted(img, blank, text.areas, W, H);
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(pixelRatio, pixelRatio);
  // JPEG has no alpha: paint white, then the slide background (may be unknown or translucent), so nothing turns black.
  if (format === "jpeg" || background !== undefined) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = background ?? "#fff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  const url = canvas.toDataURL(`image/${format}`, quality);
  return url.slice(url.indexOf(",") + 1);
}
