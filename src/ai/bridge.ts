import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { newDeck } from "../core/model";
import { outline } from "../core/outline";
import { readDeckFile, writeDeckFile } from "../editor/fileio";
import { getState, markSaved, setDeck } from "../editor/store";
import { captureSlide } from "./capture";
import { PAUSED, play } from "./player";

export type ToolResult = { ok: true; text?: string; image?: string } | { ok: false; error: string };

const ok = (text: string): ToolResult => ({ ok: true, text });
const err = (error: string): ToolResult => ({ ok: false, error });

// deck_new / deck_open throw the current deck away; refuse unless that is safe.
function replaceBlocked(): ToolResult | null {
  const { ai, editing, dragging, dirty } = getState();
  if (ai.paused) return err(PAUSED);
  if (editing || dragging.length) return err("user_editing: the user is editing right now; retry shortly");
  if (dirty) return err("unsaved_changes: the current deck has unsaved changes; call deck_save first or ask the user");
  return null;
}

// Replies only after the cursor playback finishes, so a following render matches the screen.
async function apply(ops: unknown[], label: string): Promise<ToolResult> {
  const r = await play(ops, label);
  if (!r.ok) return err(`op[${r.index}]: ${r.message}`);
  const created = r.created.length ? r.created.join(", ") : "none";
  return ok(`Applied ${ops.length} ops (${label}). Created: ${created}\n\n${outline(getState().deck)}`);
}

// Agents may only read and write deck files, never arbitrary paths.
const isDeckPath = (path: string) => path.toLowerCase().endsWith(".colabo");

// A slide by 0-based index or by id.
function findSlide(ref: unknown) {
  const { slides } = getState().deck;
  return typeof ref === "number" ? slides[ref] : slides.find((x) => x.id === ref);
}

export async function handleTool(tool: string, args: any): Promise<ToolResult> {
  args ??= {};
  switch (tool) {
    case "deck_new": {
      const blocked = replaceBlocked();
      if (blocked) return blocked;
      setDeck(newDeck(), null);
      return ok("New deck created.\n" + outline(getState().deck));
    }
    case "deck_open": {
      if (typeof args.path !== "string") return err("deck_open: pass path");
      if (!isDeckPath(args.path)) return err("deck_open: path must end with .colabo");
      const blocked = replaceBlocked();
      if (blocked) return blocked;
      const deck = await readDeckFile(args.path);
      const late = replaceBlocked(); // the user may have started editing during the read
      if (late) return late;
      setDeck(deck, args.path);
      return ok(outline(getState().deck));
    }
    case "deck_save": {
      if (args.path != null && typeof args.path !== "string") return err("deck_save: path must be a string");
      const path: string | null = args.path ?? getState().filePath;
      if (!path) return err("no file path: pass path");
      if (!isDeckPath(path)) return err("deck_save: path must end with .colabo");
      const deck = getState().deck;
      await writeDeckFile(path, deck);
      markSaved(path, deck);
      return ok(`Saved to ${path}`);
    }
    case "outline":
      return ok(outline(getState().deck));
    case "slide_get": {
      const s = findSlide(args.slide);
      return s ? ok(JSON.stringify(s, null, 2)) : err(`slide not found: ${args.slide}`);
    }
    case "apply":
      return Array.isArray(args.ops) ? apply(args.ops, String(args.label ?? "")) : err("apply: ops must be an array");
    case "render": {
      const { deck, slide } = getState();
      const ref = args.slide ?? slide;
      const s = findSlide(ref);
      if (!s) return err(`slide not found: ${ref}`);
      try {
        const image = await captureSlide(s, deck.theme);
        const n = deck.slides.indexOf(s) + 1;
        return { ok: true, text: `Slide ${n} of ${deck.slides.length} [${s.id}], 1280×720`, image };
      } catch (e) {
        return err(`render_failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    default:
      return err(`unknown tool: ${tool}`);
  }
}

// One call at a time, so no tool reads or replaces the deck while an apply is still playing.
let tail: Promise<unknown> = Promise.resolve();
export function enqueue(tool: string, args: unknown): Promise<ToolResult> {
  const run = tail
    .then(() => handleTool(tool, args))
    .catch((e): ToolResult => err(String(e instanceof Error ? e.message : e)));
  tail = run;
  return run;
}

export async function startBridge() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  await listen<{ rid: string; tool: string; args: unknown }>("ai-request", ({ payload: { rid, tool, args } }) => {
    enqueue(tool, args)
      .then((result) => invoke("ai_respond", { rid, result }))
      .catch(console.error);
  });
  // A reloading webview drops this listener; tell Rust so callers get app_starting, not a 120 s wait.
  window.addEventListener("beforeunload", () => void invoke("ai_not_ready").catch(console.error));
  await invoke("ai_ready");
}
