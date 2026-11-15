import { toSvg } from "html-to-image";
import { resolveColor, SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";

export { nextFrame, withTimeout } from "../render/offscreen";

export type CaptureOpts = {
  hidden?: Set<string>; // element ids to leave out (a click state); omit to show everything
  pixelRatio?: number; // canvas = 1280×720 × pixelRatio
  format?: "png" | "jpeg";
  quality?: number; // jpeg only
};

// Base64 image (no data: prefix) of the slide at 1280×720 logical size, rendered off screen.
export const captureSlide = (slide: Slide, theme: Theme, opts: CaptureOpts = {}) =>
  withTimeout(capture(slide, theme, opts), 10_000, "capture timed out");

export const toBytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// html-to-image's toPng waits on a bare rAF (see nextFrame), so we only take its SVG and rasterize it ourselves.
const capture = (slide: Slide, theme: Theme, { hidden, pixelRatio = 1, format = "png", quality = 0.92 }: CaptureOpts) =>
  withOffscreenSlide(
    slide,
    theme,
    async (node) => {
      // Inline blob images before cloning: WebKit's SVG rasterizer cannot dereference blob URLs.
      await Promise.all(Array.from(node.querySelectorAll("img")).map(async (img) => {
        if (!img.src.startsWith("blob:")) return;
        const blob = await (await fetch(img.src)).blob();
        img.src = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        await img.decode();
      }));
      const svg = await toSvg(node, { width: SLIDE_W, height: SLIDE_H, cacheBust: true });
      const img = new Image();
      img.src = svg;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(SLIDE_W * pixelRatio);
      canvas.height = Math.round(SLIDE_H * pixelRatio);
      const ctx = canvas.getContext("2d")!;
      ctx.scale(pixelRatio, pixelRatio);
      // JPEG has no alpha: paint white, then the slide background (may be unknown or translucent), so nothing turns black.
      if (format === "jpeg") {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, SLIDE_W, SLIDE_H);
        ctx.fillStyle = resolveColor(theme, slide.background);
        ctx.fillRect(0, 0, SLIDE_W, SLIDE_H);
      }
      ctx.drawImage(img, 0, 0, SLIDE_W, SLIDE_H);
      const url = canvas.toDataURL(`image/${format}`, quality);
      return url.slice(url.indexOf(",") + 1);
    },
    hidden,
  );
