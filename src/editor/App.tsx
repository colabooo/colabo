import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { decodeDeck, encodeDeck } from "../core/file";
import { Canvas } from "./Canvas";
import { Inspector } from "./Inspector";
import { SlideList } from "./SlideList";
import { TopBar } from "./TopBar";
import { Toolbar, addElement } from "./Toolbar";
import { commit, getState, markSaved, redo, select, setDeck, setEditing, undo } from "./store";
import "./app.css";

const inTauri = () => "__TAURI_INTERNALS__" in window;
const filters = [{ name: "Colabo", extensions: ["colabo"] }];

async function saveDeck() {
  if (!inTauri()) return console.warn("save: not running in Tauri");
  const path = getState().filePath ?? (await save({ filters }));
  if (!path) return;
  const deck = getState().deck;
  await invoke("write_file", { path, data: Array.from(encodeDeck(deck)) });
  markSaved(path, deck);
}

async function openDeck() {
  if (!inTauri()) return console.warn("open: not running in Tauri");
  const path = await open({ filters });
  if (typeof path !== "string") return;
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  setDeck(decodeDeck(new Uint8Array(buf)), path);
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");

export function App() {
  const [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<void>) => {
    setError(null);
    f().catch((e) => {
      console.error(e);
      setError(String(e instanceof Error ? e.message : e));
    });
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (typing(e.target) || getState().editing) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      const { selection } = getState();
      if (mod && k === "z") (e.shiftKey ? redo : undo)();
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

  return (
    <div className="app">
      <TopBar error={error} onSave={() => run(saveDeck)} />
      <SlideList />
      <div className="center">
        <Canvas />
        <Toolbar />
      </div>
      <Inspector />
    </div>
  );
}
