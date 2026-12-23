import type { Slide } from "../core/model";
import { pathExists, saveFontFiles, writeBytes } from "../editor/fileio";
import { isNetworkPath } from "../editor/images";
import { fontWarning } from "../export/fonts";
import contract from "../shared/contract.json";
import { exportPptx } from "../export/pptx/package";
import { exportPdf, exportPng } from "../export/raster";
import { saveMp4 } from "../export/video";
import { getState } from "../editor/store";
import { errorMessage } from "../i18n";
import { stepCount } from "../motion/timeline";
import { toBytes } from "../render/capture";
import { type ToolResult, ok, err } from "./result";

// Deck paths stay restricted here; image reads have their own extension + magic checks.
export const isDeckPath = (path: string) => path.toLowerCase().endsWith(".colabo");
// A relative path would resolve against the app's working directory, which the agent cannot see.
const isAbsolute = (path: string) => /^(\/|[A-Za-z]:[\\/])/.test(path);
export const pathError = (tool: string, path: string) =>
  isNetworkPath(path) ? err(`${tool}: network and device paths are not allowed; use a local absolute path`)
  : !isAbsolute(path) ? err(`${tool}: path must be absolute`) : null;

// Where render, screenshot and export write: an absolute local path with the format's extension.
const targetError = (tool: string, path: unknown, ext: string) =>
  typeof path !== "string" || !path.toLowerCase().endsWith(`.${ext}`) ? err(`${tool}: path must end with .${ext}`) : pathError(tool, path);
const existsError = async (tool: string, path: string, overwrite: unknown) =>
  overwrite !== true && (await pathExists(path)) ? err(`${tool}: ${path} exists; pass overwrite: true to replace it`) : null;

// render / screenshot with `path` also write their PNG there (for an image op), under export's rules.
export async function savePng(tool: string, { path, overwrite }: { path?: unknown; overwrite?: unknown }, capture: () => Promise<ToolResult & { ok: true }>): Promise<ToolResult> {
  if (path === undefined) return overwrite === undefined ? capture() : err(`invalid_request: ${tool}: overwrite goes only with path`);
  const bad = targetError(tool, path, "png") ?? (await existsError(tool, path as string, overwrite));
  if (bad) return bad;
  const r = await capture();
  await writeBytes(path as string, toBytes(r.image!));
  return { ...r, text: `${r.text}; saved to ${path}` };
}

// A slide by 0-based index or by id.
export function findSlide(ref: unknown) {
  const { slides } = getState().deck;
  return typeof ref === "number" ? slides[ref] : slides.find((x) => x.id === ref);
}

/** The paths export wrote for the open document (by its id): written again without overwrite. In memory only; another
 * document starts an empty set. */
let wrote = { doc: "", paths: new Set<string>() };

// Read-only (no op, no dirty flag), so it runs while paused or presenting.
// `free`: an MP4 is minutes of drawing the deck as it is now, so the calls behind it go on meanwhile.
export async function exportTool({ format, path, steps, slide: ref, overwrite, fonts, hold }: any, free?: () => void): Promise<ToolResult> {
  if (!contract.exportFormats.includes(format)) return err("export: format must be pptx, pdf, png or mp4");
  if (hold !== undefined && format !== "mp4") return err("export: hold (0.5 to 30 seconds) goes only with format mp4");
  if (hold !== undefined && !(typeof hold === "number" && hold >= 0.5 && hold <= 30)) return err(`export: hold must be a number of seconds from 0.5 to 30, not ${JSON.stringify(hold)}`);
  if (fonts !== undefined && (format !== "pptx" || typeof fonts !== "boolean")) return err("export: fonts (true or false) goes only with format pptx");
  const bad = targetError("export", path, format);
  if (bad) return bad;
  const { deck, slide: current, documentId } = getState();
  if (wrote.doc !== documentId) wrote = { doc: documentId, paths: new Set() };
  if (wrote.paths.has(path)) overwrite = true;
  const mine = wrote;
  let s: Slide | undefined;
  if (format === "png" && !(s = findSlide(ref ?? current))) return err(`slide not found: ${ref ?? current}`);
  const pdfSteps = format === "pdf" && steps === true;
  let handoff = "";
  try {
    const exists = await existsError("export", path, overwrite);
    if (exists) return exists;
    if (format === "mp4") {
      const before = async () => { const there = await existsError("export", path, overwrite); if (there && !there.ok) throw new Error(there.error); };
      const drawn = saveMp4(deck, path, { hold, before });
      free?.();
      const { seconds, encoder } = await drawn;
      mine.paths.add(path);
      return ok(`Exported ${deck.slides.length} slide${deck.slides.length === 1 ? "" : "s"} to ${path} (${seconds.toFixed(2)} s, 1920×1080, 30 fps, H.264 by ${encoder}, no sound)`);
    }
    const bytes =
      format === "pptx" ? exportPptx(deck) : format === "pdf" ? await exportPdf(deck, { steps: pdfSteps }) : await exportPng(deck, deck.slides.indexOf(s!));
    await writeBytes(path, bytes);
    mine.paths.add(path);
    if (fonts === true) {
      const saved = await saveFontFiles(deck, path);
      handoff = (saved.dir ? `\nSaved ${saved.count} font file${saved.count === 1 ? "" : "s"} and their licences to ${saved.dir}; the recipient installs them before opening the PPTX.` : "\nNo bundled font with an installable file is used, so no font files were saved.")
        + (saved.missing.length ? `\nColabo has no installable file for: ${saved.missing.join(", ")} (get them from the font's own site).` : "");
    }
  } catch (e) {
    return err(`export_failed: ${errorMessage(e)}`);
  }
  const n = format === "png" ? 1 : deck.slides.length;
  const pages = pdfSteps ? ` (${deck.slides.reduce((t, x) => t + stepCount(x) + 1, 0)} pages)` : "";
  const warning = format === "pptx" && fontWarning(deck, fonts === true); // pdf/png carry the fonts as pixels
  return ok(`Exported ${n} slide${n === 1 ? "" : "s"} to ${path}${pages}${warning ? `\n${warning}` : ""}${handoff}`);
}
