// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import * as assets from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { Canvas } from "./Canvas";
import { getState, setDeck } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>;
let host:HTMLDivElement;
afterEach(()=>{act(()=>root?.unmount());host?.remove();vi.restoreAllMocks();});
const mount=()=>{
  host=document.body.appendChild(document.createElement("div"));
  act(()=>(root=createRoot(host)).render(createElement(Canvas)));
};
it("double-clicking a blank shape opens its text editor and commits a label",()=>{
  const deck=newDeck();
  deck.slides[0].elements=[{id:"shape",name:"shape",type:"shape",geometry:"rect",x:10,y:20,w:320,h:160}];
  setDeck(deck,null);mount();
  act(()=>host.querySelector('[data-el-id="shape"]')!.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})));
  expect(getState().editing).toBe("shape");
  const editor=host.querySelector<HTMLElement>("[contenteditable]")!;
  expect(editor).not.toBeNull();editor.textContent="Shape label";
  act(()=>editor.blur());
  expect(getState().deck.slides[0].elements[0].paragraphs).toEqual([{runs:[{text:"Shape label"}]}]);
});
it("double-clicking an image never opens a text editor",async()=>{
  const assetId=await assets.putAsset(WIDE_PNG);
  vi.spyOn(assets,"assetUrl").mockReturnValue("data:image/png;base64,");
  const deck=newDeck();
  deck.slides[0].elements=[{id:"image",name:"image",type:"image",assetId,fit:"contain",crop:{l:0.5,t:0,r:0,b:0},x:10,y:20,w:320,h:160}];
  setDeck(deck,null);mount();
  const content=host.querySelector<HTMLElement>('[data-anim-for="image"]')!;
  expect(content.style.left).toBe("80px");expect(content.style.width).toBe("160px");
  expect(content.querySelector("img")!.style.left).toBe("-100%");
  act(()=>host.querySelector('[data-el-id="image"]')!.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})));
  expect(getState().editing).toBeNull();expect(host.querySelector("[contenteditable]")).toBeNull();
});
