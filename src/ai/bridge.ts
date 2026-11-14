import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { newDeck } from "../core/model";
import { findElement } from "../core/ops";
import { outline } from "../core/outline";
import { readDeckFile, writeDeckFile } from "../editor/fileio";
import { getState, markSaved, setDeck } from "../editor/store";
import { play } from "./player";

export type ToolResult = { ok: true; text?: string; image?: string } | { ok: false; error: string };

const ok = (text: string): ToolResult => ({ ok: true, text });
const err = (error: string): ToolResult => ({ ok: false, error });

const PAUSED = "paused_by_user: the user paused the AI; wait for them to resume";
const editingMsg = (name: string) =>
  `user_editing: the user is editing '${name}' right now; work on something else or retry shortly`;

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
  const { ai, deck, editing, dragging } = getState();
  if (ai.paused) return err(PAUSED);
  const busy = (id: string) => id === editing || dragging.includes(id);
  for (const op of ops) {
    const { op: kind, target, slide } = (op ?? {}) as { op?: unknown; target?: unknown; slide?: unknown };
    if (kind === "deleteSlide") {
      const s = typeof slide === "number" ? deck.slides[slide] : deck.slides.find((x) => x.id === slide);
      const el = s?.elements.find((e) => busy(e.id));
      if (el) return err(editingMsg(el.name));
      continue;
    }
    if (typeof target !== "string") continue;
    const hit = findElement(deck, target, slide as string | number | undefined);
    if (typeof hit === "string") continue; // applyOps reports it
    const el = deck.slides[hit.slideIndex].elements[hit.elementIndex];
    if (busy(el.id)) return err(editingMsg(el.name));
  }
  const r = await play(ops, label);
  if (!r.ok) return err(`op[${r.index}]: ${r.message}`);
  const created = r.created.length ? r.created.join(", ") : "none";
  return ok(`Applied ${ops.length} ops (${label}). Created: ${created}\n\n${outline(getState().deck)}`);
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
      const blocked = replaceBlocked();
      if (blocked) return blocked;
      const deck = await readDeckFile(args.path);
      const late = replaceBlocked(); // the user may have started editing during the read
      if (late) return late;
      setDeck(deck, args.path);
      return ok(outline(getState().deck));
    }
    case "deck_save": {
      if (args.path !== undefined && typeof args.path !== "string") return err("deck_save: path must be a string");
      const path: string | null = args.path ?? getState().filePath;
      if (!path) return err("no file path: pass path");
      const deck = getState().deck;
      await writeDeckFile(path, deck);
      markSaved(path, deck);
      return ok(`Saved to ${path}`);
    }
    case "outline":
      return ok(outline(getState().deck));
    case "slide_get": {
      const { slides } = getState().deck;
      const ref = args.slide;
      const s = typeof ref === "number" ? slides[ref] : slides.find((x) => x.id === ref);
      return s ? ok(JSON.stringify(s, null, 2)) : err(`slide not found: ${ref}`);
    }
    case "apply":
      return Array.isArray(args.ops) ? apply(args.ops, String(args.label ?? "")) : err("apply: ops must be an array");
    case "render":
      return err("render is not available yet");
    default:
      return err(`unknown tool: ${tool}`);
  }
}

export async function startBridge() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  await listen<{ rid: string; tool: string; args: unknown }>("ai-request", ({ payload: { rid, tool, args } }) => {
    handleTool(tool, args)
      .catch((e): ToolResult => err(String(e instanceof Error ? e.message : e)))
      .then((result) => invoke("ai_respond", { rid, result }))
      .catch(console.error);
  });
  // A reloading webview drops this listener; tell Rust so callers get app_starting, not a 120 s wait.
  window.addEventListener("beforeunload", () => void invoke("ai_not_ready").catch(console.error));
  await invoke("ai_ready");
}
