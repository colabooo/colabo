import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { assetIds, getAsset, putAssets } from "../core/assets";
import type { Deck, Slide } from "../core/model";
import { appliedAs, markApplied, restoreSeen, seenState } from "../ai/seen";
import { carry, uncarry, type Carried } from "./store";

/** The editor's state for a page reload (ai/bridge recycles the web process's page between calls when WebKit's memory
 * has grown): the deck and its whole undo history, what each agent has read, written and applied, and every image asset. Slides are stored
 * once however many history steps share them (copy-on-write keeps untouched slides by reference). */
export function encodeCarried(): Uint8Array {
  const c = carry(), table: Slide[] = [], index = new Map<Slide, number>();
  const at = (s: Slide) => index.get(s) ?? (index.set(s, table.push(s) - 1), table.length - 1);
  const decks = c.decks.map((d) => ({ ...d, slides: d.slides.map(at) }));
  const files: Zippable = { "state.json": strToU8(JSON.stringify({ ...c, decks, slides: table, seen: seenState(), applied: c.decks.map((d) => appliedAs(d) ?? null) })) };
  for (const id of assetIds()) files[`assets/${id}`] = [getAsset(id)!.bytes, { level: 0 }];
  return zipSync(files);
}

/** Puts back what encodeCarried took (its assets first, so nothing renders without its picture). */
export async function decodeCarried(bytes: Uint8Array): Promise<void> {
  const files = unzipSync(bytes);
  await putAssets(Object.entries(files).filter(([k]) => k.startsWith("assets/")).map(([k, b]) => ({ id: k.slice(7), bytes: b })));
  const { slides, decks: stored, seen, applied, ...rest } = JSON.parse(strFromU8(files["state.json"]));
  const decks: Deck[] = stored.map((d: Omit<Deck, "slides"> & { slides: number[] }) => ({ ...d, slides: d.slides.map((i) => slides[i]) }));
  uncarry({ ...rest, decks } as Carried);
  restoreSeen(seen);
  (applied as ({ label: string; by: string } | null)[]).forEach((a, i) => a && markApplied(decks[i], a.label, a.by));
}
