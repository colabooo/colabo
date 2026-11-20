// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { SlideView } from "../render/SlideView";
import { afterEach, expect, it, vi } from "vitest";
import { captureSlide, captureSlideWithText, toBytes } from "../render/capture";
import { nextFrame, pause, withTimeout } from "../render/offscreen";
import * as textLayer from "../render/textLayer";
import { captureViewport } from "./capture";

vi.mock("../render/textLayer", { spy: true });

afterEach(() => {
  document.body.replaceChildren();
  clearAssets();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("nextFrame resolves even when requestAnimationFrame never fires (hidden window)", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", () => 0);
  let done = false;
  void nextFrame().then(() => (done = true));
  await vi.advanceTimersByTimeAsync(49);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toBe(true);
});

const hide = (state: "hidden" | "visible") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};

it("nextFrame on a hidden page needs neither a frame nor a timer (both are suspended or throttled there)", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", () => 0);
  hide("hidden");
  try {
    await expect(nextFrame()).resolves.toBeUndefined(); // no timer advanced
  } finally { hide("visible"); }
});

it("pause waits its time while visible and ends at once when the page is or becomes hidden", async () => {
  vi.useFakeTimers();
  let done = false;
  void pause(250).then(() => (done = true));
  await vi.advanceTimersByTimeAsync(249);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(done).toBe(true);
  done = false;
  void pause(250).then(() => (done = true));
  await vi.advanceTimersByTimeAsync(10);
  hide("hidden");
  try {
    await Promise.resolve();
    expect(done).toBe(true);
    await expect(pause(250)).resolves.toBeUndefined(); // no timer advanced
  } finally { hide("visible"); }
});

it("withTimeout rejects a promise that never settles", async () => {
  vi.useFakeTimers();
  const p = withTimeout(new Promise(() => {}), 10_000, "capture timed out");
  const check = expect(p).rejects.toThrow("capture timed out");
  await vi.advanceTimersByTimeAsync(10_000);
  await check;
});

it("withTimeout passes a result through", async () => {
  await expect(withTimeout(Promise.resolve(7), 10_000, "x")).resolves.toBe(7);
});

it("toBytes decodes base64 into bytes", () => {
  expect(toBytes("AAH/")).toEqual(new Uint8Array([0, 1, 255]));
});


import * as htmlToImage from "html-to-image";
vi.mock("html-to-image", { spy: true });
const captureMocks = () => {
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
  vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue();
  const drawImage = vi.fn(), scale = vi.fn(), fillRect = vi.fn();
  const getImageData = (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage, scale, fillRect, clearRect: vi.fn(), getImageData } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,cGl4ZWxz");
  vi.spyOn(htmlToImage, "toSvg").mockResolvedValue("data:image/svg+xml,<svg/>");
  return { drawImage, scale, fillRect };
};
it("captures only the app at viewport CSS size, including the Agent cursor and panels", async () => {
  const { drawImage, scale, fillRect } = captureMocks();
  document.body.innerHTML = '<div class="app"><aside>Inspector</aside><div class="ai-cursor">Agent</div></div><div>offscreen slide</div>';
  const app = document.querySelector(".app")!;
  const result = await captureViewport();
  expect(result).toEqual({ image: "cGl4ZWxz", width: innerWidth, height: innerHeight });
  const [node, opts] = vi.mocked(htmlToImage.toSvg).mock.calls[0];
  expect(node).not.toBe(app); expect(node.textContent).toBe("InspectorAgent");
  expect(opts).toMatchObject({ width: innerWidth, height: innerHeight });
  expect(scale).not.toHaveBeenCalled(); // drawn at the output size
  expect(fillRect).toHaveBeenCalledWith(0, 0, innerWidth, innerHeight);
  expect(drawImage).toHaveBeenCalledWith(expect.any(Image), 0, 0, innerWidth, innerHeight);
  expect(document.querySelector("[data-capture-exclude]")).toBeNull(); expect(app.isConnected).toBe(true);
});
it("chrome: false leaves out selection frames, the AI cursor, the follow frame and the picked thumbnail outline, not the live editor's", async () => {
  captureMocks();
  // The pointer tool's cursor lives in its own viewport layer; the follow frame rings the canvas while the agent works.
  document.body.innerHTML = '<div class="app"><div class="grid-slide picked">thumb</div><div class="overlay"><div class="sel"></div><div class="ai-cursor">Agent</div></div><div class="follow-frame">Following</div><div class="ai-cursor-layer"><div class="ai-cursor">Agent</div></div></div>';
  await captureViewport({ chrome: false });
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect(node.querySelector(".overlay, .follow-frame, .ai-cursor-layer")).toBeNull();
  expect(node.querySelector(".grid-slide")!.className).toBe("grid-slide");
  expect(document.querySelector(".overlay .sel")).not.toBeNull();
  expect(document.querySelector(".grid-slide")!.className).toBe("grid-slide picked");
});
it("reports asset decode failures and cleans up transient nodes", async () => {
  captureMocks(); document.body.innerHTML = '<div class="app"><img src="missing.png" /></div>';
  vi.mocked(HTMLImageElement.prototype.decode).mockRejectedValue(Error("broken image"));
  await expect(captureViewport()).rejects.toThrow("viewport capture failed: broken image");
  expect(document.querySelector("[data-capture-exclude]")).toBeNull();
});
it("cleans the clone even when rasterization times out", async () => {
  captureMocks(); vi.useFakeTimers(); document.body.innerHTML = '<div class="app">editor</div>';
  vi.mocked(htmlToImage.toSvg).mockReturnValue(new Promise(() => {}));
  const result = expect(captureViewport()).rejects.toThrow("viewport capture timed out");
  await vi.advanceTimersByTimeAsync((await import("./capture")).VIEWPORT_TIMEOUT); await result;
  expect(document.querySelector("[data-capture-exclude]")).toBeNull();
});

it("preserves scrolled panel content in the rasterization clone", async () => {
  captureMocks(); document.body.innerHTML = '<div class="app"><aside><div>scrolled content</div></aside></div>';
  document.querySelector("aside")!.scrollTop = 120;
  await captureViewport();
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect(node.querySelector<HTMLElement>("aside > div")!.style.transform).toContain("translate(0px, -120px)");
  expect(document.querySelector<HTMLElement>("aside > div")!.style.transform).toBe("");
});
it("draws the zoomed slide's shadow from an unscaled box, which WebKit's SVG rasterizer gets right", async () => {
  captureMocks();
  document.body.innerHTML = '<div class="app"><div class="canvas"><div class="plane"><div class="stage">slide</div></div><div class="overlay"></div></div></div>';
  const live = document.querySelector<HTMLElement>(".stage")!;
  live.style.boxShadow = "rgb(85, 85, 85) 0px 0px 0px 1.38889px, rgba(0, 0, 0, 0.45) 0px 2px 8px 0px";
  const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y }) as DOMRect;
  vi.spyOn(live, "getBoundingClientRect").mockReturnValue(rect(240, 197, 921.6, 518.4));
  vi.spyOn(live, "offsetWidth", "get").mockReturnValue(1280);
  vi.spyOn(document.querySelector(".canvas")!, "getBoundingClientRect").mockReturnValue(rect(200, 44, 1000, 824));
  await captureViewport();
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect(node.querySelector<HTMLElement>(".stage")!.style.boxShadow).toBe("none");
  const shadow = node.querySelector<HTMLElement>(".canvas")!.firstElementChild as HTMLElement;
  expect(shadow.nextElementSibling!.className).toBe("plane");
  expect(shadow.style).toMatchObject({ position: "absolute", left: "40px", top: "153px", width: "921.6px", height: "518.4px" });
  expect(shadow.style.boxShadow).toBe("rgb(85, 85, 85) 0px 0px 0px 1px, rgba(0, 0, 0, 0.45) 0px 1.44px 5.76px 0px");
  expect(live.style.boxShadow).toContain("8px"); // the live editor keeps its own
});
it("copies current form state, including a select changed after its initial render", async () => {
  captureMocks(); document.body.innerHTML = '<div class="app"><select><option value="old">Old</option><option value="new">New</option></select><input value="old"><textarea>old</textarea></div>';
  document.querySelector("select")!.value = "new";
  document.querySelector("input")!.value = "new input";
  document.querySelector("textarea")!.value = "new text";
  await captureViewport();
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect(node.querySelector("select")!.value).toBe("new");
  expect(node.querySelector("input")!.value).toBe("new input");
  expect(node.querySelector("textarea")!.value).toBe("new text");
});
it("marks the chosen option of a select with option groups, which html-to-image looks for only among direct children", async () => {
  captureMocks(); document.body.innerHTML = '<div class="app"><select><optgroup label="A"><option value="a">A</option></optgroup><optgroup label="B"><option value="b">B</option></optgroup></select></div>';
  document.querySelector("select")!.value = "b";
  await captureViewport();
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect([...node.querySelectorAll("option")].map((o) => o.hasAttribute("selected"))).toEqual([false, true]);
});


it.each(["slide", "viewport"])("embeds validated image bytes in %s capture when CSP blocks blob fetch", async mode => {
  captureMocks();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-image");
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("Load failed"));
  const assetId = await putAsset(WIDE_PNG), deck = newDeck();
  deck.slides[0].elements = [{ type: "image", id: "photo", name: "photo", assetId, fit: "contain", x: 10, y: 20, w: 160, h: 80 }];
  if (mode === "viewport") {
    document.body.innerHTML = `<div class="app">${renderToStaticMarkup(createElement(SlideView, { slide: deck.slides[0], theme: deck.theme }))}</div>`;
    await captureViewport();
    expect(document.querySelector(".app img")!.getAttribute("src")).toBe("blob:local-image");
  } else await captureSlide(deck.slides[0], deck.theme);
  const embedded = vi.mocked(htmlToImage.toSvg).mock.calls[0][0].querySelector("img")!;
  expect(embedded.src).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...WIDE_PNG))}`);
  expect(fetch).not.toHaveBeenCalled();
  expect(getAsset(assetId)!.bytes).toEqual(WIDE_PNG);
  expect(document.querySelector("[data-capture-exclude]")).toBeNull();
});

it("measures the text from the rendered slide, click state applied, after the image is taken", async () => {
  captureMocks();
  const deck = newDeck(), slide = deck.slides[0];
  const box = (id: string, text: string) => ({ type: "text" as const, id, name: id, x: 0, y: 0, w: 100, h: 40, paragraphs: [{ runs: [{ text }] }] });
  slide.elements = [box("t1", "Title"), box("t2", "Later")];
  const seen: { text: string | null; hidden: string; attached: boolean; captured: boolean }[] = [];
  const line = { str: "Title", x: 0, y: 0, w: 50, h: 20 };
  vi.mocked(textLayer.collectText).mockImplementationOnce((node) => (seen.push({
    text: node.textContent,
    hidden: node.querySelector<HTMLElement>('[data-el-id="t2"]')!.style.visibility,
    attached: node.isConnected,
    captured: vi.mocked(htmlToImage.toSvg).mock.calls.length === 1,
  }), [line]));
  await expect(captureSlideWithText(slide, deck.theme, { hidden: new Set(["t2"]) })).resolves.toEqual({ image: "cGl4ZWxz", text: [line] });
  expect(seen).toEqual([{ text: "TitleLater", hidden: "hidden", attached: true, captured: true }]);
});

it("keeps the image and returns the error when measuring the text fails; a plain capture measures nothing", async () => {
  captureMocks();
  const deck = newDeck(), error = Error("layout");
  vi.mocked(textLayer.collectText).mockImplementationOnce(() => { throw error; });
  await expect(captureSlideWithText(deck.slides[0], deck.theme)).resolves.toEqual({ image: "cGl4ZWxz", text: [], textError: error });
  await captureSlide(deck.slides[0], deck.theme);
  expect(textLayer.collectText).toHaveBeenCalledTimes(1);
});

it("reports missing image bytes without fetching blob URLs or changing the live editor", async () => {
  captureMocks();
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("Load failed"));
  document.body.innerHTML = '<div class="app"><img data-asset-id="missing" src="blob:missing"></div>';
  await expect(captureViewport()).rejects.toThrow("no image asset 'missing'");
  expect(fetch).not.toHaveBeenCalled();
  expect(document.querySelector(".app img")!.getAttribute("src")).toBe("blob:missing");
  expect(document.querySelector("[data-capture-exclude]")).toBeNull();
});

// The bundled web font is ~2 MB: its embed CSS is built once, not by html-to-image on every capture.
const withFonts = (families: string[]) => {
  const faces = families.map((family) => ({ family }));
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve(), [Symbol.iterator]: () => faces[Symbol.iterator]() } });
};
const textSlide = (font: string) => {
  const deck = newDeck();
  deck.theme.fonts.body = "FontA";
  deck.slides[0].elements = [{ type: "text", id: "t", name: "t", x: 0, y: 0, w: 100, h: 40, paragraphs: [{ runs: [{ text: "Hi", ...(font !== "FontA" && { font }) }] }] }];
  return deck;
};
it("builds the web font embed CSS once per set of families a capture uses", async () => {
  captureMocks(); withFonts(["FontA", "FontB", "FontUnused"]);
  const embed = vi.spyOn(htmlToImage, "getFontEmbedCSS").mockResolvedValue("@font-face{font-family:FontA}");
  const a = textSlide("FontA");
  await captureSlide(a.slides[0], a.theme);
  await captureSlide(a.slides[0], a.theme);
  expect(embed).toHaveBeenCalledTimes(1);
  const probe = (i: number) => (embed.mock.calls[i][0] as HTMLElement).style.fontFamily.replace(/"/g, "");
  expect(probe(0)).toBe("FontA");
  const calls = vi.mocked(htmlToImage.toSvg).mock.calls;
  for (const [, opts] of calls) expect(opts).toMatchObject({ fontEmbedCSS: "@font-face{font-family:FontA}" });
  embed.mockResolvedValue("@font-face{font-family:FontA}@font-face{font-family:FontB}");
  const b = textSlide("FontB");
  await captureSlide(b.slides[0], b.theme);
  expect(embed).toHaveBeenCalledTimes(2);
  // Only the families text is drawn in: not the container's body font, never the unused face.
  expect(probe(1)).toBe("FontB");
  expect(calls.at(-1)![1]).toMatchObject({ fontEmbedCSS: "@font-face{font-family:FontA}@font-face{font-family:FontB}" });
});
it("lets html-to-image embed fonts itself when building the CSS failed, and retries next time", async () => {
  captureMocks(); withFonts(["FontC"]);
  const embed = vi.spyOn(htmlToImage, "getFontEmbedCSS").mockRejectedValueOnce(Error("offline")).mockResolvedValue("css-c");
  const deck = textSlide("FontC");
  await captureSlide(deck.slides[0], deck.theme);
  expect(vi.mocked(htmlToImage.toSvg).mock.calls[0][1]?.fontEmbedCSS).toBeUndefined();
  await captureSlide(deck.slides[0], deck.theme);
  expect(embed).toHaveBeenCalledTimes(2);
  expect(vi.mocked(htmlToImage.toSvg).mock.calls[1][1]).toMatchObject({ fontEmbedCSS: "css-c" });
});
it("encodes each image asset as a data URL once across captures", async () => {
  captureMocks();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local-image");
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
  const assetId = await putAsset(WIDE_PNG), deck = newDeck();
  deck.slides[0].elements = [{ type: "image", id: "photo", name: "photo", assetId, fit: "contain", x: 10, y: 20, w: 160, h: 80 }];
  await captureSlide(deck.slides[0], deck.theme);
  await captureSlide(deck.slides[0], deck.theme);
  expect(read).toHaveBeenCalledTimes(1);
  for (const [node] of vi.mocked(htmlToImage.toSvg).mock.calls)
    expect(node.querySelector("img")!.src).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...WIDE_PNG))}`);
});

// Every image read equals its blank (never painted, or covered); `boxShows`: whether an image drawn as a solid box
// (the probe a hidden page uses to tell the two apart) changes its area.
const neverPainted = (boxShows: boolean) => {
  captureMocks();
  let last = "";
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
    drawImage: vi.fn((img: HTMLImageElement) => { last = img.src; }), scale: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(boxShows && last.includes("box") ? 9 : 0) }),
  } as unknown as CanvasRenderingContext2D);
  vi.mocked(htmlToImage.toSvg).mockImplementation(async (node) =>
    node.querySelector<HTMLElement>("img")?.style.background ? "data:image/svg+xml,<box/>" : "data:image/svg+xml,<svg/>");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 } as DOMRect);
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 400));
  document.body.innerHTML = '<div class="app"><div><img src="data:image/png;base64,AA=="></div></div>';
  return () => (now = 0);
};

it("fails with window_hidden instead of returning blank images when a hidden page never paints them", async () => {
  const restart = neverPainted(true);
  hide("hidden");
  try {
    await expect(captureViewport()).rejects.toThrow("window_hidden: ");
  } finally { hide("visible"); }
  restart();
  // Visible too: an image never seen painted fails the capture rather than come back blank.
  await expect(captureViewport()).rejects.toThrow("render_incomplete: ");
});

it("a covered image does not fail a hidden capture: its pixels are right without it", async () => {
  neverPainted(false);
  hide("hidden");
  try {
    await expect(captureViewport()).resolves.toMatchObject({ image: "cGl4ZWxz" });
  } finally { hide("visible"); }
  expect(document.querySelector<HTMLElement>(".app img")!.style.background).toBe(""); // the live editor is untouched
});

it("building the blank reference does not use up the paint wait: a slow window clone still waits for its images", async () => {
  captureMocks();
  let last = "", realReads = 0, now = 0;
  const ctx = {
    drawImage: vi.fn((img: HTMLImageElement) => { last = img.src; }), scale: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(),
    // The image shows only from the third real read on; the blank never does.
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(last.includes("blank") ? 0 : ++realReads >= 3 ? 9 : 0) }),
  };
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 } as DOMRect);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.mocked(htmlToImage.toSvg).mockImplementation(async (_node, opts) => {
    if (!opts?.filter || opts.filter(document.createElement("img"))) return "data:image/svg+xml,<svg/>";
    now += 3500; // cloning the whole window for the blank took longer than the paint wait used to allow
    await new Promise((r) => setTimeout(r, 10));
    return "data:image/svg+xml,<blank/>";
  });
  document.body.innerHTML = '<div class="app"><div><img src="data:image/png;base64,AA=="></div></div>';
  await captureViewport();
  expect(realReads).toBeGreaterThanOrEqual(3);
});
it("leaves out of the drawing what nothing of shows: thumbnails scrolled out of a clipping list keep their box, lose their content (r4 D)", async () => {
  captureMocks();
  document.body.innerHTML = '<div class="app"><div class="list" style="overflow:auto"><div class="tile" id="a"><b>shown</b></div><div class="tile" id="b"><b>scrolled away</b></div></div><div class="off" id="c"><b>right of the window</b></div></div>';
  const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y }) as DOMRect;
  vi.spyOn(document.querySelector(".list")!, "getBoundingClientRect").mockReturnValue(rect(0, 0, 200, 300));
  vi.spyOn(document.querySelector("#a")!, "getBoundingClientRect").mockReturnValue(rect(0, 0, 200, 100));
  vi.spyOn(document.querySelector("#b")!, "getBoundingClientRect").mockReturnValue(rect(0, 400, 200, 100));
  vi.spyOn(document.querySelector("#c")!, "getBoundingClientRect").mockReturnValue(rect(innerWidth + 10, 0, 100, 100));
  await captureViewport();
  const node = vi.mocked(htmlToImage.toSvg).mock.calls[0][0];
  expect(node.querySelector("#a")!.textContent).toBe("shown");
  for (const id of ["#b", "#c"]) {
    const el = node.querySelector<HTMLElement>(id)!;
    expect([el.textContent, el.style.visibility], id).toEqual(["", "hidden"]);
  }
  expect(document.querySelector("#b")!.textContent).toBe("scrolled away"); // the live page is untouched
});
it("gives a viewport capture longer than its drawing checks can wait, and says where a hung one stopped (r4 D)", async () => {
  const { VIEWPORT_TIMEOUT } = await import("./capture");
  expect(VIEWPORT_TIMEOUT).toBeGreaterThanOrEqual(2 * (3000 + 2000 + 1500) + 5000);
  captureMocks();
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.mocked(htmlToImage.toSvg).mockImplementation(() => new Promise(() => {}));
  document.body.innerHTML = '<div class="app"><p>text</p></div>';
  const shot = captureViewport().catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(VIEWPORT_TIMEOUT + 10);
  expect(await shot).toMatch(/^viewport capture failed: viewport capture timed out while (rasterizing|drawing it|embedding fonts) \(loading fonts \d+ms/);
});
