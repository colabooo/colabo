import { opAt, prepareBatch } from "./batch";
import { prepareImageOps } from "./images";
import { prepareFitOps } from "./fit";
import { type Deck, type Slide } from "../core/model";
import { themeName } from "../core/themes";
import { outline } from "../core/outline";
import { walk } from "../core/tree";
import { applyOps } from "../core/ops";
import { loadLibrary, saveComponent } from "../editor/library";
import { getState } from "../editor/store";
import { errorMessage } from "../i18n";
import { measureText } from "../lint/measure";
import { lintDeck, textDensity } from "../lint/rules";
import { busyError, lockError, PAUSED, PRESENTING, play } from "./player";
import { markApplied, remember, staleError, wrote, type Agent } from "./seen";
import { type ToolResult, ok, docName, err } from "./result";

// Lint lines for the given slides; text overflow is measured in the DOM first, since lintDeck is synchronous.
// A measure failure only loses the overflow check, not the other rules.
export async function lintLines(deck: Deck, slides: Slide[]): Promise<string[]> {
  const measured = new Map<string, { overflow: string[]; orphans: string[] }>();
  let unmeasured: string | undefined;
  try {
    for (const s of slides) measured.set(s.id, await measureText(s, deck.theme));
  } catch (e) {
    unmeasured = errorMessage(e);
    measured.clear();
  }
  const found = lintDeck(deck, { slides: slides.map((s) => s.id), overflow: (id) => measured.get(id)?.overflow ?? [], orphans: (id) => measured.get(id)?.orphans ?? [] });
  // The texts left for the user to write are one line: the agent's part is to tell the user which slides.
  const mine = (w: (typeof found)[number]) => w.rule === "placeholder-text" && w.message.includes('is marked "[직접 작성]"');
  // Counted over the whole deck, whichever slides were checked: the line is what the agent tells the user.
  const listed = new Set(slides.map((s) => s.id)), others = deck.slides.filter((s) => !listed.has(s.id));
  const elsewhere = others.length ? lintDeck(deck, { slides: others.map((s) => s.id), overflow: () => [], orphans: () => [] }).filter(mine) : [];
  const marked = [...found.filter(mine), ...elsewhere], at = [...new Set(marked.map((w) => deck.slides.findIndex((s) => s.id === w.slide) + 1))].sort((a, b) => a - b);
  const line = `- [placeholder-text] ${marked.length} text${marked.length === 1 ? " is" : "s are"} still marked "[직접 작성]" for the user to write, on slide${at.length === 1 ? "" : "s"} ${at.join(", ")}: tell the user which slides`;
  const lines = found.flatMap((w) => {
    if (mine(w)) return w === marked[0] ? [line] : [];
    const i = deck.slides.findIndex((s) => s.id === w.slide);
    const el = w.element && walk(deck.slides[i].elements).find((n) => n.el.id === w.element)?.el;
    return [`- [${w.rule}] slide ${i + 1} [${w.slide}] index ${i}${el ? ` "${el.name}" [${el.id}]` : ""}: ${w.message}`];
  });
  if (marked.length && !found.some(mine)) lines.push(line);
  if (unmeasured !== undefined) lines.push(`- [text-overflow] not checked: ${unmeasured}`);
  return lines;
}

// Slides that kept their content but changed place: the fewest that explain the new order
// (survivors outside a longest run still in their old order), so deletes and inserts move nothing.
function movedSlides(before: string[], after: string[]): string[] {
  const pos = new Map(before.map((id, i) => [id, i]));
  const kept = after.filter((id) => pos.has(id));
  const len: number[] = [], back: number[] = [];
  kept.forEach((id, i) => {
    len[i] = 1; back[i] = -1;
    for (let j = 0; j < i; j++) if (pos.get(kept[j])! < pos.get(id)! && len[j] + 1 > len[i]) { len[i] = len[j] + 1; back[i] = j; }
  });
  const stay = new Set<string>();
  for (let i = len.indexOf(Math.max(0, ...len)); i >= 0; i = back[i]) stay.add(kept[i]);
  return kept.filter((id) => !stay.has(id));
}

/** What an undo from `was` to `now` did: the slides to show, and what they do not (slides gone or back, the order, the theme). */
export function undone(was: Deck, now: Deck): { back: Slide[]; said: string[] } {
  const before = new Map(was.slides.map((x) => [x.id, JSON.stringify(x)])), ids = now.slides.map((x) => x.id);
  const gone = [...before.keys()].filter((id) => !ids.includes(id)), put = ids.filter((id) => !before.has(id));
  const s = (n: unknown[], verb: string) => (n.length ? [`slide${n.length > 1 ? "s" : ""} ${n.join(", ")} ${verb}`] : []);
  return {
    back: now.slides.filter((x) => before.get(x.id) !== JSON.stringify(x)),
    said: [...s(gone, "it had added removed"), ...s(put, "it had deleted put back"), ...s(movedSlides([...before.keys()], ids), "moved back"),
      ...(["theme", "recipe", "minutes"] as const).filter((k) => JSON.stringify(was[k]) !== JSON.stringify(now[k])).map((k) => `the ${k} as it was${k === "theme" ? ` (${themeName(now.theme) ?? "no preset"})` : ` (${now[k] ?? "none"})`}`)],
  };
}

// Replies only after the cursor playback finishes, so a following render matches the screen.
export async function apply(ops: unknown[], label: string, agent?: Agent): Promise<ToolResult> {
  const s = getState();
  if (s.presenting) return err(`op[0]: ${PRESENTING}`);
  if (s.ai.paused) return err(`op[0]: ${PAUSED}`);
  if (s.imagesBusy) return err("op[0]: user_editing: an image import is in progress; retry shortly");
  // User component ids must be known before validation; a library that cannot be read leaves the built-ins.
  const components = ops.some((op: any) => op?.op === "insertComponent" || op?.op === "saveComponent");
  let library = "";
  if (components) await loadLibrary().catch((e) => (library = `\n\nComponent library unavailable: ${errorMessage(e)}`));
  if (getState().deck !== s.deck) return err("op[0]: interrupted: the user changed the deck while the component library was read; read the outline and retry");
  const prev = s.deck;
  // An agent's move or resize of a group keeps its page furniture in the bands (r3 C8) unless the op says otherwise.
  ops = ops.map((op: any) => (op && typeof op === "object" && op.op === "update" && op.bands === undefined ? { ...op, bands: "stay" } : op));
  let { steps } = prepareBatch(prev, ops);
  const busy = busyError(steps) ?? lockError(steps);
  if (busy) return err(`${opAt(busy.index, steps[busy.index]?.op, prev)}: ${busy.message}`);
  const stale = staleError(steps, agent?.key);
  if (stale) return err(`${opAt(stale.index, steps[stale.index]?.op, prev)}: ${stale.message}`);
  try { steps = await prepareImageOps(prev, steps); }
  catch (e) { return err(errorMessage(e)); }
  if (getState().deck !== prev) return err("op[0]: interrupted: the user changed the deck during image import; read the outline and retry");
  // Built-in inserts are laid out and measured first, and step down until their text fits (one undo step, as given).
  let fitNotes: string[], unfit: string[], after: number[], empty: number[];
  try { ({ steps, notes: fitNotes, unfit, after, empty } = await prepareFitOps(prev, steps)); }
  catch (e) { return err(errorMessage(e)); }
  if (getState().deck !== prev) return err("op[0]: interrupted: the user changed the deck while the text was measured; read the outline and retry");
  // holdSizes is now the re-runs it stands for, with targets of their own.
  const held = staleError(steps, agent?.key);
  if (held) return err(`${opAt(held.index, steps[held.index]?.op, prev)}: ${held.message}`);
  // Inserts whose text does not fit, and the ops that need them, are left out; the rest is applied.
  const noted = steps.flatMap((st, i) => (st.notes ?? []).map((n) => `op[${i}] ${n}`));
  steps = steps.filter((s) => !s.skip);
  ops = steps.map((s) => s.op);
  const theme = JSON.stringify(prev.theme);
  const before = new Map(prev.slides.map((s) => [s.id, JSON.stringify(s)]));
  const r = await play(ops, label, steps);
  // Undoable only as the batch left it: an edit the user made in its last moments (a later history, or another deck) is theirs.
  const { deck: left, history, ai } = getState();
  if (r.ok && r.deck !== prev && r.deck === left && ai.lastJob?.history === history) markApplied(left, label, agent?.key ?? "");
  // saveComponent ops that ran write their files now (the deck is as it was before them, so replaying gives the same copies).
  const ran = r.ok ? ops.length : r.ran ?? 0;
  const saves = components && ran ? await writeComponents(prev, ops.slice(0, ran)) : "";
  if (!r.ok) {
    if (r.left) wrote(agent, prev, r.left, getState().deck); // ops 0..index-1 were committed
    return err(`${opAt(r.index, ops[r.index], prev)}: ${r.message}${saves}`);
  }
  const { deck } = getState();
  // New slides with their 0-based index (ops address slides by index, and a step run's copies shift the ones after it).
  const created = r.created.length ? r.created.map((id) => { const i = deck.slides.findIndex((s) => s.id === id); return i < 0 ? id : `${id} (slide index ${i})`; }).join(", ") : "none";
  // Only touched slides are listed: a full outline of a big deck is tens of KB per apply.
  const ids = prev.slides.map((s) => s.id);
  const changed = deck.slides.filter((s) => before.get(s.id) !== JSON.stringify(s));
  const shown = new Set([...changed.map((s) => s.id), ...movedSlides(ids, deck.slides.map((s) => s.id))]);
  const others = wrote(agent, prev, r.deck); // not `deck`: what the user changed after the last op is theirs
  remember(deck.slides.filter((s) => shown.has(s.id)), agent?.key);
  const deleted = ids.filter((id) => !deck.slides.some((s) => s.id === id));
  const n = deck.slides.length;
  const summary = `Deck: ${n} slide${n === 1 ? "" : "s"}${shown.size < n ? "; unchanged slides omitted — call outline to see all" : ""}; document ${docName()}${deleted.length ? `; deleted: ${deleted.join(", ")}` : ""}`;
  const fitted = (fitNotes.length ? `\n\nText fit:\n${fitNotes.map((n) => `- ${n}`).join("\n")}` : "") + (noted.length ? `\n\nNotes:\n${noted.map((n) => `- ${n}`).join("\n")}` : "");
  // Each changed slide's words as lint text-density judges them (one rule: a recap grid has no budget, a statement its
  // own), where they are once a budget is near.
  const budgets = changed.filter((s) => !s.stepOf).map((s) => ({ i: deck.slides.indexOf(s), ...textDensity(deck, s) })).filter((b) => b.words > 0);
  const wordLine = (b: (typeof budgets)[number]) => [b.exempt ? `${b.words} words (${b.exempt})` : `${b.words} of ${b.max}${b.words >= 0.8 * b.max ? ` (${b.by})` : ""}`,
    ...b.statements.filter((x) => x.words >= 0.8 * x.max).map((x) => `statement "${x.el.name}" ${x.words} of ${x.max}`)].join("; ");
  const counted = budgets.length ? `\n\nWords (text-density, ${deck.recipe ? `a ${deck.recipe} slide carries at most ${budgets[0].max}, aim ${budgets[0].target}` : `aim ≤ ${budgets[0].target}`}; a claim, line or name at most its statement budget):\n${budgets.map((b) => `- slide ${b.i + 1} (index ${b.i}): ${wordLine(b)}`).join("\n")}` : "";
  const heads = others.length ? `\n\nOther agents:\n${others.map((n) => `- ${n}`).join("\n")}` : "";
  let text: string;
  if (shown.size > 3) {
    // A batch over many slides (a whole deck) is answered a line a slide: the agent has just sent every element of them.
    const kinds = new Map<string, number>([["slide", 0]]);
    for (const id of r.created) {
      const kind = deck.slides.some((x) => x.id === id) ? "slide" : deck.slides.flatMap((x) => walk(x.elements)).find((n) => n.el.id === id)?.el.type;
      if (kind) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    const count = [...kinds].filter(([, c]) => c).map(([k, c]) => `${c} ${k}${c === 1 ? "" : "s"}`).join(", ") || "none";
    const lines = deck.slides.flatMap((x, i) => {
      if (!shown.has(x.id)) return [];
      const groups = x.elements.filter((e) => e.type === "group").map((e) => e.name), b = budgets.find((y) => y.i === i);
      return [`Slide ${i + 1} [${x.id}] index ${i}: ${[groups.join(", ") || (empty.includes(i) ? "empty" : "no groups"), ...(b ? [wordLine(b).replace(/^(\d+ of \d+)/, "$1 words")] : [])].join(", ")}`];
    });
    text = `Applied ${ops.length} ops (${label}). Created: ${count}${saves}${library}${heads}${fitted}\n\n${summary}\n${lines.join("\n")}\noutline or slide_get lists a slide's elements`;
  } else text = `Applied ${ops.length} ops (${label}). Created: ${created}${saves}${library}${heads}${fitted}${counted}\n\n${summary}${shown.size ? `\n${outline(deck, (s) => shown.has(s.id))}` : ""}`;
  if (unfit.length) text += `\n\nNot applied, the text does not fit (send only these ops again, corrected):\n${unfit.join("\n")}${after.length ? `\nAlso not applied, as they need what those inserts make: ${after.map((i) => `op[${i}]`).join(", ")}` : ""}`;
  try {
    // A theme change can affect every slide (colours, fonts), so lint them all.
    const all = JSON.stringify(deck.theme) !== theme;
    const lines = await lintLines(deck, all ? deck.slides : changed);
    if (lines.length) text += `\n\nLint:\n${lines.join("\n")}`;
  } catch (e) {
    text += `\n\nLint: unavailable (${errorMessage(e)})`;
  }
  return ok(text);
}

// The components the saveComponent ops among `ops` made, written to the library; a line for the result.
async function writeComponents(prev: Deck, ops: unknown[]): Promise<string> {
  const r = applyOps(prev, ops);
  const lines = [];
  for (const c of (r.ok && r.saved) || []) {
    try {
      await saveComponent(c);
      lines.push(`saved component ${c.id} ("${c.name}")`);
    } catch (e) {
      lines.push(`component "${c.name}" not saved: ${errorMessage(e)}`);
    }
  }
  return lines.length ? `\n${lines.join("\n")}` : "";
}
