import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { inTauri } from "../env";
import { Canvas } from "./Canvas";
import { readDeckFile, writeDeckFile } from "./fileio";
import { Inspector } from "./Inspector";
import { Presenter, startPresenting } from "../present/Presenter";
import { SlideList } from "./SlideList";
import { TopBar } from "./TopBar";
import { Toolbar, addElement } from "./Toolbar";
import { commit, getState, markSaved, redo, select, setDeck, setEditing, undo, useStore } from "./store";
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

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");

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
      const k = e.key.toLowerCase();
      const { selection } = getState();
      if (mod && e.key === "Enter") startPresenting();
      else if (mod && k === "z") (e.shiftKey ? redo : undo)();
      else if (mod && k === "s") run(saveDeck);
      else if (mod && k === "o") run(openDeck);
      else if (mod) return;
      else if (e.key === "Delete" || e.key === "Backspace") {
        if (selection.length) commit(selection.map((target) => ({ op: "delete", target })));
      } else if (e.key.startsWith("Arrow")) {
        if (!selection.length) return;
        const d = e.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key]!;
        const els = getState().deck.slides[getState().slide].elements.filter((el) => selection.includes(el.id) && !el.locked);
        if (els.length) commit(els.map((el) => ({ op: "update", target: el.id, props: { x: el.x + dx, y: el.y + dy } })));
      } else if (e.key === "Escape") select([]);
      else if (k === "v") setEditing(null); // select tool: the only mode there is
      else if (k === "t" || k === "r" || k === "o") addElement(k.toUpperCase() as "T" | "R" | "O");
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
