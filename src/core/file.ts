import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { getAsset, imageExt, inspectImage, putAssets } from "./assets";
import { walk } from "./tree";
import { DeckSchema, type Deck } from "./model";

export function encodeDeck(deck: Deck): Uint8Array {
  const files: Zippable = { "deck.json": strToU8(JSON.stringify(deck)) };
  for (const id of referencedAssets(deck)) {
    const a = getAsset(id);
    if (!a) throw new Error(`invalid deck: missing asset ${id}`);
    files[`assets/${id}.${imageExt(a.mime)}`] = [a.bytes, { level: 0 }];
  }
  return zipSync(files);
}

export async function decodeDeck(bytes: Uint8Array): Promise<Deck> {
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
  const batch = referencedAssets(r.data).map((id) => {
    const matches = Object.keys(files).filter((p) => p === `assets/${id}.png` || p === `assets/${id}.jpeg` || p === `assets/${id}.gif`);
    if (matches.length !== 1) throw new Error(`invalid deck: missing asset ${id}`);
    const bytes = files[matches[0]];
    const meta = inspectImage(bytes);
    if (!matches[0].endsWith(`.${imageExt(meta.mime)}`)) throw new Error(`invalid deck: asset format mismatch ${id}`);
    return { id, bytes };
  });
  await putAssets(batch);
  return r.data;
}

export const referencedAssets = (deck: Deck): string[] => [...new Set(deck.slides.flatMap((s) => walk(s.elements).flatMap(({ el }) => el.type === "image" ? [el.assetId] : [])))];
