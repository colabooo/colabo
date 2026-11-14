import { invoke } from "@tauri-apps/api/core";
import { decodeDeck, encodeDeck } from "../core/file";
import type { Deck } from "../core/model";

export async function readDeckFile(path: string): Promise<Deck> {
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  return decodeDeck(new Uint8Array(buf));
}

export const writeDeckFile = (path: string, deck: Deck) => writeBytes(path, encodeDeck(deck));

export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_file", { path, data: Array.from(bytes) });
}

export const pathExists = (path: string) => invoke<boolean>("path_exists", { path });
