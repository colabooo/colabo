import { beforeEach, expect, it } from "vitest";
import { strToU8, Unzip, unzipSync, zipSync } from "fflate";
import { clearAssets, getAsset, putAsset, putAssets } from "./assets";
import { WIDE_PNG } from "./fixtures/images";
import { decodeDeck, encodeDeck } from "./file";
import { newDeck } from "./model";
import { applyOps } from "./ops";

beforeEach(() => clearAssets());
it("requires assets on add/update, sizes by ratio and validates crop", async () => {
  expect(applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId: "gone" } }])).toMatchObject({ok:false, message:"no image asset 'gone'"});
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId } }]);
  if (!r.ok) throw Error(r.message);
  expect(r.deck.slides[0].elements[0]).toMatchObject({w:160,h:80,fit:"cover"});
  const target = r.created[0];
  expect(applyOps(r.deck, [{op:"update", target, props:{assetId:"gone"}}])).toMatchObject({ok:false,message:"no image asset 'gone'"});
  expect(applyOps(r.deck, [{op:"update", target, props:{crop:{l:0.8,t:0,r:0.2,b:0}}}])).toMatchObject({ok:false});
});
it("round-trips referenced nested image bytes and omits unused assets", async () => {
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{ op:"add", slide:0, element:{type:"group",children:[{type:"image",assetId}]} }]);
  if (!r.ok) throw Error(r.message);
  const bytes = encodeDeck(r.deck);
  expect(Object.keys(unzipSync(bytes))).toEqual(["deck.json", `assets/${assetId}.png`]);
  clearAssets();
  const decoded = decodeDeck(bytes);
  expect(decoded.deck).toEqual(r.deck);
  expect(getAsset(assetId)).toBeUndefined();
  await putAssets(decoded.assets);
  expect(getAsset(assetId)!.bytes).toEqual(WIDE_PNG);
  expect(Object.keys(unzipSync(encodeDeck(newDeck())))).toEqual(["deck.json"]);
});
it("missing nested assets fail even when already registered; failed decode never changes the registry", async () => {
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{op:"add",slide:0,element:{type:"group",children:[{type:"image",assetId}]}}]);
  if (!r.ok) throw Error(r.message);
  const json = strToU8(JSON.stringify(r.deck));
  expect(() => decodeDeck(zipSync({"deck.json":json}))).toThrow(`invalid deck: missing asset ${assetId}`);
  const original = getAsset(assetId);
  expect(() => decodeDeck(zipSync({"deck.json":json,[`assets/${assetId}.png`]:WIDE_PNG.slice(0,30)}))).toThrow();
  expect(getAsset(assetId)).toBe(original);
});

it("stores compressed image formats without deflating them again", async () => {
  const assetId = await putAsset(WIDE_PNG);
  const r = applyOps(newDeck(), [{op:"add",slide:0,element:{type:"image",assetId}}]);
  if (!r.ok) throw Error(r.message);
  const methods = new Map<string, number>();
  new Unzip(file => { methods.set(file.name, file.compression); }).push(encodeDeck(r.deck), true);
  expect(methods.get(`assets/${assetId}.png`)).toBe(0);
  expect(methods.get("deck.json")).toBe(8);
});
