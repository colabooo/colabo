import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { prepareBatch } from "./batch";
import { prepareImageOps as prepareSteps } from "./images";
import { prepareFitOps } from "./fit";
const prepareImageOps=async(deck:ReturnType<typeof newDeck>,ops:unknown[])=>(await prepareSteps(deck,prepareBatch(deck,ops).steps)).map((s)=>s.op);
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn()}));
beforeEach(()=>{
  vi.clearAllMocks(); vi.mocked(invoke).mockResolvedValue(WIDE_PNG.buffer);
  vi.stubGlobal("createImageBitmap",vi.fn(async()=>({width:160,height:80,close:vi.fn()})));
});
it("imports nested adds and replacement paths in one atomic batch", async()=>{
  const ops=await prepareImageOps(newDeck(),[
    {op:"add",slide:0,element:{type:"group",children:[{type:"image",name:"photo",path:"/tmp/a.png"}]}},
    {op:"update",target:"photo",props:{path:"/tmp/b.png",fit:"contain"}},
  ]);
  expect(JSON.stringify(ops)).not.toContain('"path"');
  const r=applyOps(newDeck(),ops); expect(r.ok).toBe(true);
  expect(invoke).toHaveBeenCalledTimes(2);
});
it("rejects extension/magic mismatches before bitmap decoding with the correct op index", async()=>{
  await expect(prepareImageOps(newDeck(),[{op:"addSlide"},{op:"add",slide:0,element:{type:"image",path:"/tmp/a.jpg"}}])).rejects.toThrow("op[1] slide 1: not an image: /tmp/a.jpg");
  expect(createImageBitmap).not.toHaveBeenCalled();
});
it.each(["\\\\server\\share\\x.png", "\\\\?\\C:\\x.png", "\\\\.\\C:\\x.png", "//server/share/x.png", "/\\server\\x.png"])("refuses agent image path %s on a network share or device before reading", async (path)=>{
  await expect(prepareImageOps(newDeck(),[{op:"add",slide:0,element:{type:"image",path}}])).rejects.toThrow("op[0] slide 1: network and device paths are not allowed; use a local absolute path");
  expect(invoke).not.toHaveBeenCalled();
});
it("rejects path replacement on a text target before reading", async()=>{
  await expect(prepareImageOps(newDeck(),[{op:"add",slide:0,element:{type:"text",name:"title"}},{op:"update",target:"title",props:{path:"/tmp/a.png"}}])).rejects.toThrow(/op\[1\].*image/);
  expect(invoke).not.toHaveBeenCalled();
});
it("an update of the image an earlier op adds resolves in the prepared steps, which are validated", async()=>{
  const deck=newDeck();
  const steps=await prepareSteps(deck,prepareBatch(deck,[
    {op:"add",slide:0,element:{type:"image",name:"photo",path:"/tmp/a.png"}},
    {op:"update",target:"photo",props:{fit:"contain"}},
  ]).steps);
  expect(steps.map((s)=>s.error)).toEqual([undefined,undefined]);
  expect(steps[1].targets.map((h)=>h.below[0].name)).toEqual(["photo"]);
  // An op's own error is left in its step; prepareFitOps refuses the batch for it.
  const bad=await prepareSteps(deck,prepareBatch(deck,[{op:"addSlide"},{op:"delete",target:"nope"}]).steps);
  expect(bad[1].error).toBe("no element 'nope'");
  await expect(prepareFitOps(deck,bad)).rejects.toThrow("op[1]: no element 'nope'");
  expect(invoke).toHaveBeenCalledTimes(1);
});
it("imports insertComponent image slot paths and passes asset ids through", async()=>{
  const { putUserComponent, dropUserComponent } = await import("../core/components");
  putUserComponent({ id:"my-card", name:"Card", x:0, y:0, w:200, h:100, elements:[
    { id:"", name:"photo", type:"image", fit:"cover", x:0, y:0, w:100, h:100 },
    { id:"", name:"logo", type:"image", fit:"contain", x:100, y:0, w:100, h:100 },
  ] });
  try {
    const first=await prepareImageOps(newDeck(),[{op:"insertComponent",slide:0,component:"my-card",images:{photo:"/tmp/a.png"}}]);
    const id=(first[0] as {images:Record<string,string>}).images.photo;
    expect(id).toMatch(/^img_[0-9a-f]{16}$/);
    const ops=await prepareImageOps(newDeck(),[{op:"insertComponent",slide:0,component:"my-card",images:{photo:"/tmp/a.png",logo:id}}]);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect((ops[0] as {images:Record<string,string>}).images).toEqual({photo:id,logo:id});
    expect(applyOps(newDeck(),ops).ok).toBe(true);
    await expect(prepareImageOps(newDeck(),[{op:"insertComponent",slide:0,component:"my-card",images:{photo:"relative.png"}}])).rejects.toThrow("op[0] slide 1: image path must be absolute");
  } finally { dropUserComponent("my-card"); }
});
