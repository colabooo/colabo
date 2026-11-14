import { afterEach, expect, it, vi } from "vitest";
import { nextFrame, toBytes, withTimeout } from "./capture";

afterEach(() => {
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
