// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ask, message, open, save } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { Canvas } from "./Canvas";
import { App } from "./App";
import { fileStamp, readDeckFile, writeDeckFile } from "./fileio";
import { commit, getState, select, setAi, setDeck, setEditing, setScope } from "./store";
const setScopeNull = () => setScope(null);
import { newDeck } from "../core/model";
import { flushRecovery } from "./recovery-lifecycle";
import { Editable } from "./Editable";
import { setLang } from "../i18n";
import { imageError as reportImageError, readImagePath } from "./images";
import { inspectImage } from "../core/assets";

const native = vi.hoisted(() => ({ close: null as null | ((e: {preventDefault: () => void}) => Promise<void>) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({onCloseRequested: async (fn: typeof native.close) => {native.close=fn;return () => {};}}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ask: vi.fn(), message: vi.fn(), open: vi.fn(), save: vi.fn()}));
vi.mock("./fileio", async (orig) => ({...(await orig<typeof import("./fileio")>()), readDeckFile: vi.fn(), writeDeckFile: vi.fn(), fileStamp: vi.fn()}));
vi.mock("./Canvas", () => ({Canvas: vi.fn(() => null)}));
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
  vi.clearAllMocks(); vi.mocked(Canvas).mockReturnValue(createElement("div")); Object.assign(window, {__TAURI_INTERNALS__:{}});
  vi.mocked(invoke).mockResolvedValue(null); vi.mocked(ask).mockResolvedValue(true); vi.mocked(message).mockResolvedValue("Don't Save");
  vi.mocked(readDeckFile).mockResolvedValue(newDeck()); vi.mocked(writeDeckFile).mockResolvedValue(null); vi.mocked(fileStamp).mockResolvedValue(null);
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

it("sets recovery aside only after confirming open and awaits it before replacement", async () => {
  add(); await flushRecovery(); const old=getState().deck, clearing=deferred<void>();
  vi.mocked(open).mockResolvedValue("/next.colabo");
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_set_aside" ? clearing.promise : null);
  await key("o"); expect(getState().deck).toBe(old);
  await act(async () => clearing.resolve());
  expect(getState().filePath).toBe("/next.colabo"); expect(getState().dirty).toBe(false);
});

it("keeps edits made while the explicit discard is pending", async () => {
  add(); const clearing=deferred<void>(); vi.mocked(open).mockResolvedValue("/next.colabo");
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_set_aside" ? clearing.promise : null);
  await key("o"); add(); const deck=getState().deck;
  await act(async () => clearing.resolve());
  expect(getState().deck).toBe(deck); expect(getState().dirty).toBe(true);
  await flushRecovery(); expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

// An edit landing at any microtask after the recovery hand-off resumes: the final unchanged check must run
// right before the replacement or close, so the edit is either kept in the deck or flushed to recovery.
const ticks = async (n: number) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
const edit = () => { const r = commit([{op:"add",slide:0,element:{type:"text"}}]); if (!r.ok) throw new Error(r.message); return r.created[0]; };
const inDeck = (id: string) => getState().deck.slides[0].elements.some((el) => el.id === id);

it("keeps an edit that lands while open finishes its recovery hand-off", async () => {
  for (let k = 0; k < 30; k++) {
    act(() => setDeck(newDeck(), null)); add();
    const clearing = deferred<void>(); vi.mocked(open).mockResolvedValue("/next.colabo");
    vi.mocked(invoke).mockImplementation(async command => command === "recovery_set_aside" ? clearing.promise : null);
    await key("o");
    let id = "";
    await act(async () => { clearing.resolve(); await ticks(k); id = edit(); await ticks(50); });
    expect(inDeck(id), `edit after ${k} ticks`).toBe(true);
  }
});

it("never finishes a close past an edit that lands during its recovery hand-off", async () => {
  for (let k = 0; k < 30; k++) {
    act(() => root.unmount()); await act(async () => { root = createRoot(host); root.render(createElement(App)); });
    act(() => setDeck(newDeck(), null)); add();
    const clearing = deferred<void>(); let edited = false, lost = false, flushedAfterEdit = false;
    vi.mocked(invoke).mockImplementation(async command => {
      if (command === "finish_close" && edited) lost = true;
      if (command === "recovery_write" && edited) flushedAfterEdit = true;
      return command === "recovery_set_aside" ? clearing.promise : null;
    });
    const closing = native.close!({preventDefault: vi.fn()});
    await act(async () => { await ticks(20); clearing.resolve(); await ticks(k); edit(); edited = true; await closing; await ticks(50); });
    expect(lost, `edit after ${k} ticks`).toBe(false);
    if (!vi.mocked(invoke).mock.calls.some(([name]) => name === "finish_close")) expect(flushedAfterEdit, `flush after ${k} ticks`).toBe(true);
    vi.mocked(invoke).mockClear();
  }
});

it("save-as cancels if a different document replaces the original during its dialog", async () => {
  const dialog=deferred<string>(); vi.mocked(save).mockReturnValueOnce(dialog.promise);
  add(); await key("s"); act(() => setDeck(newDeck(),null)); add();
  await act(async () => dialog.resolve("/old.colabo"));
  expect(writeDeckFile).not.toHaveBeenCalled(); expect(getState().filePath).toBeNull(); expect(getState().dirty).toBe(true);
});

it("Ctrl+Shift+S always asks for a path, then saves there and flushes recovery", async () => {
  vi.mocked(save).mockResolvedValue("/copy.colabo");
  act(() => setDeck(newDeck(), "/orig.colabo")); add();
  await act(async () => {window.dispatchEvent(new KeyboardEvent("keydown", {key:"S",code:"KeyS",ctrlKey:true,shiftKey:true,bubbles:true}));});
  expect(save).toHaveBeenCalledWith(expect.objectContaining({defaultPath:"/orig.colabo"}));
  expect(writeDeckFile).toHaveBeenCalledWith("/copy.colabo", getState().deck, null);
  expect(getState().filePath).toBe("/copy.colabo"); expect(getState().dirty).toBe(false);
  vi.mocked(save).mockClear(); await key("s");
  expect(save).not.toHaveBeenCalled(); expect(writeDeckFile).toHaveBeenLastCalledWith("/copy.colabo", getState().deck, null);
});

it("saving over the open file asks when another program changed it, and cancel writes nothing", async () => {
  vi.mocked(open).mockResolvedValue("/mine.colabo"); vi.mocked(fileStamp).mockResolvedValue("1:10");
  await act(async () => {window.dispatchEvent(new KeyboardEvent("keydown", {key:"o",code:"KeyO",ctrlKey:true,bubbles:true}));});
  expect(getState()).toMatchObject({filePath:"/mine.colabo", fileStamp:"1:10"});
  add();
  // The file changed on disk: the checked write refuses.
  vi.mocked(writeDeckFile).mockImplementation(async (_p, _d, expect) => { if (expect === "1:10") throw "file_changed: /mine.colabo: changed"; return "3:30"; });
  vi.mocked(ask).mockResolvedValueOnce(false);
  await key("s");
  expect(ask).toHaveBeenCalledOnce(); expect(writeDeckFile).toHaveBeenCalledOnce();
  expect(writeDeckFile).toHaveBeenLastCalledWith("/mine.colabo", getState().deck, "1:10");
  expect(getState()).toMatchObject({dirty:true, fileStamp:"1:10"});
  // Overwrite: written without the check, and the stamp is the new file's.
  vi.mocked(ask).mockResolvedValueOnce(true);
  await key("s");
  expect(writeDeckFile).toHaveBeenLastCalledWith("/mine.colabo", getState().deck);
  expect(getState()).toMatchObject({dirty:false, fileStamp:"3:30"});
  // The next save checks against that stamp and needs no question.
  vi.mocked(ask).mockClear(); add(); await key("s");
  expect(writeDeckFile).toHaveBeenLastCalledWith("/mine.colabo", getState().deck, "3:30");
  expect(ask).not.toHaveBeenCalled(); expect(getState().dirty).toBe(false);
});

it("save-as from the file menu keeps the document guard when the deck is replaced during its dialog", async () => {
  const dialog=deferred<string>(); vi.mocked(save).mockReturnValueOnce(dialog.promise);
  act(() => setDeck(newDeck(), "/orig.colabo")); add();
  await act(async () => (host.querySelector('[aria-label="File menu"]') as HTMLButtonElement).click());
  const item = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b => b.textContent?.startsWith("Save as"))!;
  await act(async () => item.click());
  act(() => setDeck(newDeck(),null));
  await act(async () => dialog.resolve("/copy.colabo"));
  expect(writeDeckFile).not.toHaveBeenCalled(); expect(getState().filePath).toBeNull();
});

it("a late save never marks a replacement saved and an older save retains newer recovery", async () => {
  const writing=deferred<string | null>(); vi.mocked(save).mockResolvedValue("/old.colabo");
  vi.mocked(writeDeckFile).mockReturnValueOnce(writing.promise);
  add(); await key("s"); act(() => setDeck(newDeck(),null)); add(); const deck=getState().deck;
  await act(async () => writing.resolve(null));
  expect(getState()).toMatchObject({deck,filePath:null,dirty:true});
  await flushRecovery(); expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

it("prevents native close synchronously and preserves recovery when canceled", async () => {
  add(); await flushRecovery(); vi.mocked(invoke).mockClear(); vi.mocked(message).mockResolvedValue("Cancel");
  const preventDefault=vi.fn(); const closing=native.close!({preventDefault});
  expect(preventDefault).toHaveBeenCalledOnce(); await act(async () => closing);
  expect(invoke).not.toHaveBeenCalledWith("finish_close"); expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
  expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_set_aside")).toBe(false);
  expect(writeDeckFile).not.toHaveBeenCalled();
});

it("awaits confirmed close/discard storage before completing native exit", async () => {
  add(); const clearing=deferred<void>();
  vi.mocked(invoke).mockImplementation(async command => command === "recovery_set_aside" ? clearing.promise : null);
  const closing=native.close!({preventDefault:vi.fn()});
  await act(async () => {await Promise.resolve();}); expect(invoke).not.toHaveBeenCalledWith("finish_close");
  await act(async () => {clearing.resolve();await closing;}); expect(invoke).toHaveBeenCalledWith("finish_close");
});

it("beforeunload requests a dirty snapshot without treating reload as discard", async () => {
  add(); vi.mocked(invoke).mockClear();
  await act(async () => {window.dispatchEvent(new Event("beforeunload"));});
  expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
  expect(vi.mocked(invoke).mock.calls.some(([name])=>name==="recovery_write")).toBe(true);
});

it("keeps a newer revision dirty and recoverable when its earlier save completes", async () => {
  const writing=deferred<string | null>(); vi.mocked(save).mockResolvedValue("/saved.colabo");
  vi.mocked(writeDeckFile).mockReturnValueOnce(writing.promise);
  add(); await key("s"); add(); const deck=getState().deck;
  await act(async () => writing.resolve(null));
  expect(getState()).toMatchObject({deck,filePath:"/saved.colabo",dirty:true});
  const {decodeRecovery}=await import("./recovery");
  const writes=vi.mocked(invoke).mock.calls.filter(([name])=>name==="recovery_write");
  expect(writes.length).toBeGreaterThan(0);
  const data = writes.at(-1)![1] as Uint8Array;
  expect(await decodeRecovery(new Uint8Array(data))).toEqual({deck,filePath:"/saved.colabo",fileStamp:null});
});

it("awaits the latest snapshot before a reload shortcut navigates", async () => {
  const written=deferred<void>(), reload=vi.spyOn(window.location,"reload").mockImplementation(()=>{});
  vi.mocked(invoke).mockImplementation(async command=>command==="recovery_write" ? written.promise : null);
  add(); await key("r"); expect(reload).not.toHaveBeenCalled();
  await act(async()=>written.resolve()); expect(reload).toHaveBeenCalledOnce();
});

const names = () => vi.mocked(invoke).mock.calls.map(([name]) => name);

it("does not recreate discarded recovery when destruction emits beforeunload", async () => {
  add(); vi.mocked(invoke).mockImplementation(async command => { if (command === "finish_close") window.dispatchEvent(new Event("beforeunload")); return null; });
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  // The latest work is written once, then set aside; nothing is written after that.
  expect(names().filter(name => name.startsWith("recovery_") && name !== "recovery_read")).toEqual(["recovery_write", "recovery_set_aside"]);
  expect(invoke).toHaveBeenCalledWith("recovery_set_aside", {kind: "discarded"});
  expect(invoke).not.toHaveBeenCalledWith("recovery_clear");
});

it("asks Save / Don't Save / Cancel with Save as the first (default) button", async () => {
  act(() => setDeck(newDeck(), "C:\\decks\\pitch.colabo")); add(); vi.mocked(message).mockResolvedValue("Cancel");
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(message).toHaveBeenCalledWith("Save changes to pitch.colabo?", expect.objectContaining({buttons: {yes: "Save", no: "Don't Save", cancel: "Cancel"}}));
});

it("Save in the close prompt saves (Save As when untitled), then closes", async () => {
  add(); vi.mocked(message).mockResolvedValue("Save"); vi.mocked(save).mockResolvedValue("/new.colabo");
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(save).toHaveBeenCalledOnce(); expect(writeDeckFile).toHaveBeenCalledWith("/new.colabo", getState().deck, null);
  expect(getState()).toMatchObject({filePath: "/new.colabo", dirty: false});
  expect(invoke).toHaveBeenCalledWith("finish_close");
  expect(names()).not.toContain("recovery_set_aside");
});

it("Save in the close prompt keeps the window open when the save is canceled or fails", async () => {
  add(); vi.mocked(message).mockResolvedValue("Save"); vi.mocked(save).mockResolvedValue(null);
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(writeDeckFile).not.toHaveBeenCalled(); expect(invoke).not.toHaveBeenCalledWith("finish_close");
  vi.mocked(save).mockResolvedValue("/x.colabo"); vi.mocked(writeDeckFile).mockRejectedValueOnce(new Error("disk full"));
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(invoke).not.toHaveBeenCalledWith("finish_close"); expect(getState().dirty).toBe(true);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("disk full");
  expect(names()).not.toContain("recovery_set_aside"); expect(names()).not.toContain("recovery_clear");
});

it("Save in the open prompt saves before choosing the next deck", async () => {
  act(() => setDeck(newDeck(), "/orig.colabo")); add(); const edited=getState().deck;
  vi.mocked(message).mockResolvedValue("Save"); vi.mocked(open).mockResolvedValue("/next.colabo");
  await key("o");
  expect(writeDeckFile).toHaveBeenCalledWith("/orig.colabo", edited, null);
  expect(vi.mocked(writeDeckFile).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(open).mock.invocationCallOrder[0]);
  expect(getState()).toMatchObject({filePath: "/next.colabo", dirty: false});
  expect(names()).not.toContain("recovery_set_aside");
});

it("keeps corrupt recovery and its visible warning through open, save, and close until explicit stored discard", async () => {
  const {initializeRecovery,clearRecovery}=await import("./recovery-lifecycle");
  act(()=>root.unmount());
  // Recovery pauses only when the unreadable draft cannot be moved aside.
  vi.mocked(invoke).mockImplementation(async command => { if (command === "recovery_set_aside") throw new Error("locked"); return new Uint8Array([1,2,3]).buffer; });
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


it("routes native app Quit through the same decision without duplicate prompts", async () => {
  const callback=vi.mocked(listen).mock.calls.find(([name])=>name==="app-close-requested")?.[1];
  expect(callback).toBeTypeOf("function");
  add(); await flushRecovery(); vi.mocked(invoke).mockClear();
  const decision=deferred<string>(); vi.mocked(message).mockReturnValueOnce(decision.promise);
  await act(async()=>{callback!({event:"app-close-requested",id:1,payload:null});});
  await act(async()=>{callback!({event:"app-close-requested",id:2,payload:null});await native.close!({preventDefault:vi.fn()});});
  expect(message).toHaveBeenCalledOnce(); expect(invoke).not.toHaveBeenCalledWith("finish_close");
  await act(async()=>decision.resolve("Cancel"));
  expect(names()).not.toContain("recovery_set_aside"); expect(getState().dirty).toBe(true);
  vi.mocked(message).mockResolvedValue("Don't Save");
  await act(async()=>{callback!({event:"app-close-requested",id:3,payload:null});});
  expect(invoke).toHaveBeenCalledWith("recovery_set_aside", {kind: "discarded"}); expect(invoke).toHaveBeenCalledWith("finish_close");
});

it("acknowledges each close request before it prompts, also while a close is pending", async () => {
  const callback=vi.mocked(listen).mock.calls.find(([name])=>name==="app-close-requested")![1];
  add(); await flushRecovery(); vi.mocked(invoke).mockClear();
  const decision=deferred<string>(); vi.mocked(message).mockReturnValueOnce(decision.promise);
  await act(async()=>{callback({event:"app-close-requested",id:1,payload:null});});
  expect(names()).toEqual(["close_ack"]);
  expect(vi.mocked(invoke).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(message).mock.invocationCallOrder[0]);
  await act(async()=>{callback({event:"app-close-requested",id:2,payload:null});await native.close!({preventDefault:vi.fn()});});
  expect(names()).toEqual(["close_ack","close_ack","close_ack"]); expect(message).toHaveBeenCalledOnce();
  await act(async()=>decision.resolve("Cancel"));
});

it("commits focused text before the app Quit decision", async () => {
  const callback=vi.mocked(listen).mock.calls.find(([name])=>name==="app-close-requested")?.[1];
  expect(callback).toBeTypeOf("function");
  const input=host.appendChild(document.createElement("input")); input.focus();
  input.addEventListener("blur",()=>{commit([{op:"add",slide:0,element:{type:"text"}}]);});
  vi.mocked(message).mockResolvedValue("Cancel");
  await act(async()=>{callback!({event:"app-close-requested",id:1,payload:null});});
  expect(getState().dirty).toBe(true); expect(message).toHaveBeenCalledWith("Save changes to Untitled?",expect.anything());
  expect(invoke).not.toHaveBeenCalledWith("finish_close");
});

it("restores a dirty snapshot if the final native close fails after the discard", async () => {
  add(); const deck=getState().deck;
  vi.mocked(invoke).mockImplementation(async command=>{if(command==="finish_close") throw new Error("close unavailable");return null;});
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("close unavailable");
  const {decodeRecovery}=await import("./recovery");
  const calls=vi.mocked(invoke).mock.calls, last=names().lastIndexOf("recovery_write");
  expect(last).toBeGreaterThan(calls.findIndex(([name])=>name==="recovery_set_aside"));
  expect((await decodeRecovery(calls[last][1] as Uint8Array)).deck).toEqual(deck);
});


it("ignores late duplicate exit events after approval while native termination finishes", async () => {
  add(); const callback=vi.mocked(listen).mock.calls.find(([name])=>name==="app-close-requested")![1];
  await act(async()=>native.close!({preventDefault:vi.fn()}));
  await act(async()=>{callback({event:"app-close-requested",id:2,payload:null});});
  expect(message).toHaveBeenCalledOnce();
  expect(vi.mocked(invoke).mock.calls.filter(([name])=>name==="finish_close")).toHaveLength(1);
});

it("Ctrl+S while editing a text commits the edit, then saves it", async () => {
  vi.mocked(save).mockResolvedValue("/typed.colabo"); add();
  const id=getState().deck.slides[0].elements[0].id;
  const editorHost=document.body.appendChild(document.createElement("div")), editorRoot=createRoot(editorHost);
  const onCommit=(target: string, paragraphs: unknown) => { commit([{op:"update",target,props:{paragraphs}}]); setEditing(null); };
  act(() => setEditing(id));
  act(() => editorRoot.render(createElement(Editable, {id, ps: [], theme: getState().deck.theme, onCommit: onCommit as never})));
  const editor=editorHost.querySelector<HTMLElement>("[contenteditable]")!;
  expect(document.activeElement).toBe(editor);
  editor.querySelector("span")!.textContent="typed, not yet committed";
  await act(async () => {editor.dispatchEvent(new KeyboardEvent("keydown", {key:"s",code:"KeyS",ctrlKey:true,bubbles:true,cancelable:true}));});
  const written=vi.mocked(writeDeckFile).mock.calls.at(-1)!;
  expect(written[0]).toBe("/typed.colabo");
  expect(written[1].slides[0].elements[0].paragraphs).toEqual([{runs:[{text:"typed, not yet committed"}]}]);
  expect(getState()).toMatchObject({editing: null, dirty: false});
  act(() => editorRoot.unmount()); editorHost.remove();
});

it("keeps save and recovery available after a render error and recovers on undo", async () => {
  add();
  vi.mocked(Canvas).mockImplementation(() => {
    if (getState().deck.slides[0].elements.length) throw new Error("missing image asset");
    return createElement("div");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  let failure: unknown;
  try { await act(async () => root.render(createElement(App))); } catch (e) { failure = e; }
  expect(failure).toBeUndefined();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not display");
  await act(async () => (host.querySelector('[aria-label="File menu"]') as HTMLButtonElement).click());
  expect([...host.querySelectorAll('[role="menuitem"]')].map(b => b.querySelector(".label")?.textContent)).toContain("Save");
  await flushRecovery();
  expect(vi.mocked(invoke).mock.calls.some(([name]) => name === "recovery_write")).toBe(true);
  const undo = Array.from(host.querySelectorAll("button")).find(button => button.textContent === "Undo last edit")!;
  await act(async () => undo.click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(getState().deck.slides[0].elements).toHaveLength(0);
});

it("Escape stops following while the follow frame shows, otherwise clears the selection", async () => {
  add(); const id = getState().deck.slides[0].elements[0].id;
  const esc = () => act(async () => {window.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true}));});
  act(() => {select([id]); setAi({follow:true,job:{label:"",slide:0,done:0,total:1}});});
  await esc();
  expect(getState().ai.follow).toBe(false); expect(getState().selection).toEqual([id]);
  await esc();
  expect(getState().selection).toEqual([]);
  act(() => setAi({job:null}));
});

const fileMenu = () => host.querySelector<HTMLButtonElement>('[aria-label="File menu"]')!;
const menuItem = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b => b.querySelector(".label")?.textContent === label)!;
const press = (el: Element, key: string) => act(async () => {el.dispatchEvent(new KeyboardEvent("keydown", {key,bubbles:true,cancelable:true}));});

it("keeps file-menu keys away from canvas shortcuts: Enter runs the item, Delete leaves the selection", async () => {
  vi.mocked(save).mockResolvedValue(null);
  add(); const id = getState().deck.slides[0].elements[0].id; act(() => select([id]));
  await act(async () => fileMenu().click());
  expect(document.activeElement).toBe(menuItem("Open…"));
  await press(menuItem("Save"), "Enter");
  expect(getState().editing).toBeNull();
  // happy-dom does not turn Enter on a button into a click as browsers do.
  await act(async () => menuItem("Save").click());
  expect(save).toHaveBeenCalledOnce();
  await act(async () => fileMenu().click());
  await press(document.activeElement!, "Delete"); await press(document.activeElement!, "Backspace");
  expect(getState().deck.slides[0].elements.map(e => e.id)).toEqual([id]);
  expect(getState().selection).toEqual([id]);
  await press(document.activeElement!, "ArrowDown");
  expect(document.activeElement).toBe(menuItem("Save"));
  await press(document.activeElement!, "Escape");
  expect(menuItem("Save")).toBeUndefined(); expect(document.activeElement).toBe(fileMenu());
});

it("returns focus to the file-menu button after Save is chosen", async () => {
  vi.mocked(save).mockResolvedValue("/saved.colabo");
  await act(async () => fileMenu().click());
  await act(async () => menuItem("Save").click());
  expect(writeDeckFile).toHaveBeenCalledWith("/saved.colabo", getState().deck, null);
  expect(document.activeElement).toBe(fileMenu());
});

it("routes the native Save As menu item to one save-as dialog", async () => {
  const callback = vi.mocked(listen).mock.calls.find(([name]) => name === "menu")?.[1];
  expect(callback).toBeTypeOf("function");
  vi.mocked(save).mockResolvedValue("/copy.colabo");
  act(() => setDeck(newDeck(), "/orig.colabo")); add();
  await act(async () => {callback!({event:"menu",id:1,payload:"saveAs"});});
  expect(save).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({defaultPath:"/orig.colabo"}));
  expect(writeDeckFile).toHaveBeenCalledOnce(); expect(writeDeckFile).toHaveBeenCalledWith("/copy.colabo", getState().deck, null);
});

// The errors an import really throws, reported the way the editor reports them.
const thrown = async (f: () => unknown) => { try { await f(); } catch (e) { return e; } throw new Error("did not throw"); };
const imageError = async (f: () => unknown) => { const e = await thrown(f); await act(async () => reportImageError(e)); };
const alertCard = () => host.querySelector<HTMLElement>('[role="alert"]');

it("an error card closes from its button and hides itself after 8 s", async () => {
  await imageError(() => readImagePath("C:\\x.txt"));
  expect(alertCard()!.textContent).toContain("Not an image: C:\\x.txt");
  await act(async () => alertCard()!.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click());
  expect(alertCard()).toBeNull();
  vi.useFakeTimers();
  try {
    await imageError(() => inspectImage(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])));
    expect(alertCard()!.textContent).toContain("This image is damaged or not supported");
    await act(async () => {vi.advanceTimersByTime(7999);}); expect(alertCard()).not.toBeNull();
    await act(async () => {vi.advanceTimersByTime(1);}); expect(alertCard()).toBeNull();
  } finally { vi.useRealTimers(); }
});

it("shows image errors in Korean while keeping them English for agents", async () => {
  setLang("ko");
  try {
    await imageError(() => readImagePath("/tmp/a.txt"));
    expect(alertCard()!.textContent).toContain("이미지 파일이 아니에요: /tmp/a.txt");
    expect(alertCard()!.querySelector('button[aria-label="닫기"]')).not.toBeNull();
  } finally { setLang("en"); }
});

it("Ctrl/Cmd+Shift+L locks the selection if any of it is unlocked, else unlocks it, one undo step each", async () => {
  add(); add();
  const els = () => getState().deck.slides[0].elements;
  act(() => { commit([{op:"update",target:els()[0].id,props:{locked:true}}]); select(els().map(e => e.id)); });
  const lockKey = (mod: "ctrlKey" | "metaKey") => act(async () => {window.dispatchEvent(new KeyboardEvent("keydown", {key:"L",code:"KeyL",shiftKey:true,[mod]:true,bubbles:true}));});
  await lockKey("ctrlKey");
  expect(els().map(e => e.locked)).toEqual([true, true]);
  await lockKey("metaKey");
  expect(els().map(e => e.locked)).toEqual([undefined, undefined]);
  expect(getState().history.past).toHaveLength(5);
});


it("Ctrl+Z / Ctrl+Shift+Z from a focused select or checkbox undo and redo the deck; a text field keeps its own", async () => {
  add();
  const n = () => getState().deck.slides[0].elements.length;
  const press = (target: HTMLElement, shiftKey = false) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, shiftKey, bubbles: true })); });
  for (const make of [() => document.createElement("select"), () => Object.assign(document.createElement("input"), { type: "checkbox" })]) {
    const control = document.body.appendChild(make());
    control.focus();
    await press(control); expect(n()).toBe(0);
    await press(control, true); expect(n()).toBe(1);
    control.remove();
  }
  const field = document.body.appendChild(document.createElement("input"));
  field.focus();
  await press(field); expect(n()).toBe(1);
  field.remove();
});

it("Enter enters a component at its first text slot, Tab moves through the slots, Esc goes back to the whole", async () => {
  const r = commit([{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "진단", "step-2": "시범", "step-3": "확대" } }]);
  expect(r.ok).toBe(true);
  const g = getState().deck.slides[0].elements[0] as import("../core/model").GroupEl;
  act(() => select([g.id]));
  const press = (key: string, shiftKey = false) => act(async () => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })); });
  const name = () => g.children.find((c) => c.id === getState().selection[0])?.name;
  await press("Enter");
  expect(getState().scope).toBe(g.id);
  expect(name()).toBe("num-1"); // reading order: the numbers row first
  await press("Tab"); expect(name()).toBe("num-2");
  await press("Tab", true); expect(name()).toBe("num-1");
  await press("Tab", true); expect(name()).toBe("step-3"); // wraps (no descriptions given: none drawn)
  await press("Enter"); expect(getState().editing).toBe(getState().selection[0]);
  act(() => setEditing(null));
  await press("Escape");
  expect(getState().selection).toEqual([g.id]);
  expect(getState().scope).toBeNull();
  // A group without text: Enter selects its children, as before
  commit([{ op: "add", slide: 0, element: { type: "group", name: "shapes", children: [{ type: "shape", x: 0, y: 0, w: 10, h: 10 }, { type: "shape", x: 20, y: 0, w: 10, h: 10 }] } }]);
  const plain = getState().deck.slides[0].elements[1] as import("../core/model").GroupEl;
  act(() => select([plain.id]));
  await press("Enter");
  expect(getState().selection).toEqual(plain.children.map((c) => c.id));
  // Tab outside a group is left to the browser
  act(() => { setScopeNull(); select([plain.id]); });
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  await act(async () => { document.body.dispatchEvent(tab); });
  expect(tab.defaultPrevented).toBe(false);
});

it("Tab on a selected component goes straight to its slots: after an insert, from the canvas or a layers row, not from fields", async () => {
  commit([{ op: "insertComponent", slide: 0, component: "process", text: { "step-1": "진단", "step-2": "시범" } }]);
  const g = getState().deck.slides[0].elements[0] as import("../core/model").GroupEl;
  const name = () => g.children.find((c) => c.id === getState().selection[0])?.name;
  const tab = async (target: EventTarget, shiftKey = false) => {
    const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    await act(async () => { target.dispatchEvent(e); });
    return e.defaultPrevented;
  };
  const canvas = document.body.appendChild(Object.assign(document.createElement("div"), { className: "canvas", tabIndex: 0 }));
  try {
    act(() => select([g.id]));
    expect(await tab(canvas)).toBe(true);
    expect(getState().scope).toBe(g.id);
    expect(name()).toBe("num-1");
    act(() => { setScopeNull(); select([g.id]); });
    expect(await tab(document.body, true)).toBe(true);
    expect(name()).toBe("step-2"); // Shift: the last slot
    // a layers row (clicked, so focused): the slot is selected and the keyboard moves to the canvas
    const row = document.body.appendChild(Object.assign(document.createElement("div"), { role: "treeitem", tabIndex: 0 }));
    row.dataset.layerId = g.id;
    act(() => { setScopeNull(); select([g.id]); });
    row.focus();
    expect(await tab(row)).toBe(true);
    expect(name()).toBe("num-1");
    expect(document.activeElement).toBe(canvas);
    row.remove();
    // an Inspector field or button, the popover's search: Tab is theirs
    act(() => { setScopeNull(); select([g.id]); });
    for (const tag of ["input", "button", "select"]) {
      const f = document.body.appendChild(document.createElement(tag));
      expect(await tab(f), tag).toBe(false);
      expect(getState().selection).toEqual([g.id]);
      f.remove();
    }
  } finally { canvas.remove(); }
});

it("reads a bento's slots hero first: tops a few px apart share a row, left to right", async () => {
  commit([{ op: "insertComponent", slide: 0, component: "bento" }]);
  const g = getState().deck.slides[0].elements.at(-1) as import("../core/model").GroupEl;
  act(() => select([g.id]));
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(g.children.find((c) => c.id === getState().selection[0])?.name).toBe("hero-title");
});
