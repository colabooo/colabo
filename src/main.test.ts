// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { initializeRecovery } from "./editor/recovery-lifecycle";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";
vi.mock("react-dom/client", () => ({createRoot: vi.fn(() => ({render: vi.fn()}))}));
vi.mock("./editor/recovery-lifecycle", () => ({initializeRecovery: vi.fn()}));
vi.mock("./ai/bridge", () => ({startBridge: vi.fn(async () => {})}));
vi.mock("./editor/App", () => ({App: vi.fn()}));
it("does not mount the editable app or advertise bridge readiness until recovery resolves", async () => {
  let resolve!: () => void;
  vi.mocked(initializeRecovery).mockReturnValueOnce(new Promise<void>(done => {resolve=done;}));
  document.body.innerHTML='<div id="root"></div>';
  await import("./main");
  const render=vi.mocked(createRoot).mock.results[0].value.render;
  expect(render.mock.calls.some(([element]: [{type:unknown}]) => element.type === App)).toBe(false);
  expect(startBridge).not.toHaveBeenCalled();
  resolve(); await vi.dynamicImportSettled();
  expect(render.mock.calls.some(([element]: [{type:unknown}]) => element.type === App)).toBe(true);
  expect(startBridge).toHaveBeenCalledOnce();
});
