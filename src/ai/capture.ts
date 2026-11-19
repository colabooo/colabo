import { nextFrame, withTimeout, loadFonts } from "../render/offscreen";
import { rasterize } from "../render/capture";

/** Visible webview content, in the same CSS-pixel coordinate system as pointer(). `chrome: false` leaves out the
 * canvas overlay (selection frames, hover outlines, guides, AI cursor), the pointer tool's cursor, the follow frame
 * and the picked outline of grid thumbnails. */
export function captureViewport({ chrome = true } = {}): Promise<{ image: string; width: number; height: number }> {
  const holder = document.createElement("div");
  holder.dataset.captureExclude = "";
  holder.style.cssText = "position:fixed;left:-20000px;top:0;transform:translateZ(0);pointer-events:none";
  document.body.append(holder);
  return withTimeout(captureApplication(holder, chrome), 10_000, "viewport capture timed out while loading fonts or images")
    .catch(error => { throw Error(`viewport capture failed: ${String(error instanceof Error ? error.message : error)}`); })
    .finally(() => holder.remove());
}

async function captureApplication(holder: HTMLElement, chrome: boolean) {
  const app = document.querySelector<HTMLElement>(".app");
  if (!app) throw Error("application root is unavailable");
  const width = innerWidth, height = innerHeight;
  if (!width || !height) throw Error("viewport is empty");
  await loadFonts(app);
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
  unscaleStageShadow(app, clone);
  if (!chrome) {
    clone.querySelectorAll(".overlay, .follow-frame, .ai-cursor-layer").forEach((n) => n.remove());
    clone.querySelectorAll(".grid-slide.picked").forEach((n) => n.classList.remove("picked"));
  }
  // The application's transparent panels show the body background in the live webview.
  return { image: await rasterize(clone, width, height, 1, "png", 0.92, getComputedStyle(document.body).backgroundColor), width, height };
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
