import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type Deck, type Slide } from "../core/model";
import { matchPreset, startingDeck, themeName } from "../core/themes";
import { mixLine, outline, styleLine, viewLine } from "../core/outline";
import { mendedIn } from "../core/file";
import { listComponents } from "../core/components";
import { loadLibrary, unreadable } from "../editor/library";
import { fileStamp, isFileChanged, pathExists, readDeckFile, writeDeckFile } from "../editor/fileio";
import { videoJob } from "../export/video";
import { flushRecovery } from "../editor/recovery-lifecycle";
import { encodeCarried } from "../editor/carry";
import { getState, markSaved, savedDeck, setAgent, setAi, setDeck, undo, type State } from "../editor/store";
import { inTauri } from "../env";
import { errorMessage } from "../i18n";
import { prefersReducedMotion } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { pointer } from "./pointer";
import { captureSlide, captureTransition } from "../render/capture";
import { captureSheet, sheetPlan } from "../render/sheet";
import { withTimeout } from "../render/offscreen";
import { captureViewport } from "./capture";
import { PAUSED, PRESENTING } from "./player";
import { sameFile } from "./samefile";
import { appliedAs, heard, heardOnce, own, remember, wrote, type Agent } from "./seen";
import type { ToolName } from "./tools";
import { type ToolResult, ok, docName, err } from "./result";
import { lintLines, undone, apply } from "./apply";
import { isDeckPath, pathError, savePng, findSlide, exportTool } from "./exportTool";

/** What a clean lint does not promise (one line). */
const NO_ISSUES = "No issues. Lint reads the deck's data, not the picture: render every slide and look for what it cannot see (a missing or cropped image, crowding, an awkward break, a weak slide).";
/** Where the deck is saved and whether it has changes since. */
const fileLine = (s: State) => `File: ${s.filePath ?? "not saved yet (deck_save with a path)"}${s.dirty ? "; unsaved changes" : s.filePath ? "; saved" : ""}; document ${s.documentId}`;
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

/** The sheet image of `deck` from slide `from` (0-based), with its `Sheet:` line. */
async function sheet(deck: Deck, from: number): Promise<ToolResult & { ok: true }> {
  const plan = sheetPlan(deck.slides.length, from);
  const image = await captureSheet(deck.slides, deck.theme, plan);
  return { ok: true, text: `Sheet: slides ${plan.cells[0].index + 1}–${plan.end} of ${deck.slides.length}, ${plan.cols} columns${plan.next == null ? "" : `\nnext: render {"sheet":true,"slide":${plan.next}}`}`, image };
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
      const stamp = await fileStamp(args.path); // before the read: a write in between then shows at the next save
      const deck = await readDeckFile(args.path);
      const late = replaceBlocked(); // the user may have started editing during the read
      if (late) return late;
      if (getState().documentGeneration !== before.documentGeneration || getState().deck !== before.deck) return err("interrupted: the document changed while opening; retry");
      setDeck(deck, args.path, stamp);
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
      const { deck, documentGeneration, filePath, fileStamp: stamp } = getState();
      // The open file by another spelling is the open file.
      if (filePath && path !== filePath && (await sameFile(path, filePath))) path = filePath;
      if (path !== filePath && args.overwrite !== true && await pathExists(path)) return err(`deck_save: ${path} exists; pass overwrite: true to replace it`);
      if (getState().documentGeneration !== documentGeneration) return err("interrupted: the document changed while saving; retry");
      let written: string | null;
      try { written = await writeDeckFile(path, deck, path === filePath && args.overwrite !== true ? stamp : null); }
      catch (e) {
        if (isFileChanged(e)) return err(`file_changed: ${path} changed on disk since it was opened or last saved; save under another path, or pass overwrite: true to replace it`);
        throw e;
      }
      // The user's Ctrl+S must keep writing their file, so a save elsewhere is only a copy.
      if (filePath && path !== filePath)
        return ok(`Saved a COPY only: what was written to ${path} is a copy of the open document, ${filePath} [${getState().documentId}] (${deck.slides.length} slide${deck.slides.length === 1 ? "" : "s"}). ${filePath} is still the open one${getState().dirty ? " (unsaved changes kept)" : ""}: apply, render and deck_save with no path go on working on it, not on ${path}`);
      if (getState().documentGeneration === documentGeneration) {
        markSaved(path, deck, written);
        await flushRecovery();
      }
      return ok(`Saved to ${path} [${getState().documentId}]`);
    }
    case "outline": {
      if (args.components !== undefined && typeof args.components !== "boolean") return err("invalid_request: outline: components must be a boolean");
      if (args.all !== undefined && (typeof args.all !== "boolean" || !args.components)) return err("invalid_request: outline: all (a boolean) goes only with components: true");
      if (args.components) {
        try { await loadLibrary(); }
        catch (e) { return err(`component_library_failed: ${errorMessage(e)}`); }
        return ok(listComponents(unreadable, getState().deck.recipe === "plain" && !args.all));
      }
      const s = getState();
      remember(s.deck.slides, agent?.key);
      const style = styleLine(s.deck, themeName(s.deck.theme)), mix = mixLine(s.deck);
      return ok([viewLine(s.deck, s), ...callStatus(agent), ...(style ? [style] : []), ...(mix ? [mix] : []), outline(s.deck), fileLine(s)].join("\n"));
    }
    case "slide_get": {
      const s = findSlide(args.slide);
      if (s) remember([s], agent?.key);
      return s ? ok(JSON.stringify(s, null, 2)) : err(`slide not found: ${args.slide}`);
    }
    case "apply": {
      if (!Array.isArray(args.ops)) return err("apply: ops must be an array");
      if (args.sheet !== undefined && typeof args.sheet !== "boolean") return err("apply: sheet must be a boolean");
      const r = await apply(args.ops, String(args.label ?? ""), agent);
      if (!r.ok || !args.sheet) return r;
      // The batch stands whatever the capture does.
      try { const shot = await sheet(getState().deck, 0); return { ...shot, text: `${r.text}\n\n${shot.text}` }; }
      catch (e) { return ok(`${r.text}\n\nSheet not captured (${errorMessage(e)}): call render {"sheet":true}`); }
    }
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
        return err(`lint_failed: ${errorMessage(e)}`);
      }
    }
    case "render": {
      const { deck, slide } = getState();
      if (args.sheet !== undefined && typeof args.sheet !== "boolean") return err("render: sheet must be a boolean");
      if (args.sheet) {
        if (args.step != null || args.transition != null) return err("render: a sheet shows each slide with every element; pass step or transition without sheet");
        const first = args.slide == null ? deck.slides[0] : findSlide(args.slide);
        if (!first) return err(`slide not found: ${args.slide}`);
        try {
          return await savePng("render", args, () => sheet(deck, deck.slides.indexOf(first)));
        } catch (e) {
          return err(`render_failed: ${errorMessage(e)}`);
        }
      }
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
        return err(`render_failed: ${errorMessage(e)}`);
      }
    }
    case "pointer": {
      try {
        const { deck } = getState();
        await pointer(args);
        if (getState().deck !== deck) { own(deck); wrote(agent, deck, getState().deck); }
        return ok("Pointer action completed.");
      } catch (e) {
        return err(errorMessage(e));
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
        return err(errorMessage(e));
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
const late: { by: Agent; text: string; told?: boolean }[] = [];
let tail: Promise<unknown> = Promise.resolve();
let calls = 0; // tool calls taken and not yet answered

function callStatus(agent: Agent = { key: "", name: "AI" }): string[] {
  const job = getState().ai.job;
  const now = running && `Running: ${running.tool}${running.tool === "apply" && job ? ` "${job.label}" (${job.done} of ${job.total} ops)` : ""}, started ${Math.round((Date.now() - running.at) / 1000)} s ago`;
  // Told to the session whose call it was. A client that reconnects for every call asks from another, new and of its name:
  // the first such one is told too, and the line stays for its owner, in case that was a session that had only begun.
  const owned = (l: (typeof late)[number]) => l.by.key === agent.key;
  const mine = late.filter((l) => owned(l) || (!l.told && l.by.name === agent.name && heardOnce(l.by.key) && heardOnce(agent.key)));
  for (const l of mine) l.told = true;
  late.splice(0, late.length, ...late.filter((l) => !owned(l)).slice(-20));
  const video = videoJob();
  const drawing = video && `Exporting ${video.path}: ${video.done} of ${video.total} frames drawn, started ${Math.round((Date.now() - video.at) / 1000)} s ago (other calls run meanwhile)`;
  return [...(now ? [now] : []), ...(drawing ? [drawing] : []), ...mine.map((l) => `Finished after app_timeout: ${l.text}`)];
}

const run = (tool: string, args: unknown, start: () => Promise<boolean>, agent?: Agent, free?: () => void): Promise<ToolResult | null> =>
  start()
    .then((go) => (go ? handleTool(tool, args, agent, free) : null))
    .catch((e): ToolResult => err(errorMessage(e)));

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
  if (!inTauri()) return;
  let check: Promise<boolean> | null = null;
  recycling = false;
  await listen<{ rid: string; tool: string; args: unknown; client?: string; session?: string }>("ai-request", async ({ payload: { rid, tool, args, client, session } }) => {
    const name = agentName(client), key = session ?? client ?? "", { ai } = getState(), mark = ai.marks[key];
    // Who was heard last is on show; a call that comes while another agent's plays does not take its name.
    if (name && !running) setAi({ agent: { name: mark?.name ?? name, color: mark?.color } });
    const agent: Agent = { key, name: name ?? "AI" };
    // Calls arriving together share one check; when the page reloads, the app sends them to the new page.
    if (recycling || (await (check ??= recycleIfLarge().catch(() => false).finally(() => (check = null))))) return;
    enqueue(tool, args, () => invoke<boolean>("ai_start", { rid }), agent)
      .then(async (result) => {
        if (!result || (await invoke<boolean>("ai_respond", { rid, result })) !== false) return;
        const text = result.ok ? `ok: ${result.text?.split("\n")[0] ?? ""}` : `failed: ${result.error}`;
        late.push({ by: agent, text: `${tool} ${text}` });
      })
      .catch(console.error);
  });
  // A reloading webview drops this listener; tell Rust so callers get app_starting, not a 120 s wait.
  window.addEventListener("beforeunload", () => void invoke("ai_not_ready").catch(console.error));
  await invoke("ai_ready");
}
