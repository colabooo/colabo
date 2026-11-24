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

export const writeDeckFile = (path: string, deck: Deck) => writeBytes(path, encodeDeck(deck, getAsset));

// Headers must be ASCII; JSON escapes preserve Unicode paths and control characters.
export const asciiJson = (path: string) => JSON.stringify(path).replace(/[^\x20-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_file", bytes, { headers: { "x-colabo-path": asciiJson(path) } });
}

export const pathExists = (path: string) => invoke<boolean>("path_exists", { path });

/** Copies the bundled font files the deck uses, with their licences, to `<name>-fonts/` beside the PPTX at `pptx`.
 * `dir` is null when the deck uses no bundled font with an installable file; `missing` are faces Colabo has none for. */
export async function saveFontFiles(deck: Deck, pptx: string): Promise<{ dir: string | null; count: number; missing: string[] }> {
  const { files, missing } = deckFontFiles(deck);
  const fonts = files.filter((f) => !f.endsWith(".txt")).length;
  return { dir: files.length ? await invoke<string>("save_font_files", { pptx, files }) : null, count: fonts, missing };
}
