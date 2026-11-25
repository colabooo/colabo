import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { imageExt, inspectImage, referencedAssets, type Asset } from "./assets";
import { DeckSchema, SLIDE_H, type Deck, type Element } from "./model";
import { LINE_HEIGHT, RUN_SIZE } from "./textLayout";
import { normalize } from "./tree";

export function encodeDeck(deck: Deck, lookup: (id: string) => Asset | undefined): Uint8Array {
  const files: Zippable = { "deck.json": strToU8(JSON.stringify(deck)) };
  for (const id of referencedAssets(deck)) {
    const a = lookup(id);
    if (!a) throw new Error(`invalid deck: missing asset ${id}`);
    files[`assets/${id}.${imageExt(a.mime)}`] = [a.bytes, { level: 0 }];
  }
  return zipSync(files);
}

/** The file version this build writes and reads (DeckSchema version). */
const VERSION = 1;
// Only the entries encodeDeck writes are unpacked (asset ids are "img_" + 16 hex of the content hash).
const ENTRY = /^(?:deck\.json|assets\/img_[0-9a-f]{16}\.(?:png|jpeg|gif))$/;
export const MB = 1024 * 1024;
const MAX_ENTRY = 200 * MB;
export const MAX_TOTAL = 1024 * MB;
class TooLarge extends Error {}

/** A zip bomb guard: fflate allocates each entry's declared size and inflates into it, so every wanted
 * entry's declared size is checked (each, and in total) before anything is inflated; others are never read. */
export function unzipCapped(bytes: Uint8Array, entry: RegExp, maxEntry = MAX_ENTRY, maxTotal = MAX_TOTAL): Record<string, Uint8Array> {
  const over = (what: string, size: number, limit: number) => new TooLarge(`file too large: ${what} unpacks to ${Math.round(size / MB)} MB, over the ${limit / MB} MB limit`);
  let total = 0;
  unzipSync(bytes, {
    filter: (f) => {
      if (!entry.test(f.name)) return false;
      if (f.originalSize > maxEntry) throw over(f.name, f.originalSize, maxEntry);
      total += f.originalSize;
      return false; // sizes only on this pass
    },
  });
  if (total > maxTotal) throw over("the deck", total, maxTotal);
  return unzipSync(bytes, { filter: (f) => entry.test(f.name) });
}

// Decks saved before tables and charts lost rotation open unrotated, as PowerPoint showed them.
function unrotateFrames(raw: any): unknown {
  const fix = (els: unknown) => Array.isArray(els) && els.forEach((e) => {
    if (!e || typeof e !== "object") return;
    if (e.type === "table" || e.type === "chart") delete e.rotation;
    fix(e.children);
  });
  if (Array.isArray(raw?.slides)) raw.slides.forEach((s: any) => fix(s?.elements));
  return raw;
}

/** A deck with numbers no element has, as older builds wrote some (W6 re-review C1: the bullets of a full report page at a
 * height of -8, or of none, NaN), made one that opens: such a text is one line high, on the slide; a number that is none is
 * left out where the schema needs none; a group's box is its children's. In place; only a deck that does not parse. */
function repairNumbers(raw: any): unknown {
  const sound = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const drop = (o: any, keep: string[] = []): void => {
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) if (v === null && Array.isArray(o)) o[k as any] = 0; else if (v === null && !keep.includes(k)) delete o[k]; else if (k !== "children") drop(v);
  };
  const fix = (e: any): boolean => {
    if (!e || typeof e !== "object") return false;
    const inner = Array.isArray(e.children) ? e.children.map(fix).some(Boolean) : false;
    drop(e, ["x", "y", "w", "h"]);
    const was = JSON.stringify([e.x, e.y, e.w, e.h, e.columns, e.rows]);
    const line = Math.max(0, ...(Array.isArray(e.paragraphs) ? e.paragraphs : []).flatMap((p: any) => (p?.runs ?? []).map((r: any) => (r?.size ?? RUN_SIZE) * (p?.lineHeight ?? LINE_HEIGHT))));
    if (!sound(e.x)) e.x = 0;
    if (!sound(e.w) || e.w < 0) e.w = 400;
    if (!sound(e.h) || e.h < 0) {
      e.h = line ? Math.ceil(line) + 4 : 0;
      if (sound(e.y)) e.y = Math.min(e.y, Math.max(0, SLIDE_H - e.h));
    }
    if (!sound(e.y)) e.y = 0;
    if (e.type === "table") for (const [tracks, size] of [["columns", "w"], ["rows", "h"]]) if (Array.isArray(e[tracks]) && (e[tracks].some((v: unknown) => !sound(v) || (v as number) <= 0) || e[size] !== JSON.parse(was)[size === "w" ? 2 : 3])) {
      e[tracks] = e[tracks].map((v: unknown) => (sound(v) && (v as number) > 0 ? v : 40));
      e[size] = e[tracks].reduce((a: number, b: number) => a + b, 0);
    }
    if (inner && e.type === "group") { const [g] = normalize([e as Element]); if (g) Object.assign(e, { x: g.x, y: g.y, w: g.w, h: g.h }); }
    return inner || was !== JSON.stringify([e.x, e.y, e.w, e.h, e.columns, e.rows]);
  };
  if (Array.isArray(raw?.slides)) raw.slides.forEach((s: any) => Array.isArray(s?.elements) && s.elements.forEach(fix));
  return raw;
}

/** Parse and check a .colabo archive. Its images come back unregistered: the caller publishes them with
 * putAssets, which validates the whole batch (hashes included) before registering any. */
export function decodeDeck(bytes: Uint8Array): { deck: Deck; assets: { id: string; bytes: Uint8Array }[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipCapped(bytes, ENTRY);
  } catch (e) {
    if (e instanceof TooLarge) throw e;
    throw new Error(`not a .colabo file: ${(e as Error).message}`);
  }
  const json = files["deck.json"];
  if (!json) throw new Error("not a .colabo file: deck.json missing");
  const raw = JSON.parse(strFromU8(json));
  let r = DeckSchema.safeParse(unrotateFrames(raw));
  if (!r.success) r = DeckSchema.safeParse(repairNumbers(raw));
  if (!r.success) {
    const issue = r.error.issues[0];
    // Fields have been added under version 1 since it began, so a key this build does not know is most likely a later
    // build's; a later version is said as one.
    if (typeof raw?.version === "number" && raw.version > VERSION) throw new Error(`invalid deck: made by a newer Colabo (file version ${raw.version}; this one reads version ${VERSION})`);
    throw new Error(`invalid deck: ${issue.path.join(".")}: ${issue.message}${issue.code === "unrecognized_keys" ? " (this build does not know it: a newer Colabo may have made the file)" : ""}`);
  }
  return { deck: r.data, assets: readAssets(files, referencedAssets(r.data), "invalid deck") };
}

/** The archive's bytes for each asset id, checked to be the image format its name says. */
export function readAssets(files: Record<string, Uint8Array>, ids: string[], invalid: string): { id: string; bytes: Uint8Array }[] {
  return ids.map((id) => {
    const matches = Object.keys(files).filter((p) => p === `assets/${id}.png` || p === `assets/${id}.jpeg` || p === `assets/${id}.gif`);
    if (matches.length !== 1) throw new Error(`${invalid}: missing asset ${id}`);
    const bytes = files[matches[0]];
    const meta = inspectImage(bytes);
    if (!matches[0].endsWith(`.${imageExt(meta.mime)}`)) throw new Error(`${invalid}: asset format mismatch ${id}`);
    return { id, bytes };
  });
}
