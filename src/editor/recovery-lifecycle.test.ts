// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { newDeck } from "../core/model";
import { commit, getState, markSaved, select, setAi, setDeck, setView, undo } from "./store";
import * as codec from "./recovery";
import { clearRecovery, flushRecovery, initializeRecovery, startRecovery } from "./recovery-lifecycle";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn() }));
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
  select([]); setAi({cursor:{x:1,y:2,slide:"s",label:"AI",at:0}}); setView({x:10,y:10,zoom:1});
  await vi.advanceTimersByTimeAsync(1000);
  expect(calls("recovery_write")).toHaveLength(0);
  add(); await vi.advanceTimersByTimeAsync(499); expect(calls("recovery_write")).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect((await latest()).deck).toEqual(getState().deck);
  expect((await latest()).filePath).toBeNull();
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
  add(); markSaved("/saved.colabo", written);
  await flushRecovery();
  expect(calls("recovery_clear")).toHaveLength(0);
  expect((await latest()).deck).toEqual(getState().deck);
  expect((await latest()).filePath).toBe("/saved.colabo");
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

it("tells the AI bridge it is waiting for the user while a startup recovery prompt is open", async () => {
  stop?.();
  for (const bytes of [(await codec.encodeRecovery(newDeck(), null)).buffer, new Uint8Array([1,2,3]).buffer]) {
    const answer = deferred<boolean>();
    vi.mocked(invoke).mockClear(); vi.mocked(invoke).mockResolvedValueOnce(bytes);
    vi.mocked(ask).mockReturnValueOnce(answer.promise);
    const done = initializeRecovery();
    await vi.waitFor(() => expect(ask).toHaveBeenCalled());
    expect(calls("ai_waiting")).toEqual([["ai_waiting", {waiting: true}]]);
    answer.resolve(false); await done;
    expect(calls("ai_waiting")).toEqual([["ai_waiting", {waiting: true}], ["ai_waiting", {waiting: false}]]);
    vi.mocked(ask).mockClear();
  }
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

it("awaits explicit startup discard before allowing editing", async () => {
  stop?.(); const cleared = deferred<void>();
  const bytes = await codec.encodeRecovery(newDeck(), null);
  vi.mocked(ask).mockResolvedValue(false);
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_read" ? bytes.buffer : cleared.promise);
  let done = false; const initialized = initializeRecovery().then(() => { done = true; });
  await vi.advanceTimersByTimeAsync(0); expect(done).toBe(false);
  cleared.resolve(); await initialized;
  expect(calls("recovery_clear")).toHaveLength(1);
  expect(getState().dirty).toBe(false);
});

it("preserves corrupt recovery until explicit discard, and reports why recovery is paused", async () => {
  stop?.(); vi.mocked(invoke).mockResolvedValue(new Uint8Array([1,2,3]).buffer);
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
