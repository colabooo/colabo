import { toSvg } from "html-to-image";
import { SLIDE_H, SLIDE_W, type Slide, type Theme } from "../core/model";
import { withOffscreenSlide, withTimeout } from "../render/offscreen";

export { nextFrame, withTimeout } from "../render/offscreen";

// Base64 PNG (no data: prefix) of the slide at 1280×720, rendered off screen.
// hidden: element ids to leave out (a click state); omit to show everything.
export const captureSlide = (slide: Slide, theme: Theme, hidden?: Set<string>) =>
  withTimeout(capture(slide, theme, hidden), 10_000, "capture timed out");

// html-to-image's toPng waits on a bare rAF (see nextFrame), so we only take its SVG and rasterize it ourselves.
const capture = (slide: Slide, theme: Theme, hidden?: Set<string>) =>
  withOffscreenSlide(
    slide,
    theme,
    async (node) => {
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
    },
    hidden,
  );
