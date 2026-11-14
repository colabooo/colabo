import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { DeckSchema, type Deck } from "./model";

export function encodeDeck(deck: Deck): Uint8Array {
  return zipSync({ "deck.json": strToU8(JSON.stringify(deck)) });
}

export function decodeDeck(bytes: Uint8Array): Deck {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch (e) {
    throw new Error(`not a .colabo file: ${(e as Error).message}`);
  }
  const json = files["deck.json"];
  if (!json) throw new Error("not a .colabo file: deck.json missing");
  const r = DeckSchema.safeParse(JSON.parse(strFromU8(json)));
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new Error(`invalid deck: ${issue.path.join(".")}: ${issue.message}`);
  }
  return r.data;
}
