import { invoke } from "@tauri-apps/api/core";
import { getAsset, putAssets } from "../core/assets";
import { decodeDeck, encodeDeck } from "../core/file";
import type { Deck } from "../core/model";

export async function readDeckFile(path: string): Promise<Deck> {
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  const { deck, assets } = decodeDeck(new Uint8Array(buf));
  await putAssets(assets);
  return deck;
}

export const writeDeckFile = (path: string, deck: Deck) => writeBytes(path, encodeDeck(deck, getAsset));

export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  // Headers must be ASCII; JSON escapes preserve Unicode paths and control characters.
  const header = JSON.stringify(path).replace(/[^\x20-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  await invoke("write_file", bytes, { headers: { "x-colabo-path": header } });
}

export const pathExists = (path: string) => invoke<boolean>("path_exists", { path });
