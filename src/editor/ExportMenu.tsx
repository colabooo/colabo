import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { ask, open as openDialog, save } from "@tauri-apps/plugin-dialog";
import { inTauri } from "../env";
import { fontWarning } from "../export/fonts";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { pathExists, writeBytes } from "./fileio";
import { getState } from "./store";
import { t, type Key } from "../i18n";

export type Status = { text: string; warning?: string | null } | null;

const fileName = (path: string) => path.split(/[\\/]/).pop()!;

function saveAs(ext: string, name: string) {
  const base = getState().filePath ? fileName(getState().filePath!).replace(/\.colabo$/i, "") : t("untitled");
  return save({ filters: [{ name, extensions: [ext] }], defaultPath: `${base}.${ext}` });
}

const pngNames = () => {
  const n = getState().deck.slides.length;
  const width = Math.max(2, String(n).length);
  return Array.from({ length: n }, (_, i) => `slide-${String(i + 1).padStart(width, "0")}.png`);
};

// label key, the dialog that picks the target (null = cancelled), and the writer (returns a font warning, if any).
type Item = [Key, () => Promise<string | null>, (target: string) => Promise<string | null | void>];
const ITEMS: Item[] = [
  ["exportPptx", () => saveAs("pptx", "PowerPoint"), async (path) => {
    const { deck } = getState();
    await writeBytes(path, exportPptx(deck));
    return fontWarning(deck);
  }],
  ["exportPdf", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck))],
  ["exportPdfSteps", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck, { steps: true }))],
  ["exportPngCurrent", () => saveAs("png", "PNG"), async (path) => writeBytes(path, await exportPng(getState().deck, getState().slide))],
  ["exportPngAll", async () => {
    const dir = await openDialog({ directory: true });
    if (typeof dir !== "string") return null;
    // A folder picker does not confirm replacing files, so ask once before writing over any slide PNG.
    const existing = await Promise.all(pngNames().map((n) => pathExists(`${dir}/${n}`)));
    if (existing.some(Boolean) && !(await ask(t("replacePngs", { dir }), { title: t("exportPngsTitle"), kind: "warning" }))) return null;
    return dir;
  }, async (dir) => {
    const { deck } = getState();
    const names = pngNames();
    for (let i = 0; i < names.length; i++) await writeBytes(`${dir}/${names[i]}`, await exportPng(deck, i));
  }],
];

export function ExportMenu({ run, setStatus }: { run: (f: () => Promise<void>) => void; setStatus: (s: Status) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const outside = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setOpen(false);
    document.addEventListener("mousedown", outside);
    return () => {
      document.removeEventListener("mousedown", outside);
    };
  }, [open]);

  const pick = ([, choose, write]: Item) => {
    setOpen(false);
    if (!inTauri()) return console.warn("export: not running in Tauri");
    setBusy(true);
    run(async () => {
      try {
        const target = await choose();
        if (!target) return;
        clearTimeout(timer.current);
        setStatus({ text: t("exporting") });
        try {
          const warning = await write(target);
          setStatus({ text: t("exportedTo", { file: fileName(target) }), warning: warning || null });
          timer.current = window.setTimeout(() => setStatus(null), 5000);
        } catch (e) {
          setStatus(null);
          throw e;
        }
      } finally {
        setBusy(false);
      }
    });
  };

  return (
    <div className="menu" ref={ref}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        if (!open) { setOpen(true); return; }
        const items = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }}>
      <button ref={button} aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
        {t("export")} <Icon name="chevron" />
      </button>
      {open && (
        <div className="menu-list" role="menu">
          {ITEMS.map((item) => (
            <button data-native-action key={item[0]} role="menuitem" tabIndex={-1} onClick={() => pick(item)}>
              {t(item[0])}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
