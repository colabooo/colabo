import { Icon } from "./Icon";
import { useRef, useState } from "react";
import type { useMenu } from "./useMenu";
import { ask, open as openDialog, save } from "@tauri-apps/plugin-dialog";
import { fileName, inTauri } from "../env";
import { missingFonts } from "../export/fonts";
import { pinAssets, referencedAssets } from "../core/assets";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { saveMp4, videoJob } from "../export/video";
import { pathExists, saveFontFiles, writeBytes } from "./fileio";
import { getState } from "./store";
import { t, type Key } from "../i18n";

export type Status = { text: string; warning?: string | null } | null;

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
    const fonts = missingFonts(deck);
    return fonts.length ? t("fontsNotEmbedded", { fonts: fonts.join(", ") }) : null;
  }],
  // The same PPTX, plus the bundled font files it uses and their licences in <name>-fonts/ beside it.
  ["exportPptxFonts", () => saveAs("pptx", "PowerPoint"), async (path) => {
    const { deck } = getState();
    await writeBytes(path, exportPptx(deck));
    const { dir, missing } = await saveFontFiles(deck, path);
    return [dir && t("fontsSaved", { dir: fileName(dir) }), missing.length && t("fontsNoFile", { fonts: missing.join(", ") })].filter(Boolean).join(" ") || null;
  }],
  ["exportPdf", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck))],
  ["exportPdfSteps", () => saveAs("pdf", "PDF"), async (path) => writeBytes(path, await exportPdf(getState().deck, { steps: true }))],
  ["exportMp4", () => saveAs("mp4", "MP4"), async (path) => void (await saveMp4(getState().deck, path))],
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
    const unpin = pinAssets(referencedAssets(deck)); // kept whatever document is opened meanwhile
    try {
      for (let i = 0; i < names.length; i++) await writeBytes(`${dir}/${names[i]}`, await exportPng(deck, i));
    } finally {
      unpin();
    }
  }],
];

/** `menu` is owned by TopBar so File › Export… can open it. */
export function ExportMenu({ menu, run, setStatus }: { menu: ReturnType<typeof useMenu>; run: (f: () => Promise<void>) => void; setStatus: (s: Status) => void }) {
  const { open, setOpen, wrapper, trigger, list } = menu;
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>(undefined);

  const pick = ([key, choose, write]: Item) => {
    setOpen(false);
    if (!inTauri()) return console.warn("export: not running in Tauri");
    setBusy(true);
    run(async () => {
      try {
        const target = await choose();
        if (!target) return;
        clearTimeout(timer.current);
        setStatus({ text: t("exporting") });
        // A video takes minutes: say how far it is.
        const progress = key === "exportMp4" && window.setInterval(() => { const job = videoJob(); if (job) setStatus({ text: t("exportingVideo", { n: Math.floor((100 * job.done) / job.total) }) }); }, 500);
        try {
          const warning = await write(target).finally(() => progress && clearInterval(progress));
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
    <div className="menu export-menu" {...wrapper}>
      <button className="primary" {...trigger} disabled={busy}>
        {t("export")} <Icon name="chevron" />
      </button>
      {open && (
        <div className="menu-list" {...list}>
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
