import { createElement } from "react";
import { getFontEmbedCSS, toSvg } from "html-to-image";
import { getAsset } from "../core/assets";
import { paintColor, SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { playStep, playTransition } from "../motion/play";
import { hiddenAt } from "../motion/timeline";
import { pageHidden, withOffscreen, withOffscreenSlide, withTimeout } from "./offscreen";
import { SlideView } from "./SlideView";
import { collectText, type TextLine } from "./textLayer";
import { loadImage, imageAreas, drawingComplete, textAreas, textPainted } from "./painted";

type CaptureOpts = {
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
export const captureTransition = (prev: Slide, next: Slide, theme: Theme, at: number) => transitionFrame(prev, next, theme, { at }, (root) => rasterize(root, SLIDE_W, SLIDE_H));
const transitionFrame = <T>(prev: Slide, next: Slide, theme: Theme, play: { at: number; full?: boolean }, draw: (root: HTMLElement) => Promise<T>) =>
  withTimeout(
    withOffscreen(
      createElement("div", { style: { position: "relative", width: SLIDE_W, height: SLIDE_H, overflow: "hidden" } },
        [prev, next].map((slide, i) =>
          createElement("div", { key: i, style: { position: "absolute", inset: 0 } },
            createElement(SlideView, { slide, theme, scale: 1, hidden: hiddenAt(slide, i ? -1 : Infinity) })))),
      async (root) => {
        const [from, to] = Array.from(root.children) as HTMLElement[];
        await playTransition({ from, to }, next.transition, prev, next, play);
        return draw(root);
      },
    ),
    10_000,
    "capture timed out",
  );

/** A frame of the deck played through, on a canvas of 1280×720 × `ratio`: click state `step` (0: on entering the slide);
 * with `ms` that far into the step's animations (the slide as the step before left it, they paused there); with `from`,
 * `at` (0–1) into the transition from that slide. The deck's own motion whatever this computer's reduced-motion setting:
 * the frames are for others. */
export type Frame = { slide: Slide; step: number; ms?: number } | { slide: Slide; from: Slide; at: number };
export function drawFrame(f: Frame, theme: Theme, ratio: number): Promise<HTMLCanvasElement> {
  const draw = (root: HTMLElement) => drawNode(root, SLIDE_W, SLIDE_H, ratio, paintColor(theme, f.slide.background));
  if ("from" in f) return transitionFrame(f.from, f.slide, theme, { at: f.at, full: true }, draw);
  const { slide, step, ms } = f;
  return withTimeout(
    withOffscreenSlide(slide, theme, async (root) => {
      if (ms !== undefined) await playStep(root, slide, step, { at: ms, full: true });
      return draw(root);
    }, hiddenAt(slide, ms === undefined ? step : step - 1)),
    10_000,
    "capture timed out",
  );
}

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

/** Runs `fn` with `els` hidden (their text, not their layout), then shows them again. */
async function withHidden<T>(els: Element[], fn: () => Promise<T>): Promise<T> {
  const was = els.map((e) => (e as HTMLElement).style.visibility);
  els.forEach((e) => ((e as HTMLElement).style.visibility = "hidden"));
  try { return await fn(); } finally { els.forEach((e, i) => ((e as HTMLElement).style.visibility = was[i])); }
}

const HIDDEN_CAPTURE =
  "window_hidden: the slide's images could not be drawn while the Colabo window is covered, minimized or the screen is locked; ask the user to bring the Colabo window to the front, then retry";
const INCOMPLETE_CAPTURE =
  "render_incomplete: the picture could not be drawn completely (an image or the background did not paint in time); nothing was returned rather than a wrong picture; retry, and if it persists save and restart Colabo";

// A second attempt draws from a new URL: WebKit's memory cache hands out one shared SVG image per identical data URL,
// whose painted state an earlier capture may have left incomplete. (Not every SVG: unique URLs fill the cache.)
let nonce = 0;
const fresh = (svg: string) => `${svg}${encodeURIComponent(`<!--${++nonce}-->`)}`;

/** Each picture as a data URL at the resolution the capture draws it at, its aspect kept (so object-fit and the crop
 * place it as before): a 3840 × 2880 photo in a 640 px half is drawn from about 1000 × 750. Every SVG a capture makes
 * (the drawing, its blanks and probes) embeds the picture and WebKit decodes it in each; at full size a few photos
 * took the web process past 1 GB, and under that memory pressure WebKit drew SVG images incompletely (r1 A13). */
const scaled = new Map<string, Promise<string>>();
async function atDrawnSize(node: HTMLElement, k: number) {
  for (const img of Array.from(node.querySelectorAll("img"))) {
    const r = img.getBoundingClientRect(), nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh || !r.width || !r.height || !img.src.startsWith("data:")) continue;
    const fit = getComputedStyle(img).objectFit, s = (fit === "contain" ? Math.min : Math.max)((r.width * k) / nw, (r.height * k) / nh);
    if (s > 0.8) continue; // close to its own size: keep the original bytes
    const w = Math.max(1, Math.ceil(nw * s)), h = Math.max(1, Math.ceil(nh * s)), key = `${img.dataset.assetId ?? img.src.slice(0, 200)}|${w}|${h}`;
    let url = scaled.get(key);
    if (!url) {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      // Photos stay JPEG; anything that may hold transparency stays PNG.
      url = Promise.resolve(c.toDataURL(/^data:image\/jpe?g/.test(img.src) ? "image/jpeg" : "image/png", 0.92));
      scaled.set(key, url);
      if (scaled.size > 64) scaled.delete(scaled.keys().next().value!);
    }
    img.src = await url;
    await img.decode();
  }
}

/** A canvas of the output size and a painter onto it: draws a source alone and returns its pixels. */
function painter(W: number, H: number) {
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const paint = (source: HTMLImageElement) => {
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(source, 0, 0, W, H);
    return ctx.getImageData(0, 0, W, H).data;
  };
  return { canvas, paint };
}

export async function rasterize(node: HTMLElement, width: number, height: number, pixelRatio = 1, format: "png" | "jpeg" = "png", quality = 0.92, background?: string, stage: (at: string) => void = () => {}) {
  // JPEG has no alpha: white, then the slide background (may be unknown or translucent), so nothing turns black.
  const out = await drawNode(node, width, height, pixelRatio, background ?? (format === "jpeg" ? "#fff" : undefined), stage);
  const url = out.toDataURL(`image/${format}`, quality);
  return url.slice(url.indexOf(",") + 1);
}

/** The node's picture on a canvas, over white and `background` when one is given. */
async function drawNode(node: HTMLElement, width: number, height: number, pixelRatio: number, background?: string, stage: (at: string) => void = () => {}): Promise<HTMLCanvasElement> {
  // Inline stored bytes: WebKit cannot rasterize blob URLs, and CSP blocks fetching them.
  await Promise.all(Array.from(node.querySelectorAll("img")).map(async (img) => {
    if (!img.src.startsWith("blob:")) return;
    img.src = await assetDataUrl(img.dataset.assetId ?? "");
    await img.decode();
  }));
  const W = Math.round(width * pixelRatio), H = Math.round(height * pixelRatio);
  await atDrawnSize(node, W / node.getBoundingClientRect().width);
  stage("embedding fonts");
  const fontEmbed = await fontEmbedCSS(node);
  stage("rasterizing");
  const keep = (n: Node) => !(n instanceof HTMLElement && n.hasAttribute("data-capture-exclude"));
  const options = { width, height, cacheBust: true, ...(fontEmbed !== undefined && { fontEmbedCSS: fontEmbed }), filter: keep };
  const text = textAreas(node, W / node.getBoundingClientRect().width, W, H);
  // The drawing and the same drawing with the text hidden: with or without some images, and with them as solid boxes.
  let attempt = 0;
  const svgOf = async (hideText: boolean, hide: (img: HTMLImageElement) => boolean = () => false) =>
    (attempt ? fresh : (x: string) => x)(await withHidden(hideText ? text.holders : [], () => toSvg(node, { ...options, filter: (n) => keep(n) && !(n instanceof HTMLImageElement && hide(n)) })));
  const boxes = (hideText: boolean) => async () => {
    const imgs = Array.from(node.querySelectorAll("img")), was = imgs.map((i) => i.style.background);
    imgs.forEach((i) => (i.style.background = "#f0f")); // a probe, never shown
    try { return await svgOf(hideText); } finally { imgs.forEach((i, k) => (i.style.background = was[k])); }
  };
  // Checked without any fill under it (coverage is part of the check); the output is that checked canvas copied over
  // the fill, never a new draw of the SVG.
  const checked = painter(W, H), scratch = painter(W, H);
  // A drawing that is not complete is drawn again from a new SVG once; still incomplete, the capture fails.
  for (; attempt < 2; attempt++) {
    const img = await loadImage(await svgOf(false)), blanks = new Map<HTMLImageElement | null, Promise<HTMLImageElement>>();
    if (!(await drawingComplete(node, img, W, H, checked.paint, (hide) => svgOf(false, hide), boxes(false), 3000, blanks))) continue;
    if (text.areas.length) {
      const blank = await loadImage(await svgOf(true));
      // Text over a picture is compared with a blank whose pictures are in too.
      const k = W / node.getBoundingClientRect().width, under = imageAreas(node, k, W, H).some((i) => text.areas.some((a) => a.x < i.x + i.w && i.x < a.x + a.w && a.y < i.y + i.h && i.y < a.y + a.h));
      if (under) await drawingComplete(node, blank, W, H, scratch.paint, (hide) => svgOf(true, hide), boxes(true), 3000);
      await textPainted(img, blank, text.areas, W, H);
      // The picture returned is a drawing checked whole after the text wait too (a passing drawing is left on the canvas).
      if (!(await drawingComplete(node, img, W, H, checked.paint, (hide) => svgOf(false, hide), boxes(false), 1500, blanks))) continue;
    }
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const ctx = out.getContext("2d")!;
    if (background !== undefined) {
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = background; ctx.fillRect(0, 0, W, H);
    }
    ctx.drawImage(checked.canvas, 0, 0);
    return out;
  }
  // WebKit may not paint images at all for a hidden page.
  throw Error(pageHidden() ? HIDDEN_CAPTURE : INCOMPLETE_CAPTURE);
}
