import { t } from "../i18n";
import { strFromU8, strToU8, zipSync } from "fflate";
import { z } from "zod";
import { getAsset, putAssets } from "../core/assets";
import { decodeDeck, encodeDeck, MAX_TOTAL, MB, unzipCapped } from "../core/file";
import type { Deck } from "../core/model";

export type Recovered = { deck: Deck; filePath: string | null; fileStamp: string | null };
// fileStamp came later: a draft without one saves without the check.
const Metadata = z.object({ version: z.literal(1), filePath: z.string().nullable(), fileStamp: z.string().nullable().default(null) });
// The envelope stores a whole .colabo, which may hold up to a deck's total (plus zip headers); decodeDeck then
// applies the deck's own entry, total and image caps.
const MEMBER = /^(?:recovery\.json|document\.colabo)$/, MAX_DRAFT = MAX_TOTAL + MB;

export async function encodeRecovery(deck: Deck, filePath: string | null, fileStamp: string | null = null): Promise<Uint8Array> {
  return zipSync({
    "document.colabo": encodeDeck(deck, getAsset),
    "recovery.json": strToU8(JSON.stringify({ version: 1, filePath, fileStamp })),
  }, { level: 0 });
}

export async function decodeRecovery(bytes: Uint8Array): Promise<Recovered> {
  const files = unzipCapped(bytes, MEMBER, MAX_DRAFT, MAX_DRAFT);
  if (!files["recovery.json"] || !files["document.colabo"]) throw new Error(t("recoveryMissingMember"));
  const { filePath, fileStamp } = Metadata.parse(JSON.parse(strFromU8(files["recovery.json"])));
  const { deck, assets } = decodeDeck(files["document.colabo"]);
  await putAssets(assets);
  return { deck, filePath, fileStamp };
}
