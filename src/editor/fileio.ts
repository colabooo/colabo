import { invoke } from "@tauri-apps/api/core";
import { decodeDeck, encodeDeck } from "../core/file";
import type { Deck } from "../core/model";

export async function readDeckFile(path: string): Promise<Deck> {
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  return decodeDeck(new Uint8Array(buf));
}

export async function writeDeckFile(path: string, deck: Deck): Promise<void> {
  await invoke("write_file", { path, data: Array.from(encodeDeck(deck)) });
}
