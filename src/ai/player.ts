import { findElement, type ApplyResult, type Op, type SlideRef } from "../core/ops";
import type { Deck } from "../core/model";
import { getAt, walk } from "../core/tree";
import { prepareBatch, touches, type Hit, type Mark, type Step, type Touch } from "./batch";
import { commit, getState, pushHistory, setAi, setSlide, type JobOutcome } from "../editor/store";
import { own } from "./seen";
import contract from "../shared/contract.json";
import { pageHidden, pause } from "../render/offscreen";

export const STEP_MS = { watch: 250, fast: 80, instant: 0 };

export const PAUSED = "paused_by_user: the user paused the AI; wait for them to resume";
export const PRESENTING = "presenting: the user is presenting; wait until they exit";
const IMPORTING = "user_editing: an image import is in progress; retry shortly";
const INTERRUPTED = "interrupted: the user changed the deck during playback; read the outline and retry the remaining ops";
const editingMsg = (name: string) =>
  `user_editing: the user is editing '${name}' right now; work on something else or retry shortly`;

// Every element an op touches: each target with its ancestors (their boxes follow it) and descendants (a group
// carries them), and the group an add goes into (adding changes its children and box).
const near = ({ chain, below }: Hit) => [...chain, ...below];

// The first op touching an element the user is editing or dragging.
export function busyError(batch: Touch[]): { index: number; message: string } | null {
  const { editing, interaction } = getState();
  const busy = (e: Mark) => e.id === editing || !!interaction?.ids.includes(e.id);
  for (const [index, t] of batch.entries()) {
    const el =
      (t.op as { op?: unknown } | null)?.op === "deleteSlide"
        ? t.removed.find(busy)
        : [...t.targets, ...(t.parent ? [t.parent] : [])].flatMap(near).find(busy);
    if (el) return { index, message: editingMsg(el.name) };
  }
  return null;
}

const lockedMsg = (name: string) => `locked: '${name}' is locked by the user; leave it as is or ask the user to unlock it`;

// The locked element an AI op would change: its target with ancestors (a locked group keeps its children) and
// descendants (a group carries them), or the group it adds into. Locking (props exactly {locked:true}) is allowed.
function lockedBy({ op, targets, parent, removed }: Touch): Mark | undefined {
  const { op: kind, props } = (op ?? {}) as { op?: unknown; props?: unknown };
  if (kind === "deleteSlide") return removed.find((e) => e.locked);
  if (kind === "update" && JSON.stringify(props) === '{"locked":true}') return;
  if (kind === "saveComponent") return; // a copy for the library; the element stays as it is
  return targets.flatMap(near).find((e) => e.locked) ?? parent?.chain.find((e) => e.locked);
}

// The first op that would change a locked element. A prepared batch resolves each op against the deck the ops
// before it leave, so a batch cannot lock (or rename) an element and then change it. Core applyOps stays unrestricted for the user.
export function lockError(batch: Touch[]): { index: number; message: string } | null {
  for (const [index, t] of batch.entries()) {
    const el = lockedBy(t);
    if (el) return { index, message: lockedMsg(el.name) };
  }
  return null;
}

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
    case "insertComponent":
    case "updateSlide":
    case "deleteSlide":
    case "duplicateSlide":
    case "stepRun":
    case "moveSlide":
    case "setAnimations":
    case "setTransition":
      return slideAt(op.slide);
    case "update":
    case "updateCell":
    case "delete":
    case "reorder":
    case "ungroup":
    case "saveComponent":
      return locate(op.target, op.slide)?.slide ?? -1;
    case "group":
      return locate(op.targets[0], op.slide)?.slide ?? -1;
    case "addSlide":
      return op.index ?? getState().deck.slides.length;
    case "setTheme":
    case "holdSizes":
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
async function point(id: string, ms: number) {
  const hit = locate(id);
  if (!hit) return;
  const { el } = hit;
  const slide = getState().deck.slides[hit.slide].id;
  setAi({ cursor: { x: el.x + el.w / 2, y: el.y + el.h / 2, slide, at: Date.now() }, selection: [el.id] });
  await pause(ms);
}

/** `left`: the deck as the ops of a stopped batch left it, before anyone changed it. */
type Played = ApplyResult & { left?: Deck };
// Stopping after op 0 leaves earlier ops applied; say so, so the agent does not blindly resend the batch.
function stopAt(i: number, message: string, left?: Deck): Played {
  const note = i > 0 ? ` (ops 0..${i - 1} were already applied as one undo step; read the outline before retrying)` : "";
  return { ok: false, index: i, message: message + note, ...(i > 0 && { ran: i, left }) };
}

/** Play `ops`, prepared (`prepareBatch`) against the current deck; callers that already prepared them pass the steps. */
export async function play(ops: unknown[], label: string, steps: Step[] = prepareBatch(getState().deck, ops).steps): Promise<Played> {
  if (getState().imagesBusy) return stopAt(0, IMPORTING);
  if (getState().presenting) return stopAt(0, PRESENTING);
  if (getState().ai.paused) return stopAt(0, PAUSED);
  const busy = busyError(steps) ?? lockError(steps);
  if (busy) return { ok: false, ...busy };
  const bad = steps.findIndex((s) => s.error !== undefined);
  if (bad >= 0) return { ok: false, index: bad, message: steps[bad].error! };
  if (!ops.length) return { ok: true, deck: getState().deck, created: [] }; // nothing to play or record
  // Two waits per op; the whole playback takes at most half of the bridge's timeout. Nobody watches a hidden
  // window, and its throttled timers would stretch each wait to seconds or minutes: commit at once there.
  const ms = pageHidden() ? 0 : Math.min(STEP_MS[getState().ai.speed], (contract.bridgeTimeoutSecs * 1000) / 2 / (2 * ops.length));

  if (ms === 0) {
    // Resolve before commit so renamed targets are still found.
    const touched = (ops as Op[]).flatMap((op) => targetsOf(op).map((t) => locate(t, slideRef(op))?.el.id));
    // saveComponent leaves the deck as it is: a batch of only those is no undo step.
    if ((ops as Op[]).every(saveOnly)) return { ok: true, deck: getState().deck, created: [] };
    const before = getState().deck, r = commit(ops);
    if (r.ok) {
      own(before);
      const history = getState().history; // the AI's undo step, before anything else can commit
      const ids = new Set(r.deck.slides.flatMap((s) => walk(s.elements).map((n) => n.el.id)));
      setAi({ selection: [...new Set([...touched, ...r.created])].filter((id): id is string => !!id && ids.has(id)) });
      // Follow where the last op landed, as the animated path would have ended up.
      const last = ops.at(-1) as Op | undefined;
      const el = last && adds(last) ? r.created.at(-1) : last && targetsOf(last).length ? touched.at(-1) : undefined;
      const withEl = r.deck.slides.findIndex((s) => walk(s.elements).some((n) => n.el.id === el));
      if (last) follow(landedOn(last) ?? (el ? withEl : last.op === "updateSlide" ? slideAt(last.slide) : -1));
      finished(ops.length, "done", history);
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
  let pushed = false;
  let left = getState().deck; // the deck as the batch's last commit left it, before any glide after that
  try {
    const created: string[] = [];
    for (const [i, op] of (ops as Op[]).entries()) {
      const at = slideOf(op);
      follow(at);
      if (at >= 0 && at !== slide) progress(at);
      // Resolve names to ids up front: an update may rename the element.
      // A group op glides over each target, then lands on the new group.
      const ids = targetsOf(op).map((t) => locate(t, slideRef(op))?.el.id);
      for (const t of ids.slice(0, -1)) if (t) await point(t, ms / 2);
      let id = ids.at(-1);
      if (id) await point(id, ms);
      const s = getState();
      // Re-resolved in the live deck: the user may have changed it (without an undo step) during the glide.
      const live = [touches(s.deck, op)];
      const busy = busyError(live), locked = busy ? null : lockError(live);
      const stop: [JobOutcome, string] | null = s.history !== history ? ["interrupted", INTERRUPTED] : s.imagesBusy ? ["editing", IMPORTING] : s.presenting ? ["failed", PRESENTING] : s.ai.paused ? ["paused", PAUSED] : busy ? ["editing", busy.message] : locked ? ["failed", locked.message] : null;
      if (stop) {
        outcome = stop[0];
        return stopAt(i, stop[1], left);
      }
      if (saveOnly(op)) {
        done++;
        progress();
        if (id) await point(id, ms);
        continue;
      }
      const r = commit([op], { history: false });
      if (!r.ok) return stopAt(i, r.message, left);
      own(s.deck);
      // The batch becomes one undo step only once something changed.
      if (!pushed) {
        pushHistory(s.deck);
        history = getState().history;
        pushed = true;
      }
      left = getState().deck;
      created.push(...r.created);
      done++;
      const landed = landedOn(op);
      progress(landed);
      if (landed !== undefined) follow(landed);
      if (adds(op)) id = r.created[0];
      if (id) await point(id, ms);
    }
    outcome = "done";
    return { ok: true, deck: left, created };
  } finally {
    // Once a commit pushed it, `history` is the batch's own undo step; a later user commit makes it differ.
    finished(done, outcome, pushed ? history : null);
  }
}

function finished(changes: number, outcome: JobOutcome, history: unknown) {
  setAi({ job: null, lastJob: { changes, outcome, history, at: Date.now() } });
}

const saveOnly = (op: Op) => op.op === "saveComponent";
const adds = (op: Op) => op.op === "add" || op.op === "group" || op.op === "insertComponent";
const targetsOf = (op: Op): string[] => (op.op === "group" ? op.targets : "target" in op ? [op.target] : []);
const slideRef = (op: Op) => ("slide" in op ? op.slide : undefined);

// Slide index an op that moves or inserts a slide ends on (read after the commit).
function landedOn(op: Op): number | undefined {
  if (op.op === "addSlide" || op.op === "moveSlide") return op.index ?? getState().deck.slides.length - 1;
  if (op.op === "duplicateSlide") return op.index ?? slideAt(op.slide) + 1;
}
