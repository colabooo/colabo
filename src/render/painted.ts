import { nextFrame, withTimeout } from "./offscreen";

export const loadImage = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

// Areas (node-relative, in whole canvas px at scale k, inside width×height) where a visible <img> shows, clipped by its
// crop wrapper and the node; `m` is how far past it the picture can still change pixels (its edge's anti-aliasing and
// any drop shadow on it or a wrapper).
export function imageAreas(node: HTMLElement, k: number, width: number, height: number) {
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
export async function drawingComplete(node: HTMLElement, img: HTMLImageElement, width: number, height: number, paint: (src: HTMLImageElement) => Uint8ClampedArray, svgWithout: (hide: (img: HTMLImageElement) => boolean) => Promise<string>, svgBoxes: () => Promise<string>, ms: number, cache = new Map<HTMLImageElement | null, Promise<HTMLImageElement>>()): Promise<boolean> {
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
export function textAreas(node: HTMLElement, k: number, width: number, height: number) {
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
export async function textPainted(img: HTMLImageElement, blank: HTMLImageElement, areas: { x: number; y: number; w: number; h: number; face: number }[], width: number, height: number): Promise<boolean> {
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
