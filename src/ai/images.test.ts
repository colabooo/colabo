import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck } from "../core/model";
import { applyOps } from "../core/ops";
import { prepareImageOps } from "./images";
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
  await expect(prepareImageOps(newDeck(),[{op:"addSlide"},{op:"add",slide:0,element:{type:"image",path:"/tmp/a.jpg"}}])).rejects.toThrow("op[1]: not an image: /tmp/a.jpg");
  expect(createImageBitmap).not.toHaveBeenCalled();
});
it("rejects path replacement on a text target before reading", async()=>{
  await expect(prepareImageOps(newDeck(),[{op:"add",slide:0,element:{type:"text",name:"title"}},{op:"update",target:"title",props:{path:"/tmp/a.png"}}])).rejects.toThrow(/op\[1\].*image/);
  expect(invoke).not.toHaveBeenCalled();
});
