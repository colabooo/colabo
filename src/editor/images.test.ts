import { orientedJpeg } from "../core/fixtures/jpeg";
import { encodeDeck, decodeDeck } from "../core/file";
import { exportPptx } from "../export/pptx/package";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WIDE_PNG, TALL_PNG, WIDE_JPEG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { commit, getState, redo, setDeck, beginInteraction, endInteraction, setScope, setSlide, undo } from "./store";
import { insertImages, importImage, readImagePath } from "./images";
import { invoke } from "@tauri-apps/api/core";
vi.mock("@tauri-apps/api/core", () => ({invoke:vi.fn()}));
beforeEach(() => {
  clearAssets(); setDeck(newDeck(),null); vi.clearAllMocks();
  vi.stubGlobal("createImageBitmap",vi.fn(async()=>({width:160,height:80,close:vi.fn()})));
});
afterEach(() => vi.unstubAllGlobals());
it("checks extension and absolute path before reading; checks magic before decoding", async () => {
  await expect(readImagePath("x.png")).rejects.toThrow("image path must be absolute");
  await expect(readImagePath("/tmp/x.txt")).rejects.toThrow("not an image: /tmp/x.txt");
  expect(invoke).not.toHaveBeenCalled();
  vi.mocked(invoke).mockResolvedValue(WIDE_PNG.buffer);
  await expect(readImagePath("/tmp/x.jpg")).rejects.toThrow("not an image: /tmp/x.jpg");
  expect(createImageBitmap).not.toHaveBeenCalled();
});
it("reads an image the user drops from a network share", async () => {
  vi.mocked(invoke).mockResolvedValueOnce(WIDE_PNG.buffer);
  await expect(readImagePath("\\\\server\\share\\x.png")).resolves.toBeInstanceOf(Uint8Array);
});
it("decodes before registration and leaves no asset after decode failure", async () => {
  vi.mocked(createImageBitmap).mockRejectedValueOnce(Error("bad pixels"));
  await expect(importImage(WIDE_PNG)).rejects.toThrow("bad pixels");
  const id=await importImage(WIDE_PNG); expect(getAsset(id)).toBeDefined();
});
it("one multi-image gesture is one undo; redo retains bytes", async () => {
  await insertImages(async()=>[WIDE_PNG,WIDE_PNG],{x:20,y:30});
  const s=getState(); expect(s.history.past).toHaveLength(1);
  expect(s.deck.slides[0].elements.map(e=>[e.x,e.y])).toEqual([[20,30],[44,54]]);
  undo(); expect(getState().deck.slides[0].elements).toHaveLength(0);
  redo(); expect(getState().deck.slides[0].elements).toHaveLength(2);
});
it("does not insert into a replacement deck or changed slide and excludes overlapping imports", async () => {
  let release!: (bytes:Uint8Array[])=>void;
  const first=insertImages(()=>new Promise(resolve=>release=resolve));
  await expect(insertImages(async()=>[WIDE_PNG])).rejects.toThrow(/already/);
  setDeck(newDeck(),null); release([WIDE_PNG]);
  await expect(first).rejects.toThrow(/changed/);
  expect(getState().deck.slides[0].elements).toHaveLength(0);
  commit([{op:"addSlide"}]);
  const second=insertImages(()=>new Promise(resolve=>release=resolve));
  setSlide(1); release([WIDE_PNG]); await expect(second).rejects.toThrow(/changed/);
});
it("replacement aborts when its target changes or starts being dragged", async () => {
  await insertImages(async()=>[WIDE_PNG]);
  const target=getState().selection[0];
  let release!: (bytes:Uint8Array[])=>void;
  const replacing=insertImages(()=>new Promise(resolve=>release=resolve),undefined,[target]);
  beginInteraction("drag", [target]); release([WIDE_PNG]);
  await expect(replacing).rejects.toThrow(/editing/); endInteraction(getState().interaction);
});
it("converts WebP to PNG before registering it", async () => {
  const context={drawImage:vi.fn()};
  vi.stubGlobal("document",{createElement:vi.fn(()=>({width:0,height:0,getContext:()=>context,toBlob:(done:(blob:Blob)=>void)=>done(new Blob([WIDE_PNG],{type:"image/png"}))}))});
  const webp=new TextEncoder().encode("RIFF0000WEBP");
  const id=await importImage(webp);
  expect(context.drawImage).toHaveBeenCalledOnce();
  expect(getAsset(id)?.mime).toBe("image/png");
  expect(getAsset(id)?.bytes).toEqual(WIDE_PNG);
  vi.unstubAllGlobals();
});

it("inserts within an entered group using slide coordinates", async () => {
  const group=commit([{op:"add",slide:0,element:{type:"group",children:[{type:"shape",x:100,y:100,w:20,h:20}]}}]);
  if (!group.ok) throw Error(group.message);
  setScope(group.created[0]);
  await insertImages(async()=>[WIDE_PNG],{x:150,y:160});
  const g=getState().deck.slides[0].elements[0];
  if (g.type!=="group") throw Error("missing group");
  expect(g.children[1]).toMatchObject({type:"image",x:150,y:160,w:160,h:80});
  expect(g).toMatchObject({x:100,y:100,w:210,h:140});
});

function pngCanvas(bytes: Uint8Array) {
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: (done: (blob: Blob) => void) => done(new Blob([new Uint8Array(bytes)], { type: "image/png" })) };
  const drawImage = vi.fn();
  vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
  return { canvas, drawImage };
}
it("normalizes every nontrivial JPEG rotation/mirror through the platform decoder and PNG encoder", async () => {
  for (let orientation = 2; orientation <= 8; orientation++) {
    const swaps = orientation >= 5, png = swaps ? TALL_PNG : WIDE_PNG;
    const { canvas, drawImage } = pngCanvas(png);
    const bitmap = { width: swaps ? 80 : 160, height: swaps ? 160 : 80, close: vi.fn() } as unknown as ImageBitmap;
    vi.mocked(createImageBitmap).mockResolvedValueOnce(bitmap);
    const bytes = orientedJpeg(orientation), original = bytes.slice();
    const id = await importImage(bytes);
    expect(createImageBitmap).toHaveBeenLastCalledWith(expect.any(Blob), { imageOrientation: "from-image" });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
    expect([canvas.width, canvas.height]).toEqual([bitmap.width, bitmap.height]);
    expect(getAsset(id)).toMatchObject({ mime: "image/png", width: bitmap.width, height: bitmap.height });
    expect(bytes).toEqual(original); expect(bitmap.close).toHaveBeenCalledOnce();
  }
});
it("keeps ordinary JPEG bytes and identity and preserves normalized bytes through archive and PPTX", async () => {
  const ordinary = await putAsset(WIDE_JPEG), old = getAsset(ordinary);
  expect(await importImage(WIDE_JPEG)).toBe(ordinary);
  expect(getAsset(ordinary)).toBe(old); expect(old!.mime).toBe("image/jpeg"); expect(old!.bytes).toEqual(WIDE_JPEG);
  pngCanvas(TALL_PNG);
  vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 80, height: 160, close: vi.fn() } as unknown as ImageBitmap);
  await insertImages(async () => [orientedJpeg(6)]);
  const deck = getState().deck, el = deck.slides[0].elements[0];
  expect(el).toMatchObject({ type: "image", w: 80, h: 160 });
  expect(decodeDeck(encodeDeck(deck, getAsset)).deck).toEqual(deck);
  const files = unzipSync(exportPptx(deck));
  expect(files["ppt/media/image1.png"]).toEqual(TALL_PNG);
  expect(getAsset(ordinary)).toBe(old);
});
it("rejects genuine decoded-size mismatches and malformed orientation metadata before registration", async () => {
  const { drawImage } = pngCanvas(WIDE_PNG);
  vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 80, height: 80, close: vi.fn() } as unknown as ImageBitmap);
  await expect(importImage(orientedJpeg(6))).rejects.toThrow(/dimensions do not match/);
  expect(drawImage).not.toHaveBeenCalled();
});
// r3: Exif the app cannot read is not the image. Its orientation is unknown: the frame is trusted, the decoder's pixels
// are baked into a PNG (so app and PowerPoint agree), either way round accepted; a size matching neither is still refused.
it("imports a JPEG whose Exif is malformed, baking the decoded pixels", async () => {
  const broken = orientedJpeg(6); new DataView(broken.buffer).setUint32(16, 0xfffffff0, true);
  const { drawImage } = pngCanvas(TALL_PNG);
  vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 160, height: 80, close: vi.fn() } as unknown as ImageBitmap);
  const id = await importImage(broken);
  expect(drawImage).toHaveBeenCalledOnce();
  expect(getAsset(id)).toMatchObject({ mime: "image/png" });
  vi.mocked(createImageBitmap).mockResolvedValueOnce({ width: 80, height: 80, close: vi.fn() } as unknown as ImageBitmap);
  await expect(importImage(broken)).rejects.toThrow(/dimensions do not match/);
});
it("a drop on an empty image slot fills that slot (one undo step); elsewhere, or on a locked slot, it adds images", async () => {
  const r=commit([{op:"add",slide:0,element:{type:"group",name:"card",children:[
    {type:"shape",name:"panel",x:0,y:0,w:600,h:400},{type:"image",name:"photo",x:100,y:100,w:200,h:200,radius:8},
  ]}}]);
  if(!r.ok) throw new Error(r.message);
  const photo=()=>(getState().deck.slides[0].elements[0] as import("../core/model").GroupEl).children[1];
  await insertImages(async()=>[WIDE_PNG,WIDE_PNG],{x:150,y:150});
  expect(photo()).toMatchObject({name:"photo",assetId:expect.stringMatching(/^img_/),x:100,w:200,radius:8});
  expect(getState().deck.slides[0].elements).toHaveLength(1);
  undo(); expect(photo()).not.toHaveProperty("assetId");
  await insertImages(async()=>[WIDE_PNG],{x:500,y:350});
  expect(getState().deck.slides[0].elements).toHaveLength(2);
  undo();
  commit([{op:"update",target:"card",props:{locked:true}}]);
  await insertImages(async()=>[WIDE_PNG],{x:150,y:150});
  expect(photo()).not.toHaveProperty("assetId");
  expect(getState().deck.slides[0].elements).toHaveLength(2);
});
