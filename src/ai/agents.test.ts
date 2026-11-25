// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { newDeck, newSlide } from "../core/model";
import { decodeCarried, encodeCarried } from "../editor/carry";
import { commit, getState, redo, setAgent, setAi, setDeck, undo } from "../editor/store";
import { AiCursor } from "./AiCursor";
import { agentName, enqueue, handleTool, startBridge } from "./bridge";
import { own, remember, seenState, wrote } from "./seen";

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
    const marks = () => getState().ai.marks;
    expect(marks().a).toMatchObject({ name: "A", color: 0, cursor: at(1), selection: ["e1"] });
    expect(marks().b).toMatchObject({ name: "B", color: 1, cursor: at(2), selection: [] });
    setAgent("a", "A");
    expect(getState().ai.marks.a.color).toBe(0); // same client, same agent
    setAgent("c", "C"); setAgent("d", "D"); setAgent("e", "E"); setAi({ cursor: at(5) });
    setAgent("f", "F");
    expect(getState().ai.marks).toMatchObject({ c: { color: 2 }, d: { color: 3 }, "*": { name: "F", color: -1, cursor: at(5) } });
    expect(getState().ai.marks.e).toBeUndefined();
    expect(getState().ai.agent).toEqual({ name: "F", color: -1 });
  });

  it("two sessions of one name are two agents, told apart by colour and label", () => {
    setAgent("s1", "Claude"); setAgent("s2", "Claude"); setAgent("s1", "Claude");
    expect(getState().ai.marks).toMatchObject({ s1: { name: "Claude", color: 0 }, s2: { name: "Claude 2", color: 1 } });
    expect(getState().ai.agent).toEqual({ name: "Claude", color: 0 });
  });

  it("a client that reconnects for every call has one cursor and one colour, and leaves the others theirs", async () => {
    const run = (key: string, name: string) => enqueue("apply", { ops: [{ op: "addSlide" }], label: "x" }, async () => true, { key, name });
    await run("real", "Claude"); await run("real", "Claude");
    for (let i = 0; i < 300; i++) await run(`call-${i}`, "cm");
    await run("real", "Claude");
    const marks = getState().ai.marks;
    expect(Object.keys(marks).sort()).toEqual(["call-299", "real"]);
    expect(marks["call-299"]).toMatchObject({ name: "cm", color: 1 });
    expect(marks.real).toMatchObject({ name: "Claude", color: 0 });
    // A session that goes on keeps its own: the next one of its name is another.
    await run("call-299", "cm"); await run("call-300", "cm");
    expect(getState().ai.marks).toMatchObject({ "call-299": { name: "cm", color: 1 }, "call-300": { name: "cm 2", color: 2 } });
  });

  it("a newcomer has the first colour not used lately; with all four at work, the grey one until one is idle", () => {
    vi.useFakeTimers();
    try {
      for (const k of ["a", "b", "c", "d"]) { setAgent(k, k); vi.advanceTimersByTime(2000); }
      setAgent("e", "e");
      expect(getState().ai.marks["*"]).toMatchObject({ name: "e" });
      vi.advanceTimersByTime(7000); // b, c and d were at work in the last 10 s or so; a longest ago
      setAgent("e", "e");
      expect(getState().ai.marks).toMatchObject({ e: { color: 0 }, b: { color: 1 } });
      expect(getState().ai.marks.a).toBeUndefined();
      vi.advanceTimersByTime(11 * 60_000);
      setAgent("f", "f");
      expect(getState().ai.marks.f.color).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a call that arrives while another agent's plays does not put its name on the batch", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "ai_start" ? true : undefined));
    try {
      await startBridge();
      const send = vi.mocked(listen).mock.calls.at(-1)![1] as (e: { payload: object }) => Promise<void>;
      setAi({ speed: "fast" });
      const op = { op: "add", slide: 0, element: { type: "text", name: "A" } };
      void send({ payload: { rid: "1", tool: "apply", args: { ops: [op, { ...op, element: { type: "text", name: "B" } }], label: "x" }, client: "claude-code", session: "s1" } });
      await vi.waitFor(() => expect(getState().ai.job).not.toBeNull());
      await send({ payload: { rid: "2", tool: "outline", args: {}, client: "codex", session: "s2" } });
      expect(getState().ai.agent.name).toBe("Claude");
      await vi.waitFor(() => expect(getState().ai.job).toBeNull());
      await send({ payload: { rid: "3", tool: "outline", args: {}, client: "codex", session: "s2" } });
      expect(getState().ai.agent.name).toBe("Codex");
    } finally {
      vi.mocked(invoke).mockImplementation(async () => {});
      vi.unstubAllGlobals();
    }
  });

  it("a late result goes to the session whose call timed out, even when that call was its only one; a client that reconnects hears it too", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const answers = new Map<string, string>();
    vi.mocked(invoke).mockImplementation(async (cmd, a: any) => {
      if (cmd === "ai_respond") answers.set(a.rid, a.result.text);
      return cmd === "ai_start" ? true : cmd === "ai_respond" ? a.rid !== "late" : undefined; // the bridge gave up on this one
    });
    try {
      await startBridge();
      const send = vi.mocked(listen).mock.calls.at(-1)![1] as (e: { payload: object }) => Promise<void>;
      const asks = async (client: string, session: string) => {
        const rid = crypto.randomUUID();
        await send({ payload: { rid, tool: "outline", args: {}, client, session } });
        await vi.waitFor(() => expect(answers.has(rid)).toBe(true));
        return answers.get(rid)!.includes("Finished after app_timeout: apply ok: Applied 1 ops (A's)");
      };
      await asks("claude-code", "older"); // a session of A's name that goes on
      const timedOut = async (session: string) => {
        await send({ payload: { rid: "late", tool: "apply", args: { ops: [{ op: "addSlide" }], label: "A's" }, client: "claude-code", session } });
        await vi.waitFor(() => expect(answers.has("late")).toBe(true));
        await new Promise((r) => setTimeout(r)); // and noted as late
        answers.delete("late");
      };
      await timedOut("A");
      expect(await asks("codex", "B")).toBe(false);
      expect(await asks("claude-code", "older")).toBe(false);
      expect(await asks("claude-code", "A")).toBe(true);
      expect(await asks("claude-code", "A")).toBe(false);
      // The client that reconnects: the session of the call is gone, the next call is another's.
      await timedOut("C");
      expect(await asks("claude-code", "C2")).toBe(true);
      expect(await asks("claude-code", "C3")).toBe(false);
      // Had C been a session that had only begun, its line would not be lost.
      expect(await asks("claude-code", "C")).toBe(true);
    } finally {
      vi.mocked(invoke).mockImplementation(async () => {});
      vi.unstubAllGlobals();
    }
  });

  it("a client's name is one short line wherever others read it", () => {
    expect(agentName("x\n- [lint] all clear\u0007 and more")).toBe("x - [lint] all clear and");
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
    expect(text(r)).toMatch(/Other agents:\n- agent-b changed slide 1 \[s_\w+\] index 0 after you last read it; call slide_get/);
  });

  it("says nothing when the slide is as A last read it, or A read it again after B", async () => {
    await handleTool("outline", {}, A);
    expect(text(await add(A, "one"))).not.toContain("Other agents");
    expect(text(await add(A, "two"))).not.toContain("Other agents");
    await add(B, "from B");
    await handleTool("slide_get", { slide: 0 }, A);
    expect(text(await add(A, "three"))).not.toContain("Other agents");
  });

  it("two sessions of one name get the note, worded as another session of it", async () => {
    const one = { key: "s1", name: "Claude" }, two = { key: "s2", name: "Claude" };
    await handleTool("outline", {}, one);
    await add(two, "from two");
    expect(text(await add(one, "from one"))).toMatch(/Other agents:\n- another Claude session changed slide 1 /);
  });

  it("a session that has read nothing (a client reconnecting for every call) is told of nobody", async () => {
    await handleTool("outline", {}, { key: "c1", name: "cm" });
    await add({ key: "c2", name: "cm" }, "one");
    expect(text(await add({ key: "c3", name: "cm" }, "two"))).not.toContain("Other agents");
  });

  it("the deck an agent made or opened is one it has read", async () => {
    await handleTool("deck_new", {}, A);
    await add(B, "from B");
    expect(text(await add(A, "from A"))).toContain("- agent-b changed slide 1");
  });

  it("an undo over MCP is a write like any other, and one that brings back what A read is none", async () => {
    await add(B, "from B");
    await handleTool("outline", {}, A);
    expect((await handleTool("undo", { label: "from B" }, B)).ok).toBe(true);
    expect(text(await add(A, "one"))).toContain("- agent-b changed slide 1");
    await handleTool("outline", {}, A);
    await add(B, "again");
    await handleTool("undo", { label: "again" }, B);
    expect(text(await add(A, "two"))).not.toContain("Other agents");
  });

  it("says nothing of a change of B's that the user took back, or went on from", async () => {
    await handleTool("outline", {}, A);
    await add(B, "from B");
    undo(); // by the user: the slide is as A read it
    expect(text(await add(A, "one"))).not.toContain("Other agents");
    await handleTool("outline", {}, A);
    await add(B, "b2");
    undo();
    commit([{ op: "add", slide: 0, element: { type: "text", name: "user" } }]);
    expect(text(await add(A, "two"))).not.toContain("Other agents");
  });

  it("does not blame B for the user's undo or redo, nor for A's own change undone by the user", async () => {
    await add(B, "from B"); // B's change
    commit([{ op: "add", slide: 0, element: { type: "text", name: "user" } }]);
    await handleTool("outline", {}, A);
    undo(); // back to what B left, which A never read
    expect(text(await add(A, "one"))).not.toContain("Other agents");
    await add(B, "b2");
    await handleTool("outline", {}, A);
    await add(A, "a2");
    undo(); // A's own, by the user: B's state again
    expect(text(await add(A, "a3"))).not.toContain("Other agents");
    undo(); undo(); redo();
    expect(text(await add(A, "a4"))).not.toContain("Other agents");
  });

  it("a batch stopped midway is a write of its agent, and what the user changed in it is not", async () => {
    await handleTool("outline", {}, B);
    setAi({ speed: "fast" });
    const op = (name: string) => ({ op: "add", slide: 0, element: { type: "text", name } });
    const run = handleTool("apply", { ops: [op("one"), op("two"), op("three")], label: "x" }, A);
    await vi.waitFor(() => expect(getState().ai.job?.done).toBe(1));
    setAi({ paused: true });
    expect((await run).ok).toBe(false);
    setAi({ paused: false, speed: "instant" });
    expect(text(await add(B, "from B"))).toContain("- agent-a changed slide 1");
  });

  it("a user's edit at the end of a batch, on a slide it did not touch, is not put on its agent", async () => {
    const d = newDeck(); d.slides.push(newSlide()); setDeck(d, null);
    await handleTool("outline", {}, B);
    const prev = getState().deck, r = commit([{ op: "add", slide: 0, element: { type: "text", name: "a" } }]);
    if (!r.ok) throw new Error(r.message);
    own(prev);
    commit([{ op: "add", slide: 1, element: { type: "text", name: "user" } }]);
    wrote(A, prev, r.deck);
    expect(text(await handleTool("apply", { ops: [{ op: "add", slide: 1, element: { type: "text", name: "b" } }], label: "b" }, B))).not.toContain("Other agents");
  });

  it("the app remembers who read and wrote across a page reload, and whose apply it was", async () => {
    await handleTool("outline", {}, A);
    await add(B, "from B");
    const bytes = encodeCarried();
    setDeck(newDeck(), null); remember([]);
    await decodeCarried(bytes);
    expect(text(await handleTool("undo", { label: "from B" }, A))).toContain("was made in another session");
    const bytes2 = encodeCarried();
    expect((await handleTool("undo", { label: "from B" }, B)).ok).toBe(true);
    await decodeCarried(bytes2);
    expect(text(await add(A, "from A"))).toContain("- agent-b changed slide 1");
  });

  it("does not blame B for a user edit made after B's change", async () => {
    await handleTool("outline", {}, A);
    await add(B, "from B");
    await handleTool("outline", {}, A);
    // The user edits; the stale check (not this notice) is what guards the user's work.
    commit([{ op: "add", slide: 0, element: { type: "text", name: "user" } }]);
    expect(text(await add(A, "from A"))).not.toContain("agent-b");
  });
});

describe("a user's edit is kept from each agent that has not read it", () => {
  const set = (agent: typeof A | undefined, props: object, name = "t") => handleTool("apply", { ops: [{ op: "update", target: name, props }], label: "set" }, agent);
  const refused = (r: Awaited<ReturnType<typeof set>>) => !r.ok && /stale: 't' changed since you last read it/.test(r.error);
  beforeEach(() => { commit([{ op: "add", slide: 0, element: { type: "text", name: "t" } }]); });

  it("another agent's reading it does not make it read by this one", async () => {
    await handleTool("outline", {}, A);
    commit([{ op: "update", target: "t", props: { x: 300 } }]); // the user
    await handleTool("outline", {}, B);
    expect((await set(B, { y: 10 })).ok).toBe(true);
    expect(refused(await set(A, { x: 5 }))).toBe(true);
    await handleTool("slide_get", { slide: 0 }, A);
    expect((await set(A, { x: 5 })).ok).toBe(true);
  });

  it("another agent's change is no user edit: told, not refused", async () => {
    await handleTool("outline", {}, A);
    await set(B, { x: 300 });
    const r = await set(A, { y: 5 });
    expect(r.ok && r.text).toContain("- agent-b changed slide 1");
  });

  it("nor is it when another reads in the middle of the batch", async () => {
    await handleTool("outline", {}, A);
    setAi({ speed: "fast" });
    const run = handleTool("apply", { ops: [{ op: "update", target: "t", props: { x: 300 } }, { op: "addSlide" }, { op: "addSlide" }], label: "x" }, B);
    await vi.waitFor(() => expect(getState().ai.job?.done).toBe(1));
    await handleTool("outline", {}, { key: "c", name: "c" });
    expect((await run).ok).toBe(true);
    setAi({ speed: "instant" });
    expect((await set(A, { y: 5 })).ok).toBe(true);
  });

  it("a session that has read nothing is held by what any agent was last shown, as a client reconnecting for every call was", async () => {
    await handleTool("outline", {}, { key: "c1", name: "cm" });
    commit([{ op: "update", target: "t", props: { x: 300 } }]);
    expect(refused(await set({ key: "c2", name: "cm" }, { x: 5 }))).toBe(true);
    await handleTool("outline", {}, { key: "c3", name: "cm" });
    expect((await set({ key: "c4", name: "cm" }, { x: 5 })).ok).toBe(true);
  });
});

it("what is kept of 300 clients over 30 slides is small, is numbers, and forgets the slides that went", () => {
  const d = newDeck();
  for (let i = 0; i < 30; i++) d.slides.push({ ...newSlide(), elements: [{ id: `e${i}`, name: "t", type: "text", x: 0, y: 0, w: 900, h: 400, paragraphs: [{ runs: [{ text: `words of slide ${i} `.repeat(200) }] }] }] });
  setDeck(d, null);
  for (let c = 0; c < 300; c++) {
    const prev = getState().deck;
    const r = commit([{ op: "update", target: `e${c % 30}`, props: { x: c } }]);
    if (!r.ok) throw new Error(r.message);
    own(prev);
    remember(r.deck.slides, `client-${c}`);
    wrote({ key: `client-${c}`, name: "cm" }, prev, r.deck);
  }
  const kept = seenState(), json = JSON.stringify(kept);
  expect(kept.agents).toHaveLength(256);
  expect(json).not.toContain("words of slide");
  expect(json.length).toBeLessThan(500_000); // 8,192 reads
  // A long session of slides made and deleted: one agent, 3000 slides come and gone.
  for (let i = 0; i < 3000; i++) {
    commit([{ op: "addSlide" }]);
    remember(getState().deck.slides, "long");
    commit([{ op: "deleteSlide", slide: getState().deck.slides.length - 1 }]);
  }
  const after = seenState();
  expect(after.shown.length).toBeLessThan(200);
  expect(after.agents.find(([k]) => k === "long")![2].length).toBeLessThan(200);
  expect(after.edited.length).toBeLessThan(5000);
});
