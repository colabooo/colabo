// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { initializeRecovery } from "./editor/recovery-lifecycle";
import { startBridge } from "./ai/bridge";
import { App } from "./editor/App";
import { invoke } from "@tauri-apps/api/core";
vi.mock("@tauri-apps/api/core", () => ({invoke: vi.fn(async () => {})}));
vi.mock("react-dom/client", () => ({createRoot: vi.fn(() => ({render: vi.fn()}))}));
vi.mock("./editor/recovery-lifecycle", () => ({initializeRecovery: vi.fn()}));
vi.mock("./ai/bridge", () => ({startBridge: vi.fn(async () => {})}));
vi.mock("./editor/App", () => ({App: vi.fn()}));
it("does not mount the editable app or advertise bridge readiness until recovery resolves", async () => {
  let resolve!: () => void;
  vi.mocked(initializeRecovery).mockReturnValueOnce(new Promise<void>(done => {resolve=done;}));
  document.body.innerHTML='<div id="root"></div>';
  Object.assign(window, {__TAURI_INTERNALS__: {}});
  await import("./main");
  const render=vi.mocked(createRoot).mock.results[0].value.render;
  expect(render.mock.calls.some(([element]: [{type:unknown}]) => element.type === App)).toBe(false);
  expect(startBridge).not.toHaveBeenCalled();
  resolve(); await vi.dynamicImportSettled();
  expect(render.mock.calls.some(([element]: [{type:unknown}]) => element.type === App)).toBe(true);
  expect(startBridge).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledWith("set_menu_lang", {lang: "en"});
});

it.each([["crashed", false], ["crashed_again", true], [null, true]])("ai_resume %s: initializeRecovery(%s), asking before a restore after a second crash", async (resume, ask) => {
  vi.resetModules(); vi.mocked(initializeRecovery).mockClear();
  vi.mocked(invoke).mockImplementation(async command => command === "ai_resume" ? resume : undefined);
  await import("./main"); await vi.waitFor(() => expect(initializeRecovery).toHaveBeenCalledWith(ask));
});
