import { invoke } from "@tauri-apps/api/core";
import { getAsset, putAssets } from "../core/assets";
import { decodeDeck, encodeDeck } from "../core/file";
import type { Deck } from "../core/model";
import { deckFontFiles } from "../export/fonts";

export async function readDeckFile(path: string): Promise<Deck> {
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  const { deck, assets } = decodeDeck(new Uint8Array(buf));
  await putAssets(assets);
  return deck;
}

/** Resolves to the written file's stamp. With `expect` (fileStamp's), a file another program changed since is left as it is
 * and the write rejects with an error isFileChanged knows. */
export const writeDeckFile = (path: string, deck: Deck, expect?: string | null) => writeBytes(path, encodeDeck(deck, getAsset), expect);

/** Modified time and size of the deck at `path`, null when there is none. */
export const fileStamp = (path: string) => invoke<string | null>("file_stamp", { path });
export const isFileChanged = (e: unknown) => typeof e === "string" && e.startsWith("file_changed:");

// Headers must be ASCII; JSON escapes preserve Unicode paths and control characters.
export const asciiJson = (path: string) => JSON.stringify(path).replace(/[^\x20-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export async function writeBytes(path: string, bytes: Uint8Array, expect?: string | null): Promise<string | null> {
  return invoke<string | null>("write_file", bytes, { headers: { "x-colabo-path": asciiJson(path), ...(expect && { "x-colabo-expect": expect }) } });
}

export const pathExists = (path: string) => invoke<boolean>("path_exists", { path });

/** Copies the bundled font files the deck uses, with their licences, to `<name>-fonts/` beside the PPTX at `pptx`.
 * `dir` is null when the deck uses no bundled font with an installable file; `missing` are faces Colabo has none for. */
export async function saveFontFiles(deck: Deck, pptx: string): Promise<{ dir: string | null; count: number; missing: string[] }> {
  const { files, missing } = deckFontFiles(deck);
  const fonts = files.filter((f) => !f.endsWith(".txt")).length;
  return { dir: files.length ? await invoke<string>("save_font_files", { pptx, files }) : null, count: fonts, missing };
}
