import { beforeEach, expect, it, vi } from "vitest";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { clearAssets, getAsset } from "../core/assets";
import { commit, getState, redo, setDeck, setDragging, setScope, setSlide, undo } from "./store";
import { insertImages, importImage, readImagePath } from "./images";
import { invoke } from "@tauri-apps/api/core";
vi.mock("@tauri-apps/api/core", () => ({invoke:vi.fn()}));
beforeEach(() => {
  clearAssets(); setDeck(newDeck(),null); vi.clearAllMocks();
  vi.stubGlobal("createImageBitmap",vi.fn(async()=>({width:160,height:80,close:vi.fn()})));
});
it("checks extension and absolute path before reading; checks magic before decoding", async () => {
  await expect(readImagePath("x.png")).rejects.toThrow("image path must be absolute");
  await expect(readImagePath("/tmp/x.txt")).rejects.toThrow("not an image: /tmp/x.txt");
  expect(invoke).not.toHaveBeenCalled();
  vi.mocked(invoke).mockResolvedValue(WIDE_PNG.buffer);
  await expect(readImagePath("/tmp/x.jpg")).rejects.toThrow("not an image: /tmp/x.jpg");
  expect(createImageBitmap).not.toHaveBeenCalled();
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
  setDragging([target]); release([WIDE_PNG]);
  await expect(replacing).rejects.toThrow(/editing/); setDragging([]);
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
