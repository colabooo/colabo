// The user's component library on disk (app data `components/`, src-tauri/src/components.rs), held in memory once read.
// Core (src/core/components.ts) owns the registry; this module reads, writes and deletes the files behind it.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getAsset, putAssets } from "../core/assets";
import { decodeComponent, dropUserComponent, encodeComponent, getComponent, putUserComponent, reserveComponentId, userComponents, type Component } from "../core/components";
import { inTauri } from "../env";

let loading: Promise<void> | null = null;
/** Files that could not be read; they stay on disk untouched. */
export let unreadable: { id: string; error: string }[] = [];
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; for (const f of listeners) f(); };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads every component file once; later calls wait for that. A failed listing is retried on the next call. */
export function loadLibrary(): Promise<void> {
  if (!inTauri()) return Promise.resolve();
  return (loading ??= (async () => {
    const ids = await invoke<string[]>("component_list");
    const bad: typeof unreadable = [];
    for (const id of ids) {
      try {
        const { component, assets } = decodeComponent(new Uint8Array(await invoke<ArrayBuffer>("component_read", { id })));
        if (component.id !== id) throw new Error(`invalid component: id '${component.id}' does not match the file name`);
        await putAssets(assets);
        putUserComponent(component);
      } catch (e) {
        bad.push({ id, error: message(e) });
        reserveComponentId(id);
      }
    }
    unreadable = bad;
    changed();
  })().catch((e) => { loading = null; throw e; }));
}

/** Writes `c` and registers it. A new one never replaces a file (one the library could not list, say); `replace` rewrites its own. */
export async function saveComponent(c: Component, replace = false): Promise<void> {
  await invoke("component_write", encodeComponent(c, getAsset), { headers: { "x-colabo-component": c.id, ...(replace && { "x-colabo-replace": "1" }) } });
  putUserComponent(c);
  changed();
}

export async function renameComponent(id: string, name: string): Promise<void> {
  const c = getComponent(id);
  if (!c || !id.startsWith("my-")) throw new Error(`no component '${id}' of yours`);
  await saveComponent({ ...c, name }, true);
}

export async function deleteComponent(id: string): Promise<void> {
  await invoke("component_delete", { id });
  dropUserComponent(id);
  changed();
}

/** The user's components, re-rendering when the library changes. */
export function useLibrary(): Component[] {
  useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => version);
  return userComponents();
}
