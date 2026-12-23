import { imageError, insertImageFiles } from "./images";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, message, open, save } from "@tauri-apps/plugin-dialog";
import { fileName, inTauri, isMac, redoYKey, shortcutKey, textEntry, typing, undoRedoKey } from "../env";
import { clearRecovery, discardRecovery, flushRecovery, isRecoveryPaused, startRecovery } from "./recovery-lifecycle";
import { RenderBoundary } from "./RenderBoundary";
import { Canvas } from "./Canvas";
import { fileStamp, isFileChanged, readDeckFile, writeDeckFile } from "./fileio";
import { Inspector } from "./Inspector";
import { Presenter, startPresenting } from "../present/Presenter";
import { SlideList } from "./SlideList";
import { TopBar } from "./TopBar";
import { Toolbar } from "./Toolbar";
import { WorkPill } from "./WorkPill";
import { FollowFrame, followVisible } from "./FollowFrame";
import { listen } from "@tauri-apps/api/event";
import { copy, copyOps, MIME, OFFSET, pasteOps, zOrderOps } from "./clipboard";
import { lockedIn, lockOps, nextSlot, scopeList, selectSlot, textSlots } from "./policy";
import { commit, focusCanvas, getState, markSaved, redo, select, setAi, setDeck, setEditing, setScope, setTool, undo, useStore, type State, type Tool } from "./store";
import { chainOf, walk } from "../core/tree";
import type { GroupEl } from "../core/model";
import { errorMessage, errorText, t } from "../i18n";
import "./app.css";

const filters = [{ name: "Colabo", extensions: ["colabo"] }];

// Leaving a text being edited or a typed-in field commits it (they commit on blur).
const commitTyping = () => { if (typing(document.activeElement)) (document.activeElement as HTMLElement).blur(); };

/** True once the deck is written and marked saved. */
async function saveDeck({ as = false } = {}): Promise<boolean> {
  if (!inTauri()) { console.warn("save: not running in Tauri"); return false; }
  commitTyping();
  const { filePath, documentGeneration } = getState();
  const path = (as ? null : filePath) ?? (await save({ filters, defaultPath: filePath ?? undefined }));
  if (!path || getState().documentGeneration !== documentGeneration) return false;
  const deck = getState().deck;
  let stamp: string | null;
  // Over its own file, only if no other program changed it since it was opened or saved here (or the user says so).
  try { stamp = await writeDeckFile(path, deck, path === filePath ? getState().fileStamp : null); }
  catch (e) {
    if (!isFileChanged(e)) throw e;
    const overwrite = await ask(t("fileChangedAsk"), { kind: "warning", okLabel: t("overwrite"), cancelLabel: t("cancel") });
    if (!overwrite || getState().documentGeneration !== documentGeneration) return false;
    stamp = await writeDeckFile(path, deck);
  }
  if (getState().documentGeneration !== documentGeneration) return false;
  markSaved(path, deck, stamp);
  await flushRecovery();
  return true;
}

// macOS: Cmd+Z / Cmd+Shift+Z / Cmd+A / Cmd+Shift+S belong to the app menu (src-tauri/src/menu.rs) and never reach keydown.
const MENU_KEYS = inTauri() && isMac();

type EditCommand = "undo" | "redo" | "selectAll";
// From the menu or keydown: a focused text field gets the native command, otherwise the deck does (a focused select,
// checkbox or slider has no undo of its own: its change was a deck edit). Select All in any field stays the field's.
function editCommand(cmd: EditCommand) {
  const s = getState();
  if (s.presenting) return;
  if (cmd === "selectAll" ? typing(document.activeElement) : textEntry(document.activeElement)) return void document.execCommand(cmd);
  if (cmd === "undo") undo();
  else if (cmd === "redo") redo();
  else if (s.mode === "single") select(scopeList(s.deck.slides[s.slide], s.scope).map((el) => el.id));
}

// Commit `ops` and select what they made (paste, duplicate).
function make(ops: unknown[]) {
  if (!ops.length) return;
  const r = commit(ops);
  if (r.ok) select(r.created);
  else console.error(r.message);
}

// Copy / cut / paste arrive as DOM clipboard events (from the Edit menu on macOS, from the keys elsewhere),
// so text fields keep their native behaviour. Elements also travel as MIME in the clipboard data.
function onClipboard(e: ClipboardEvent) {
  const s = getState();
  if (s.presenting || s.mode !== "single" || typing(e.target)) return;
  const slide = s.deck.slides[s.slide];
  if (e.type === "paste") {
    const data = e.clipboardData;
    const images = Array.from(data?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (images.length) {
      e.preventDefault();
      void insertImageFiles(images).catch(imageError);
      return;
    }
    // Another application's text must not resurrect an old in-memory element copy.
    if (data && data.types.length && !data.types.includes(MIME)) return;
    const ops = pasteOps(slide, data?.getData(MIME) || undefined);
    if (!ops.length) return;
    e.preventDefault();
    return make(ops);
  }
  // Text the user selected in a panel copies as text, not as the selected elements.
  if (!(getSelection()?.isCollapsed ?? true)) return;
  const payload = copy(slide, s.selection, e.type === "cut");
  if (!payload) return;
  e.preventDefault();
  e.clipboardData?.setData(MIME, payload);
  if (e.type === "cut") commit(s.selection.map((target) => ({ op: "delete", target })));
}

// WebKit enables Edit > Cut / Copy / Paste outside text fields only when these are cancelled.
function onBeforeClipboard(e: Event) {
  const s = getState();
  if (!s.presenting && s.mode === "single" && !typing(e.target)) e.preventDefault();
}

// A decision only applies to the exact document/revision that the user saw.
const unchanged = (before: State) => {
  const now = getState();
  return now.documentGeneration === before.documentGeneration && now.deck === before.deck && now.dirty === before.dirty && now.filePath === before.filePath && !now.editing && !now.interaction && !now.imagesBusy;
};
// Before closing or opening another deck. Save is the default button; Esc or the window's X cancels.
async function askSave(s: State): Promise<"save" | "discard" | "cancel"> {
  const buttons = { yes: t("save"), no: t("dontSave"), cancel: t("cancel") };
  const name = s.filePath ? fileName(s.filePath) : t("untitled");
  const r = await message(t("saveChangesAsk", { name }), { title: "Colabo", kind: "warning", buttons });
  return r === buttons.yes || r === "Yes" ? "save" : r === buttons.no || r === "No" ? "discard" : "cancel";
}

// Asks about unsaved changes and saves if chosen. Returns the state to continue from with whether the
// user chose to discard its changes, or null to stop.
async function resolveUnsaved(): Promise<{ before: State; discard: boolean } | null> {
  const before = getState();
  if (!before.dirty) return { before, discard: false };
  const choice = await askSave(before);
  if (choice === "cancel" || !unchanged(before)) return null;
  if (choice === "discard") return { before, discard: true };
  if (!(await saveDeck())) return null;
  const saved = getState();
  // Changes made during the write are still unsaved; the user decides again on the next attempt.
  return !saved.dirty && saved.documentGeneration === before.documentGeneration && unchanged(saved) ? { before: saved, discard: false } : null;
}

// After resolveUnsaved: drops the document's recovery copy (discarded, or saved unless recovery is paused),
// then runs `replace` in the same tick as the final unchanged check, so no edit can land between them. If the
// document changed meanwhile, its recovery is written again instead.
async function releaseRecovery({ before, discard }: { before: State; discard: boolean }, replace: () => unknown): Promise<void> {
  if (discard) await discardRecovery();
  else if (!isRecoveryPaused()) await clearRecovery();
  if (unchanged(before)) await replace();
  else await flushRecovery();
}

async function openDeck() {
  if (!inTauri()) return console.warn("open: not running in Tauri");
  const decided = await resolveUnsaved();
  if (!decided) return;
  const path = await open({ filters });
  if (typeof path !== "string" || !unchanged(decided.before)) return;
  const stamp = await fileStamp(path); // before the read: a write in between then asks at the next save
  const deck = await readDeckFile(path);
  if (!unchanged(decided.before)) return;
  await releaseRecovery(decided, () => setDeck(deck, path, stamp));
}

export function App() {
  const [error, setError] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const presenting = useStore((s) => s.presenting);
  const deck = useStore((s) => s.deck);
  const run = (f: () => Promise<unknown>) => {
    setError(null);
    f().catch((e) => {
      console.error(e);
      setError(errorText(e));
    });
  };

  useEffect(() => startRecovery(setRecoveryError), []);

  useEffect(() => {
    const onImageError = (e: Event) => setError((e as CustomEvent<string>).detail);
    window.addEventListener("image-error", onImageError);
    return () => window.removeEventListener("image-error", onImageError);
  }, []);

  // An action's error hides itself like the export status; recovery problems stay until fixed or dismissed.
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 8000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (getState().presenting || getState().editing) return;
      // In a field only undo / redo get through, and only from one without text undo of its own (a select).
      if (typing(e.target)) {
        if (!undoRedoKey(e) || textEntry(e.target)) return;
        // macOS: WebKit keeps Cmd+Z from the menu while a select (or checkbox) has focus, so it is handled here;
        // cancelling the keydown keeps the menu from running it a second time.
        e.preventDefault();
        return editCommand(e.shiftKey || redoYKey(e) ? "redo" : "undo");
      }
      // While the follow frame shows, Esc stops following before anything else.
      if (e.key === "Escape" && followVisible(getState().ai)) {
        setAi({ follow: false });
        e.preventDefault();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const k = shortcutKey(e);
      const { selection, deck, slide: si, scope } = getState();
      const slide = deck.slides[si];
      const selected = walk(slide.elements).map((n) => n.el).filter((el) => selection.includes(el.id)); // z order
      const arrange = (dir: Parameters<typeof zOrderOps>[2]) => {
        const ops = zOrderOps(scopeList(slide, scope), selection, dir);
        if (ops.length) commit(ops);
      };
      const bracket = e.code === "BracketRight" ? "forward" : e.code === "BracketLeft" ? "backward" : null;
      if (mod && e.key === "Enter") startPresenting();
      else if (mod && (k === "z" || k === "a") && MENU_KEYS && e.metaKey) return; // the menu has them
      else if (mod && k === "z") editCommand(e.shiftKey ? "redo" : "undo");
      else if (redoYKey(e)) editCommand("redo");
      else if (mod && k === "o") run(openDeck);
      else if (getState().mode === "grid") return; // grid view has its own keys (GridView)
      else if (mod && k === "a") editCommand("selectAll");
      else if (mod && k === "d") make(copyOps(slide, selected, OFFSET, OFFSET));
      else if (mod && bracket) arrange(e.altKey ? (bracket === "forward" ? "front" : "back") : bracket);
      else if (mod && k === "g" && !e.shiftKey) {
        if (selection.length) make([{ op: "group", slide: slide.id, targets: selection }]);
      } else if (mod && k === "g") {
        const groups = selected.filter((el): el is GroupEl => el.type === "group");
        if (!groups.length) return;
        const r = commit(groups.map((g) => ({ op: "ungroup", target: g.id })));
        if (r.ok) select(groups.flatMap((g) => g.children.map((c) => c.id)));
        else console.error(r.message);
      }
      else if (mod && k === "l" && e.shiftKey) {
        if (selected.length) commit(lockOps(selected));
      }
      else if (mod) return;
      else if (e.key === "Delete" || e.key === "Backspace") {
        if (selection.length) commit(selection.map((target) => ({ op: "delete", target })));
      } else if (e.key.startsWith("Arrow")) {
        if (!selection.length) return;
        const d = e.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]!;
        const els = selected.filter((el) => !lockedIn(slide, el.id));
        if (els.length) commit(els.map((el) => ({ op: "update", target: el.id, props: { x: el.x + dx, y: el.y + dy } })));
      } else if (e.key === "Enter") {
        // Enter a group as double-click does, at its first text slot (where a component is filled in; Enter again edits
        // it, Tab moves on); a group without text selects all its children (Figma's Enter). On a text: edit it.
        const el = selected.length === 1 ? selected[0] : null;
        if (el?.type === "group") {
          const first = textSlots(slide, el)[0];
          if (first) selectSlot(slide, first);
          else { setScope(el.id); select(el.children.map((c) => c.id)); }
        } else if (el && (el.type === "text" || el.type === "shape") && !lockedIn(slide, el.id)) setEditing(el.id);
        else return;
      } else if (e.key === "Tab" && selected.length === 1 && (e.target === document.body || (e.target as HTMLElement).classList?.contains("canvas") || (e.target as HTMLElement).dataset?.layerId)) {
        // On the canvas or a layers row, on a component or inside one: the next (Shift: previous) text slot, the keyboard
        // then on the canvas. Fields, buttons and the popover keep Tab; so does anything that is not a component.
        const next = nextSlot(slide, selected[0].id, e.shiftKey);
        if (!next) return;
        selectSlot(slide, next);
        if (e.target !== document.body) focusCanvas();
      } else if (e.key === "Escape") {
        // One level up: select the entered group and leave it; at slide level clear the selection.
        setTool("V");
        if (scope) {
          select([scope]);
          setScope(chainOf(slide, scope).at(-2)?.id ?? null);
        } else select([]);
      } else if (["v", "t", "r", "o", "l"].includes(k) && !e.shiftKey) setTool(k.toUpperCase() as Tool);
      else return;
      e.preventDefault();
    }
    // Save also works while typing (a text being edited stops its keys from bubbling), so it is caught on the
    // way down; saveDeck commits the open text or field first.
    function onSaveKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || shortcutKey(e) !== "s" || getState().presenting) return;
      if (MENU_KEYS && e.metaKey && e.shiftKey) return; // the menu has Save As
      e.preventDefault();
      e.stopPropagation();
      run(() => saveDeck({ as: e.shiftKey }));
    }
    window.addEventListener("keydown", onSaveKey, true);
    window.addEventListener("keydown", onKey);
    const clip = ["copy", "cut", "paste"] as const;
    for (const t of clip) document.addEventListener(t, onClipboard);
    for (const t of clip) document.addEventListener("before" + t, onBeforeClipboard);
    const unlisten = inTauri() ? listen<EditCommand | "saveAs">("menu", (e) => (e.payload === "saveAs" ? run(() => saveDeck({ as: true })) : editCommand(e.payload))) : null;
    return () => {
      window.removeEventListener("keydown", onSaveKey, true);
      window.removeEventListener("keydown", onKey);
      for (const t of clip) document.removeEventListener(t, onClipboard);
      for (const t of clip) document.removeEventListener("before" + t, onBeforeClipboard);
      void unlisten?.then((f) => f());
    };
  }, []);

  useEffect(() => {
    if (!inTauri()) return;
    let closing = false;
    let discarded = false;
    // beforeunload cannot await promises; explicit reload shortcuts flush before navigating.
    const unloading = () => { if (!discarded) void flushRecovery().catch(e => setRecoveryError(String(e))); };
    window.addEventListener("beforeunload", unloading);
    const reload = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && shortcutKey(e) === "r") {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        run(async () => { await flushRecovery(); window.location.reload(); });
      }
    };
    window.addEventListener("keydown", reload);
    const win = getCurrentWindow();
    const close = async () => {
      // Received, not decided: without this the app exits on its own after a few seconds (a dead or hung page).
      invoke("close_ack").catch(console.error);
      if (closing || discarded) return;
      closing = true;
      try {
        (document.activeElement as HTMLElement | null)?.blur();
        // A failed save is an ordinary save error: the window stays open with the work in memory.
        const decided = await resolveUnsaved().catch((e) => { setError(errorText(e)); return null; });
        if (!decided) return;
        await releaseRecovery(decided, () => { discarded = true; return invoke("finish_close"); });
      } catch (e) {
        discarded = false;
        const message = errorMessage(e);
        setRecoveryError(message);
        try { await flushRecovery(); }
        catch (recoveryError) { setRecoveryError(t("closeRecoveryFailed", { message, error: String(recoveryError) })); }
      } finally { closing = false; }
    };
    const off = win.onCloseRequested((e) => { e.preventDefault(); return close(); });
    const offExit = listen("app-close-requested", () => void close());
    return () => {
      window.removeEventListener("beforeunload", unloading);
      window.removeEventListener("keydown", reload);
      void off.then((f) => f());
      void offExit.then((f) => f());
    };
  }, []);

  const discardStoredRecovery = () => run(async () => {
    if (!await ask(t("discardStoredRecoveryAsk"), { title: "Colabo", kind: "warning" })) return;
    await clearRecovery();
    await flushRecovery();
    setRecoveryError(null);
  });

  return (
    <div className="app">
      <TopBar error={error} recoveryError={recoveryError} onDismissError={() => setError(null)} onDismissRecoveryError={() => setRecoveryError(null)} onDiscardRecovery={discardStoredRecovery} onOpen={() => run(openDeck)} onSave={() => run(saveDeck)} onSaveAs={() => run(() => saveDeck({ as: true }))} run={run} />
      <RenderBoundary resetKey={deck} onUndo={undo}>
        <SlideList />
        <div className="center">
          <Canvas />
          <FollowFrame />
          <Toolbar />
          <WorkPill />
        </div>
        <Inspector />
        {presenting && <Presenter />}
      </RenderBoundary>
    </div>
  );
}
