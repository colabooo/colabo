// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newDeck, resolveColor } from "../core/model";
import * as assets from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { Canvas } from "./Canvas";
import { commit, getState, select, setAi, setDeck, setMode, setPresenting, setScope, setTool, setView } from "./store";
import { newTable } from "../core/table";
import { newChart } from "../core/chart";
import * as webview from "@tauri-apps/api/webview";
import * as windowApi from "@tauri-apps/api/window";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import * as env from "../env";
import * as images from "./images";

vi.mock("@tauri-apps/api/webview",{spy:true});
vi.mock("@tauri-apps/api/window",{spy:true});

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

it("double-clicking an empty image slot in a group asks for its picture at once, the slot selected inside the group",()=>{
  const choose=vi.spyOn(images,"chooseImages").mockResolvedValue();
  const deck=newDeck();
  deck.slides[0].elements=[{id:"g",name:"g",type:"group",x:10,y:20,w:320,h:200,children:[
    {id:"slot",name:"image",type:"image",fit:"cover",x:10,y:20,w:320,h:160},
    {id:"t",name:"t",type:"text",x:10,y:190,w:320,h:30,paragraphs:[{runs:[{text:"caption"}]}]},
  ]}];
  setDeck(deck,null);mount();
  act(()=>host.querySelector('[data-el-id="slot"]')!.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})));
  expect(choose).toHaveBeenCalledWith(["slot"]);
  expect(getState().selection).toEqual(["slot"]);expect(getState().scope).toBe("g");
  // a text in the group still takes two: enter, then edit
  act(()=>{select([]);setScope(null);});
  act(()=>host.querySelector('[data-el-id="t"]')!.dispatchEvent(new MouseEvent("dblclick",{bubbles:true})));
  expect(getState().selection).toEqual(["t"]);expect(getState().editing).toBeNull();
  expect(choose).toHaveBeenCalledOnce();
});

const nativeDrop = (platform:string, dpr:number, inset=0) => {
  let handler:Parameters<webview.Webview["onDragDropEvent"]>[0];
  vi.spyOn(env,"inTauri").mockReturnValue(true);
  vi.spyOn(navigator,"platform","get").mockReturnValue(platform);
  vi.spyOn(window,"devicePixelRatio","get").mockReturnValue(dpr);
  vi.spyOn(window,"innerHeight","get").mockReturnValue(868);
  const size=vi.fn().mockResolvedValue(new PhysicalSize(1440*dpr,(868+inset)*dpr));
  vi.spyOn(webview,"getCurrentWebview").mockReturnValue({
    onDragDropEvent:vi.fn().mockImplementation(fn=>{handler=fn;return Promise.resolve(()=>{});}),size,
  } as unknown as webview.Webview);
  vi.spyOn(windowApi,"getCurrentWindow").mockReturnValue({scaleFactor:vi.fn().mockResolvedValue(dpr)} as unknown as windowApi.Window);
  const insert=vi.spyOn(images,"insertImagePaths").mockResolvedValue();
  setDeck(newDeck(),null);setMode("single");mount();
  vi.spyOn(host.querySelector(".canvas")!,"getBoundingClientRect").mockReturnValue(new DOMRect(200,44,1000,824));
  act(()=>setView({x:40,y:100,zoom:0.5}));
  const drop=async(x:number,y:number)=>act(async()=>{
    handler({event:"tauri://drag-drop",id:1,payload:{type:"drop",paths:["/tmp/image.png"],position:new PhysicalPosition(x,y)}});
  });
  return {drop,insert,size};
};

it.each([
  ["MacIntel",1,32,865,717],
  ["MacIntel",2,32,865,717],
  ["MacIntel",2,0,865,685],
  ["MacIntel",2,24,865,709],
  ["Win32",1,0,865,685],
  ["Win32",1.25,0,1081.25,856.25],
  ["Win32",2,0,1730,1370],
  ["Linux x86_64",2,0,865,685],
])("places native %s drops at DPR %s and top inset %s using the canvas zoom/pan",async(platform,dpr,inset,x,y)=>{
  const {drop,insert}=nativeDrop(platform,dpr,inset);
  await drop(x,y);
  expect(insert).toHaveBeenCalledExactlyOnceWith(["/tmp/image.png"],{x:1250,y:1082});
});

it("rejects native drops outside the canvas after converting their units and inset",async()=>{
  const {drop,insert}=nativeDrop("MacIntel",2,32);
  await drop(199,400);await drop(1201,400);await drop(865,75);await drop(865,901);
  expect(insert).not.toHaveBeenCalled();
});

it("does not import a native drop in grid mode",async()=>{
  const {drop,insert}=nativeDrop("MacIntel",2,32);
  act(()=>setMode("grid"));await drop(865,717);
  expect(insert).not.toHaveBeenCalled();
});

it("cancels a native drop if its document changes while reading native geometry",async()=>{
  const {drop,insert,size}=nativeDrop("MacIntel",2,32);
  let resolve!:(size:PhysicalSize)=>void;
  size.mockReturnValue(new Promise<PhysicalSize>(done=>{resolve=done;}));
  await drop(865,717);
  act(()=>setDeck(newDeck(),null));
  await act(async()=>resolve(new PhysicalSize(2880,1800)));
  expect(insert).not.toHaveBeenCalled();
});

it("uses the view at drop time if zoom/pan changes while reading native geometry",async()=>{
  const {drop,insert,size}=nativeDrop("MacIntel",2,32);
  let resolve!:(size:PhysicalSize)=>void;
  size.mockReturnValue(new Promise<PhysicalSize>(done=>{resolve=done;}));
  await drop(865,717);
  act(()=>setView({x:0,y:0,zoom:2}));
  await act(async()=>resolve(new PhysicalSize(2880,1800)));
  expect(insert).toHaveBeenCalledExactlyOnceWith(["/tmp/image.png"],{x:1250,y:1082});
});

it("reports native geometry failures without importing at an unverified point",async()=>{
  const {drop,insert,size}=nativeDrop("MacIntel",2,32);
  const error=new Error("native geometry unavailable"), report=vi.spyOn(images,"imageError");
  size.mockRejectedValue(error);await drop(865,717);
  expect(report).toHaveBeenCalledExactlyOnceWith(error);
  expect(insert).not.toHaveBeenCalled();
});

it("keeps DOM file drops in CSS client coordinates",async()=>{
  const {insert}=nativeDrop("MacIntel",2,32);
  const files=[new File([WIDE_PNG],"image.png",{type:"image/png"})];
  const insertFiles=vi.spyOn(images,"insertImageFiles").mockResolvedValue();
  const event=new MouseEvent("drop",{bubbles:true,clientX:865,clientY:685});
  Object.defineProperty(event,"dataTransfer",{value:{files}});
  await act(async()=>{host.querySelector(".canvas")!.dispatchEvent(event);});
  expect(insertFiles).toHaveBeenCalledExactlyOnceWith(files,{x:1250,y:1082});
  expect(insert).not.toHaveBeenCalled();
});

it("zooms around the canvas center and fits the slide without changing the deck", () => {
  setDeck(newDeck(), null); setMode("single"); mount();
  const canvas = host.querySelector(".canvas")!;
  vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(700);
  act(() => setView({x:100,y:100,zoom:0.5}));
  const deck = getState().deck;
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  expect(button("Zoom in")).not.toBeNull(); act(() => button("Zoom in").click());
  expect(getState().view).toEqual({x:-300,y:-150,zoom:1});
  expect(host.querySelector(".zoom-level")?.textContent).toBe("100%");
  act(() => button("Fit to screen").click());
  expect(getState().view.zoom).toBeCloseTo(920 / 1280);
  expect(getState().deck).toBe(deck); expect(getState().dirty).toBe(false);
});

it("keeps Space available to focused buttons while preserving canvas panning", () => {
  setDeck(newDeck(), null); setMode("single"); mount();
  const button = host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!;
  button.focus();
  for (const type of ["keydown", "keyup"]) {
    const event = new KeyboardEvent(type, {key:" ",code:"Space",bubbles:true,cancelable:true});
    act(() => button.dispatchEvent(event)); expect(event.defaultPrevented).toBe(false);
  }
  const down = new KeyboardEvent("keydown", {key:" ",code:"Space",bubbles:true,cancelable:true});
  act(() => document.body.dispatchEvent(down)); expect(down.defaultPrevented).toBe(true);
  expect(host.querySelector('.canvas')?.classList.contains('grab')).toBe(true);
  act(() => window.dispatchEvent(new KeyboardEvent("keyup", {key:" ",code:"Space"})));
});

it("hints on an empty slide until it gets an element, naming a connected agent", () => {
  setDeck(newDeck(), null); setMode("single"); setTool("V"); setAi({ agent: { name: null } }); mount();
  const hint = () => host.querySelector(".empty-hint")?.textContent ?? null;
  expect(hint()).toContain("Add something with the tools below");
  expect(hint()).toContain("colabo install");
  act(() => setAi({ agent: { name: "Claude" } }));
  expect(hint()).toContain("Claude is connected");
  expect(hint()).not.toContain("colabo install");
  act(() => setTool("R")); expect(hint()).toBeNull();
  act(() => setTool("V")); act(() => setMode("grid")); expect(hint()).toBeNull();
  act(() => setMode("single")); expect(hint()).not.toBeNull();
  act(() => setPresenting(true)); expect(hint()).toBeNull();
  act(() => setPresenting(false)); expect(hint()).not.toBeNull();
  act(() => { commit([{ op: "add", slide: 0, element: { type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 } }]); });
  expect(hint()).toBeNull();
  setAi({ agent: { name: null } });
});

it("colours the empty-slide hint with the deck's muted colour", () => {
  const deck = newDeck(); deck.theme.colors.muted = "#123456";
  setDeck(deck, null); setMode("single"); setTool("V"); mount();
  const hint = host.querySelector<HTMLElement>(".empty-hint")!;
  expect(resolveColor(deck.theme, "muted")).toBe("#123456");
  expect(hint.style.color).toMatch(/^(#123456|rgb\(18, 52, 86\))$/);
});

it("offers rotate zones for a shape but none for a table or chart, which PowerPoint cannot rotate",()=>{
  const deck=newDeck();
  deck.slides[0].elements=[
    {id:"shape",name:"shape",type:"shape",geometry:"rect",x:10,y:20,w:320,h:160},
    {...newTable(2,2,400,160),id:"table",name:"table",x:10,y:300},
    {...newChart(),id:"chart",name:"chart",type:"chart",x:600,y:20,w:480,h:320},
  ] as typeof deck.slides[0]["elements"];
  setDeck(deck,null);mount();
  const zones=(id:string)=>{act(()=>select([id]));return host.querySelectorAll(".rotate-zone").length;};
  expect(zones("shape")).toBeGreaterThan(0);
  expect(zones("table")).toBe(0);
  expect(zones("chart")).toBe(0);
});
