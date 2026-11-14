import type { Deck } from "./model";

export type History = { past: Deck[]; future: Deck[] };

const LIMIT = 100;

export function emptyHistory(): History {
  return { past: [], future: [] };
}

export function push(h: History, prev: Deck): History {
  return { past: [...h.past, prev].slice(-LIMIT), future: [] };
}

export function undo(h: History, cur: Deck): { h: History; deck: Deck } | null {
  if (!h.past.length) return null;
  return { h: { past: h.past.slice(0, -1), future: [...h.future, cur] }, deck: h.past[h.past.length - 1] };
}

export function redo(h: History, cur: Deck): { h: History; deck: Deck } | null {
  if (!h.future.length) return null;
  return { h: { past: [...h.past, cur], future: h.future.slice(0, -1) }, deck: h.future[h.future.length - 1] };
}
