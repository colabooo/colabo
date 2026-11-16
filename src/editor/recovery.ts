import { t } from "../i18n";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";
import { decodeDeck, encodeDeck } from "../core/file";
import type { Deck } from "../core/model";

export type Recovered = { deck: Deck; filePath: string | null };
const Metadata = z.object({ version: z.literal(1), filePath: z.string().nullable() });

export async function encodeRecovery(deck: Deck, filePath: string | null): Promise<Uint8Array> {
  return zipSync({
    "document.colabo": encodeDeck(deck),
    "recovery.json": strToU8(JSON.stringify({ version: 1, filePath })),
  }, { level: 0 });
}

export async function decodeRecovery(bytes: Uint8Array): Promise<Recovered> {
  const files = unzipSync(bytes);
  if (!files["recovery.json"] || !files["document.colabo"]) throw new Error(t("recoveryMissingMember"));
  const { filePath } = Metadata.parse(JSON.parse(strFromU8(files["recovery.json"])));
  return { deck: await decodeDeck(files["document.colabo"]), filePath };
}
