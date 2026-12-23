import { errorMessage, t } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { ask, message as tell } from "@tauri-apps/plugin-dialog";
import { inTauri } from "../env";
import type { Deck } from "../core/model";
import { parseCellKey } from "../core/table";
import { applyOps } from "../core/ops";
import { decodeRecovery, encodeRecovery, type Recovered } from "./recovery";
import { getState, restoreDeck, subscribe, type State } from "./store";
import { onPendingEdit, pendingEdit } from "./pending-edit";

let revision = 0;
let completed = -1;
let pending = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let active: { promise: Promise<void> } | null = null;
let storage: Promise<unknown> = Promise.resolve();
let paused: string | null = null;
export const isRecoveryPaused = () => paused !== null;
const cancelTimer = () => { clearTimeout(timer); timer = undefined; };
const message = (e: unknown) => t("recoveryError", { error: errorMessage(e) });

// Native storage is serialized too; this queue orders clear against already-started writes.
function store<T>(operation: () => Promise<T>) {
  const result = storage.then(operation);
  storage = result.catch(() => {});
  return result;
}

// Cancels pending snapshots, then replaces the stored draft through `operation` (clear or set aside).
async function replaceStored<T>(operation: () => Promise<T>): Promise<T | null> {
  ++revision; completed = -1; pending = false; active = null; cancelTimer();
  const result = inTauri() ? await store(operation) : null;
  paused = null;
  return result;
}

export async function clearRecovery(): Promise<void> {
  await replaceStored(() => invoke("recovery_clear"));
}

// Renames the stored draft to `<kind>-<time>.zip` (the newest 3 per kind are kept); returns that name.
const setAside = (kind: "discarded" | "draft-unreadable") =>
  replaceStored(() => invoke<string | null>("recovery_set_aside", { kind }));

/** "Don't Save": keep the latest work as a discarded copy that can be recovered by hand, not deleted. */
export async function discardRecovery(): Promise<void> {
  if (paused) return; // the stored draft is one this version cannot read; leave it alone
  await flushRecovery();
  await setAside("discarded");
}

// While a startup prompt waits on the user, AI calls are answered "waiting for the user" rather than
// "starting", so the agent can ask the user to answer it. Telling the bridge is best effort.
async function waitOnUser<T>(prompt: () => Promise<T>): Promise<T> {
  const tellBridge = (waiting: boolean) => invoke("ai_waiting", { waiting }).catch(console.error);
  await tellBridge(true);
  try {
    return await prompt();
  } finally {
    await tellBridge(false);
  }
}
const askUser = (text: string) => waitOnUser(() => ask(text, { title: "Colabo", kind: "warning" }));

/** `ask`: false after the page's web process ended under it once (the draft is this session's work): restored at once. */
export async function initializeRecovery(ask = true): Promise<void> {
  if (!inTauri()) return;
  paused = null;
  let recovered: Recovered | null;
  try {
    const bytes = await invoke<ArrayBuffer | null>("recovery_read");
    recovered = bytes === null ? null : await decodeRecovery(new Uint8Array(bytes));
  } catch (e) {
    // Moved aside, the unreadable draft stays for a later version or by hand, and recovery goes on.
    let kept: string | null;
    try { kept = await setAside("draft-unreadable"); }
    catch {
      paused = t("recoveryPaused", { message: message(e) });
      if (await askUser(`${paused}\n\n${t("discardStoredRecoveryAsk")}`)) await clearRecovery();
      return;
    }
    if (kept) await waitOnUser(() => tell(t("recoveryUnreadableKept", { error: errorMessage(e), name: kept }), { title: "Colabo", kind: "warning" }));
    else console.error(e);
    return;
  }
  if (!recovered) return;
  if (!ask || await askUser(t("recoverUnsaved"))) restoreDeck(recovered.deck, recovered.filePath, recovered.fileStamp);
  else await setAside("discarded");
}

// The deck with the open editor's uncommitted text applied, for recovery only.
function withPendingEdit(s: State): Deck {
  const edit = s.editing ? pendingEdit() : null;
  if (!edit) return s.deck;
  const cell = parseCellKey(edit.id);
  const props = { paragraphs: edit.paragraphs };
  const op = edit.id === s.editing ? { op: "update", target: s.editing, props, exact: true }
    : cell?.id === s.editing ? { op: "updateCell", target: cell.id, row: cell.row, col: cell.col, props, exact: true }
    : null;
  const r = op && applyOps(s.deck, [op]);
  return r && r.ok ? r.deck : s.deck;
}

export function flushRecovery(): Promise<void> {
  cancelTimer();
  if (!inTauri() || paused) return Promise.resolve();
  pending = true;
  if (active) return active.promise;
  const task = { promise: Promise.resolve() };
  active = task;
  task.promise = (async () => {
    while (pending && active === task && !paused) {
      pending = false;
      const generation = revision;
      if (completed === generation) continue;
      const s = getState(), deck = withPendingEdit(s);
      const bytes = s.dirty || deck !== s.deck ? await encodeRecovery(deck, s.filePath, s.fileStamp) : null;
      if (active !== task || generation !== revision) continue;
      await store(async () => {
        if (active !== task || generation !== revision) return;
        if (bytes) await invoke("recovery_write", bytes);
        else await invoke("recovery_clear");
        completed = generation;
      });
    }
  })().finally(() => { if (active === task) active = null; });
  return task.promise;
}

export function startRecovery(onError: (message: string | null) => void): () => void {
  if (!inTauri()) return () => {};
  if (paused) onError(paused);
  let previous = getState();
  const persist = () => void flushRecovery().then(() => {
    if (!paused && completed === revision) onError(null);
  }, e => onError(message(e)));
  const schedule = () => {
    ++revision; pending = true;
    if (paused) return cancelTimer();
    // A crash can lose the last 500 ms of edits, plus an in-flight encode/write. A running delay is kept, not restarted,
    // so changes that keep coming (an agent's batch) are still snapshotted.
    if (!getState().dirty) { cancelTimer(); persist(); }
    else if (!timer) timer = setTimeout(persist, 500);
  };
  const off = subscribe(() => {
    const next = getState();
    const changed = next.deck !== previous.deck || next.dirty !== previous.dirty || next.filePath !== previous.filePath || next.fileStamp !== previous.fileStamp || next.documentGeneration !== previous.documentGeneration;
    previous = next;
    if (changed) schedule();
  });
  // Typing keeps an already-running delay instead of restarting it, so a long burst is still snapshotted.
  const offEdit = onPendingEdit(() => {
    ++revision; pending = true;
    if (!paused && !timer) timer = setTimeout(persist, 500);
  });
  if (previous.dirty) schedule();
  return () => { off(); offEdit(); cancelTimer(); ++revision; pending = false; active = null; };
}
