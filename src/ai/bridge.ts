import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { newDeck } from "../core/model";
import { findElement } from "../core/ops";
import { outline } from "../core/outline";
import { readDeckFile, writeDeckFile } from "../editor/fileio";
import { commit, getState, markSaved, setDeck } from "../editor/store";

export type ToolResult = { ok: true; text?: string; image?: string } | { ok: false; error: string };

const ok = (text: string): ToolResult => ({ ok: true, text });
const err = (error: string): ToolResult => ({ ok: false, error });

// Task 7 swaps this direct commit for the animated cursor player.
function apply(ops: unknown[], label: string): ToolResult {
  const { ai, deck, editing, dragging } = getState();
  if (ai.paused) return err("paused_by_user: the user paused the AI; wait for them to resume");
  for (const op of ops) {
    const { target, slide } = (op ?? {}) as { target?: unknown; slide?: unknown };
    if (typeof target !== "string") continue;
    const hit = findElement(deck, target, slide as string | number | undefined);
    if (typeof hit === "string") continue; // applyOps reports it
    const el = deck.slides[hit.slideIndex].elements[hit.elementIndex];
    if (el.id === editing || dragging.includes(el.id))
      return err(`user_editing: the user is editing '${el.name}' right now; work on something else or retry shortly`);
  }
  const r = commit(ops);
  if (!r.ok) return err(`op[${r.index}]: ${r.message}`);
  const created = r.created.length ? r.created.join(", ") : "none";
  return ok(`Applied ${ops.length} ops (${label}). Created: ${created}\n\n${outline(getState().deck)}`);
}

export async function handleTool(tool: string, args: any): Promise<ToolResult> {
  args ??= {};
  switch (tool) {
    case "deck_new": {
      setDeck(newDeck(), null);
      return ok("New deck created.\n" + outline(getState().deck));
    }
    case "deck_open": {
      setDeck(await readDeckFile(args.path), args.path);
      return ok(outline(getState().deck));
    }
    case "deck_save": {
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
      .then((result) => invoke("ai_respond", { rid, result }));
  });
  await invoke("ai_ready");
}
