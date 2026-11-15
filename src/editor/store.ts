import { useSyncExternalStore } from "react";
import { newDeck, type Deck } from "../core/model";
import { applyOps, type ApplyResult } from "../core/ops";
import * as H from "../core/history";
import type { View } from "./viewport";

export type Tool = "V" | "T" | "R" | "O" | "L"; // select, text, rectangle, ellipse, line
export type Speed = "watch" | "fast" | "instant";
export type AiState = {
  paused: boolean;
  speed: Speed;
  follow: boolean;
  // Slide coordinates; `at` is Date.now() of the last move.
  // `slide` is a slide id, so inserting or moving slides keeps the cursor on its slide.
  cursor: { x: number; y: number; slide: string; label: string; at: number } | null;
  selection: string[];
};
export type State = {
  deck: Deck;
  history: H.History;
  slide: number;
  selection: string[];
  editing: string | null;
  dragging: string[];
  ai: AiState;
  filePath: string | null;
  dirty: boolean;
  presenting: boolean;
  previewing: boolean; // Animate panel preview playing on the canvas
  hoverTarget: string | null; // element outlined while its animation row is hovered
  view: View; // canvas pan/zoom; Canvas refits it on start, slide change (single mode) and mode change
  mode: "single" | "grid";
  tool: Tool;
};

let state: State = {
  deck: newDeck(),
  history: H.emptyHistory(),
  slide: 0,
  selection: [],
  editing: null,
  dragging: [],
  ai: { paused: false, speed: "watch", follow: true, cursor: null, selection: [] },
  filePath: null,
  dirty: false,
  presenting: false,
  previewing: false,
  hoverTarget: null,
  view: { zoom: 0.5, x: 0, y: 0 },
  mode: "single",
  tool: "V",
};
let saved = state.deck; // the deck as last opened or written, so dropping a commit can make the doc clean again
const listeners = new Set<() => void>();

export const getState = () => state;

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

// Selectors must return primitives or existing references; a fresh object each call loops useSyncExternalStore.
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

function set(partial: Partial<State>) {
  state = { ...state, ...partial };
  for (const fn of listeners) fn();
}

// Keep slide index and id lists consistent with a new deck; the viewed slide is tracked by id.
function withDeck(deck: Deck): Partial<State> {
  const ids = new Set(deck.slides.flatMap((s) => s.elements.map((e) => e.id)));
  const keep = (xs: string[]) => xs.filter((id) => ids.has(id));
  const viewed = state.deck.slides[state.slide]?.id;
  const slide = deck.slides.findIndex((s) => s.id === viewed);
  // The preview plays the slide as it was; any change to what it plays stops it, like Stop.
  // applyOps clones the whole deck, so compare content, not references.
  const played = (s: Deck["slides"][number] | undefined) => s && JSON.stringify([s.elements, s.animations]);
  const same = state.previewing && slide >= 0 && played(deck.slides[slide]) === played(state.deck.slides[state.slide]);
  return {
    deck,
    slide: slide >= 0 ? slide : Math.min(state.slide, deck.slides.length - 1),
    previewing: same,
    selection: keep(state.selection),
    editing: state.editing && ids.has(state.editing) ? state.editing : null,
    ai: { ...state.ai, selection: keep(state.ai.selection) },
  };
}

export function commit(ops: unknown[], opts?: { history?: boolean }): ApplyResult {
  const r = applyOps(state.deck, ops);
  if (!r.ok) return r;
  const history = opts?.history === false ? state.history : H.push(state.history, state.deck);
  set({ ...withDeck(r.deck), history, dirty: true });
  return r;
}

export const pushHistory = (prev: Deck) => set({ history: H.push(state.history, prev) });

/** Undo the commit that produced `after` without leaving it on the redo stack (a just-made text left empty).
 * False when anything was committed since, so the caller deletes instead. */
export function dropCommit(after: Deck): boolean {
  const r = state.deck === after && H.undo(state.history, state.deck);
  if (!r) return false;
  set({ ...withDeck(r.deck), history: { past: r.h.past, future: state.history.future }, dirty: r.deck !== saved });
  return true;
}

/** Cancel a gesture that began with `pushHistory(prev)`: commit `restore` (the gesture's start values) without
 * history and drop the gesture's own snapshot. Snapshots taken by other commits during the gesture get
 * `restore` too, so undo cannot bring the cancelled values back. With nothing committed in between, the deck
 * is `prev` itself. */
export function cancelGesture(prev: Deck, restore: unknown[]) {
  const past = state.history.past;
  const i = past.lastIndexOf(prev);
  if (i === past.length - 1) {
    set({ ...withDeck(prev), history: { past: past.slice(0, -1), future: state.history.future }, dirty: prev !== saved });
    return;
  }
  const r = applyOps(state.deck, restore);
  if (!r.ok) return console.error(r.message);
  const fix = (d: Deck) => {
    const x = applyOps(d, restore);
    return x.ok ? x.deck : d;
  };
  const kept = i < 0 ? past : [...past.slice(0, i), ...past.slice(i + 1).map(fix)];
  set({ ...withDeck(r.deck), history: { past: kept, future: state.history.future }, dirty: true });
}

export function undo() {
  const r = H.undo(state.history, state.deck);
  if (r) set({ ...withDeck(r.deck), history: r.h, dirty: true });
}

export function redo() {
  const r = H.redo(state.history, state.deck);
  if (r) set({ ...withDeck(r.deck), history: r.h, dirty: true });
}

export function setDeck(deck: Deck, filePath: string | null) {
  saved = deck;
  set({ deck, filePath, history: H.emptyHistory(), dirty: false, slide: 0, selection: [], editing: null, dragging: [], previewing: false });
}
export const setSlide = (slide: number) => set({ slide, selection: [], editing: null, previewing: false });
export const select = (selection: string[]) => set({ selection });
export const setEditing = (editing: string | null) => set({ editing });
export const setDragging = (dragging: string[]) => set({ dragging });
export const setPresenting = (presenting: boolean) => set({ presenting, previewing: false });
export const setPreviewing = (previewing: boolean) => set({ previewing });
export const setView = (view: View) => set({ view });
// Grid view edits no elements, so leave no element selection, text edit or preview behind.
export const setMode = (mode: State["mode"]) => mode !== state.mode && set({ mode, selection: [], editing: null, previewing: false });
export const setTool = (tool: Tool) => set({ tool });
export const setHoverTarget = (hoverTarget: string | null) => set({ hoverTarget });
export const setAi = (partial: Partial<AiState>) => set({ ai: { ...state.ai, ...partial } });
// `saved` is the deck that was written; edits made during the write keep the doc dirty.
export const markSaved = (filePath: string, written: Deck) => ((saved = written), set({ filePath, dirty: state.deck !== written }));
