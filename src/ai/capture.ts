import { nextFrame, withTimeout, loadFonts } from "../render/offscreen";
import { rasterize } from "../render/capture";
import { errorMessage } from "../i18n";

/** How long a viewport capture may take before it is called hung (r4 D: at 10 s it cut off captures that were only
 * slow: the drawing checks in render/capture's rasterize wait up to 3 + 2 + 1.5 s, twice, for an image-heavy page, and
 * in a long session the web process draws its SVGs slowly; `npm run smoke` then failed at a screenshot after other
 * runs and passed on a fresh app). Well under the bridge's own 120 s (shared/contract.json bridgeTimeoutSecs). */
export const VIEWPORT_TIMEOUT = 30_000;
/** Visible webview content, in the same CSS-pixel coordinate system as pointer(). `chrome: false` leaves out the
 * canvas overlay (selection frames, hover outlines, guides, AI cursor), the pointer tool's cursor, the follow frame
 * and the picked outline of grid thumbnails. */
export function captureViewport({ chrome = true } = {}): Promise<{ image: string; width: number; height: number }> {
  const holder = document.createElement("div");
  holder.dataset.captureExclude = "";
  holder.style.cssText = "position:fixed;left:-20000px;top:0;transform:translateZ(0);pointer-events:none";
  document.body.append(holder);
  const stage = { at: "loading fonts", t0: Date.now(), marks: [] as string[] };
  return withTimeout(captureApplication(holder, chrome, stage), VIEWPORT_TIMEOUT, "viewport capture timed out")
    .catch(error => { throw Error(`viewport capture failed: ${errorMessage(error)}${/timed out/.test(String(error)) ? ` while ${stage.at} (${stage.marks.join(", ")})` : ""}`); })
    .finally(() => holder.remove());
}

type Stage = { at: string; t0: number; marks: string[] };
const mark = (s: Stage | undefined, next: string) => { if (s) { s.marks.push(`${s.at} ${Date.now() - s.t0}ms`); s.at = next; s.t0 = Date.now(); } };
async function captureApplication(holder: HTMLElement, chrome: boolean, stage?: Stage) {
  const app = document.querySelector<HTMLElement>(".app");
  if (!app) throw Error("application root is unavailable");
  const width = innerWidth, height = innerHeight;
  if (!width || !height) throw Error("viewport is empty");
  await loadFonts(app);
  await document.fonts.ready;
  mark(stage, "decoding images");
  await Promise.all(Array.from(app.querySelectorAll("img")).map(img => img.decode()));
  await nextFrame();
  mark(stage, "cloning the page");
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
    if (node instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) {
      copy.value = node.value;
      // html-to-image marks the chosen option only among the select's direct children, so one in an optgroup is lost.
      for (const o of copy.querySelectorAll("option")) o.toggleAttribute("selected", o.value === node.value);
    }
    // SVG foreignObject otherwise paints dormant overlay scrollbars that the webview hides.
    copy.style.scrollbarWidth = "none";
    if (!node.scrollTop && !node.scrollLeft) return;
    for (const child of copies[i].children) if (child instanceof HTMLElement) {
      const transform = getComputedStyle(child).transform;
      child.style.transform = `translate(${-node.scrollLeft}px, ${-node.scrollTop}px)${transform === "none" ? "" : ` ${transform}`}`;
    }
  });
  pruneHidden(app, clone, width, height);
  unscaleStageShadow(app, clone);
  if (!chrome) {
    clone.querySelectorAll(".overlay, .follow-frame, .ai-cursor-layer").forEach((n) => n.remove());
    clone.querySelectorAll(".grid-slide.picked").forEach((n) => n.classList.remove("picked"));
  }
  mark(stage, "drawing it");
  // The application's transparent panels show the body background in the live webview.
  return { image: await rasterize(clone, width, height, 1, "png", 0.92, getComputedStyle(document.body).backgroundColor, (at) => mark(stage, at)), width, height };
}

/** Elements of the clone that nothing of shows (outside the viewport, or scrolled out of a container that clips them:
 * the slide list's and the components popover's thumbnails past their scroll) keep their box but lose their content and
 * are hidden: the drawing serializes every node it keeps, so a popover of fifty thumbnails took most of a capture's
 * 10 s budget in a long session and the capture timed out (r4: `npm run smoke` failing at its screenshots after other
 * runs). Copies line up with originals in document order (the clone is made before anything is added). */
function pruneHidden(app: HTMLElement, clone: HTMLElement, width: number, height: number) {
  const originals = [app, ...app.querySelectorAll<HTMLElement>("*")], copies = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
  const at = new Map(originals.map((n, i) => [n, copies[i]] as const));
  type Box = { l: number; t: number; r: number; b: number };
  const meet = (a: Box, b: DOMRect | Box) => { const l = Math.max(a.l, "left" in b ? b.left : b.l), t = Math.max(a.t, "top" in b ? b.top : b.t), r = Math.min(a.r, "right" in b ? b.right : b.r), bb = Math.min(a.b, "bottom" in b ? b.bottom : b.b); return { l, t, r, b: bb }; };
  const walk = (node: HTMLElement, clip: Box) => {
    for (const child of node.children) {
      if (!(child instanceof HTMLElement)) continue;
      const r = child.getBoundingClientRect(), shown = meet(clip, r);
      const copy = at.get(child);
      if (!copy) continue;
      // A fixed or absolutely placed layer may draw outside its parent's clip: only boxes with size are judged.
      if (r.width > 0 && r.height > 0 && (shown.r <= shown.l || shown.b <= shown.t) && getComputedStyle(child).position !== "fixed") {
        copy.replaceChildren();
        copy.style.visibility = "hidden";
        continue;
      }
      const ov = getComputedStyle(child);
      walk(child, ov.overflowX !== "visible" || ov.overflowY !== "visible" ? meet(clip, r) : clip);
    }
  };
  walk(app, { l: 0, t: 0, r: width, b: height });
}

/** WebKit rasterizes a blurred box-shadow inside a scaled element wrongly in an SVG image (as html-to-image makes):
 * a hard dark band along the left of the zoomed slide and no shadow on its right. So the clone draws the stage's
 * shadow, scaled to screen px, from an unscaled box at the same place under the canvas plane. */
function unscaleStageShadow(app: HTMLElement, clone: HTMLElement) {
  const stage = app.querySelector<HTMLElement>(".canvas .stage"), copy = clone.querySelector<HTMLElement>(".canvas .stage");
  const canvas = stage?.closest<HTMLElement>(".canvas"), plane = copy?.closest<HTMLElement>(".plane");
  if (!stage || !copy || !canvas || !plane || !stage.offsetWidth) return;
  const r = stage.getBoundingClientRect(), c = canvas.getBoundingClientRect(), k = r.width / stage.offsetWidth;
  const box = document.createElement("div");
  box.style.cssText = `position:absolute;left:${r.left - c.left - canvas.clientLeft}px;top:${r.top - c.top - canvas.clientTop}px;width:${r.width}px;height:${r.height}px;pointer-events:none`;
  box.style.boxShadow = getComputedStyle(stage).boxShadow.replace(/(-?[\d.]+)px/g, (_, n: string) => `${+(Number(n) * k).toFixed(2)}px`);
  copy.style.boxShadow = "none";
  plane.before(box);
}
