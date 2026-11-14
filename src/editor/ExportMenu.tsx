import { useEffect, useRef, useState } from "react";
import { open as openDialog, save } from "@tauri-apps/plugin-dialog";
import { inTauri } from "../env";
import { fontWarning } from "../export/fonts";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { writeBytes } from "./fileio";
import { getState } from "./store";

export type Status = { text: string; warning?: string | null } | null;

const fileName = (path: string) => path.split(/[\\/]/).pop()!;

function saveAs(ext: string, name: string) {
  const base = getState().filePath ? fileName(getState().filePath!).replace(/\.colabo$/i, "") : "Untitled";
  return save({ filters: [{ name, extensions: [ext] }], defaultPath: `${base}.${ext}` });
}

// label, the dialog that picks the target (null = cancelled), and the writer (returns a font warning, if any).
type Item = [string, () => Promise<string | null>, (target: string) => Promise<string | null | void>];
const ITEMS: Item[] = [
  ["PowerPoint (.pptx)", () => saveAs("pptx", "PowerPoint"), async (path) => {
    const { deck } = getState();
    await writeBytes(path, exportPptx(deck));
    return fontWarning(deck);
  }],
  ["PDF", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck))],
  ["PDF – one page per click", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck, { steps: true }))],
  ["PNG – current slide", () => saveAs("png", "PNG"), async (path) => writeBytes(path, await exportPng(getState().deck, getState().slide))],
  ["PNGs – all slides…", async () => {
    const dir = await openDialog({ directory: true });
    return typeof dir === "string" ? dir : null;
  }, async (dir) => {
    const { deck } = getState();
    const width = Math.max(2, String(deck.slides.length).length);
    for (let i = 0; i < deck.slides.length; i++)
      await writeBytes(`${dir}/slide-${String(i + 1).padStart(width, "0")}.png`, await exportPng(deck, i));
  }],
];

export function ExportMenu({ run, setStatus }: { run: (f: () => Promise<void>) => void; setStatus: (s: Status) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = ([, choose, write]: Item) => {
    setOpen(false);
    if (!inTauri()) return console.warn("export: not running in Tauri");
    run(async () => {
      const target = await choose();
      if (!target) return;
      clearTimeout(timer.current);
      setStatus({ text: "Exporting…" });
      try {
        const warning = await write(target);
        setStatus({ text: `Exported to ${fileName(target)}`, warning: warning || null });
        timer.current = window.setTimeout(() => setStatus(null), 5000);
      } catch (e) {
        setStatus(null);
        throw e;
      }
    });
  };

  return (
    <div className="menu" ref={ref}>
      <button onClick={() => setOpen(!open)}>Export ▾</button>
      {open && (
        <div className="menu-list">
          {ITEMS.map((item) => (
            <button key={item[0]} onClick={() => pick(item)}>
              {item[0]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
