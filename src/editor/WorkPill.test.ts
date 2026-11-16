// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkPill } from "./WorkPill";
import { commit, getState, setAi, setPresenting } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  setPresenting(false);
  setAi({ paused: false, follow: true, agent: { name: "Claude" }, job: null, lastJob: null });
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  act(() => root.render(createElement(WorkPill)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });
const pill = () => host.querySelector<HTMLElement>(".work-pill");
const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const addRect = () => act(() => { expect(commit([{ op: "add", slide: 0, element: { type: "text" } }]).ok).toBe(true); });

it("renders nothing without a job or a finished one", () => {
  expect(host.innerHTML).toBe("");
});

it("shows progress, pause and follow while a batch runs", () => {
  act(() => setAi({ follow: false, job: { label: "Restyle", slide: 1, done: 1, total: 3 } }));
  expect(pill()!.textContent).toContain("Restyle");
  expect(pill()!.textContent).toContain("Slide 2");
  expect(pill()!.textContent).toContain("1/3");
  expect(host.querySelector<HTMLElement>(".work-pill-bar > span")!.style.width).toBe("33%");
  act(() => btn("Pause")!.click()); expect(getState().ai.paused).toBe(true);
  act(() => btn("Follow Claude")!.click()); expect(getState().ai.follow).toBe(true);
  expect(btn("Follow Claude")).toBeNull();
});

it("falls back to a working label and hides while presenting", () => {
  act(() => setAi({ job: { label: "", slide: 0, done: 0, total: 2 } }));
  expect(pill()!.textContent).toContain("Working…");
  act(() => setPresenting(true)); expect(pill()).toBeNull();
});

it("offers undo for 2s after a batch is done, only while its step is the latest", () => {
  act(() => setAi({ job: { label: "Restyle", slide: 0, done: 2, total: 3 } }));
  addRect();
  const history = getState().history;
  act(() => setAi({ job: null, lastJob: { label: "Restyle", changes: 3, outcome: "done", history, at: 1 } }));
  expect(pill()!.textContent).toContain("Done · 3 changes");
  const undo = btn("Undo")!;
  expect(undo.disabled).toBe(false);
  act(() => undo.click());
  expect(getState().history).not.toBe(history);
  expect(undo.disabled).toBe(true);
  act(() => { vi.advanceTimersByTime(2000); });
  expect(pill()).toBeNull();
});

it("disables undo after another commit and shows the stop reason", () => {
  addRect();
  const history = getState().history;
  act(() => setAi({ lastJob: { label: "Restyle", changes: 1, outcome: "done", history, at: 2 } }));
  addRect();
  expect(btn("Undo")!.disabled).toBe(true);
  act(() => setAi({ lastJob: { label: "Restyle", changes: 1, outcome: "interrupted", history, at: 3 } }));
  expect(pill()!.textContent).toContain("Stopped · you edited the deck");
  act(() => { vi.advanceTimersByTime(1999); }); expect(pill()).not.toBeNull();
  act(() => setAi({ job: { label: "Next", slide: 0, done: 0, total: 1 } }));
  expect(pill()!.textContent).toContain("Next");
});

it("uses the singular for one change", () => {
  act(() => setAi({ job: null, lastJob: { label: "Restyle", changes: 1, outcome: "done", history: null, at: 7 } }));
  expect(pill()!.textContent).toContain("Done · 1 change");
  expect(pill()!.textContent).not.toContain("1 changes");
});
