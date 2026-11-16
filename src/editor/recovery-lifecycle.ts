import { t } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { inTauri } from "../env";
import { decodeRecovery, encodeRecovery, type Recovered } from "./recovery";
import { getState, restoreDeck, subscribe } from "./store";

let revision = 0;
let completed = -1;
let pending = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let active: { promise: Promise<void> } | null = null;
let storage: Promise<unknown> = Promise.resolve();
let paused: string | null = null;
export const isRecoveryPaused = () => paused !== null;
const cancelTimer = () => { clearTimeout(timer); timer = undefined; };
const message = (e: unknown) => t("recoveryError", { error: e instanceof Error ? e.message : String(e) });

// Native storage is serialized too; this queue orders clear against already-started writes.
function store(operation: () => Promise<unknown>) {
  const result = storage.then(operation);
  storage = result.catch(() => {});
  return result;
}

export async function clearRecovery(): Promise<void> {
  ++revision; completed = -1; pending = false; active = null; cancelTimer();
  if (inTauri()) await store(() => invoke("recovery_clear"));
  paused = null;
}

// While a startup prompt waits on the user, AI calls are answered "waiting for the user" rather than
// "starting", so the agent can ask the user to answer it. Telling the bridge is best effort.
async function askUser(message: string): Promise<boolean> {
  const tell = (waiting: boolean) => invoke("ai_waiting", { waiting }).catch(console.error);
  await tell(true);
  try {
    return await ask(message, { title: "Colabo", kind: "warning" });
  } finally {
    await tell(false);
  }
}

export async function initializeRecovery(): Promise<void> {
  if (!inTauri()) return;
  paused = null;
  let recovered: Recovered | null;
  try {
    const bytes = await invoke<ArrayBuffer | null>("recovery_read");
    recovered = bytes === null ? null : await decodeRecovery(new Uint8Array(bytes));
  } catch (e) {
    paused = t("recoveryPaused", { message: message(e) });
    if (await askUser(`${paused}\n\n${t("discardStoredRecoveryAsk")}`)) await clearRecovery();
    return;
  }
  if (!recovered) return;
  if (await askUser(t("recoverUnsaved"))) restoreDeck(recovered.deck, recovered.filePath);
  else await clearRecovery();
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
      const { deck, filePath, dirty } = getState();
      const bytes = dirty ? await encodeRecovery(deck, filePath) : null;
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
    ++revision; pending = true; cancelTimer();
    if (paused) return;
    // A crash can lose the last 500 ms of edits, plus an in-flight encode/write.
    if (getState().dirty) timer = setTimeout(persist, 500);
    else persist();
  };
  const off = subscribe(() => {
    const next = getState();
    const changed = next.deck !== previous.deck || next.dirty !== previous.dirty || next.filePath !== previous.filePath || next.documentGeneration !== previous.documentGeneration;
    previous = next;
    if (changed) schedule();
  });
  if (previous.dirty) schedule();
  return () => { off(); cancelTimer(); ++revision; pending = false; active = null; };
}
