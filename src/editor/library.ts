// The user's component library on disk (app data `components/`, src-tauri/src/components.rs), held in memory once read.
// Core (src/core/components.ts) owns the registry; this module reads, writes and deletes the files behind it.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getAsset, putAssets } from "../core/assets";
import { decodeComponent, dropUserComponent, encodeComponent, getComponent, putUserComponent, reserveComponentId, userComponents, type Component } from "../core/components";
import { inTauri } from "../env";
import { NoticeError, t, type Key } from "../i18n";

/** Why a library file action failed. The Rust side starts its errors with the OS cause (components.rs `cause`); the
 * rest are what decoding found. */
export type Cause = "denied" | "full" | "too_large" | "exists" | "missing" | "io" | "corrupt" | "mismatch" | "newer";
export function causeOf(e: unknown): Cause {
  const m = message(e);
  const os = /^(denied|full|too_large|exists|missing|io): /.exec(m)?.[1] as Cause | undefined;
  if (os) return os;
  if (m.includes("does not match the file name")) return "mismatch";
  if (m.startsWith("invalid component: version")) return "newer";
  return /^(not a component file|invalid component)/.test(m) ? "corrupt" : "io";
}
/** The cause in words for people, with what to do about it (the agent keeps the raw message). */
export const causeText = (c: Cause) => t(`library.why.${c}` as Key);
/** A library error the UI words as what failed and why; its message stays the raw one for the agent and the log. */
const failure = (e: unknown, action: "save" | "rename" | "delete" | "load" | "reveal", name = "") =>
  new NoticeError(message(e), `library.${action}` as Key, () => ({ name, why: causeText(causeOf(e)) }));

let loading: Promise<void> | null = null;
/** Files that could not be read; they stay on disk untouched. */
export let unreadable: { id: string; error: string; cause: Cause }[] = [];
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; for (const f of listeners) f(); };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads every component file once; later calls wait for that. A failed listing is retried on the next call. */
export function loadLibrary(): Promise<void> {
  if (!inTauri()) return Promise.resolve();
  return (loading ??= (async () => {
    const ids = await invoke<string[]>("component_list").catch((e) => { throw failure(e, "load"); });
    const bad: typeof unreadable = [];
    for (const id of ids) {
      try {
        const { component, assets } = decodeComponent(new Uint8Array(await invoke<ArrayBuffer>("component_read", { id })));
        if (component.id !== id) throw new Error(`invalid component: id '${component.id}' does not match the file name`);
        await putAssets(assets);
        putUserComponent(component);
      } catch (e) {
        bad.push({ id, error: message(e), cause: causeOf(e) });
        reserveComponentId(id);
      }
    }
    unreadable = bad;
    changed();
  })().catch((e) => { loading = null; throw e; }));
}

/** Writes `c` and registers it. A new one never replaces a file (one the library could not list, say); `replace` rewrites its own. */
export async function saveComponent(c: Component, replace = false): Promise<void> {
  await invoke("component_write", encodeComponent(c, getAsset), { headers: { "x-colabo-component": c.id, ...(replace && { "x-colabo-replace": "1" }) } })
    .catch((e) => { throw failure(e, replace ? "rename" : "save", c.name); });
  putUserComponent(c);
  changed();
}

export async function renameComponent(id: string, name: string): Promise<void> {
  const c = getComponent(id);
  if (!c || !id.startsWith("my-")) throw new Error(`no component '${id}' of yours`);
  await saveComponent({ ...c, name }, true);
}

export async function deleteComponent(id: string): Promise<void> {
  await invoke("component_delete", { id }).catch((e) => { throw failure(e, "delete", getComponent(id)?.name ?? id); });
  dropUserComponent(id);
  changed();
}

/** Shows a component file in Finder (Explorer elsewhere), so an unreadable one can be looked at, moved or removed. */
export async function revealComponent(id: string): Promise<void> {
  await invoke("component_reveal", { id }).catch((e) => { throw failure(e, "reveal", `${id}.component`); });
}

/** The user's components, re-rendering when the library changes. */
export function useLibrary(): Component[] {
  useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => version);
  return userComponents();
}
