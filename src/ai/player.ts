import type { Deck, Element } from "../core/model";
import { applyOps, findElement, type ApplyResult, type Op, type SlideRef } from "../core/ops";
import { chainOf, getAt, walk } from "../core/tree";
import { commit, getState, pushHistory, setAi, setSlide, type JobOutcome } from "../editor/store";
import contract from "../shared/contract.json";

export const STEP_MS = { watch: 250, fast: 80, instant: 0 };

export const PAUSED = "paused_by_user: the user paused the AI; wait for them to resume";
export const PRESENTING = "presenting: the user is presenting; wait until they exit";
const IMPORTING = "user_editing: an image import is in progress; retry shortly";
const INTERRUPTED = "interrupted: the user changed the deck during playback; read the outline and retry the remaining ops";
const editingMsg = (name: string) =>
  `user_editing: the user is editing '${name}' right now; work on something else or retry shortly`;

// The first op touching an element the user is editing or dragging (checked against the current deck).
// An element is touched with its ancestors (their boxes follow it) and descendants (a group carries them).
export function busyError(ops: unknown[]): { index: number; message: string } | null {
  const { deck, editing, interaction } = getState();
  const busy = (id: string) => id === editing || !!interaction?.ids.includes(id);
  for (const [index, op] of ops.entries()) {
    const { op: kind, target, targets, parent, slide } = (op ?? {}) as { op?: unknown; target?: unknown; targets?: unknown; parent?: unknown; slide?: unknown };
    if (kind === "deleteSlide") {
      const s = typeof slide === "number" ? deck.slides[slide] : deck.slides.find((x) => x.id === slide);
      const el = s && walk(s.elements).find((n) => busy(n.el.id))?.el;
      if (el) return { index, message: editingMsg(el.name) };
      continue;
    }
    // add's parent counts too: adding into a group changes its children and box.
    for (const t of [...(Array.isArray(targets) ? targets : [target]), parent]) {
      if (typeof t !== "string") continue;
      const hit = findElement(deck, t, slide as SlideRef | undefined);
      if (typeof hit === "string") continue; // applyOps reports it
      const s = deck.slides[hit.slideIndex];
      const el = getAt(s, hit.path);
      const near = [...chainOf(s, el.id), ...walk([el]).map((n) => n.el)].find((e) => busy(e.id));
      if (near) return { index, message: editingMsg(near.name) };
    }
  }
  return null;
}

const lockedMsg = (name: string) => `locked: '${name}' is locked by the user; leave it as is or ask the user to unlock it`;

// The locked element an AI op would change: its target with ancestors (a locked group keeps its children) and
// descendants (a group carries them), or the group it adds into. Locking (props exactly {locked:true}) is allowed.
function lockedBy(deck: Deck, op: unknown): Element | undefined {
  const { op: kind, target, targets, parent, slide, props } = (op ?? {}) as { op?: unknown; target?: unknown; targets?: unknown; parent?: unknown; slide?: unknown; props?: unknown };
  if (kind === "deleteSlide") {
    const s = typeof slide === "number" ? deck.slides[slide] : deck.slides.find((x) => x.id === slide);
    return s && walk(s.elements).find((n) => n.el.locked)?.el;
  }
  if (kind === "update" && JSON.stringify(props) === '{"locked":true}') return;
  const at = (t: unknown) => {
    const hit = typeof t === "string" ? findElement(deck, t, slide as SlideRef | undefined) : "";
    if (typeof hit === "string") return null; // applyOps reports it
    const s = deck.slides[hit.slideIndex];
    const el = getAt(s, hit.path);
    return { chain: chainOf(s, el.id), el };
  };
  for (const t of Array.isArray(targets) ? targets : [target]) {
    const hit = at(t);
    const el = hit && [...hit.chain, ...walk([hit.el]).map((n) => n.el)].find((e) => e.locked);
    if (el) return el;
  }
  return at(parent)?.chain.find((e) => e.locked);
}

// The first op that would change a locked element, each checked against the deck the ops before it leave,
// so a batch cannot lock (or rename) an element and then change it. Core applyOps stays unrestricted for the user.
export function lockError(ops: unknown[], deck = getState().deck): { index: number; message: string } | null {
  for (const [index, op] of ops.entries()) {
    const el = lockedBy(deck, op);
    if (el) return { index, message: lockedMsg(el.name) };
    if (index === ops.length - 1) break;
    const r = applyOps(deck, [op]);
    if (r.ok) deck = r.deck; // an invalid op is reported by applyOps
  }
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const slideAt = (ref: SlideRef) => {
  const { slides } = getState().deck;
  return typeof ref === "number" ? ref : slides.findIndex((s) => s.id === ref);
};

function locate(target: string, slide?: SlideRef) {
  const { deck } = getState();
  const hit = findElement(deck, target, slide);
  return typeof hit === "string" ? null : { slide: hit.slideIndex, el: getAt(deck.slides[hit.slideIndex], hit.path) };
}

function slideOf(op: Op): number {
  switch (op.op) {
    case "add":
    case "updateSlide":
    case "deleteSlide":
    case "duplicateSlide":
    case "moveSlide":
    case "setAnimations":
    case "setTransition":
      return slideAt(op.slide);
    case "update":
    case "updateCell":
    case "delete":
    case "reorder":
    case "ungroup":
      return locate(op.target, op.slide)?.slide ?? -1;
    case "group":
      return locate(op.targets[0], op.slide)?.slide ?? -1;
    case "addSlide":
      return op.index ?? getState().deck.slides.length;
    case "setTheme":
      return getState().slide;
  }
}

function follow(i: number) {
  const s = getState();
  // setSlide clears editing and would unmount the text the user is typing.
  if (s.editing || s.interaction) return;
  if (s.ai.follow && i !== s.slide && i >= 0 && i < s.deck.slides.length) setSlide(i);
}

// Glide the cursor to element `id` (if it exists) and wait one step.
async function point(id: string, label: string, ms: number) {
  const hit = locate(id);
  if (!hit) return;
  const { el } = hit;
  const slide = getState().deck.slides[hit.slide].id;
  setAi({ cursor: { x: el.x + el.w / 2, y: el.y + el.h / 2, slide, label, at: Date.now() }, selection: [el.id] });
  await wait(ms);
}

// Stopping after op 0 leaves earlier ops applied; say so, so the agent does not blindly resend the batch.
function stopAt(i: number, message: string): ApplyResult {
  const note = i > 0 ? ` (ops 0..${i - 1} were already applied as one undo step; read the outline before retrying)` : "";
  return { ok: false, index: i, message: message + note };
}

export async function play(ops: unknown[], label: string): Promise<ApplyResult> {
  if (getState().imagesBusy) return stopAt(0, IMPORTING);
  if (getState().presenting) return stopAt(0, PRESENTING);
  if (getState().ai.paused) return stopAt(0, PAUSED);
  const busy = busyError(ops) ?? lockError(ops);
  if (busy) return { ok: false, ...busy };
  const dry = applyOps(getState().deck, ops);
  if (!dry.ok) return dry;
  if (!ops.length) return { ok: true, deck: getState().deck, created: [] }; // nothing to play or record
  // Two waits per op; the whole playback takes at most half of the bridge's timeout.
  const ms = Math.min(STEP_MS[getState().ai.speed], (contract.bridgeTimeoutSecs * 1000) / 2 / (2 * ops.length));

  if (ms === 0) {
    // Resolve before commit so renamed targets are still found.
    const touched = (ops as Op[]).flatMap((op) => targetsOf(op).map((t) => locate(t, slideRef(op))?.el.id));
    const r = commit(ops);
    if (r.ok) {
      const history = getState().history; // the AI's undo step, before anything else can commit
      const ids = new Set(r.deck.slides.flatMap((s) => walk(s.elements).map((n) => n.el.id)));
      setAi({ selection: [...new Set([...touched, ...r.created])].filter((id): id is string => !!id && ids.has(id)) });
      // Follow where the last op landed, as the animated path would have ended up.
      const last = ops.at(-1) as Op | undefined;
      const el = last?.op === "add" || last?.op === "group" ? r.created.at(-1) : last && targetsOf(last).length ? touched.at(-1) : undefined;
      const withEl = r.deck.slides.findIndex((s) => walk(s.elements).some((n) => n.el.id === el));
      if (last) follow(landedOn(last) ?? (el ? withEl : last.op === "updateSlide" ? slideAt(last.slide) : -1));
      finished(label, ops.length, "done", history);
    }
    return r;
  }

  let done = 0;
  let outcome: JobOutcome = "failed"; // a throw ends the job as failed
  let slide = getState().slide;
  const progress = (at = -1) => {
    if (at >= 0) slide = at;
    setAi({ job: { label, slide, done, total: ops.length } });
  };
  progress(slideOf(ops[0] as Op));
  // Any undo/redo/edit by the user replaces this reference; per-op commits with history:false keep it.
  let history = getState().history;
  try {
    const created: string[] = [];
    for (const [i, op] of (ops as Op[]).entries()) {
      const at = slideOf(op);
      follow(at);
      if (at >= 0 && at !== slide) progress(at);
      // Resolve names to ids up front: an update may rename the element.
      // A group op glides over each target, then lands on the new group.
      const ids = targetsOf(op).map((t) => locate(t, slideRef(op))?.el.id);
      for (const t of ids.slice(0, -1)) if (t) await point(t, label, ms / 2);
      let id = ids.at(-1);
      if (id) await point(id, label, ms);
      const s = getState();
      const busy = busyError([op]), locked = busy ? null : lockError([op]);
      const stop: [JobOutcome, string] | null = s.history !== history ? ["interrupted", INTERRUPTED] : s.imagesBusy ? ["editing", IMPORTING] : s.presenting ? ["failed", PRESENTING] : s.ai.paused ? ["paused", PAUSED] : busy ? ["editing", busy.message] : locked ? ["failed", locked.message] : null;
      if (stop) {
        outcome = stop[0];
        return stopAt(i, stop[1]);
      }
      const r = commit([op], { history: false });
      if (!r.ok) return stopAt(i, r.message);
      // The batch becomes one undo step only once something changed.
      if (i === 0) {
        pushHistory(s.deck);
        history = getState().history;
      }
      created.push(...r.created);
      done++;
      const landed = landedOn(op);
      progress(landed);
      if (landed !== undefined) follow(landed);
      if (op.op === "add" || op.op === "group") id = r.created[0];
      if (id) await point(id, label, ms);
    }
    outcome = "done";
    return { ok: true, deck: getState().deck, created };
  } finally {
    // After op 0, `history` is the batch's own undo step; a later user commit makes it differ.
    finished(label, done, outcome, done ? history : null);
  }
}

function finished(label: string, changes: number, outcome: JobOutcome, history: unknown) {
  setAi({ job: null, lastJob: { label, changes, outcome, history, at: Date.now() } });
}

const targetsOf = (op: Op): string[] => (op.op === "group" ? op.targets : "target" in op ? [op.target] : []);
const slideRef = (op: Op) => ("slide" in op ? op.slide : undefined);

// Slide index an op that moves or inserts a slide ends on (read after the commit).
function landedOn(op: Op): number | undefined {
  if (op.op === "addSlide" || op.op === "moveSlide") return op.index ?? getState().deck.slides.length - 1;
  if (op.op === "duplicateSlide") return op.index ?? slideAt(op.slide) + 1;
}
