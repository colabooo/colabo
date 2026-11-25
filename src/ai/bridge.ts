import { prepareBatch } from "./batch";
import { prepareImageOps } from "./images";
import { prepareFitOps } from "./fit";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type Deck, type Slide } from "../core/model";
import { matchPreset, startingDeck, themeName } from "../core/themes";
import { mixLine, outline, styleLine, viewLine } from "../core/outline";
import { walk } from "../core/tree";
import { mendedIn } from "../core/file";
import { applyOps } from "../core/ops";
import { listComponents } from "../core/components";
import { loadLibrary, saveComponent, unreadable } from "../editor/library";
import { pathExists, readDeckFile, saveFontFiles, writeBytes, writeDeckFile } from "../editor/fileio";
import { isNetworkPath } from "../editor/images";
import { fontWarning } from "../export/fonts";
import contract from "../shared/contract.json";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { saveMp4, videoJob } from "../export/video";
import { flushRecovery } from "../editor/recovery-lifecycle";
import { encodeCarried } from "../editor/carry";
import { getState, markSaved, savedDeck, setAgent, setAi, setDeck, undo, type State } from "../editor/store";
import { measureText } from "../lint/measure";
import { lintDeck, textDensity } from "../lint/rules";
import { prefersReducedMotion } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { pointer } from "./pointer";
import { captureSlide, captureTransition, toBytes } from "../render/capture";
import { withTimeout } from "../render/offscreen";
import { captureViewport } from "./capture";
import { busyError, lockError, PAUSED, PRESENTING, play } from "./player";
import { sameFile } from "./samefile";
import { appliedAs, heard, heardOnce, markApplied, own, remember, staleError, wrote, type Agent } from "./seen";
import type { ToolName } from "./tools";

type ToolResult = { ok: true; text?: string; image?: string } | { ok: false; error: string };

const ok = (text: string): ToolResult => ({ ok: true, text });
/** What a clean lint does not promise (one line). */
const NO_ISSUES = "No issues. Lint reads the deck's data, not the picture: render every slide and look for what it cannot see (a missing or cropped image, crowding, an awkward break, a weak slide).";
/** Where the deck is saved and whether it has changes since. */
const fileLine = (s: State) => `File: ${s.filePath ?? "not saved yet (deck_save with a path)"}${s.dirty ? "; unsaved changes" : s.filePath ? "; saved" : ""}; document ${s.documentId}`;
/** The open document as results name it: its file's name and its id. */
const docName = (s = getState()) => `${s.filePath?.split(/[\\/]/).pop() ?? "not saved yet"} [${s.documentId}]`;
/** A call's `deck` (the document its client expects open: its path or id) against the open one; null when they agree. */
async function wrongDeck(expected: unknown): Promise<ToolResult | null> {
  if (typeof expected !== "string" || !expected) return err("invalid_request: deck must be a string: the path or id of the document you expect open (outline's File line)");
  const { filePath, documentId } = getState();
  if (expected === documentId || (filePath !== null && (await sameFile(expected, filePath)) && getState().documentId === documentId)) return null;
  return err(`wrong_deck: the open document is ${filePath ?? "not saved yet"} [${documentId}], not ${expected}; nothing was done. The user or another agent opened it: run outline, and open yours (deck_open) only once outline says this one is saved, or ask the user`);
}
/** A never-saved document with nothing in it to keep: it was opened fresh here (not a recovered draft), and each deck Ctrl+Z
 * or Ctrl+Shift+Z can reach is that one or differs from it in nothing but the theme (a preset's, or one an apply set),
 * recipe and minutes. A first deck fallen off the end of the history counts as work: what followed it may have too. */
const nothingToKeep = ({ deck, history }: State) => {
  const saved = savedDeck(), all = [deck, ...history.past, ...history.future];
  return !!saved && all.includes(saved) && all.every((d) => d === saved || (isEmpty(d) && (!!appliedAs(d) || !!matchPreset(d.theme))));
};
const bare = ({ slides }: Deck) => JSON.stringify(slides.map(({ id: _, ...s }) => s));
const isEmpty = (d: Deck) => d.slides.length === 1 && bare(d) === bare(startingDeck());
/** An empty deck with work only Ctrl+Z or Ctrl+Shift+Z brings back. A file of it keeps none of that, so saving it lets no
 * deck_new drop the work (W6 re-review n5); a saved deck with content loses its undo history with the document, as ever. */
const workOnlyInUndo = ({ deck, history }: State) => isEmpty(deck) && [...history.past, ...history.future].some((d) => !isEmpty(d));
const err = (error: string): ToolResult => ({ ok: false, error });

// deck_new / deck_open throw the current deck away; refuse unless that is safe.
function replaceBlocked(): ToolResult | null {
  const { ai, editing, interaction, dirty, presenting, imagesBusy, filePath } = getState();
  if (presenting) return err(PRESENTING);
  if (ai.paused) return err(PAUSED);
  if (editing || interaction || imagesBusy) return err("user_editing: the user is editing right now; retry shortly");
  if (workOnlyInUndo(getState()))
    return err(`unsaved_changes: the open document (${docName()}) is empty but has work in its undo history, which deck_save does not keep (a file holds the slides as they are, not the undo history): ask the user, who can bring it back with undo or redo, or let it go by opening another document themselves`);
  if (filePath ? dirty : !nothingToKeep(getState()))
    return err(`unsaved_changes: the open document (${docName()}) has ${dirty ? "unsaved changes" : "work in its undo history"}; if it is yours keep them with deck_save (${filePath ? "no path: it has one" : "with a path to a new file: it has none yet"}), which keeps the slides as they are, not the undo history; else ask the user`);
  return null;
}

// Lint lines for the given slides; text overflow is measured in the DOM first, since lintDeck is synchronous.
// A measure failure only loses the overflow check, not the other rules.
async function lintLines(deck: Deck, slides: Slide[]): Promise<string[]> {
  const measured = new Map<string, { overflow: string[]; orphans: string[] }>();
  let unmeasured: string | undefined;
  try {
    for (const s of slides) measured.set(s.id, await measureText(s, deck.theme));
  } catch (e) {
    unmeasured = e instanceof Error ? e.message : String(e);
    measured.clear();
  }
  const lines = lintDeck(deck, { slides: slides.map((s) => s.id), overflow: (id) => measured.get(id)?.overflow ?? [], orphans: (id) => measured.get(id)?.orphans ?? [] }).map((w) => {
    const i = deck.slides.findIndex((s) => s.id === w.slide);
    const el = w.element && walk(deck.slides[i].elements).find((n) => n.el.id === w.element)?.el;
    return `- [${w.rule}] slide ${i + 1} [${w.slide}] index ${i}${el ? ` "${el.name}" [${el.id}]` : ""}: ${w.message}`;
  });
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
function undone(was: Deck, now: Deck): { back: Slide[]; said: string[] } {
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
async function apply(ops: unknown[], label: string, agent?: Agent): Promise<ToolResult> {
  const s = getState();
  if (s.presenting) return err(`op[0]: ${PRESENTING}`);
  if (s.ai.paused) return err(`op[0]: ${PAUSED}`);
  if (s.imagesBusy) return err("op[0]: user_editing: an image import is in progress; retry shortly");
  // User component ids must be known before validation; a library that cannot be read leaves the built-ins.
  const components = ops.some((op: any) => op?.op === "insertComponent" || op?.op === "saveComponent");
  let library = "";
  if (components) await loadLibrary().catch((e) => (library = `\n\nComponent library unavailable: ${e instanceof Error ? e.message : e}`));
  if (getState().deck !== s.deck) return err("op[0]: interrupted: the user changed the deck while the component library was read; read the outline and retry");
  const prev = s.deck;
  // An agent's move or resize of a group keeps its page furniture in the bands (r3 C8) unless the op says otherwise.
  ops = ops.map((op: any) => (op && typeof op === "object" && op.op === "update" && op.bands === undefined ? { ...op, bands: "stay" } : op));
  let { steps } = prepareBatch(prev, ops);
  const busy = busyError(steps) ?? lockError(steps);
  if (busy) return err(`op[${busy.index}]: ${busy.message}`);
  const stale = staleError(steps, agent?.key);
  if (stale) return err(`op[${stale.index}]: ${stale.message}`);
  try { steps = await prepareImageOps(prev, steps); }
  catch (e) { return err(e instanceof Error ? e.message : String(e)); }
  if (getState().deck !== prev) return err("op[0]: interrupted: the user changed the deck during image import; read the outline and retry");
  // Built-in inserts are laid out and measured first, and step down until their text fits (one undo step, as given).
  let fitNotes: string[];
  try { ({ steps, notes: fitNotes } = await prepareFitOps(prev, steps)); }
  catch (e) { return err(e instanceof Error ? e.message : String(e)); }
  if (getState().deck !== prev) return err("op[0]: interrupted: the user changed the deck while the text was measured; read the outline and retry");
  // holdSizes is now the re-runs it stands for, with targets of their own.
  const held = staleError(steps, agent?.key);
  if (held) return err(`op[${held.index}]: ${held.message}`);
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
    return err(`op[${r.index}]: ${r.message}${saves}`);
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
  const noted = steps.flatMap((st, i) => (st.notes ?? []).map((n) => `op[${i}] ${n}`));
  const fitted = (fitNotes.length ? `\n\nText fit:\n${fitNotes.map((n) => `- ${n}`).join("\n")}` : "") + (noted.length ? `\n\nNotes:\n${noted.map((n) => `- ${n}`).join("\n")}` : "");
  // Each changed slide's words as lint text-density judges them (one rule: a recap grid has no budget, a statement its
  // own), where they are once a budget is near.
  const budgets = changed.filter((s) => !s.stepOf).map((s) => ({ i: deck.slides.indexOf(s), ...textDensity(deck, s) })).filter((b) => b.words > 0);
  const wordLine = (b: (typeof budgets)[number]) => [b.exempt ? `${b.words} words (${b.exempt})` : `${b.words} of ${b.max}${b.words >= 0.8 * b.max ? ` (${b.by})` : ""}`,
    ...b.statements.filter((x) => x.words >= 0.8 * x.max).map((x) => `statement "${x.el.name}" ${x.words} of ${x.max}`)].join("; ");
  const counted = budgets.length ? `\n\nWords (text-density, ${deck.recipe ? `a ${deck.recipe} slide carries at most ${budgets[0].max}, aim ${budgets[0].target}` : `aim ≤ ${budgets[0].target}`}; a claim, line or name at most its statement budget):\n${budgets.map((b) => `- slide ${b.i + 1} (index ${b.i}): ${wordLine(b)}`).join("\n")}` : "";
  const heads = others.length ? `\n\nOther agents:\n${others.map((n) => `- ${n}`).join("\n")}` : "";
  let text = `Applied ${ops.length} ops (${label}). Created: ${created}${saves}${library}${heads}${fitted}${counted}\n\n${summary}${shown.size ? `\n${outline(deck, (s) => shown.has(s.id))}` : ""}`;
  try {
    // A theme change can affect every slide (colours, fonts), so lint them all.
    const all = JSON.stringify(deck.theme) !== theme;
    const lines = await lintLines(deck, all ? deck.slides : changed);
    if (lines.length) text += `\n\nLint:\n${lines.join("\n")}`;
  } catch (e) {
    text += `\n\nLint: unavailable (${e instanceof Error ? e.message : e})`;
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
      lines.push(`component "${c.name}" not saved: ${e instanceof Error ? e.message : e}`);
    }
  }
  return lines.length ? `\n${lines.join("\n")}` : "";
}

// Deck paths stay restricted here; image reads have their own extension + magic checks.
const isDeckPath = (path: string) => path.toLowerCase().endsWith(".colabo");
// A relative path would resolve against the app's working directory, which the agent cannot see.
const isAbsolute = (path: string) => /^(\/|[A-Za-z]:[\\/])/.test(path);
const pathError = (tool: string, path: string) =>
  isNetworkPath(path) ? err(`${tool}: network and device paths are not allowed; use a local absolute path`)
  : !isAbsolute(path) ? err(`${tool}: path must be absolute`) : null;

// Where render, screenshot and export write: an absolute local path with the format's extension.
const targetError = (tool: string, path: unknown, ext: string) =>
  typeof path !== "string" || !path.toLowerCase().endsWith(`.${ext}`) ? err(`${tool}: path must end with .${ext}`) : pathError(tool, path);
const existsError = async (tool: string, path: string, overwrite: unknown) =>
  overwrite !== true && (await pathExists(path)) ? err(`${tool}: ${path} exists; pass overwrite: true to replace it`) : null;

// render / screenshot with `path` also write their PNG there (for an image op), under export's rules.
async function savePng(tool: string, { path, overwrite }: { path?: unknown; overwrite?: unknown }, capture: () => Promise<ToolResult & { ok: true }>): Promise<ToolResult> {
  if (path === undefined) return overwrite === undefined ? capture() : err(`invalid_request: ${tool}: overwrite goes only with path`);
  const bad = targetError(tool, path, "png") ?? (await existsError(tool, path as string, overwrite));
  if (bad) return bad;
  const r = await capture();
  await writeBytes(path as string, toBytes(r.image!));
  return { ...r, text: `${r.text}; saved to ${path}` };
}

// A slide by 0-based index or by id.
function findSlide(ref: unknown) {
  const { slides } = getState().deck;
  return typeof ref === "number" ? slides[ref] : slides.find((x) => x.id === ref);
}

// Read-only (no op, no dirty flag), so it runs while paused or presenting.
// `free`: an MP4 is minutes of drawing the deck as it is now, so the calls behind it go on meanwhile.
async function exportTool({ format, path, steps, slide: ref, overwrite, fonts, hold }: any, free?: () => void): Promise<ToolResult> {
  if (!contract.exportFormats.includes(format)) return err("export: format must be pptx, pdf, png or mp4");
  if (hold !== undefined && (format !== "mp4" || typeof hold !== "number" || !(hold >= 0.5 && hold <= 30))) return err("export: hold (0.5 to 30 seconds) goes only with format mp4");
  if (fonts !== undefined && (format !== "pptx" || typeof fonts !== "boolean")) return err("export: fonts (true or false) goes only with format pptx");
  const bad = targetError("export", path, format);
  if (bad) return bad;
  const { deck, slide: current } = getState();
  let s: Slide | undefined;
  if (format === "png" && !(s = findSlide(ref ?? current))) return err(`slide not found: ${ref ?? current}`);
  const pdfSteps = format === "pdf" && steps === true;
  let handoff = "";
  try {
    const exists = await existsError("export", path, overwrite);
    if (exists) return exists;
    if (format === "mp4") {
      const before = async () => { const there = await existsError("export", path, overwrite); if (there && !there.ok) throw new Error(there.error); };
      const drawn = saveMp4(deck, path, { hold, before });
      free?.();
      const { seconds, encoder } = await drawn;
      return ok(`Exported ${deck.slides.length} slide${deck.slides.length === 1 ? "" : "s"} to ${path} (${seconds.toFixed(2)} s, 1920×1080, 30 fps, H.264 by ${encoder}, no sound)`);
    }
    const bytes =
      format === "pptx" ? exportPptx(deck) : format === "pdf" ? await exportPdf(deck, { steps: pdfSteps }) : await exportPng(deck, deck.slides.indexOf(s!));
    await writeBytes(path, bytes);
    if (fonts === true) {
      const saved = await saveFontFiles(deck, path);
      handoff = (saved.dir ? `\nSaved ${saved.count} font file${saved.count === 1 ? "" : "s"} and their licences to ${saved.dir}; the recipient installs them before opening the PPTX.` : "\nNo bundled font with an installable file is used, so no font files were saved.")
        + (saved.missing.length ? `\nColabo has no installable file for: ${saved.missing.join(", ")} (get them from the font's own site).` : "");
    }
  } catch (e) {
    return err(`export_failed: ${e instanceof Error ? e.message : e}`);
  }
  const n = format === "png" ? 1 : deck.slides.length;
  const pages = pdfSteps ? ` (${deck.slides.reduce((t, x) => t + stepCount(x) + 1, 0)} pages)` : "";
  const warning = format === "pptx" && fontWarning(deck, fonts === true); // pdf/png carry the fonts as pixels
  return ok(`Exported ${n} slide${n === 1 ? "" : "s"} to ${path}${pages}${warning ? `\n${warning}` : ""}${handoff}`);
}

export async function handleTool(tool: string, args: any, agent?: Agent, free?: () => void): Promise<ToolResult> {
  args ??= {};
  const name = tool as ToolName; // tsc rejects a case missing from the catalog (tools.ts) and a catalog name without a case
  const wrong = args.deck === undefined ? null : await wrongDeck(args.deck);
  if (wrong) return wrong;
  switch (name) {
    case "deck_new": {
      const blocked = replaceBlocked();
      if (blocked) return blocked;
      setDeck(startingDeck(), null);
      remember(getState().deck.slides, agent?.key);
      return ok(`New deck created: document ${docName()}.\n${outline(getState().deck)}`);
    }
    case "deck_open": {
      if (typeof args.path !== "string") return err("deck_open: pass path");
      if (!isDeckPath(args.path)) return err("deck_open: path must end with .colabo");
      const bad = pathError("deck_open", args.path);
      if (bad) return bad;
      const blocked = replaceBlocked();
      if (blocked) return blocked;
      const before = getState();
      const deck = await readDeckFile(args.path);
      const late = replaceBlocked(); // the user may have started editing during the read
      if (late) return late;
      if (getState().documentGeneration !== before.documentGeneration || getState().deck !== before.deck) return err("interrupted: the document changed while opening; retry");
      setDeck(deck, args.path);
      remember(getState().deck.slides, agent?.key);
      const mended = mendedIn(deck);
      return ok([outline(getState().deck), fileLine(getState()), ...(mended.length ? [`The file held numbers no element has, mended as it opened (not saved yet; look at these):\n${mended.map((m) => `- ${m}`).join("\n")}`] : [])].join("\n"));
    }
    case "deck_save": {
      if (args.path != null && typeof args.path !== "string") return err("deck_save: path must be a string");
      let path: string | null = args.path ?? getState().filePath;
      if (!path) return err("no file path: pass path");
      if (!isDeckPath(path)) return err("deck_save: path must end with .colabo");
      const bad = pathError("deck_save", path);
      if (bad) return bad;
      const { deck, documentGeneration, filePath } = getState();
      // The open file by another spelling is the open file.
      if (filePath && path !== filePath && (await sameFile(path, filePath))) path = filePath;
      if (path !== filePath && args.overwrite !== true && await pathExists(path)) return err(`deck_save: ${path} exists; pass overwrite: true to replace it`);
      if (getState().documentGeneration !== documentGeneration) return err("interrupted: the document changed while saving; retry");
      await writeDeckFile(path, deck);
      // The user's Ctrl+S must keep writing their file, so a save elsewhere is only a copy.
      if (filePath && path !== filePath)
        return ok(`Saved a COPY only: what was written to ${path} is a copy of the open document, ${filePath} [${getState().documentId}] (${deck.slides.length} slide${deck.slides.length === 1 ? "" : "s"}). ${filePath} is still the open one${getState().dirty ? " (unsaved changes kept)" : ""}: apply, render and deck_save with no path go on working on it, not on ${path}`);
      if (getState().documentGeneration === documentGeneration) {
        markSaved(path, deck);
        await flushRecovery();
      }
      return ok(`Saved to ${path} [${getState().documentId}]`);
    }
    case "outline": {
      if (args.components !== undefined && typeof args.components !== "boolean") return err("invalid_request: outline: components must be a boolean");
      if (args.components) {
        try { await loadLibrary(); }
        catch (e) { return err(`component_library_failed: ${e instanceof Error ? e.message : e}`); }
        return ok(listComponents(unreadable));
      }
      const s = getState();
      remember(s.deck.slides, agent?.key);
      const style = styleLine(s.deck, themeName(s.deck.theme)), mix = mixLine(s.deck);
      return ok([viewLine(s.deck, s), ...callStatus(agent?.key), ...(style ? [style] : []), ...(mix ? [mix] : []), outline(s.deck), fileLine(s)].join("\n"));
    }
    case "slide_get": {
      const s = findSlide(args.slide);
      if (s) remember([s], agent?.key);
      return s ? ok(JSON.stringify(s, null, 2)) : err(`slide not found: ${args.slide}`);
    }
    case "apply":
      return Array.isArray(args.ops) ? apply(args.ops, String(args.label ?? ""), agent) : err("apply: ops must be an array");
    case "undo": {
      const { ai, editing, interaction, presenting, imagesBusy, deck } = getState(), last = appliedAs(deck);
      if (presenting) return err(PRESENTING);
      if (ai.paused) return err(PAUSED);
      if (editing || interaction || imagesBusy) return err("user_editing: the user is editing right now; retry shortly");
      // Only an apply nothing followed, by the session that made it, named by its label: never the user's edit, nor another session's.
      if (!last) return err("undo: the last change is not an apply (the user edited or undid since, or nothing was applied); nothing was undone");
      const { label, by } = last;
      if (by !== (agent?.key ?? "")) return err(`undo: the last apply, "${label}", was made in another session (a reconnect counts as another); nothing was undone`);
      if (!label) return err("undo: the last apply had no label to name it by; nothing was undone (give each apply a label)");
      if (args.label == null || label !== String(args.label)) return err(`undo: the last apply is "${label}", not "${args.label}"; nothing was undone (pass the label of the apply to undo)`);
      undo();
      const now = getState().deck, { back, said } = undone(deck, now);
      own(deck);
      wrote(agent, deck, now);
      remember(back, agent?.key);
      return ok(`Undid "${label}" (the user can redo it) in document ${docName()}${said.length ? `: ${said.join("; ")}` : ""}${back.length ? `; slides it changed are as they were:\n${outline(now, (x) => back.includes(x))}` : ""}`);
    }
    case "lint": {
      const { deck } = getState();
      const slides = args.slide == null ? deck.slides : [findSlide(args.slide)];
      if (!slides[0]) return err(`slide not found: ${args.slide}`);
      try {
        const lines = await lintLines(deck, slides as Slide[]);
        return ok(lines.length ? lines.join("\n") : NO_ISSUES);
      } catch (e) {
        return err(`lint_failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    case "render": {
      const { deck, slide } = getState();
      const ref = args.slide ?? slide;
      const s = findSlide(ref);
      if (!s) return err(`slide not found: ${ref}`);
      const { step, transition: at } = args;
      if (step != null && !(Number.isInteger(step) && step >= 0)) return err("render: step must be a non-negative integer");
      const i = deck.slides.indexOf(s);
      if (at != null) {
        if (!(typeof at === "number" && at >= 0 && at <= 1)) return err("render: transition must be a number from 0 to 1");
        if (step != null) return err("render: pass step or transition, not both");
        if (i === 0) return err("render: slide 1 is the first slide; nothing transitions into it");
        if (s.transition.effect === "none") return err(`render: slide ${i + 1} [${s.id}] index ${i} has no transition (effect none)`);
      }
      const clicks = stepCount(s);
      const k = step == null ? null : Math.min(step, clicks);
      try {
        return await savePng("render", args, async () => {
          const image = at != null ? await captureTransition(deck.slides[i - 1], s, deck.theme, at) : await captureSlide(s, deck.theme, { hidden: k == null ? undefined : hiddenAt(s, k) });
          const head = `Slide ${i + 1} of ${deck.slides.length} [${s.id}] index ${i}, document ${docName()}`;
          const { effect, duration } = s.transition;
          // The presenter swaps every transition for a short fade under reduced motion; so does this frame.
          const text =
            at != null ? `${head}, ${effect} ${duration} ms from slide ${i} at ${at}${prefersReducedMotion() ? " (reduced motion is on: played as a short fade)" : ""}, 1280×720`
            : k != null ? `${head}, step ${k} of ${clicks} (clicks), 1280×720` : `${head}, 1280×720${clicks ? `, ${clicks} click steps` : ""}`;
          return { ok: true, text, image };
        });
      } catch (e) {
        return err(`render_failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    case "pointer": {
      try {
        const { deck } = getState();
        await pointer(args);
        if (getState().deck !== deck) { own(deck); wrote(agent, deck, getState().deck); }
        return ok("Pointer action completed.");
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e));
      }
    }
    case "screenshot": {
      const { path, overwrite, chrome, ...rest } = typeof args === "object" && !Array.isArray(args) ? args : { rest: true };
      if (Object.keys(rest).length || (path !== undefined && typeof path !== "string") || (overwrite !== undefined && typeof overwrite !== "boolean") || (chrome !== undefined && typeof chrome !== "boolean"))
        return err("invalid_request: screenshot takes only path, overwrite and chrome (path: absolute .png; overwrite, only with path, and chrome: booleans)");
      try {
        return await savePng("screenshot", { path, overwrite }, async () => {
          const { image, width, height } = await captureViewport(chrome === false ? { chrome } : undefined);
          return { ok: true, image, text: `Viewport ${width}×${height} CSS px; origin top-left; native title bar excluded` };
        });
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e));
      }
    }
    case "export":
      return exportTool(args, free);
    default:
      name satisfies never;
      return err(`unknown tool: ${tool}`);
  }
}

// Cheap reads of the current state; they answer at once, even while an apply plays (outline says so).
const READS = new Set(["outline", "slide_get", "lint", "screenshot"]);
// The queued call now running, and results the bridge no longer waited for (it answered app_timeout).
let running: { tool: string; at: number } | null = null;
const late: { by: string; text: string }[] = [];
let tail: Promise<unknown> = Promise.resolve();
let calls = 0; // tool calls taken and not yet answered

function callStatus(by = ""): string[] {
  const job = getState().ai.job;
  const now = running && `Running: ${running.tool}${running.tool === "apply" && job ? ` "${job.label}" (${job.done} of ${job.total} ops)` : ""}, started ${Math.round((Date.now() - running.at) / 1000)} s ago`;
  // Told to the agent whose call it was; where that may have been a client that reconnects for each, to the next to ask.
  const mine = late.filter((l) => l.by === by || heardOnce(l.by));
  late.splice(0, late.length, ...late.filter((l) => !mine.includes(l)).slice(-20));
  const video = videoJob();
  const drawing = video && `Exporting ${video.path}: ${video.done} of ${video.total} frames drawn, started ${Math.round((Date.now() - video.at) / 1000)} s ago (other calls run meanwhile)`;
  return [...(now ? [now] : []), ...(drawing ? [drawing] : []), ...mine.map((l) => `Finished after app_timeout: ${l.text}`)];
}

const run = (tool: string, args: unknown, start: () => Promise<boolean>, agent?: Agent, free?: () => void): Promise<ToolResult | null> =>
  start()
    .then((go) => (go ? handleTool(tool, args, agent, free) : null))
    .catch((e): ToolResult => err(String(e instanceof Error ? e.message : e)));

/** Other calls run one at a time (an MP4 export until it has its deck): a render waits for visible apply/pointer work
 * and its commit. `start` says whether the bridge still waits for the call; one it gave up on before its turn is dropped (null). */
export function enqueue(tool: string, args: unknown, start = async () => true, agent?: Agent): Promise<ToolResult | null> {
  calls++;
  if (agent) heard(agent.key);
  const answered = <T,>(p: Promise<T>) => p.finally(() => calls--);
  if (READS.has(tool)) return answered(run(tool, args, start, agent));
  let mine: typeof running = null, free!: () => void;
  const done = () => { if (running === mine) running = null; };
  const freed = new Promise<void>((r) => (free = () => (done(), r())));
  const next = tail.then(() =>
    run(tool, args, async () => {
      if (!(await start())) return false;
      running = mine = { tool, at: Date.now() };
      // One call runs at a time, so its cursor, outline and the name on show are this agent's (reads draw nothing).
      if (agent) setAgent(agent.key, agent.name, heardOnce);
      return true;
    }, agent, free).finally(done),
  );
  tail = Promise.race([next, freed]);
  return answered(next);
}

/** WebKit keeps every distinct SVG a capture draws (each carries the embedded fonts, megabytes; measured r2: about
 * 25 MB per new photo slide rendered, nothing the page can free), and ends the web process once its footprint is
 * past its limit, losing the call in flight. So when a call arrives with the page idle and past RECYCLE_MB, the page
 * is reloaded first with its whole state carried over (editor/carry); the app sends the call (never started here) to
 * the new page, and answers new calls meanwhile app_starting, which `colabo mcp` retries. */
export const RECYCLE_MB = 1536;
let recycling = false; // the state is handed over and the page is going: start nothing more here
// A reload alone keeps the web process and what WebKit holds in it: the app ends the process and loads the page anew.
const restart = async () => { if (!(await invoke<boolean>("web_restart").catch(() => false))) location.reload(); };
export async function recycleIfLarge(reload = restart): Promise<boolean> {
  const idle = (s = getState()) => !calls && !s.editing && !s.interaction && !s.imagesBusy && !s.presenting && !s.previewing && !s.ai.job && !videoJob();
  if (!idle()) return false;
  // Never a reason to hold a call: a reading that does not come back in 3 s counts as none.
  const mb = await withTimeout(invoke<number | null>("web_footprint"), 3000, "footprint").catch(() => null);
  if (mb == null || mb < RECYCLE_MB || !idle()) return false;
  const before = getState(), bytes = encodeCarried();
  if (!(await invoke<boolean>("ai_recycle", bytes).catch(() => false))) return false;
  // Anything that happened while the state was handed over (a user edit, a call) would be lost with the page.
  if (getState() !== before || !idle()) { await invoke("ai_ready").catch(console.error); return false; }
  recycling = true;
  void reload();
  return true;
}

/** Display name for an MCP client name; null when the client gave none. Other clients go by their own name (one line of
 * at most 24 characters: other agents read it in notes), so two of them on screen can be told apart. */
export function agentName(client: string | undefined): string | null {
  const c = client?.replace(/[\s\p{C}]+/gu, " ").trim();
  if (!c) return null;
  return /^claude/i.test(c) ? "Claude" : /^codex/i.test(c) ? "Codex" : [...c].slice(0, 24).join("").trim();
}

export async function startBridge() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  let check: Promise<boolean> | null = null;
  recycling = false;
  await listen<{ rid: string; tool: string; args: unknown; client?: string; session?: string }>("ai-request", async ({ payload: { rid, tool, args, client, session } }) => {
    const name = agentName(client), key = session ?? client ?? "", { ai } = getState(), mark = ai.marks[key];
    // Who was heard last is on show; a call that comes while another agent's plays does not take its name.
    if (name && !running) setAi({ agent: { name: mark?.name ?? name, color: mark?.color ?? ai.agent.color } });
    const agent: Agent = { key, name: name ?? "AI" };
    // Calls arriving together share one check; when the page reloads, the app sends them to the new page.
    if (recycling || (await (check ??= recycleIfLarge().catch(() => false).finally(() => (check = null))))) return;
    enqueue(tool, args, () => invoke<boolean>("ai_start", { rid }), agent)
      .then(async (result) => {
        if (!result || (await invoke<boolean>("ai_respond", { rid, result })) !== false) return;
        const text = result.ok ? `ok: ${result.text?.split("\n")[0] ?? ""}` : `failed: ${result.error}`;
        late.push({ by: key, text: `${tool} ${text}` });
      })
      .catch(console.error);
  });
  // A reloading webview drops this listener; tell Rust so callers get app_starting, not a 120 s wait.
  window.addEventListener("beforeunload", () => void invoke("ai_not_ready").catch(console.error));
  await invoke("ai_ready");
}
