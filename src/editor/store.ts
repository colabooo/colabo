import { useSyncExternalStore } from "react";
import { newId, type Deck } from "../core/model";
import { startingDeck } from "../core/themes";
import { mendedIn } from "../core/file";
import { applyOps, type ApplyResult } from "../core/ops";
import * as H from "../core/history";
import { anchorAt } from "../core/table";
import { fitOps, type TextHeight } from "../core/fit";
import { walk } from "../core/tree";
import { clearAssets, referencedAssets } from "../core/assets";
import { clipboardAssets } from "./clipboard";
import { componentAssets } from "../core/components";
import type { View } from "./viewport";

export type Tool = "V" | "T" | "R" | "O" | "L"; // select, text, rectangle, ellipse, line
export type Speed = "watch" | "fast" | "instant";
type AiCursorAt = { space?: "viewport"; x: number; y: number; slide: string; at: number };
/** One agent's own cursor, outline and label (`client`: the name its label comes from; a second of that name is "… 2").
 * `color` is its slot 0-3; -1 is the grey cursor agents past the fourth share. `at`: its last call. */
export type AgentMark = { client: string; name: string; color: number; cursor: AiCursorAt | null; selection: string[]; at: number };
const AGENT_COLORS = 4;
const SHARED_MARK = "*";
const FREE_MS = 10 * 60_000; // an agent silent this long leaves its colour to a newcomer
const IDLE_MS = 10_000; // and this long when all four are taken (its cursor has faded)
export type AiState = {
  paused: boolean;
  speed: Speed;
  follow: boolean;
  // Slide coordinates; `at` is Date.now() of the last move.
  // `slide` is a slide id, so inserting or moving slides keeps the cursor on its slide.
  // The latest of any agent's (follow and the frame go by it); each agent's own is in `marks`.
  cursor: AiCursorAt | null;
  selection: string[];
  // Each agent (ai/seen says who is one) by its key, at most AGENT_COLORS and the shared one, and the one whose call is
  // running: its cursor and selection writes land in its mark.
  marks: Record<string, AgentMark>;
  current: string;
  // The label of the agent on show ("Claude", "Codex 2") and its colour slot; null until a client names itself.
  agent: { name: string | null; color?: number };
  // The apply batch being played; `slide` is the 0-based index of the slide the current op is on.
  job: { label: string; slide: number; done: number; total: number } | null;
  // How the last batch that changed anything ended. `history` is the history right after it, so the UI
  // can tell whether its undo step is still the latest; `changes` counts the ops applied.
  lastJob: { changes: number; outcome: JobOutcome; history: unknown; at: number } | null;
};
export type JobOutcome = "done" | "interrupted" | "paused" | "editing" | "failed";
export type TableCell = {id:string;row:number;col:number;endRow:number;endCol:number};
/** The user interaction in progress over `ids` (canvas drag, Inspector scrub, layer rename, panel reorder).
 * The AI waits on and is refused these ids until it ends; `deck` and the place are where it began. A scrub owns `preview`. */
export type Interaction = { kind: "drag" | "scrub" | "rename" | "reorder"; ids: string[]; deck: Deck } & Place;
/** Where an interaction runs: it is valid only while the document, the viewed slide and the mode stay. */
export type Place = { documentGeneration: number; slide: string | undefined; mode: "single" | "grid" };
export type State = {
  deck: Deck;
  documentGeneration: number; // changes only when a document is opened/replaced, not on edits
  documentId: string; // the open document's name while it is open (unique across app runs, unlike the generation), for an agent's guard
  history: H.History;
  slide: number;
  selection: string[];
  scope: string | null; // the group the user has entered (double-click / Enter); null = slide level
  editing: string | null;
  tableCell: TableCell | null;
  interaction: Interaction | null;
  // Inspector scrub in progress: props shown over these elements; nothing is committed until release.
  preview: Record<string, Record<string, unknown>> | null;
  ai: AiState;
  filePath: string | null;
  fileStamp: string | null; // the file as last opened or saved here (fileio fileStamp); null: no check before saving over it
  dirty: boolean;
  imagesBusy: boolean;
  presenting: boolean;
  previewing: boolean; // Animate panel preview playing on the canvas
  hoverTarget: string | null; // element outlined while its animation row is hovered
  view: View; // canvas pan/zoom; Canvas refits it on start, slide change (single mode) and mode change
  mode: "single" | "grid";
  tool: Tool;
};

let state: State = {
  deck: startingDeck(),
  documentGeneration: 0,
  documentId: newId("d"),
  history: H.emptyHistory(),
  slide: 0,
  selection: [],
  scope: null,
  editing: null,
  tableCell: null,
  interaction: null,
  preview: null,
  ai: { paused: false, speed: "watch", follow: true, cursor: null, selection: [], marks: {}, current: "", agent: { name: null }, job: null, lastJob: null },
  filePath: null,
  fileStamp: null,
  dirty: false,
  imagesBusy: false,
  presenting: false,
  previewing: false,
  hoverTarget: null,
  view: { zoom: 0.5, x: 0, y: 0 },
  mode: "single",
  tool: "V",
};
let saved: Deck | null = state.deck; // the deck as last opened or written, so dropping a commit can make the doc clean again
const listeners = new Set<() => void>();

export const getState = () => state;
/** The deck as last opened or written; null for one never written (a recovered draft). */
export const savedDeck = () => saved;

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
  const ids = new Set(deck.slides.flatMap((s) => walk(s.elements).map((n) => n.el.id)));
  const keep = (xs: string[]) => xs.filter((id) => ids.has(id));
  const viewed = state.deck.slides[state.slide]?.id;
  const slide = deck.slides.findIndex((s) => s.id === viewed);
  // The preview plays the slide as it was; any change to what it plays stops it, like Stop.
  // applyOps keeps untouched slides by reference; a touched one may still play the same, so compare content.
  const played = (s: Deck["slides"][number] | undefined) => s && JSON.stringify([s.elements, s.animations]);
  const same = state.previewing && slide >= 0 && (deck.slides[slide] === state.deck.slides[state.slide] || played(deck.slides[slide]) === played(state.deck.slides[state.slide]));
  const si = slide >= 0 ? slide : Math.min(state.slide, deck.slides.length - 1);
  const scoped = state.scope && walk(deck.slides[si].elements).some((n) => n.el.id === state.scope && n.el.type === "group");
  const table = state.tableCell && walk(deck.slides[si].elements).find((n)=>n.el.id===state.tableCell!.id)?.el;
  const cell = state.tableCell;
  const anchor = table?.type === "table" && cell ? anchorAt(table,Math.min(cell.row,table.rows.length-1),Math.min(cell.col,table.columns.length-1)) : null;
  const tableCell = anchor && table?.type === "table" && cell ? {...cell,row:anchor.row,col:anchor.col,endRow:Math.min(cell.endRow,table.rows.length-1),endCol:Math.min(cell.endCol,table.columns.length-1)} : null;
  return {
    deck, tableCell,
    slide: si,
    previewing: same,
    selection: keep(state.selection),
    scope: scoped ? state.scope : null,
    editing: state.editing && ids.has(state.editing) ? state.editing : null,
    ai: { ...state.ai, selection: keep(state.ai.selection), marks: Object.fromEntries(Object.entries(state.ai.marks).map(([k, m]) => [k, { ...m, selection: keep(m.selection) }])) },
  };
}

// Measures cell text for table row fitting; main installs the DOM measure (none in tests unless set).
let textHeight: TextHeight | null = null;
export const setTextHeight = (fn: TextHeight | null) => void (textHeight = fn);

/** Tables the ops touched grow their rows to fit their text within the same commit, so one undo reverts both. */
export function commit(ops: unknown[], opts?: { history?: boolean }): ApplyResult {
  let r = applyOps(state.deck, ops);
  if (!r.ok) return r;
  const fit = textHeight ? fitOps(state.deck, r.deck, textHeight) : [];
  const grown = fit.length ? applyOps(r.deck, fit) : null;
  if (grown?.ok) r = { ...r, deck: grown.deck };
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

export function undo() {
  const r = H.undo(state.history, state.deck);
  if (r) set({ ...withDeck(r.deck), history: r.h, dirty: r.deck !== saved });
}

export function redo() {
  const r = H.redo(state.history, state.deck);
  if (r) set({ ...withDeck(r.deck), history: r.h, dirty: r.deck !== saved });
}

function replaceDeck(deck: Deck, filePath: string | null, dirty: boolean, fileStamp: string | null) {
  clearAssets(new Set([...referencedAssets(deck), ...clipboardAssets(), ...componentAssets()]));
  saved = dirty ? null : deck;
  set({ deck, documentGeneration: state.documentGeneration + 1, documentId: newId("d"), filePath, fileStamp, history: H.emptyHistory(), dirty, slide: 0, selection: [], scope: null, editing: null, tableCell: null, interaction: null, preview: null, previewing: false });
}
/** A deck opened or made; one its file had to be mended for (core/file mendedIn) has unsaved changes. */
export const setDeck = (deck: Deck, filePath: string | null, fileStamp: string | null = null) => replaceDeck(deck, filePath, mendedIn(deck).length > 0, fileStamp);
export const restoreDeck = (deck: Deck, filePath: string | null, fileStamp: string | null = null) => replaceDeck(deck, filePath, true, fileStamp);
// A live Inspector scrub is abandoned with its preview.
export const setSlide = (slide: number) =>
  set({ slide, selection: [], scope: null, editing: null, tableCell: null, preview: null, previewing: false, ...(state.interaction?.kind === "scrub" && { interaction: null }) });
export const setImagesBusy = (imagesBusy: boolean) => set({ imagesBusy });
export const setPreview = (preview: State["preview"]) => set({ preview });
/** Keyboard focus to the canvas (after an insert), so Enter, arrows and Delete act on what was just placed. */
export const focusCanvas = () => document.querySelector<HTMLElement>(".canvas")?.focus({ preventScroll: true });
export const select = (selection: string[]) => {
  const leaving = state.tableCell && (selection.length!==1 || selection[0]!==state.tableCell.id);
  set({selection,...(leaving && {tableCell:null,editing:state.editing===state.tableCell?.id?null:state.editing})});
};
export const setTableCell = (tableCell: TableCell | null) => set({tableCell});
export const setScope = (scope: string | null) => set({ scope });
export const setEditing = (editing: string | null) => set({ editing });
export const placeOf = (s: State): Place => ({ documentGeneration: s.documentGeneration, slide: s.deck.slides[s.slide]?.id, mode: s.mode });
export const samePlace = (p: Place, s = state) => p.documentGeneration === s.documentGeneration && p.slide === s.deck.slides[s.slide]?.id && p.mode === s.mode;
export function beginInteraction(kind: Interaction["kind"], ids: string[]): Interaction {
  const interaction = { kind, ids, deck: state.deck, ...placeOf(state) };
  // A replaced scrub is abandoned, so its preview goes with it.
  set({ interaction, ...(state.interaction?.kind === "scrub" && { preview: null }) });
  return interaction;
}
/** `i` is still the interaction in progress, at its place; with `sameDeck`, nothing changed the deck since it began. */
export const interactionValid = (i: Interaction, sameDeck = false) => state.interaction === i && samePlace(i) && (!sameDeck || state.deck === i.deck);
/** Ends `i` (and a scrub's preview) unless another interaction replaced it. */
export function endInteraction(i: Interaction | null | undefined) {
  if (i && state.interaction === i) set({ interaction: null, ...(i.kind === "scrub" && { preview: null }) });
}
export const setPresenting = (presenting: boolean) => set({ presenting, previewing: false });
export const setPreviewing = (previewing: boolean) => set({ previewing });
export const setView = (view: View) => set({ view });
// Grid view edits no elements, so leave no element selection, text edit or preview behind.
export const setMode = (mode: State["mode"]) => mode !== state.mode && set({ mode, selection: [], scope: null, editing: null, tableCell: null, previewing: false });
export const setTool = (tool: Tool) => set({ tool });
export const setHoverTarget = (hoverTarget: string | null) => set({ hoverTarget });
/** Cursor and selection writes also go to the running agent's mark. */
export function setAi(partial: Partial<AiState>) {
  const ai = { ...state.ai, ...partial };
  // Clearing either makes no mark for an agent that has none.
  if ((partial.cursor !== undefined || partial.selection !== undefined) && (ai.marks[ai.current] || partial.cursor || partial.selection?.length)) {
    const name = ai.agent.name ?? "AI", m = ai.marks[ai.current] ?? { client: name, name, color: 0, cursor: null, selection: [], at: Date.now() };
    ai.marks = { ...ai.marks, [ai.current]: { ...m, ...(partial.cursor !== undefined && { cursor: partial.cursor }), ...(partial.selection !== undefined && { selection: partial.selection }) } };
  }
  set({ ai });
}
/** The agent `key` (its client called `name`) starts a call: later cursor and selection writes are its own. A new agent
 * takes over the mark of one of its name that is `over` (ai/seen heardOnce); else it has the first colour nobody has or has
 * used lately, else that of the one longest idle; while all four are at work it shares one grey mark, labelled with
 * whichever of them ran last. */
export function setAgent(key: string, name: string, over: (key: string) => boolean = () => false) {
  const now = Date.now(), { [SHARED_MARK]: grey, ...own } = state.ai.marks, all = Object.entries(own);
  const idle = (m: AgentMark) => now - Math.max(m.at, m.cursor?.at ?? 0);
  let mark: AgentMark | undefined = own[key];
  const drop = ([k]: [string, AgentMark]) => void delete own[k];
  const label = () => {
    const taken = new Set(Object.values(own).map((m) => m.name));
    for (let n = 2, l = name; ; l = `${name} ${n++}`) if (!taken.has(l)) return l;
  };
  if (!mark) {
    const left = all.find(([k, m]) => m.client === name && over(k));
    if (left) { mark = left[1]; drop(left); }
  }
  if (!mark) {
    const slots = [...Array(AGENT_COLORS).keys()].map((color) => { const holder = all.find(([, m]) => m.color === color); return { color, holder, idle: holder ? idle(holder[1]) : Infinity }; });
    const slot = slots.find((s) => s.idle >= FREE_MS) ?? slots.filter((s) => s.idle >= IDLE_MS).sort((a, b) => b.idle - a.idle)[0];
    if (slot) {
      if (slot.holder) drop(slot.holder);
      mark = { client: name, name: label(), color: slot.color, cursor: null, selection: [], at: now };
    }
  }
  const k = mark ? key : SHARED_MARK;
  const m: AgentMark = { ...(mark ?? { ...(grey ?? { color: -1, cursor: null, selection: [] }), client: name, name: label() }), at: now };
  set({ ai: { ...state.ai, current: k, agent: { name: m.name, color: m.color }, marks: { ...own, ...(grey && { [SHARED_MARK]: grey }), [k]: m } } });
}
/** Change one agent's mark (its idle timeout clears its outline). */
export const setMark = (key: string, partial: Partial<AgentMark>) =>
  state.ai.marks[key] && set({ ai: { ...state.ai, marks: { ...state.ai.marks, [key]: { ...state.ai.marks[key], ...partial } } } });
/** What a page reload carries over (ai/bridge recycles the page between calls): the deck, its undo history (`decks`:
 * the deck, then past, then future), which of them is the saved one (-1: none), the file and where the user is. */
export type Carried = Pick<State, "filePath" | "fileStamp" | "dirty" | "slide" | "mode" | "documentGeneration" | "documentId"> & { decks: Deck[]; past: number; saved: number; ai: Pick<AiState, "paused" | "speed" | "follow" | "agent" | "marks"> };
export function carry(): Carried {
  const { deck, history, filePath, fileStamp, dirty, slide, mode, documentGeneration, documentId, ai } = state, decks = [deck, ...history.past, ...history.future];
  return { decks, past: history.past.length, saved: saved ? decks.indexOf(saved) : -1, filePath, fileStamp, dirty, slide, mode, documentGeneration, documentId, ai: { paused: ai.paused, speed: ai.speed, follow: ai.follow, agent: ai.agent, marks: Object.fromEntries(Object.entries(ai.marks).map(([k, m]) => [k, { ...m, cursor: null, selection: [] }])) } };
}
export function uncarry(c: Carried) {
  const [deck, ...rest] = c.decks;
  saved = c.saved >= 0 ? c.decks[c.saved] : null;
  set({ deck, history: { past: rest.slice(0, c.past), future: rest.slice(c.past) }, filePath: c.filePath, fileStamp: c.fileStamp ?? null, dirty: c.dirty, slide: Math.min(c.slide, deck.slides.length - 1), mode: c.mode, documentGeneration: c.documentGeneration, documentId: c.documentId, ai: { ...state.ai, ...c.ai } });
}
// `saved` is the deck that was written; edits made during the write keep the doc dirty.
export const markSaved = (filePath: string, written: Deck, fileStamp: string | null = null) => ((saved = written), set({ filePath, fileStamp, dirty: state.deck !== written }));
