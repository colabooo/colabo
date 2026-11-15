// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { App } from "./App";
import { readDeckFile, writeDeckFile } from "./fileio";
import { commit, getState, setDeck, setEditing } from "./store";
import { newDeck } from "../core/model";
import { flushRecovery } from "./recovery-lifecycle";

const native = vi.hoisted(() => ({ close: null as null | ((e: {preventDefault: () => void}) => Promise<void>), destroy: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({onCloseRequested: async (fn: typeof native.close) => {native.close=fn;return () => {};}, destroy: native.destroy}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ask: vi.fn(), open: vi.fn(), save: vi.fn()}));
vi.mock("./fileio", () => ({readDeckFile: vi.fn(), writeDeckFile: vi.fn()}));
vi.mock("./Canvas", () => ({Canvas: () => null}));
vi.mock("./Inspector", () => ({Inspector: () => null}));
vi.mock("./SlideList", () => ({SlideList: () => null}));
vi.mock("./Toolbar", () => ({Toolbar: () => null}));
vi.mock("./ExportMenu", () => ({ExportMenu: () => null}));
vi.mock("../present/Presenter", () => ({Presenter: () => null, startPresenting: vi.fn()}));
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
const deferred = <T>() => {let resolve!: (v:T) => void; const promise = new Promise<T>(r => {resolve=r;}); return {promise,resolve};};
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
const add = () => act(() => {expect(commit([{op:"add",slide:0,element:{type:"text"}}]).ok).toBe(true);});
const key = (key: string) => act(async () => {window.dispatchEvent(new KeyboardEvent("keydown", {key,code:`Key${key.toUpperCase()}`,ctrlKey:true,bubbles:true}));});
beforeEach(async () => {
  vi.clearAllMocks(); Object.assign(window, {__TAURI_INTERNALS__:{}});
  vi.mocked(invoke).mockResolvedValue(null); vi.mocked(ask).mockResolvedValue(true);
  vi.mocked(readDeckFile).mockResolvedValue(newDeck()); vi.mocked(writeDeckFile).mockResolvedValue();
  setDeck(newDeck(),null); setEditing(null);
  host=document.body.appendChild(document.createElement("div"));
  await act(async () => {root=createRoot(host);root.render(createElement(App));});
});
afterEach(() => {act(() => root.unmount());host.remove();vi.restoreAllMocks();});

it("cancels open when a user commits while the file dialog is pending", async () => {
  const dialog=deferred<string>(); vi.mocked(open).mockReturnValueOnce(dialog.promise);
  await key("o"); add(); const deck=getState().deck;
  await act(async () => dialog.resolve("/next.colabo"));
  expect(getState().deck).toBe(deck); expect(getState().dirty).toBe(true);
});

it("cancels open when an edit or document replacement arrives during file reading", async () => {
  const reading=deferred<ReturnType<typeof newDeck>>(); vi.mocked(open).mockResolvedValue("/next.colabo");
  vi.mocked(readDeckFile).mockReturnValueOnce(reading.promise);
  await key("o"); add(); const deck=getState().deck;
  await act(async () => reading.resolve(newDeck())); expect(getState().deck).toBe(deck);
});

it("does not replace a document when editing starts during the open dialog", async () => {
  const dialog=deferred<string>(); vi.mocked(open).mockReturnValueOnce(dialog.promise);
  await key("o"); act(() => setEditing("pending")); const deck=getState().deck;
  await act(async () => dialog.resolve("/next.colabo")); expect(getState().deck).toBe(deck);
});

it("discards recovery only after confirming open and awaits clear before replacement", async () => {
  add(); await flushRecovery(); const old=getState().deck, clearing=deferred<void>();
  vi.mocked(open).mockResolvedValue("/next.colabo");
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_clear" ? clearing.promise : null);
  await key("o"); expect(getState().deck).toBe(old);
  await act(async () => clearing.resolve());
  expect(getState().filePath).toBe("/next.colabo"); expect(getState().dirty).toBe(false);
});

it("keeps edits made while the explicit discard clear is pending", async () => {
  add(); const clearing=deferred<void>(); vi.mocked(open).mockResolvedValue("/next.colabo");
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_clear" ? clearing.promise : null);
  await key("o"); add(); const deck=getState().deck;
  await act(async () => clearing.resolve());
  expect(getState().deck).toBe(deck); expect(getState().dirty).toBe(true);
  await flushRecovery(); expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

it("save-as cancels if a different document replaces the original during its dialog", async () => {
  const dialog=deferred<string>(); vi.mocked(save).mockReturnValueOnce(dialog.promise);
  add(); await key("s"); act(() => setDeck(newDeck(),null)); add();
  await act(async () => dialog.resolve("/old.colabo"));
  expect(writeDeckFile).not.toHaveBeenCalled(); expect(getState().filePath).toBeNull(); expect(getState().dirty).toBe(true);
});

it("a late save never marks a replacement saved and an older save retains newer recovery", async () => {
  const writing=deferred<void>(); vi.mocked(save).mockResolvedValue("/old.colabo");
  vi.mocked(writeDeckFile).mockReturnValueOnce(writing.promise);
  add(); await key("s"); act(() => setDeck(newDeck(),null)); add(); const deck=getState().deck;
  await act(async () => writing.resolve());
  expect(getState()).toMatchObject({deck,filePath:null,dirty:true});
  await flushRecovery(); expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

it("prevents native close synchronously and preserves recovery when canceled", async () => {
  add(); await flushRecovery(); vi.mocked(invoke).mockClear(); vi.mocked(ask).mockResolvedValue(false);
  const preventDefault=vi.fn(); const closing=native.close!({preventDefault});
  expect(preventDefault).toHaveBeenCalledOnce(); await act(async () => closing);
  expect(native.destroy).not.toHaveBeenCalled(); expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
});

it("awaits confirmed close/discard storage before destroying the native window", async () => {
  add(); const clearing=deferred<void>();
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_clear" ? clearing.promise : null);
  const closing=native.close!({preventDefault:vi.fn()});
  await act(async () => {await Promise.resolve();}); expect(native.destroy).not.toHaveBeenCalled();
  await act(async () => {clearing.resolve();await closing;}); expect(native.destroy).toHaveBeenCalledOnce();
});

it("reload unload flushes dirty data and never treats it as an explicit discard", async () => {
  add(); vi.mocked(invoke).mockClear();
  await act(async () => {window.dispatchEvent(new Event("beforeunload"));await flushRecovery();});
  expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
  expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

it("keeps a newer revision dirty and recoverable when its earlier save completes", async () => {
  const writing=deferred<void>(); vi.mocked(save).mockResolvedValue("/saved.colabo");
  vi.mocked(writeDeckFile).mockReturnValueOnce(writing.promise);
  add(); await key("s"); add(); const deck=getState().deck;
  await act(async () => writing.resolve());
  expect(getState()).toMatchObject({deck,filePath:"/saved.colabo",dirty:true});
  const {decodeRecovery}=await import("./recovery");
  const writes=vi.mocked(invoke).mock.calls.filter(([name])=>name==="recovery_write");
  expect(writes.length).toBeGreaterThan(0);
  const {data}=writes.at(-1)![1] as {data:number[]};
  expect(await decodeRecovery(new Uint8Array(data))).toEqual({deck,filePath:"/saved.colabo"});
});

it("awaits the latest snapshot before a reload shortcut navigates", async () => {
  const written=deferred<void>(), reload=vi.spyOn(window.location,"reload").mockImplementation(()=>{});
  vi.mocked(invoke).mockImplementation(async command=>command==="recovery_write" ? written.promise : null);
  add(); await key("r"); expect(reload).not.toHaveBeenCalled();
  await act(async()=>written.resolve()); expect(reload).toHaveBeenCalledOnce();
});

it("does not recreate discarded recovery when destruction emits beforeunload", async () => {
  add(); native.destroy.mockImplementationOnce(async()=>{window.dispatchEvent(new Event("beforeunload"));});
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(invoke).toHaveBeenCalledWith("recovery_clear");
  expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(false);
});

it("keeps corrupt recovery and its visible warning through open, save, and close until explicit stored discard", async () => {
  const {initializeRecovery,clearRecovery}=await import("./recovery-lifecycle");
  act(()=>root.unmount());
  vi.mocked(invoke).mockResolvedValue(new Uint8Array([1,2,3]).buffer);
  vi.mocked(ask).mockResolvedValue(false);
  await initializeRecovery();
  await act(async()=>{root=createRoot(host);root.render(createElement(App));});
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("recovery/draft.zip");
  vi.mocked(invoke).mockClear(); vi.mocked(open).mockResolvedValue("/next.colabo");
  await key("o"); expect(getState().filePath).toBe("/next.colabo");
  await key("s");
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("recovery/draft.zip");
  vi.mocked(ask).mockResolvedValue(true); vi.mocked(invoke).mockResolvedValue(null);
  await act(async()=>{[...host.querySelectorAll('button')].find(button=>button.textContent==="Discard stored recovery")!.click();});
  expect(invoke).toHaveBeenCalledWith("recovery_clear");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await clearRecovery();
});
