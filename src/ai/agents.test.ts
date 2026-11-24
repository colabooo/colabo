// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { getState, setAgent, setAi, setDeck } from "../editor/store";
import { AiCursor } from "./AiCursor";
import { handleTool } from "./bridge";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => {}) }));
vi.mock("../lint/measure", () => ({ measureText: vi.fn(async () => ({ overflow: [], orphans: [] })), measureFit: vi.fn(async () => ({ overflow: new Set(), lines: new Map() })) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const A = { key: "agent-a", name: "agent-a" }, B = { key: "agent-b", name: "agent-b" };

beforeEach(() => {
  setDeck(newDeck(), null);
  setAi({ paused: false, speed: "instant", marks: {}, current: "", cursor: null, selection: [], agent: { name: null } });
});

describe("agent marks", () => {
  it("each agent writes its own cursor and selection, in its own colour; the fifth on share a grey one", () => {
    const at = (x: number) => ({ x, y: 0, slide: "s", at: 1 });
    setAgent("a", "A"); setAi({ cursor: at(1), selection: ["e1"] });
    setAgent("b", "B"); setAi({ cursor: at(2) });
    const { marks } = getState().ai;
    expect(marks.a).toMatchObject({ name: "A", color: 0, cursor: at(1), selection: ["e1"] });
    expect(marks.b).toMatchObject({ name: "B", color: 1, cursor: at(2), selection: [] });
    setAgent("a", "A");
    expect(getState().ai.marks.a.color).toBe(0); // same client, same agent
    setAgent("c", "C"); setAgent("d", "D"); setAgent("e", "E"); setAi({ cursor: at(5) });
    setAgent("f", "F");
    expect(getState().ai.marks).toMatchObject({ c: { color: 2 }, d: { color: 3 }, "*": { name: "F", color: -1, cursor: at(5) } });
    expect(getState().ai.marks.e).toBeUndefined();
  });

  it("draws one named cursor per agent, each fading on its own", () => {
    vi.useFakeTimers();
    const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
    try {
      const slide = getState().deck.slides[0].id;
      act(() => root.render(createElement(AiCursor, { view: { x: 0, y: 0, zoom: 1 }, grid: false })));
      act(() => { setAgent("a", "Claude"); setAi({ cursor: { x: 10, y: 10, slide, at: Date.now() } }); });
      act(() => { vi.advanceTimersByTime(2000); });
      act(() => { setAgent("b", "Codex"); setAi({ cursor: { x: 90, y: 90, slide, at: Date.now() } }); });
      const shown = () => [...host.querySelectorAll<HTMLElement>(".ai-cursor")].filter((c) => c.style.opacity === "1").map((c) => c.dataset.agent);
      expect(shown()).toEqual(["Claude", "Codex"]);
      const fills = [...host.querySelectorAll<SVGPathElement>(".ai-cursor path")].map((p) => p.getAttribute("fill"));
      expect(fills).toEqual(["var(--ai)", "var(--agent-1)"]);
      act(() => { vi.advanceTimersByTime(1500); });
      expect(shown()).toEqual(["Codex"]);
      act(() => { vi.advanceTimersByTime(2000); });
      expect(shown()).toEqual([]);
    } finally {
      act(() => root.unmount()); host.remove(); vi.useRealTimers();
    }
  });
});

describe("another agent's change", () => {
  const add = (agent: typeof A, name: string) => handleTool("apply", { ops: [{ op: "add", slide: 0, element: { type: "text", name } }], label: name }, agent);
  const text = (r: Awaited<ReturnType<typeof handleTool>>) => (r.ok ? r.text! : r.error);

  it("A's next apply names B when B changed the slide after A read it", async () => {
    await handleTool("outline", {}, A);
    expect(text(await add(B, "from B"))).not.toContain("Other agents");
    const r = await add(A, "from A");
    expect(r.ok).toBe(true); // a notice, not a refusal
    expect(text(r)).toMatch(/Other agents:\n- agent-b changed slide 1 \[s_\w+\] after you last read it; call slide_get/);
  });

  it("says nothing when the slide is as A last read it, or A read it again after B", async () => {
    await handleTool("outline", {}, A);
    expect(text(await add(A, "one"))).not.toContain("Other agents");
    expect(text(await add(A, "two"))).not.toContain("Other agents");
    await add(B, "from B");
    await handleTool("slide_get", { slide: 0 }, A);
    expect(text(await add(A, "three"))).not.toContain("Other agents");
  });

  it("does not blame B for a user edit made after B's change", async () => {
    await handleTool("outline", {}, A);
    await add(B, "from B");
    await handleTool("outline", {}, A);
    // The user edits; the stale check (not this notice) is what guards the user's work.
    const { commit } = await import("../editor/store");
    commit([{ op: "add", slide: 0, element: { type: "text", name: "user" } }]);
    expect(text(await add(A, "from A"))).not.toContain("agent-b");
  });
});
