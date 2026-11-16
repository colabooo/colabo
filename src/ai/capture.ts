import { getFontEmbedCSS, toSvg } from "html-to-image";
import { getAsset } from "../core/assets";
import { resolveColor, SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { nextFrame, withOffscreenSlide, withTimeout } from "../render/offscreen";

export { nextFrame, withTimeout } from "../render/offscreen";

export type CaptureOpts = {
  hidden?: Set<string>; // element ids to leave out (a click state); omit to show everything
  pixelRatio?: number; // canvas = 1280×720 × pixelRatio
  format?: "png" | "jpeg";
  quality?: number; // jpeg only
  collect?: (slide: HTMLElement) => void; // reads the rendered slide once the image is taken; may change its DOM
};

// Base64 image (no data: prefix) of the slide at 1280×720 logical size, rendered off screen.
export const captureSlide = (slide: Slide, theme: Theme, opts: CaptureOpts = {}) =>
  withTimeout(capture(slide, theme, opts), 10_000, "capture timed out");

export const toBytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// html-to-image's toPng waits on a bare rAF (see nextFrame), so we only take its SVG and rasterize it ourselves.
const capture = (slide: Slide, theme: Theme, { hidden, pixelRatio = 1, format = "png", quality = 0.92, collect }: CaptureOpts) =>
  withOffscreenSlide(
    slide,
    theme,
    async (node) => {
      const image = await rasterize(node, SLIDE_W, SLIDE_H, pixelRatio, format, quality, format === "jpeg" ? resolveColor(theme, slide.background) : undefined);
      collect?.(node);
      return image;
    },
    hidden,
  );

// Web font embed CSS (the bundled Pretendard is ~2 MB of base64): html-to-image would re-read every
// stylesheet and rebuild it on each capture. Built once for all loaded font faces, as the app's body font
// already put Pretendard into every capture; rebuilt when the set of faces or stylesheets changes.
let fontCss: { key: string; css: Promise<string | undefined> } | null = null;
function fontEmbedCSS(): Promise<string | undefined> {
  const fonts = (document as { fonts?: Iterable<FontFace> }).fonts;
  const families = fonts && Symbol.iterator in fonts ? [...new Set(Array.from(fonts, (f) => f.family))] : [];
  if (!families.length) return Promise.resolve(undefined); // nothing known: html-to-image finds them itself
  const key = `${document.styleSheets.length}|${families.join("|")}`;
  if (fontCss?.key !== key) {
    // getFontEmbedCSS embeds the @font-face rules of the families its node uses; this probe uses them all.
    const probe = document.createElement("div");
    probe.style.fontFamily = families.map((f) => JSON.stringify(f.replace(/^["']|["']$/g, ""))).join(", ");
    const entry: NonNullable<typeof fontCss> = {
      key,
      css: getFontEmbedCSS(probe).catch(() => {
        if (fontCss === entry) fontCss = null; // try again next capture
        return undefined;
      }),
    };
    fontCss = entry;
  }
  return fontCss.css;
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

async function rasterize(node: HTMLElement, width: number, height: number, pixelRatio = 1, format: "png" | "jpeg" = "png", quality = 0.92, background?: string) {
  // Inline stored bytes: WebKit cannot rasterize blob URLs, and CSP blocks fetching them.
  await Promise.all(Array.from(node.querySelectorAll("img")).map(async (img) => {
    if (!img.src.startsWith("blob:")) return;
    img.src = await assetDataUrl(img.dataset.assetId ?? "");
    await img.decode();
  }));
  const fontEmbed = await fontEmbedCSS();
  const svg = await toSvg(node, { width, height, cacheBust: true, ...(fontEmbed !== undefined && { fontEmbedCSS: fontEmbed }), filter: node => !(node instanceof HTMLElement && node.hasAttribute("data-capture-exclude")) });
  const img = new Image();
  img.src = svg;
  await img.decode();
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

/** Visible webview content, in the same CSS-pixel coordinate system as pointer(). */
export function captureViewport(): Promise<{ image: string; width: number; height: number }> {
  const holder = document.createElement("div");
  holder.dataset.captureExclude = "";
  holder.style.cssText = "position:fixed;left:-20000px;top:0;transform:translateZ(0);pointer-events:none";
  document.body.append(holder);
  return withTimeout(captureApplication(holder), 10_000, "viewport capture timed out while loading fonts or images")
    .catch(error => { throw Error(`viewport capture failed: ${String(error instanceof Error ? error.message : error)}`); })
    .finally(() => holder.remove());
}

async function captureApplication(holder: HTMLElement) {
  const app = document.querySelector<HTMLElement>(".app");
  if (!app) throw Error("application root is unavailable");
  const width = innerWidth, height = innerHeight;
  if (!width || !height) throw Error("viewport is empty");
  await document.fonts.ready;
  await Promise.all(Array.from(app.querySelectorAll("img")).map(img => img.decode()));
  await nextFrame();
  if (!holder.isConnected) throw Error("capture was cancelled");
  // Work on a clone: embedding blob images must not change the live editor or its asset URLs.
  const clone = app.cloneNode(true) as HTMLElement;
  clone.style.cssText += `;position:relative;left:0;top:0;width:${width}px;height:${height}px;margin:0`;
  holder.style.width = `${width}px`; holder.style.height = `${height}px`;
  holder.append(clone);
  // html-to-image does not serialize scroll offsets; bake them into the clone's children.
  const originals = [app, ...app.querySelectorAll<HTMLElement>("*")];
  const copies = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
  originals.forEach((node, i) => {
    const copy = copies[i];
    if (node instanceof HTMLInputElement && copy instanceof HTMLInputElement) { copy.value = node.value; copy.checked = node.checked; }
    if (node instanceof HTMLTextAreaElement && copy instanceof HTMLTextAreaElement) copy.value = node.value;
    if (node instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) copy.value = node.value;
    // SVG foreignObject otherwise paints dormant overlay scrollbars that the webview hides.
    copy.style.scrollbarWidth = "none";
    if (!node.scrollTop && !node.scrollLeft) return;
    for (const child of copies[i].children) if (child instanceof HTMLElement) {
      const transform = getComputedStyle(child).transform;
      child.style.transform = `translate(${-node.scrollLeft}px, ${-node.scrollTop}px)${transform === "none" ? "" : ` ${transform}`}`;
    }
  });
  // The application's transparent panels show the body background in the live webview.
  return { image: await rasterize(clone, width, height, 1, "png", 0.92, getComputedStyle(document.body).backgroundColor), width, height };
}
