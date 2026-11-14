import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { inTauri, typing } from "../env";
import { Canvas } from "./Canvas";
import { readDeckFile, writeDeckFile } from "./fileio";
import { Inspector } from "./Inspector";
import { Presenter, startPresenting } from "../present/Presenter";
import { SlideList } from "./SlideList";
import { TopBar } from "./TopBar";
import { Toolbar } from "./Toolbar";
import { copy, copyOps, OFFSET, pasteOps, zOrderOps } from "./clipboard";
import { commit, getState, markSaved, redo, select, setDeck, setEditing, setTool, undo, useStore, type Tool } from "./store";
import "./app.css";

const filters = [{ name: "Colabo", extensions: ["colabo"] }];

async function saveDeck() {
  if (!inTauri()) return console.warn("save: not running in Tauri");
  const path = getState().filePath ?? (await save({ filters }));
  if (!path) return;
  const deck = getState().deck;
  await writeDeckFile(path, deck);
  markSaved(path, deck);
}

const confirmDiscard = async () =>
  !getState().dirty || (await ask("Discard unsaved changes?", { title: "Colabo", kind: "warning" }));

async function openDeck() {
  if (!inTauri()) return console.warn("open: not running in Tauri");
  if (!(await confirmDiscard())) return;
  const path = await open({ filters });
  if (typeof path !== "string") return;
  setDeck(await readDeckFile(path), path);
}

export function App() {
  const [error, setError] = useState<string | null>(null);
  const presenting = useStore((s) => s.presenting);
  const run = (f: () => Promise<void>) => {
    setError(null);
    f().catch((e) => {
      console.error(e);
      setError(String(e instanceof Error ? e.message : e));
    });
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (getState().presenting || typing(e.target) || getState().editing) return;
      const mod = e.metaKey || e.ctrlKey;
      // Physical key, so letter shortcuts work under any input source (e.key is "ㅊ" for C with Korean input).
      const k = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      const { selection, deck, slide: si } = getState();
      const slide = deck.slides[si];
      const selected = slide.elements.filter((el) => selection.includes(el.id)); // z order
      // Commit `ops` and select what they made (paste, duplicate).
      const make = (ops: unknown[]) => {
        if (!ops.length) return;
        const r = commit(ops);
        if (r.ok) select(r.created);
        else console.error(r.message);
      };
      const arrange = (dir: Parameters<typeof zOrderOps>[2]) => {
        const ops = zOrderOps(slide.elements, selection, dir);
        if (ops.length) commit(ops);
      };
      const bracket = e.code === "BracketRight" ? "forward" : e.code === "BracketLeft" ? "backward" : null;
      if (mod && e.key === "Enter") startPresenting();
      else if (mod && k === "z") (e.shiftKey ? redo : undo)();
      else if (mod && k === "s") run(saveDeck);
      else if (mod && k === "o") run(openDeck);
      else if (getState().mode === "grid") return; // grid view has its own keys (GridView)
      else if (mod && k === "a") select(slide.elements.map((el) => el.id));
      else if (mod && k === "c") copy(slide, selection);
      else if (mod && k === "x") {
        if (copy(slide, selection)) commit(selection.map((target) => ({ op: "delete", target })));
      } else if (mod && k === "v") make(pasteOps(slide));
      else if (mod && k === "d") make(copyOps(slide, selected, OFFSET, OFFSET));
      else if (mod && bracket) arrange(e.altKey ? (bracket === "forward" ? "front" : "back") : bracket);
      else if (mod) return;
      else if (e.key === "Delete" || e.key === "Backspace") {
        if (selection.length) commit(selection.map((target) => ({ op: "delete", target })));
      } else if (e.key.startsWith("Arrow")) {
        if (!selection.length) return;
        const d = e.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]!;
        const els = selected.filter((el) => !el.locked);
        if (els.length) commit(els.map((el) => ({ op: "update", target: el.id, props: { x: el.x + dx, y: el.y + dy } })));
      } else if (e.key === "Enter") {
        const el = selected.length === 1 ? selected[0] : null;
        if (!el || !(el.type === "text" || el.paragraphs?.length)) return;
        setEditing(el.id);
      } else if (e.key === "Escape") {
        setTool("V");
        select([]);
      } else if (["v", "t", "r", "o", "l"].includes(k) && !e.shiftKey) setTool(k.toUpperCase() as Tool);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!inTauri()) return;
    const off = getCurrentWindow().onCloseRequested(async (e) => {
      if (!(await confirmDiscard())) e.preventDefault();
    });
    return () => void off.then((f) => f());
  }, []);

  return (
    <div className="app">
      <TopBar error={error} onSave={() => run(saveDeck)} run={run} />
      <SlideList />
      <div className="center">
        <Canvas />
        <Toolbar />
      </div>
      <Inspector />
      {presenting && <Presenter />}
    </div>
  );
}
