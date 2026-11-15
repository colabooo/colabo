// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { captureViewport, nextFrame, toBytes, withTimeout } from "./capture";

afterEach(() => {
  document.body.replaceChildren();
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
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage, scale, fillRect } as unknown as CanvasRenderingContext2D);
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
  expect(scale).toHaveBeenCalledWith(1, 1);
  expect(fillRect).toHaveBeenCalledWith(0, 0, innerWidth, innerHeight);
  expect(drawImage).toHaveBeenCalledWith(expect.any(Image), 0, 0, innerWidth, innerHeight);
  expect(document.querySelector("[data-capture-exclude]")).toBeNull(); expect(app.isConnected).toBe(true);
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
  await vi.advanceTimersByTimeAsync(10_000); await result;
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
