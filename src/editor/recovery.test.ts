import { beforeEach, describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { WIDE_PNG, TALL_PNG } from "../core/fixtures/images";
import { declare, poison } from "../core/fixtures/zip";
import { encodeDeck } from "../core/file";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { decodeRecovery, encodeRecovery } from "./recovery";

beforeEach(() => clearAssets());
const envelope = (metadata: unknown = { version: 1, filePath: null }, document = encodeDeck(newDeck(), getAsset)) => zipSync({
  "recovery.json": strToU8(JSON.stringify(metadata)),
  "document.colabo": document,
}, { level: 0 });

it.each([null, "/tmp/deck.colabo", "C:\\Decks\\한글.colabo"])("round-trips a deck with filePath %s", async (filePath) => {
  const deck = newDeck();
  const bytes = await encodeRecovery(deck, filePath);
  expect(await decodeRecovery(bytes)).toEqual({ deck, filePath, fileStamp: null });
  const files = unzipSync(bytes);
  expect(Object.keys(files).sort()).toEqual(["document.colabo", "recovery.json"]);
  expect(unzipSync(files["document.colabo"])).toEqual(unzipSync(encodeDeck(deck, getAsset)));
  // ZIP local-file header compression method: the outer envelope stores its members.
  expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true)).toBe(0);
});

it("round-trips the file's stamp, and a draft from before stamps loads without one", async () => {
  const deck = newDeck();
  expect((await decodeRecovery(await encodeRecovery(deck, "/tmp/deck.colabo", "17:4096"))).fileStamp).toBe("17:4096");
  expect(await decodeRecovery(envelope({ version: 1, filePath: "/tmp/deck.colabo" }))).toMatchObject({ filePath: "/tmp/deck.colabo", fileStamp: null });
});

it("restores actual nested image bytes after the registry has been cleared", async () => {
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "group", children: [{ type: "image", assetId }] } }]);
  if (!r.ok) throw new Error(r.message);
  const bytes = await encodeRecovery(r.deck, "/tmp/images.colabo");
  clearAssets();
  expect(await decodeRecovery(bytes)).toEqual({ deck: r.deck, filePath: "/tmp/images.colabo", fileStamp: null });
  expect(getAsset(assetId)!.bytes).toEqual(WIDE_PNG);
});

it.each([
  { version: 2, filePath: null },
  { version: 1, filePath: 42 },
  { version: 1 },
])("rejects invalid recovery metadata %j", async (metadata) => {
  await expect(decodeRecovery(envelope(metadata))).rejects.toThrow();
});

it("validates metadata before registering embedded document assets", async () => {
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId } }]);
  if (!r.ok) throw new Error(r.message);
  const bytes = envelope({ version: 99, filePath: null }, encodeDeck(r.deck, getAsset));
  clearAssets();
  await expect(decodeRecovery(bytes)).rejects.toThrow();
  expect(getAsset(assetId)).toBeUndefined();
});

it("rejects missing members, invalid JSON, corrupt ZIP and invalid embedded documents", async () => {
  for (const bytes of [
    zipSync({ "recovery.json": strToU8('{"version":1,"filePath":null}') }),
    zipSync({ "document.colabo": encodeDeck(newDeck(), getAsset) }),
    zipSync({ "recovery.json": strToU8("{"), "document.colabo": encodeDeck(newDeck(), getAsset) }),
    new Uint8Array([1, 2, 3, 4]),
    envelope(undefined, new Uint8Array([1, 2, 3])),
    envelope(undefined, zipSync({ "deck.json": strToU8('{"version":2}') })),
  ]) await expect(decodeRecovery(bytes)).rejects.toThrow();
});

describe("draft archive limits", () => {
  const MB = 1024 * 1024, metadata = strToU8('{"version":1,"filePath":null}');
  it("never inflates members a draft does not have", async () => {
    const zip = poison(declare(zipSync({ "recovery.json": metadata, "document.colabo": encodeDeck(newDeck(), getAsset), "junk/bomb.bin": strToU8("x".repeat(1000)) }), "junk/bomb.bin", 0xffffffff), "junk/bomb.bin");
    expect((await decodeRecovery(zip)).filePath).toBeNull();
  });

  it("rejects a document declaring more than a deck may hold before inflating it", async () => {
    const zip = poison(declare(zipSync({ "recovery.json": metadata, "document.colabo": strToU8("x".repeat(1000)) }), "document.colabo", 1100 * MB), "document.colabo");
    await expect(decodeRecovery(zip)).rejects.toThrow("document.colabo unpacks to 1100 MB, over the 1025 MB limit");
  });

  it("applies the deck's own caps to the embedded document", async () => {
    const document = poison(declare(zipSync({ "deck.json": strToU8(JSON.stringify(newDeck())) }), "deck.json", 201 * MB), "deck.json");
    await expect(decodeRecovery(envelope(undefined, document))).rejects.toThrow("deck.json unpacks to 201 MB, over the 200 MB limit");
  });
});

it("rejects a missing or hash-mismatched image without publishing any embedded assets", async () => {
  const wide = await putAsset(WIDE_PNG), tall = await putAsset(TALL_PNG);
  const r = applyOps(newDeck(), [
    { op: "add", slide: 0, element: { type: "image", assetId: wide } },
    { op: "add", slide: 0, element: { type: "image", assetId: tall } },
  ]);
  if (!r.ok) throw new Error(r.message);
  const members = unzipSync(encodeDeck(r.deck, getAsset));
  clearAssets();
  delete members[`assets/${tall}.png`];
  await expect(decodeRecovery(envelope(undefined, zipSync(members)))).rejects.toThrow(/missing asset/);
  expect(getAsset(wide)).toBeUndefined();
  members[`assets/${tall}.png`] = WIDE_PNG;
  await expect(decodeRecovery(envelope(undefined, zipSync(members)))).rejects.toThrow(/hash mismatch/);
  expect(getAsset(wide)).toBeUndefined();
  expect(getAsset(tall)).toBeUndefined();
});
