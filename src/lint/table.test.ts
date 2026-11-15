// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { newTable } from "../core/table";
import { lintDeck } from "./rules";
import { fontWarning } from "../export/fonts";
import { measureOverflow } from "./measure";

it("lints cell overflow, contrast against cell fill and cell fonts", () => {
 const d=newDeck();d.theme.fonts.body="Arial"; const t=newTable(1,2,200,80);
 t.cells[0][0]={fill:"text",paragraphs:[{runs:[{text:"Low contrast",color:"text",font:"Rare Table Font"}]}]};
 d.slides[0].elements=[t];
 const ws=lintDeck(d,{overflow:()=>[`${t.id}:0:0`]});
 expect(ws.some((w)=>w.rule==="contrast")).toBe(true);
 expect(ws.some((w)=>w.rule==="text-overflow" && w.message.includes('1,1'))).toBe(true);
 expect(fontWarning(d)).toContain('Rare Table Font');
});
it("measures each cell against its padded spanned box", async () => {
 Object.defineProperty(document,"fonts",{configurable:true,value:{ready:Promise.resolve()}});
 const d=newDeck();const t=newTable(1,2,200,80);t.cells[0][0].paragraphs=[{runs:[{text:"too long"}]}];d.slides[0].elements=[t];
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement){return {height:this.dataset.textFor?100:80,width:100,x:0,y:0,left:0,right:100,top:0,bottom:100,toJSON:()=>{}};});
 expect(await measureOverflow(d.slides[0],d.theme)).toEqual([`${t.id}:0:0`]);
 rect.mockRestore();
});
