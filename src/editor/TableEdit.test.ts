// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { newDeck, newSlide, type TableEl } from "../core/model";
import { merge, newTable } from "../core/table";
import { Canvas } from "./Canvas";
import { Toolbar } from "./Toolbar";
import { Inspector } from "./Inspector";
import { commit, getState, select, setDeck, setEditing, setSlide, setTableCell, setView, undo } from "./store";
import { startTableResize } from "./TableEdit";
(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>;
const table=()=>getState().deck.slides[0].elements[0] as TableEl;
const editor=()=>document.querySelector<HTMLElement>('[contenteditable]')!;
const edit=(row=0,col=0)=>act(()=>{select([table().id]);setTableCell({id:table().id,row,col,endRow:row,endCol:col});setEditing(table().id);});
const key=(key:string,shiftKey=false)=>act(()=>editor().dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true})));
beforeEach(()=>{
 const d=newDeck(),t=newTable(2,3,300,100);t.id='table';t.cells[0][0].paragraphs=[{runs:[{text:'start'}]}];d.slides[0].elements=[merge(t,0,1,0,2)];d.slides.push(newSlide());setDeck(d,null);
 const host=document.body.appendChild(document.createElement('div'));act(()=>(root=createRoot(host)).render(createElement('div',null,createElement(Canvas),createElement(Toolbar),createElement(Inspector))));
});
afterEach(()=>act(()=>root.unmount()));
it('edits table cells through real DOM, tabs past covered cells, and escapes in two stages',()=>{
 edit(); editor().querySelector('span')!.textContent='saved';key('Tab');
 expect(table().cells[0][0].paragraphs).toEqual([{runs:[{text:'saved'}]}]);
 expect(getState().tableCell).toMatchObject({row:0,col:1});expect(editor().style.fontSize).toBe('18px');
 editor().querySelector('span')!.textContent='merged';key('Tab');expect(getState().tableCell).toMatchObject({row:1,col:0});
 key('Tab',true);expect(getState().tableCell).toMatchObject({row:0,col:1});
 key('Escape');expect(getState().editing).toBe(null);expect(getState().tableCell).not.toBe(null);
 act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(getState().tableCell).toBe(null);expect(getState().selection).toEqual(['table']);
 expect(getState().history.past).toHaveLength(2);
});
it('tabs from the last cell into a new bottom row, keeping typed text as its own undo step',()=>{
 edit(1,2);editor().querySelector('span')!.textContent='last';key('Tab');
 expect(table().rows).toHaveLength(3);expect(table().cells[1][2].paragraphs).toEqual([{runs:[{text:'last'}]}]);
 expect(getState().tableCell).toMatchObject({row:2,col:0});expect(getState().editing).toBe('table');
 expect(getState().history.past).toHaveLength(2);
 act(()=>undo());expect(table().rows).toHaveLength(2);expect(table().cells[1][2].paragraphs[0].runs[0].text).toBe('last');
 edit(0,0);key('Tab',true);expect(getState().tableCell).toMatchObject({row:1,col:2});expect(table().rows).toHaveLength(2);
 act(()=>commit([{op:'update',target:'table',props:{locked:true}}]));
 edit(1,2);key('Tab');expect(table().rows).toHaveLength(2);expect(getState().tableCell).toMatchObject({row:0,col:0});
});
it('preserves pending cell text once when slide or selection changes',()=>{
 edit();editor().querySelector('span')!.textContent='slide';act(()=>setSlide(1));
 expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('slide');expect(getState().history.past).toHaveLength(1);
 act(()=>setSlide(0));edit();editor().querySelector('span')!.textContent='selection';act(()=>select([]));
 expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('selection');expect(getState().history.past).toHaveLength(2);
});
it('previews a boundary resize without history and commits one undo for the gesture',()=>{
 act(()=>setView({zoom:1,x:0,y:0}));
 const g=startTableResize(table(),'columns',0);
 act(()=>{g.move(20,false);g.move(10,false);});expect(table().columns).toEqual([100,100,100]);expect(getState().history.past).toHaveLength(0);
 act(()=>g.end());expect(table().columns).toEqual([130,100,100]);expect(table().w).toBe(330);expect(getState().history.past).toHaveLength(1);
 act(()=>undo());expect(table().w).toBe(300);
});
it('Esc in an Inspector field only blurs it; the cell selection stays',()=>{
 act(()=>{select([table().id]);setTableCell({id:table().id,row:0,col:0,endRow:0,endCol:0});});
 const size=document.querySelector<HTMLInputElement>('[aria-label="Font size"]')!;size.focus();
 act(()=>size.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(document.activeElement).not.toBe(size);expect(getState().tableCell).not.toBe(null);
 act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 expect(getState().tableCell).toBe(null);
});
it('creates the requested centered table and exposes cell styles and structural controls',()=>{
 const button=document.querySelector<HTMLButtonElement>('[aria-label="Insert table"]')!;act(()=>button.click());
 const t=getState().deck.slides[0].elements.at(-1)!;expect(t).toMatchObject({type:'table',x:280,y:240,w:720,h:240});
 act(()=>setTableCell({id:t.id,row:0,col:0,endRow:0,endCol:1}));
 expect(document.querySelector('[aria-label="Cell fill"]')).not.toBe(null);expect(document.querySelector('[aria-label="Font size"]')).not.toBe(null);
 const mergeButton=[...document.querySelectorAll('button')].find((b)=>b.textContent==='Merge cells')!;act(()=>mergeButton.click());
 expect((getState().deck.slides[0].elements.at(-1) as TableEl).cells[0][0].colSpan).toBe(2);
});
it('applies current cell text styles through Inspector without changing other cells',()=>{
 edit();editor().querySelector('span')!.textContent='style me';act(()=>editor().blur());
 act(()=>document.querySelector<HTMLButtonElement>('[aria-label="Bold"]')!.click());
 expect(table().cells[0][0].paragraphs[0].runs[0]).toEqual({text:'style me',bold:true});
 expect(table().cells[1][0].paragraphs).toEqual([]);
 const size=document.querySelector<HTMLInputElement>('[aria-label="Font size"]')!;expect(size.value).toBe('18');
 act(()=>document.querySelector<HTMLButtonElement>('button[aria-label="Cell fill"]')!.click());
 act(()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((o)=>o.textContent==='Accent 1')!.click());
 expect(table().cells[0][0].fill).toBe('accent1');
});
it('uses local pointer deltas for rotated table boundaries at any zoom and cancels with Esc',()=>{
 const d=getState().deck,t=table();t.rotation=90;act(()=>{setDeck(d,null);select([t.id]);setTableCell({id:t.id,row:0,col:0,endRow:0,endCol:0});setView({zoom:0.5,x:120,y:50});});
 const boundary=()=>document.querySelector<HTMLElement>('[aria-label="Column 1 boundary"]')!;
 act(()=>boundary().dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:100,clientY:100,bubbles:true})));
 act(()=>window.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:110,bubbles:true})));
 act(()=>window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})));
 expect(table().columns[0]).toBe(120);expect(getState().history.past).toHaveLength(1);
 const rowBoundary=document.querySelector<HTMLElement>('[aria-label="Row 1 boundary"]')!;
 act(()=>rowBoundary.dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:100,clientY:100,bubbles:true})));
 act(()=>window.dispatchEvent(new PointerEvent('pointermove',{clientX:90,clientY:100,bubbles:true})));
 expect(getState().preview).not.toBe(null);
 act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 act(()=>window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})));
 expect(table().rows[0]).toBe(50);expect(getState().history.past).toHaveLength(1);expect(getState().tableCell).not.toBe(null);expect(getState().preview).toBe(null);
});
it('chooses a range by Shift-click without toggling the table selection',()=>{
 edit();editor().querySelector('span')!.textContent='before range';key('Escape');
 const cell=document.querySelector<HTMLElement>('[data-cell-row="1"][data-cell-col="2"]')!;
 act(()=>cell.dispatchEvent(new PointerEvent('pointerdown',{button:0,shiftKey:true,bubbles:true})));
 expect(getState().tableCell).toMatchObject({row:0,col:0,endRow:1,endCol:2});
 expect(getState().selection).toEqual(['table']);
});

it('does not write discarded cell text into an opened revision with the same ids',()=>{
 edit();editor().querySelector('span')!.textContent='discarded cell draft';
 const replacement=structuredClone(getState().deck);
 (replacement.slides[0].elements[0] as TableEl).cells[0][0].paragraphs=[{runs:[{text:'opened cell revision'}]}];
 act(()=>setDeck(replacement,'/tmp/reopened.colabo'));
 expect(getState().deck).toBe(replacement);expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('opened cell revision');
 expect(getState().dirty).toBe(false);expect(getState().history.past).toHaveLength(0);
});
it('cannot end or overwrite a newer cell editor when a document is replaced',()=>{
 edit();editor().querySelector('span')!.textContent='discarded cell draft';
 const replacement=structuredClone(getState().deck);
 (replacement.slides[0].elements[0] as TableEl).cells[0][0].paragraphs=[{runs:[{text:'new cell edit'}]}];
 act(()=>{setDeck(replacement,'/tmp/reopened.colabo');select(['table']);setTableCell({id:'table',row:0,col:0,endRow:0,endCol:0});setEditing('table');});
 expect(getState().editing).toBe('table');expect(editor().textContent).toBe('new cell edit');
 expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('new cell edit');expect(getState().history.past).toHaveLength(0);
 editor().querySelector('span')!.textContent='new owned cell';act(()=>editor().blur());
 expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('new owned cell');
});
it('keeps pending cell text across unrelated ops before a slide boundary',()=>{
 edit();editor().querySelector('span')!.textContent='keep cell pending';
 act(()=>commit([{op:'add',slide:0,element:{type:'shape'}}]));act(()=>setSlide(1));
 expect(table().cells[0][0].paragraphs[0].runs[0].text).toBe('keep cell pending');expect(getState().history.past).toHaveLength(2);
});
it('abandons a table boundary pressed before a same-id document replacement',()=>{
 act(()=>{select(['table']);setTableCell({id:'table',row:0,col:0,endRow:0,endCol:0});});
 const node=document.querySelector<HTMLElement>('[aria-label="Column 1 boundary"]')!;
 act(()=>node.dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:100,bubbles:true})));
 const next=structuredClone(getState().deck);(next.slides[0].elements[0] as TableEl).columns=[150,100,100];(next.slides[0].elements[0] as TableEl).w=350;
 act(()=>setDeck(next,null));act(()=>window.dispatchEvent(new PointerEvent('pointermove',{clientX:120,bubbles:true})));act(()=>window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})));
 expect(table().columns).toEqual([150,100,100]);expect(getState().history.past).toHaveLength(0);expect(getState().preview).toBeNull();
});
