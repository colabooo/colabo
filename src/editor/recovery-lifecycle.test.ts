// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { strToU8, zipSync } from "fflate";
import { declare } from "../core/fixtures/zip";
import { newDeck } from "../core/model";
import { commit, getState, markSaved, select, setAi, setDeck, setEditing, setTableCell, setView, undo } from "./store";
import * as codec from "./recovery";
import { clearRecovery, discardRecovery, flushRecovery, initializeRecovery, startRecovery } from "./recovery-lifecycle";
import { notePendingEdit, registerPendingEdit } from "./pending-edit";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("./recovery", { spy: true });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
const add = () => expect(commit([{op:"add",slide:0,element:{type:"text"}}]).ok).toBe(true);
const calls = (command: string) => vi.mocked(invoke).mock.calls.filter(([name]) => name === command);
const latest = async () => codec.decodeRecovery(calls("recovery_write").at(-1)![1] as Uint8Array);
let stop: (() => void) | undefined;
const error = vi.fn();
beforeEach(async () => {
  vi.useFakeTimers(); vi.clearAllMocks();
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  vi.mocked(invoke).mockResolvedValue(null);
  vi.mocked(ask).mockResolvedValue(true);
  setDeck(newDeck(), null);
  await initializeRecovery();
  stop = startRecovery(error);
});
afterEach(async () => {
  stop?.(); stop = undefined;
  await clearRecovery();
  vi.restoreAllMocks(); vi.useRealTimers();
});

it("debounces only committed deck/path/dirty changes for 500 ms", async () => {
  select([]); setAi({cursor:{x:1,y:2,slide:"s",at:0}}); setView({x:10,y:10,zoom:1});
  await vi.advanceTimersByTimeAsync(1000);
  expect(calls("recovery_write")).toHaveLength(0);
  add(); await vi.advanceTimersByTimeAsync(499); expect(calls("recovery_write")).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect((await latest()).deck).toEqual(getState().deck);
  expect((await latest()).filePath).toBeNull();
});

it("writes a draft during a long run of changes (an agent's ops every 250 ms), not only after it", async () => {
  for (let i = 0; i < 4; i++) { add(); await vi.advanceTimersByTimeAsync(250); }
  expect(calls("recovery_write").length).toBeGreaterThan(0);
});

it("writes edits of a saved document and clears after undo to clean", async () => {
  setDeck(newDeck(), "/saved.colabo"); add();
  await vi.advanceTimersByTimeAsync(500);
  expect((await latest()).filePath).toBe("/saved.colabo");
  undo(); await flushRecovery();
  expect(calls("recovery_clear").length).toBeGreaterThan(0);
  expect(getState().dirty).toBe(false);
});

it("does not clear newer edits when an older save completes", async () => {
  add(); const written = getState().deck;
  add(); markSaved("/saved.colabo", written, "8:64");
  await flushRecovery();
  expect(calls("recovery_clear")).toHaveLength(0);
  expect((await latest()).deck).toEqual(getState().deck);
  expect(await latest()).toMatchObject({ filePath: "/saved.colabo", fileStamp: "8:64" });
});

it("skips a superseded encode and flushes the newest deck", async () => {
  const encoded = deferred<Uint8Array>();
  vi.mocked(codec.encodeRecovery).mockReturnValueOnce(encoded.promise);
  add(); await vi.advanceTimersByTimeAsync(500);
  add(); encoded.resolve(new Uint8Array([1]));
  await flushRecovery();
  expect(calls("recovery_write")).toHaveLength(1);
  expect((await latest()).deck).toEqual(getState().deck);
});

it("clear invalidates a delayed encode without waiting for it", async () => {
  const encoded = deferred<Uint8Array>();
  vi.mocked(codec.encodeRecovery).mockReturnValueOnce(encoded.promise);
  add(); await vi.advanceTimersByTimeAsync(500);
  await clearRecovery(); encoded.resolve(new Uint8Array([1]));
  await Promise.resolve(); await Promise.resolve();
  expect(calls("recovery_write")).toHaveLength(0);
});

it("serializes clear after an in-flight write, then persists edits made during clear", async () => {
  const written = deferred<void>(), cleared = deferred<void>();
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === "recovery_write" && calls(command).length === 1) await written.promise;
    if (command === "recovery_clear") await cleared.promise;
    return null;
  });
  add(); await vi.advanceTimersByTimeAsync(500);
  const clearing = clearRecovery();
  await Promise.resolve(); expect(calls("recovery_clear")).toHaveLength(0);
  written.resolve(); await vi.advanceTimersByTimeAsync(0);
  expect(calls("recovery_clear")).toHaveLength(1);
  add(); cleared.resolve(); await clearing; await flushRecovery();
  expect((await latest()).deck).toEqual(getState().deck);
});

it("flush waits for storage and includes edits made during the write", async () => {
  const written = deferred<void>();
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === "recovery_write" && calls(command).length === 1) await written.promise;
    return null;
  });
  add(); let done = false;
  const flushing = flushRecovery().then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(0); expect(done).toBe(false);
  add(); written.resolve(); await flushing;
  expect(calls("recovery_write")).toHaveLength(2);
  expect((await latest()).deck).toEqual(getState().deck);
});

it("reports write errors and never marks the original saved", async () => {
  vi.mocked(invoke).mockRejectedValue(new Error("read-only recovery directory"));
  add(); await vi.advanceTimersByTimeAsync(500);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("read-only"));
  expect(getState().dirty).toBe(true);
  vi.mocked(invoke).mockResolvedValue(null);
});

it("restores startup recovery before editing without clearing it", async () => {
  stop?.(); const deck = newDeck();
  const bytes = await codec.encodeRecovery(deck, "/original.colabo");
  vi.mocked(invoke).mockResolvedValue(bytes.buffer);
  await initializeRecovery();
  expect(ask).toHaveBeenCalledWith("Recover unsaved changes?", expect.anything());
  expect(getState()).toMatchObject({deck,filePath:"/original.colabo",dirty:true});
  expect(calls("recovery_clear")).toHaveLength(0);
});

it("after the page's web process ended, restores this session's draft at once: no prompt holds the agent's next call (r2)", async () => {
  stop?.(); const deck = newDeck();
  vi.mocked(invoke).mockResolvedValue((await codec.encodeRecovery(deck, "/talk.colabo")).buffer);
  await initializeRecovery(false);
  expect(ask).not.toHaveBeenCalled();
  expect(calls("ai_waiting")).toHaveLength(0);
  expect(getState()).toMatchObject({deck,filePath:"/talk.colabo",dirty:true});
  vi.mocked(invoke).mockResolvedValue(null);
});

it("tells the AI bridge it is waiting for the user while a startup recovery prompt is open", async () => {
  stop?.();
  for (const [bytes, dialog] of [[(await codec.encodeRecovery(newDeck(), null)).buffer, ask], [new Uint8Array([1,2,3]).buffer, message]] as const) {
    const answer = deferred<never>();
    vi.mocked(invoke).mockClear();
    vi.mocked(invoke).mockImplementation(async command => command === "recovery_read" ? bytes : command === "recovery_set_aside" ? "draft-unreadable-1.zip" : null);
    vi.mocked(dialog).mockReturnValueOnce(answer.promise);
    const done = initializeRecovery();
    await vi.waitFor(() => expect(dialog).toHaveBeenCalled());
    expect(calls("ai_waiting")).toEqual([["ai_waiting", {waiting: true}]]);
    answer.resolve(false as never); await done;
    expect(calls("ai_waiting")).toEqual([["ai_waiting", {waiting: true}], ["ai_waiting", {waiting: false}]]);
    vi.mocked(dialog).mockClear();
  }
  vi.mocked(invoke).mockResolvedValue(null);
});

it("still asks about recovery when the AI bridge cannot be told", async () => {
  stop?.();
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "ai_waiting") throw new Error("no bridge");
    return command === "recovery_read" ? (await codec.encodeRecovery(newDeck(), "/kept.colabo")).buffer : null;
  });
  await initializeRecovery();
  expect(ask).toHaveBeenCalledWith("Recover unsaved changes?", expect.anything());
  expect(getState().filePath).toBe("/kept.colabo");
});

it("sets a declined startup draft aside as a discarded copy before allowing editing", async () => {
  stop?.(); const moved = deferred<string>();
  const bytes = await codec.encodeRecovery(newDeck(), null);
  vi.mocked(ask).mockResolvedValue(false);
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_read" ? bytes.buffer : command === "recovery_set_aside" ? moved.promise : null);
  let done = false; const initialized = initializeRecovery().then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(0); expect(done).toBe(false);
  moved.resolve("discarded-1.zip"); await initialized;
  expect(calls("recovery_set_aside")).toEqual([["recovery_set_aside", {kind: "discarded"}]]);
  expect(calls("recovery_clear")).toHaveLength(0);
  expect(getState().dirty).toBe(false);
});

it("sets an unreadable startup draft aside, says where it was kept, and keeps recovering", async () => {
  stop?.();
  vi.mocked(invoke).mockImplementation(async command =>
    command === "recovery_read" ? new Uint8Array([1,2,3]).buffer : command === "recovery_set_aside" ? "draft-unreadable-7.zip" : null);
  await initializeRecovery(); stop = startRecovery(error);
  expect(calls("recovery_set_aside")).toEqual([["recovery_set_aside", {kind: "draft-unreadable"}]]);
  expect(message).toHaveBeenCalledWith(expect.stringContaining("draft-unreadable-7.zip"), expect.anything());
  expect(ask).not.toHaveBeenCalled();
  expect(calls("ai_waiting")).toEqual([["ai_waiting", {waiting: true}], ["ai_waiting", {waiting: false}]]);
  add(); await vi.advanceTimersByTimeAsync(500);
  expect((await latest()).deck).toEqual(getState().deck);
  expect(error).not.toHaveBeenCalledWith(expect.any(String));
});

it("sets aside a draft that declares more than the size caps, like any unreadable draft", async () => {
  stop?.();
  const huge = declare(zipSync({ "recovery.json": strToU8('{"version":1,"filePath":null}'), "document.colabo": strToU8("x") }), "document.colabo", 0xffffffff);
  vi.mocked(invoke).mockImplementation(async command =>
    command === "recovery_read" ? huge.buffer : command === "recovery_set_aside" ? "draft-unreadable-8.zip" : null);
  await initializeRecovery(); stop = startRecovery(error);
  expect(calls("recovery_set_aside")).toEqual([["recovery_set_aside", {kind: "draft-unreadable"}]]);
  expect(message).toHaveBeenCalledWith(expect.stringMatching(/file too large: document\.colabo .*draft-unreadable-8\.zip/), expect.anything());
  expect(ask).not.toHaveBeenCalled();
});

it("discarding flushes the latest edit into the discarded copy instead of deleting it", async () => {
  add(); // not yet written: still inside the 500 ms debounce
  await discardRecovery();
  const order = vi.mocked(invoke).mock.calls.map(([name]) => name).filter(name => name !== "recovery_read");
  expect(order).toEqual(["recovery_write", "recovery_set_aside"]);
  expect(calls("recovery_set_aside")[0][1]).toEqual({kind: "discarded"});
  expect((await latest()).deck).toEqual(getState().deck);
  expect(calls("recovery_clear")).toHaveLength(0);
});

it("snapshots text typed into an open editor, even in a clean document, without committing it", async () => {
  setDeck(newDeck(), "/clean.colabo"); add(); const id = getState().selection[0] ?? getState().deck.slides[0].elements[0].id;
  markSaved("/clean.colabo", getState().deck); await flushRecovery(); vi.mocked(invoke).mockClear();
  setEditing(id);
  const typed = [{runs: [{text: "half a sentence"}]}];
  let text: typeof typed | null = typed;
  const unregister = registerPendingEdit(() => text && {id, paragraphs: text});
  // Typing continuously still snapshots within the delay, rather than waiting for a pause.
  for (let i = 0; i < 6; i++) { notePendingEdit(); await vi.advanceTimersByTimeAsync(100); }
  expect(calls("recovery_write")).toHaveLength(1);
  const snapshot = (await latest()).deck.slides[0].elements.find(e => e.id === id);
  expect(snapshot?.paragraphs).toEqual(typed);
  expect(getState().dirty).toBe(false);
  expect(getState().history.past).toHaveLength(1); // only the add; the typing is not a commit
  text = null; setEditing(null); unregister();
  await vi.advanceTimersByTimeAsync(500);
  expect(calls("recovery_clear")).toHaveLength(1);
});

it("snapshots an open table cell's text into that cell", async () => {
  expect(commit([{op:"add",slide:0,element:{type:"table"}}]).ok).toBe(true);
  const table = getState().deck.slides[0].elements[0] as Extract<ReturnType<typeof newDeck>["slides"][number]["elements"][number], {type: "table"}>;
  setTableCell({id: table.id, row: 1, col: 0, endRow: 1, endCol: 0}); setEditing(table.id);
  const unregister = registerPendingEdit(() => ({id: `${table.id}:1:0`, paragraphs: [{runs: [{text: "cell"}]}]}));
  notePendingEdit(); await vi.advanceTimersByTimeAsync(500);
  const saved = (await latest()).deck.slides[0].elements[0] as typeof table;
  expect(saved.cells[1][0].paragraphs).toEqual([{runs: [{text: "cell"}]}]);
  unregister(); setEditing(null);
});

it("preserves corrupt recovery until explicit discard when it cannot be set aside, and reports why recovery is paused", async () => {
  stop?.();
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === "recovery_set_aside") throw new Error("access denied");
    return command === "recovery_read" ? new Uint8Array([1,2,3]).buffer : null;
  });
  vi.mocked(ask).mockResolvedValue(false);
  await initializeRecovery(); stop = startRecovery(error);
  add(); await vi.advanceTimersByTimeAsync(500); await flushRecovery();
  expect(calls("recovery_write")).toHaveLength(0);
  expect(calls("recovery_clear")).toHaveLength(0);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("recovery/draft.zip"));
  expect(ask).toHaveBeenCalledWith(expect.stringContaining("Discard"), expect.anything());
  vi.mocked(invoke).mockResolvedValue(null);
  await clearRecovery(); await flushRecovery();
  expect(calls("recovery_write")).toHaveLength(1);
});


it("clears a transient recovery warning after a later snapshot succeeds", async () => {
  vi.mocked(invoke).mockRejectedValueOnce(new Error("permission denied"));
  add(); await vi.advanceTimersByTimeAsync(500);
  expect(error).toHaveBeenLastCalledWith(expect.stringContaining("permission denied"));
  add(); await vi.advanceTimersByTimeAsync(500);
  expect(error).toHaveBeenLastCalledWith(null);
});
