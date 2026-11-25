import type { Deck, Element, Slide } from "../core/model";
import { walk } from "../core/tree";
import { getState } from "../editor/store";
import type { Touch } from "./batch";

// What the agent was last shown of each element and slide (by id), so an apply cannot silently
// overwrite a user edit made after that read. Kept by reference: copy-on-write applyOps keeps
// untouched elements identical; a cloned slide's elements fall back to a structural compare.
const elements = new Map<string, Element>();
const slides = new Map<string, Slide>();
let generation = -1;
// Agents share the deck, so another agent's apply is not refused like a user edit; instead each agent's own reads
// (by its MCP client name) and the agent that last changed each slide give the next apply a notice.
// ponytail: not carried over a page reload (seenState), so a notice right after a recycle can be missed.
const agentReads = new Map<string, Map<string, Slide>>();
const writers = new Map<string, { agent: string; name: string; slide: Slide }>();

const STALE = "changed since you last read it (the user edited it); call outline or slide_get and retry";
// Slide-level props an op can overwrite.
const META = ["background", "notes", "transition", "animations"] as const;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const byId = (deck: Deck) => new Map(deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, n.el] as const)));
const slideAt = (deck: Deck, ref: unknown) => (typeof ref === "number" ? deck.slides[ref] : deck.slides.find((s) => s.id === ref));

// A newly opened or replaced document forgets what was read of the old one.
function sync() {
  const g = getState().documentGeneration;
  if (g === generation) return;
  elements.clear();
  slides.clear();
  agentReads.clear();
  writers.clear();
  generation = g;
}

/** What the agent has read, carried over a page reload (editor/carry), so its next apply is not refused as stale. */
export const seenState = () => ({ elements: [...elements], slides: [...slides] });
export function restoreSeen(s: ReturnType<typeof seenState>) {
  sync();
  for (const [id, el] of s.elements) elements.set(id, el);
  for (const [id, sl] of s.slides) slides.set(id, sl);
}

/** The agent was shown these slides (outline, slide_get, the outline apply returns). */
export function remember(shown: Slide[], agent?: string) {
  sync();
  if (agent !== undefined) {
    const mine = agentReads.get(agent) ?? new Map<string, Slide>();
    agentReads.set(agent, mine);
    for (const s of shown) mine.set(s.id, s);
  }
  for (const s of shown) {
    slides.set(s.id, s);
    for (const { el } of walk(s.elements)) elements.set(el.id, el);
  }
}

/** A batch stopped midway: `applied` is `prev` with the ops it committed applied (the prepared batch's deck after
 * them). What they changed counts as read where it still matches (an interrupting user edit stays unread). */
export function rememberApplied(prev: Deck, applied: Deck) {
  sync();
  const { deck } = getState();
  const now = byId(deck), was = byId(prev);
  for (const [id, el] of byId(applied)) if (!same(was.get(id), el) && now.has(id) && same(el, now.get(id))) elements.set(id, now.get(id)!);
  for (const s of applied.slides) {
    const cur = slideAt(deck, s.id), old = slideAt(prev, s.id);
    if (cur && META.some((k) => !same(old?.[k], s[k])) && META.every((k) => same(s[k], cur[k]))) slides.set(s.id, cur);
  }
}

// Ops whose `target` the op changes or removes (a group's are its `targets`).
const TARGETED = ["update", "updateCell", "delete", "reorder", "ungroup"];

// The read element or slide props the op would change or remove, resolved in the deck the batch's earlier ops leave.
// Only the field the op kind has is read, so a malformed op (a group with `target`) is left to applyOps' schema error.
function staleOne(deck: Deck, now: Map<string, Element>, { op: raw, targets, target, slide: id, removed }: Touch): string | null {
  const op = raw as Record<string, unknown>;
  const replaces = op.op === "insertComponent" && op.replace !== undefined; // its target is the group it re-runs
  const hits = op.op === "group" ? (Array.isArray(op.targets) ? targets : []) : (replaces || TARGETED.includes(op.op as string)) && target ? [target] : [];
  const ids = hits.map((h) => h.below[0].id);
  // Deleting a slide removes every element on it.
  if (op.op === "deleteSlide") ids.push(...removed.map((e) => e.id));
  for (const id of ids) {
    const was = elements.get(id), cur = now.get(id);
    if (was && cur && !same(was, cur)) return `stale: '${was.name}' ${STALE}`;
  }
  const keys: string[] =
    op.op === "updateSlide" ? Object.keys(op.props ?? {}) : op.op === "setTransition" ? ["transition"] : op.op === "setAnimations" ? ["animations"] : [];
  if (!keys.length) return null;
  const was = id && slides.get(id), cur = id && slideAt(deck, id);
  const changed = was && cur && keys.some((k) => META.includes(k as never) && !same(was[k as keyof Slide], cur[k as keyof Slide]));
  return changed ? `stale: slide ${deck.slides.indexOf(cur) + 1} [${id}] index ${deck.slides.indexOf(cur)} ${STALE}` : null;
}

/** The first op that would change or remove an element (or slide prop) the user edited after the agent
 * last read it; never-read ones pass. Checked up front for the whole prepared batch, against the deck now. */
export function staleError(batch: Touch[]): { index: number; message: string } | null {
  sync();
  if (!elements.size && !slides.size) return null;
  const { deck } = getState();
  const now = byId(deck);
  for (const [index, t] of batch.entries()) {
    const message = typeof t.op === "object" && t.op ? staleOne(deck, now, t) : null;
    if (message) return { index, message };
  }
  return null;
}

/** `agent`'s apply changed `changed` (slides of the deck after it; `prev` the deck before): a line for each one another
 * agent changed after `agent` last read it (still as that agent left it, so a user edit is not blamed on it). Then
 * `agent` is these slides' last writer. Nothing is refused. */
export function otherWriters(agent: string, name: string, prev: Deck, changed: Slide[], deck: Deck): string[] {
  sync();
  const notes: string[] = [];
  for (const s of changed) {
    const w = writers.get(s.id), read = agentReads.get(agent)?.get(s.id), before = slideAt(prev, s.id);
    if (w && w.agent !== agent && read && before && !same(read, before) && same(w.slide, before))
      notes.push(`${w.name} changed slide ${deck.slides.indexOf(s) + 1} [${s.id}] after you last read it; call slide_get to read it again before editing it further`);
    writers.set(s.id, { agent, name, slide: s });
  }
  return notes;
}
