import { describe, expect, it } from "vitest";
import { strToU8, zipSync, type Zippable } from "fflate";
import { newDeck } from "./model";
import { decodeDeck, encodeDeck } from "./file";
import { putAsset } from "./assets";
import { WIDE_PNG } from "./fixtures/images";

// Rewrites the uncompressed size a zip's central directory declares for `name` (what unzip allocates from).
function declare(zip: Uint8Array, name: string, size: number): Uint8Array<ArrayBuffer> {
  const out = zip.slice(), view = new DataView(out.buffer);
  for (let at = 0; at + 46 <= out.length; at++) {
    if (view.getUint32(at, true) !== 0x02014b50) continue;
    const n = view.getUint16(at + 28, true);
    if (new TextDecoder().decode(out.subarray(at + 46, at + 46 + n)) === name) view.setUint32(at + 24, size, true);
  }
  return out;
}
// Makes the deflated data of `name` invalid (reserved block type), so inflating it would throw.
function poison(zip: Uint8Array, name: string): Uint8Array<ArrayBuffer> {
  const out = zip.slice(), view = new DataView(out.buffer);
  for (let at = 0; at + 30 <= out.length; at++) {
    if (view.getUint32(at, true) !== 0x04034b50) continue;
    const n = view.getUint16(at + 26, true), extra = view.getUint16(at + 28, true);
    if (new TextDecoder().decode(out.subarray(at + 30, at + 30 + n)) === name) out[at + 30 + n + extra] = 0xff;
  }
  return out;
}
const MB = 1024 * 1024;
const plain = newDeck();
const deckJson = strToU8(JSON.stringify(plain));

describe("decodeDeck archive limits", () => {
  it("never inflates entries a .colabo file does not have", async () => {
    // Inflating either extra entry would throw (poisoned data); a 4 GB declared size would be allocated.
    let zip = zipSync({ "deck.json": deckJson, "junk/bomb.bin": strToU8("x".repeat(1000)), "assets/img_0123.png": strToU8("y".repeat(1000)) });
    zip = poison(poison(declare(zip, "junk/bomb.bin", 0xffffffff), "junk/bomb.bin"), "assets/img_0123.png");
    expect(await decodeDeck(zip)).toEqual(plain);
  });

  it("rejects an entry declaring more than 200 MB before inflating anything", async () => {
    const zip = poison(declare(zipSync({ "deck.json": deckJson }), "deck.json", 201 * MB), "deck.json");
    await expect(decodeDeck(zip)).rejects.toThrow("deck.json unpacks to 201 MB, over the 200 MB limit");
  });

  it("rejects archives whose entries together declare more than 1 GB", async () => {
    const files: Zippable = { "deck.json": deckJson };
    const names = Array.from({ length: 6 }, (_, i) => `assets/img_${String(i).padStart(16, "0")}.png`);
    for (const n of names) files[n] = [strToU8("x"), { level: 0 }];
    const zip = names.reduce<Uint8Array>((z, n) => declare(z, n, 190 * MB), zipSync(files));
    await expect(decodeDeck(zip)).rejects.toThrow("unpacks to 1140 MB, over the 1024 MB limit");
  });

  it("still loads a deck with its images", async () => {
    const assetId = await putAsset(WIDE_PNG), deck = newDeck();
    deck.slides[0].elements = [{ type: "image", id: "i", name: "photo", assetId, fit: "fill", x: 0, y: 0, w: 160, h: 80 }];
    expect(await decodeDeck(encodeDeck(deck))).toEqual(deck);
  });
});
