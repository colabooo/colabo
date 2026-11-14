import { applyOps, findElement, type ApplyResult, type Op, type SlideRef } from "../core/ops";
import { commit, getState, pushHistory, setAi, setSlide } from "../editor/store";

export const STEP_MS = { watch: 250, fast: 80, instant: 0 };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const slideAt = (ref: SlideRef) => {
  const { slides } = getState().deck;
  return typeof ref === "number" ? ref : slides.findIndex((s) => s.id === ref);
};

function locate(target: string, slide?: SlideRef) {
  const { deck } = getState();
  const hit = findElement(deck, target, slide);
  return typeof hit === "string" ? null : { slide: hit.slideIndex, el: deck.slides[hit.slideIndex].elements[hit.elementIndex] };
}

function slideOf(op: Op): number {
  switch (op.op) {
    case "add":
    case "updateSlide":
    case "deleteSlide":
    case "moveSlide":
      return slideAt(op.slide);
    case "update":
    case "delete":
    case "reorder":
      return locate(op.target, op.slide)?.slide ?? -1;
    case "addSlide":
      return op.index ?? getState().deck.slides.length;
    case "setTheme":
      return getState().slide;
  }
}

function follow(i: number) {
  const s = getState();
  if (s.ai.follow && i !== s.slide && i >= 0 && i < s.deck.slides.length) setSlide(i);
}

// Glide the cursor to element `id` (if it exists) and wait one step.
async function point(id: string, label: string, ms: number) {
  const hit = locate(id);
  if (!hit) return;
  const { el } = hit;
  setAi({ cursor: { x: el.x + el.w / 2, y: el.y + el.h / 2, slide: hit.slide, label, at: Date.now() }, selection: [el.id] });
  await wait(ms);
}

export async function play(ops: unknown[], label: string): Promise<ApplyResult> {
  const dry = applyOps(getState().deck, ops);
  if (!dry.ok) return dry;
  const ms = STEP_MS[getState().ai.speed];

  if (ms === 0) {
    const r = commit(ops);
    if (r.ok) {
      const ids = new Set(r.deck.slides.flatMap((s) => s.elements.map((e) => e.id)));
      const touched = (ops as Op[]).flatMap((op) => ("target" in op ? [locate(op.target, op.slide)?.el.id] : []));
      setAi({ selection: [...new Set([...touched, ...r.created])].filter((id): id is string => !!id && ids.has(id)) });
    }
    return r;
  }

  pushHistory(getState().deck);
  const created: string[] = [];
  for (const [i, op] of (ops as Op[]).entries()) {
    follow(slideOf(op));
    // Resolve names to ids up front: an update may rename the element.
    let id = "target" in op ? locate(op.target, op.slide)?.el.id : undefined;
    if (id) await point(id, label, ms);
    const r = commit([op], { history: false });
    if (!r.ok) return { ok: false, index: i, message: r.message };
    created.push(...r.created);
    if (op.op === "addSlide" || op.op === "moveSlide") follow(op.index ?? getState().deck.slides.length - 1);
    if (op.op === "add") id = r.created[0];
    if (id) await point(id, label, ms);
  }
  return { ok: true, deck: getState().deck, created };
}
