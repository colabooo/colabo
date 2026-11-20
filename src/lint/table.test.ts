// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { newTable } from "../core/table";
import { lintDeck } from "./rules";
import { fontWarning } from "../export/fonts";
import { cellTextHeight, measureText } from "./measure";

it("lints cell overflow, contrast against cell fill and cell fonts", () => {
 const d=newDeck();d.theme.fonts.body="Arial"; const t=newTable(1,2,200,80);
 t.cells[0][0]={fill:"text",paragraphs:[{runs:[{text:"Low contrast",color:"text",font:"Rare Table Font"}]}]};
 d.slides[0].elements=[t];
 const ws=lintDeck(d,{overflow:()=>[`${t.id}:0:0`]});
 expect(ws.some((w)=>w.rule==="contrast")).toBe(true);
 expect(ws.some((w)=>w.rule==="text-overflow" && w.message.includes('1,1'))).toBe(true);
 expect(fontWarning(d)).toContain('Rare Table Font');
});
it("measures cell text height synchronously in a cell-styled probe", () => {
 const d=newDeck();d.theme.fonts.body="Arial";
 let probe: HTMLElement | undefined;
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement){probe=this;return {height:43.2,width:0,x:0,y:0,left:0,right:0,top:0,bottom:0,toJSON:()=>{}};});
 expect(cellTextHeight([{runs:[{text:"two"}]},{runs:[{text:"lines",size:24}]}],184,d.theme)).toBe(43.2);
 expect(probe!.style).toMatchObject({width:"184px",fontSize:"18px",lineHeight:"1.2",whiteSpace:"pre-wrap",overflowWrap:"anywhere",wordBreak:"keep-all",fontFamily:"Arial, sans-serif"});
 expect(probe!.textContent).toBe("twolines");
 expect(probe!.isConnected).toBe(true);
 rect.mockRestore();
});
it("measures each cell against its padded spanned box", async () => {
 Object.defineProperty(document,"fonts",{configurable:true,value:{ready:Promise.resolve()}});
 const d=newDeck();const t=newTable(1,2,200,80);t.cells[0][0].paragraphs=[{runs:[{text:"too long"}]}];d.slides[0].elements=[t];
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement){return {height:this.dataset.textFor?100:80,width:100,x:0,y:0,left:0,right:100,top:0,bottom:100,toJSON:()=>{}};});
 expect((await measureText(d.slides[0],d.theme)).overflow).toEqual([`${t.id}:0:0`]);
 rect.mockRestore();
});
it("measures shape text against the box minus the shape text inset; text boxes and line labels use the whole box", async () => {
 Object.defineProperty(document,"fonts",{configurable:true,value:{ready:Promise.resolve()}});
 const d=newDeck(), ps=[{runs:[{text:"label"}]}];
 d.slides[0].elements=[
  {id:"r",name:"r",type:"shape",geometry:"rect",x:0,y:0,w:200,h:100,paragraphs:ps},
  {id:"t",name:"t",type:"text",x:0,y:200,w:200,h:100,paragraphs:ps},
  {id:"l",name:"l",type:"shape",geometry:"line",x:0,y:400,w:200,h:100,paragraphs:ps},
 ];
 // 95px of text: more than 100 − 2 × 4.8 inside the rect, less than the 100px boxes.
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement){return {height:this.dataset.textFor?95:0,width:0,x:0,y:0,left:0,right:0,top:0,bottom:0,toJSON:()=>{}};});
 expect((await measureText(d.slides[0],d.theme)).overflow).toEqual(["r"]);
 rect.mockRestore();
});
