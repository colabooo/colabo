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

/** What opening mended in a deck (decodeDeck), one line each: such a deck opens with unsaved changes. */
const mended = new WeakMap<Deck, string[]>();
export const mendedIn = (deck: Deck): string[] => mended.get(deck) ?? [];

/** The numbers older builds wrote that no element has (W6 re-review C1: the bullets of a full report page at a height of
 * -8, or of none: a NaN is a null in JSON), made ones that open: a text's box is a line high, on the slide; another
 * element's is one to be seen; a group's is its children's. Only a null in a box, a table's tracks or a run's size and line
 * height, and a text's negative size: anything else no Colabo wrote, and its file is refused as it ever was. In place,
 * only in a deck that does not parse; the changes are listed. */
function repairNumbers(raw: any): string[] {
  const out: string[] = [], say = (e: any, slide: number, what: string) => out.push(`slide ${slide + 1} "${e.name}": ${what}`);
  const none = (v: unknown) => v === null;
  const fix = (e: any, slide: number): boolean => {
    if (!e || typeof e !== "object") return false;
    const inner = Array.isArray(e.children) ? e.children.map((c: any) => fix(c, slide)).some(Boolean) : false;
    const text = e.type === "text", was = JSON.stringify([e.x, e.y, e.w, e.h]), ownBox = [e.x, e.y, e.w, e.h].some(none), tracks = e.type === "table" ? [...(Array.isArray(e.columns) ? e.columns : []), ...(Array.isArray(e.rows) ? e.rows : [])].some(none) : false;
    if (text) for (const p of Array.isArray(e.paragraphs) ? e.paragraphs : []) {
      if (none(p?.lineHeight)) { delete p.lineHeight; say(e, slide, "a line height that was none is the default"); }
      for (const r of Array.isArray(p?.runs) ? p.runs : []) if (none(r?.size)) { delete r.size; say(e, slide, "a text size that was none is the default"); }
    }
    const line = text ? Math.ceil(Math.max(...(Array.isArray(e.paragraphs) ? e.paragraphs : []).flatMap((p: any) => (Array.isArray(p?.runs) ? p.runs : []).map((r: any) => (r?.size ?? RUN_SIZE) * (p?.lineHeight ?? LINE_HEIGHT))), 20)) + 4 : 0;
    const rect = e.type === "image" || e.type === "chart" || e.type === "table";
    const bad = (v: unknown) => none(v) || (text && typeof v === "number" && v < 0);
    if (none(e.x)) e.x = 0;
    if (bad(e.w)) e.w = text || rect ? 400 : 1;
    if (bad(e.h)) {
      e.h = text ? line : rect ? 300 : 1;
      if (typeof e.y === "number") e.y = Math.min(e.y, Math.max(0, SLIDE_H - e.h));
    }
    if (none(e.y)) e.y = 0;
    if (e.type === "table") for (const [list, size] of [["columns", "w"], ["rows", "h"]]) if (Array.isArray(e[list]) && (e[list].some(none) || JSON.parse(was)[size === "w" ? 2 : 3] === null)) {
      e[list] = e[list].map((v: unknown) => (none(v) ? 40 : v));
      e[size] = e[list].reduce((n: number, v: number) => n + v, 0);
    }
    if ((inner || ownBox) && e.type === "group") { const [g] = normalize([e as Element]); if (g) Object.assign(e, { x: g.x, y: g.y, w: g.w, h: g.h }); }
    const changed = tracks || was !== JSON.stringify([e.x, e.y, e.w, e.h]);
    if (changed && (e.type !== "group" || ownBox)) say(e, slide, `its box was ${was.slice(1, -1)} (x, y, w, h) and is ${[e.x, e.y, e.w, e.h].join(", ")}`);
    return inner || changed;
  };
  if (Array.isArray(raw?.slides)) raw.slides.forEach((s: any, i: number) => Array.isArray(s?.elements) && s.elements.forEach((e: any) => fix(e, i)));
  return out;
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
  if (!r.success) {
    // Junk where an element should be (a null among a group's children) is no number to mend: the file is refused as it parsed.
    try {
      const changes = repairNumbers(raw), again = DeckSchema.safeParse(raw);
      if (again.success) mended.set((r = again).data, changes);
    } catch { /* refused below */ }
  }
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
