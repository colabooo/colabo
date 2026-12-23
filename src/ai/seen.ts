import type { Deck, Element, Slide } from "../core/model";
import { walk } from "../core/tree";
import { getState } from "../editor/store";
import type { Touch } from "./batch";

/* Who "an agent" is, for everything that asks who did what: one MCP session (one `colabo mcp` process), whatever its
 * client is called. Two clients of one name are two agents; the name is only what people read. (An older `colabo mcp`
 * sends no session: there, the client's name.) By that key go its cursor, colour and label (editor/store setAgent), its
 * reads, its writes, and the applies it may undo (here).
 * A client that reconnects for every call is a new agent each time. It has read nothing, so it is told of nobody's change
 * (the app cannot know whose the call before was); a user's edit is kept from it by what any agent was last shown; it may
 * undo nothing; and it takes over the cursor of the call before it (a session of its name that made one call), so it has
 * one cursor and one colour, not one a call.
 * What is kept is numbers (when, and a hash of what), never an old slide, for at most MAX_AGENTS agents: one forgotten
 * is as one that has read nothing. */
export type Agent = { key: string; name: string };
const MAX_AGENTS = 256;
type Read = { at: number; hash: number };
type Known = { calls: number; reads: Map<string, Read> };
const agents = new Map<string, Known>(); // least recently heard of first
/** The agent that last changed each slide, and the slide as it left it. */
const writers = new Map<string, { key: string; name: string; at: number; hash: number }>();
/** When any agent was last shown each slide. */
const shown = new Map<string, number>();
/** When the user last changed or added each element (by id, with the name it had) and slide prop (`slide id/prop`), and
 * the slides' order (`ORDER`), as noticed at the next call. */
const edited = new Map<string, { at: number; name?: string }>();
/** The decks an apply left, with its label and its agent: while one is the open deck, undo takes that apply back. */
const applied = new WeakMap<Deck, { label: string; by: string }>();
let tick = 0; // orders reads, writes and edits
let generation = -1;
// The deck as last looked at: what differs from it and no agent wrote is the user's.
let known: Deck | null = null;
let elements = new Map<string, Element>();
let slides = new Map<string, Slide>();

const ORDER = "order"; // a slide named by number may be another since the user reordered, added or deleted slides
const STALE = "changed since you last read it (the user edited it); call outline or slide_get and retry";
// Slide-level props an op can overwrite.
const META = ["background", "notes", "transition", "animations"] as const;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const byId = (deck: Deck) => new Map(deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, n.el] as const)));
const slideAt = (deck: Deck, ref: unknown) => (typeof ref === "number" ? deck.slides[ref] : deck.slides.find((s) => s.id === ref));

const hashes = new WeakMap<Slide, number>();
/** A slide's content as a 53-bit number (cyrb53). */
function hashOf(slide: Slide): number {
  let h = hashes.get(slide);
  if (h === undefined) {
    const text = JSON.stringify(slide);
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    hashes.set(slide, (h = 4294967296 * (2097151 & b) + (a >>> 0)));
  }
  return h;
}

/** Looks at `deck`: what changed since the last look is the user's (what an agent changes is taken in by `own` as it is
 * committed: another's read can come in the middle of a batch). A newly opened or replaced document forgets what was
 * read of the old one. */
function look(deck: Deck = getState().deck, agentsOwn = false) {
  const g = getState().documentGeneration;
  if (g !== generation) {
    for (const m of [writers, shown, edited]) m.clear();
    for (const a of agents.values()) a.reads.clear();
    known = null;
    generation = g;
  }
  if (deck === known) return;
  const now = byId(deck);
  if (known && !agentsOwn) {
    tick++;
    for (const [id, el] of now) {
      const was = elements.get(id);
      if (!was || !same(was, el)) edited.set(id, { at: tick, name: (was ?? el).name });
    }
    if (deck.slides.map((s) => s.id).join() !== [...slides.keys()].join()) edited.set(ORDER, { at: tick });
    for (const s of deck.slides) {
      const was = slides.get(s.id);
      if (was && was !== s) for (const k of META) if (!same(was[k], s[k])) edited.set(`${s.id}/${k}`, { at: tick });
    }
    // What is gone from the deck can come back (undo): kept while it is little.
    if (edited.size > 4000) for (const k of edited.keys()) if (k !== ORDER && !now.has(k) && !deck.slides.some((s) => k.startsWith(`${s.id}/`))) edited.delete(k);
  }
  known = deck;
  elements = now;
  slides = new Map(deck.slides.map((s) => [s.id, s]));
}
/** An agent's call changed the deck from `prev` to what it is now: no user edit. */
export function own(prev: Deck) {
  look(prev);
  look(getState().deck, true);
}

function agentOf(key: string): Known {
  const a = agents.get(key) ?? { calls: 0, reads: new Map<string, Read>() };
  agents.delete(key);
  agents.set(key, a);
  if (agents.size > MAX_AGENTS) agents.delete(agents.keys().next().value!);
  return a;
}

/** The agent made a call (any call). */
export const heard = (key: string) => void agentOf(key).calls++;
/** The agent made one call so far: if it makes no other, it was a client that reconnects for each. */
export const heardOnce = (key: string) => agents.get(key)?.calls === 1;

export const markApplied = (deck: Deck, label: string, by: string) => void applied.set(deck, { label, by });
export const appliedAs = (deck: Deck) => applied.get(deck);

/** What agents read, wrote and made, carried over a page reload (editor/carry): a user's edit stays guarded, and a note or
 * an undo says the same after it. */
export function seenState() {
  look();
  return { tick, agents: [...agents].map(([k, a]) => [k, a.calls, [...a.reads]] as const), writers: [...writers], shown: [...shown], edited: [...edited] };
}
export function restoreSeen(s: ReturnType<typeof seenState>) {
  look();
  tick = s.tick;
  agents.clear();
  for (const [k, calls, reads] of s.agents) agents.set(k, { calls, reads: new Map(reads) });
  for (const [k, w] of s.writers) writers.set(k, w);
  for (const [k, at] of s.shown) shown.set(k, at);
  for (const [k, e] of s.edited) edited.set(k, e);
}

/** The agent was shown these slides (outline, slide_get, the outline apply returns). */
export function remember(list: Slide[], agent?: string) {
  look();
  const mine = agent === undefined ? null : agentOf(agent).reads;
  tick++;
  for (const s of list) {
    shown.set(s.id, tick);
    mine?.set(s.id, { at: tick, hash: hashOf(s) });
  }
  // Slides come and go in a long session.
  for (const m of mine ? [shown, writers, mine] : [shown, writers])
    if (m.size > 2 * slides.size + 50) for (const id of [...m.keys()]) if (!slides.has(id)) m.delete(id);
}

/** `agent` changed the deck from `prev` to `after` (an apply, an undo, a pointer action). Of a batch stopped midway, `after`
 * is what it committed and `now` the deck: a slide the user has changed since is not put down as its work.
 * Returns a line for each slide another agent changed after `agent` last read it, still as that agent left it: neither a
 * user's edit or undo nor the agent's own change is put on anyone. Nothing is refused. */
export function wrote(agent: Agent | undefined, prev: Deck, after: Deck, now: Deck = after): string[] {
  const notes: string[] = [];
  look();
  tick++;
  for (const s of after.slides) {
    const old = slideAt(prev, s.id), cur = slideAt(now, s.id);
    if (!agent || !cur || old === s || hashOf(cur) !== hashOf(s) || (old && hashOf(old) === hashOf(s))) continue;
    const w = writers.get(s.id), read = agents.get(agent.key)?.reads.get(s.id);
    if (old && w && read && w.key !== agent.key && w.at > read.at && w.hash === hashOf(old) && w.hash !== read.hash) {
      const i = now.slides.indexOf(cur);
      notes.push(`${w.name === agent.name ? `another ${w.name} session` : w.name} changed slide ${i + 1} [${s.id}] index ${i} after you last read it; call slide_get to read it again before editing it further`);
    }
    writers.set(s.id, { key: agent.key, name: agent.name, at: tick, hash: hashOf(s) });
  }
  return notes;
}

// Ops whose `target` the op changes or removes (a group's are its `targets`).
const TARGETED = ["update", "updateCell", "delete", "reorder", "ungroup"];

// The element or slide props the op would change or remove that the user edited after `agent` was shown their slide (one
// that has not read it: after any agent was), resolved in the deck the batch's earlier ops leave.
// Only the field the op kind has is read, so a malformed op (a group with `target`) is left to applyOps' schema error.
function staleOne(deck: Deck, slideOf: Map<string, string>, { op: raw, targets, target, slide: id, removed }: Touch, agent?: string): string | null {
  const op = raw as Record<string, unknown>, reads = agent === undefined ? undefined : agents.get(agent)?.reads;
  const unread = (key: string, slide: string) => {
    const e = edited.get(key), at = reads?.get(slide)?.at ?? shown.get(slide);
    return e && at !== undefined && e.at > at ? e : undefined;
  };
  const replaces = op.op === "insertComponent" && op.replace !== undefined; // its target is the group it re-runs
  const hits = op.op === "group" ? (Array.isArray(op.targets) ? targets : []) : (replaces || TARGETED.includes(op.op as string)) && target ? [target] : [];
  const ids = hits.map((h) => h.below[0].id);
  // Deleting a slide removes every element on it.
  if (op.op === "deleteSlide") ids.push(...removed.map((e) => e.id));
  for (const id of ids) {
    const e = slideOf.has(id) && unread(id, slideOf.get(id)!);
    if (e) return `stale: '${e.name}' ${STALE}`;
  }
  const keys: string[] =
    op.op === "updateSlide" ? Object.keys(op.props ?? {}) : op.op === "setTransition" ? ["transition"] : op.op === "setAnimations" ? ["animations"] : [];
  const cur = id && slideAt(deck, id);
  if (cur && typeof op.slide === "number" && unread(ORDER, id)) return `stale: slide ${op.slide + 1} [${id}] index ${op.slide} ${STALE}`;
  if (!cur || !keys.some((k) => META.includes(k as never) && unread(`${id}/${k}`, id))) return null;
  return `stale: slide ${deck.slides.indexOf(cur) + 1} [${id}] index ${deck.slides.indexOf(cur)} ${STALE}`;
}

/** The first op that would change or remove an element (or slide prop) the user edited after the agent
 * last read it; never-read ones pass. Checked up front for the whole prepared batch, against the deck now. */
export function staleError(batch: Touch[], agent?: string): { index: number; message: string } | null {
  look();
  if (!edited.size) return null;
  const { deck } = getState();
  const slideOf = new Map(deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, s.id] as const)));
  for (const [index, t] of batch.entries()) {
    const message = typeof t.op === "object" && t.op ? staleOne(deck, slideOf, t, agent) : null;
    if (message) return { index, message };
  }
  return null;
}
