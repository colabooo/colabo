import { createElement } from "react";
import { getFontEmbedCSS, toSvg } from "html-to-image";
import { getAsset } from "../core/assets";
import { paintColor, SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { playStep, playTransition } from "../motion/play";
import { hiddenAt } from "../motion/timeline";
import { nextFrame, pageHidden, withOffscreen, withOffscreenSlide, withTimeout } from "./offscreen";
import { SlideView } from "./SlideView";
import { collectText, type TextLine } from "./textLayer";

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

const loadImage = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

// Areas (node-relative, in whole canvas px at scale k, inside width×height) where a visible <img> shows, clipped by its
// crop wrapper and the node; `m` is how far past it the picture can still change pixels (its edge's anti-aliasing and
// any drop shadow on it or a wrapper).
function imageAreas(node: HTMLElement, k: number, width: number, height: number) {
  const root = node.getBoundingClientRect();
  return Array.from(node.querySelectorAll("img")).flatMap((img) => {
    let m = 2;
    for (let n: HTMLElement | null = img; n && n !== node.parentElement; n = n.parentElement) {
      const css = getComputedStyle(n);
      if (css.visibility === "hidden" || css.display === "none" || css.opacity === "0") return [];
      m += shadowReach(css.filter) * k;
    }
    const [a, b] = [img.getBoundingClientRect(), img.parentElement!.getBoundingClientRect()];
    const x = Math.max(0, Math.ceil((Math.max(a.left, b.left) - root.left) * k)), y = Math.max(0, Math.ceil((Math.max(a.top, b.top) - root.top) * k));
    const w = Math.min(width, Math.floor((Math.min(a.right, b.right) - root.left) * k)) - x, h = Math.min(height, Math.floor((Math.min(a.bottom, b.bottom) - root.top) * k)) - y;
    return w >= 1 && h >= 1 ? [{ img, x, y, w, h, m: Math.ceil(m) }] : [];
  });
}
/** How far a CSS filter's drop shadows reach past their element: every px length in it (offsets and blur; the colour,
 * rgba(…), has none), twice over. r1: matching up to the first ")" stopped inside rgba(…) and found no shadow at all. */
export const shadowReach = (filter: string) => (filter.includes("drop-shadow") ? 2 * (filter.match(/-?[\d.]+px/g) ?? []).reduce((t, v) => t + Math.abs(parseFloat(v)), 0) : 0);
type Box = { x: number; y: number; w: number; h: number };
type ImageArea = Box & { img: HTMLImageElement; m: number };

/** Whether drawing `p` covers every pixel at least as much as `q`, the same drawing without its images (alpha within
 * `tol`): drawing more can only add coverage, so a lower alpha anywhere means something under it was dropped (r1 A13:
 * a full-bleed photo and the slide background gone, leaving the scrim over nothing, which no area comparison saw). */
export function neverLessCovered(p: Uint8ClampedArray, q: Uint8ClampedArray, tol = 3): boolean {
  for (let i = 3; i < p.length; i += 4) if (p[i] < q[i] - tol) return false;
  return true;
}

/** Whether two RGBA drawings `width` px wide differ anywhere inside `a`. */
export function areaDiffers(p: Uint8ClampedArray, q: Uint8ClampedArray, width: number, a: Box): boolean {
  for (let y = a.y; y < a.y + a.h; y++) for (let i = (y * width + a.x) * 4, end = i + a.w * 4; i < end; i++) if (p[i] !== q[i]) return true;
  return false;
}
/** Whether two RGBA drawings `width`×`height` agree outside `skip` (each grown by its `m`): sampled every `stride`
 * px, a pixel agrees when no channel differs by more than `tol`; at most `share` of the samples may disagree. */
export function restAgrees(p: Uint8ClampedArray, q: Uint8ClampedArray, width: number, height: number, skip: (Box & { m: number })[], stride = 3, tol = 3, share = 0.0005): boolean {
  let n = 0, bad = 0;
  for (let y = 0; y < height; y += stride) {
    const rows = skip.filter((a) => y >= a.y - a.m && y < a.y + a.h + a.m);
    for (let x = 0; x < width; x += stride) {
      if (rows.some((a) => x >= a.x - a.m && x < a.x + a.w + a.m)) continue;
      const i = (y * width + x) * 4;
      n++;
      if (Math.abs(p[i] - q[i]) > tol || Math.abs(p[i + 1] - q[i + 1]) > tol || Math.abs(p[i + 2] - q[i + 2]) > tol || Math.abs(p[i + 3] - q[i + 3]) > tol) bad++;
    }
  }
  return bad <= n * share;
}

/** The root cause of renders that came back without their photo, or without the slide background (r1 A13): the paint
 * wait only asked whether each image area differed from the same area of the drawing without images. A drawing that
 * WebKit painted incompletely (under memory pressure it dropped the photo together with everything painted below it,
 * the slide background included) differs there too, so it passed; and the picture returned was a later, separate draw
 * of the SVG that had not been checked at all. Now the picture returned is the drawing checked, and the check is whole:
 * every image area differs from its blank (or the image is covered: drawn as a solid box it leaves its area as blank
 * too), and everywhere else the drawing agrees with the drawing without images, which has nothing that paints late but
 * text (and the wait covers text there too). `paint` draws a source onto the output canvas and returns its pixels.
 * True once a drawing passes (it is left on the output canvas); false at `ms`. Blanks: the drawing without any image,
 * and for an image overlapping another one the drawing without only that image (an already painted image underneath
 * would otherwise pass for the new one); re-read every frame, as they paint late too. */
async function drawingComplete(node: HTMLElement, img: HTMLImageElement, width: number, height: number, paint: (src: HTMLImageElement) => Uint8ClampedArray, svgWithout: (hide: (img: HTMLImageElement) => boolean) => Promise<string>, svgBoxes: () => Promise<string>, ms: number, cache = new Map<HTMLImageElement | null, Promise<HTMLImageElement>>()): Promise<boolean> {
  const areas: ImageArea[] = imageAreas(node, width / node.getBoundingClientRect().width, width, height);
  if (!areas.length) { paint(img); return true; }
  const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // Blanks are kept in `cache` (by the image left out; null: all), for a second check of the same drawing.
  const blank = (key: HTMLImageElement | null) => cache.get(key) ?? cache.set(key, svgWithout((n) => key === null || n === key).then(loadImage)).get(key)!;
  const none = blank(null);
  const pending = areas.map((a) => (areas.some((b) => b !== a && overlaps(a, b)) ? blank(a.img) : none));
  // The paint wait starts only once the blanks exist: cloning a whole window (a grid of slides) for them can take seconds.
  const blanks = await withTimeout(Promise.all([none, ...pending]), 5000, "blank capture timed out").catch(() => null);
  if (!blanks) return false;
  const [empty, ...own] = blanks;
  const start = performance.now(), until = start + ms;
  let covered: Set<number> | null = null;
  for (;;) {
    const data = new Map<HTMLImageElement, Uint8ClampedArray>();
    const read = (b: HTMLImageElement) => data.get(b) ?? data.set(b, paint(b)).get(b)!;
    for (const b of new Set(own)) read(b);
    read(empty);
    const real = paint(img);
    if (neverLessCovered(real, data.get(empty)!) && restAgrees(real, data.get(empty)!, width, height, areas) && areas.every((a, i) => covered?.has(i) || areaDiffers(real, data.get(own[i])!, width, a))) return true;
    if (performance.now() >= until) break;
    // An image still matching its blank after a while may be covered: drawn as a solid box, a covered one leaves its
    // area as blank too. Asked once.
    if (!covered && performance.now() - start > Math.min(1000, ms / 2)) {
      const boxes = await withTimeout(svgBoxes().then(loadImage), 5000, "box capture timed out").catch(() => null);
      const solid = boxes ? paint(boxes) : null;
      covered = new Set(areas.flatMap((a, i) => (solid && !areaDiffers(solid, read(own[i]), width, a) ? [i] : [])));
    }
    await nextFrame();
  }
  return false;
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
