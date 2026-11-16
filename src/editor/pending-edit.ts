import type { Paragraph } from "../core/model";

// Text typed into an open editor is committed only when the edit ends. Crash recovery reads it from here
// so a crash mid-edit loses at most the recovery delay, without changing commit or undo semantics.
// `id` is the editor's id: the element id, or `<table id>:<row>:<col>` for a table cell.
export type PendingEdit = { id: string; paragraphs: Paragraph[] };
type Provider = () => PendingEdit | null;

let provider: Provider | null = null;
let typed = false;
const listeners = new Set<() => void>();
const notify = () => { for (const fn of listeners) fn(); };

/** The open editor registers how to read its uncommitted text (null when unchanged); returns the unregister. */
export function registerPendingEdit(read: Provider): () => void {
  provider = read;
  typed = false;
  return () => {
    if (provider !== read) return;
    provider = null;
    // Recovery may hold this edit's text; let it catch up with the deck now that the edit ended.
    if (typed) notify();
    typed = false;
  };
}

export const pendingEdit = (): PendingEdit | null => provider?.() ?? null;

/** The open editor's text changed. */
export function notePendingEdit() {
  if (!provider) return;
  typed = true;
  notify();
}

export function onPendingEdit(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
