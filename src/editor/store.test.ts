import { beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck } from "../core/model";
import { commit, dropCommit, getState, markSaved, pushHistory, redo, restoreDeck, select, setDeck, setPreview, setPreviewing, setScope, setSlide, setTextHeight, subscribe, undo } from "./store";

const addRect = () => commit([{ op: "add", slide: 0, element: { type: "shape" } }]);

beforeEach(() => setDeck(newDeck(), null));

describe("store", () => {
  it("commit, undo, redo", () => {
    const d0 = getState().deck;
    const r = addRect();
    expect(r.ok).toBe(true);
    const d1 = getState().deck;
    expect(d1.slides[0].elements).toHaveLength(1);
    expect(getState().dirty).toBe(true);
    undo();
    expect(getState().deck).toBe(d0);
    redo();
    expect(getState().deck).toBe(d1);
  });

  it("failed commit leaves state untouched", () => {
    const before = getState();
    const r = commit([{ op: "delete", target: "nope" }]);
    expect(r).toMatchObject({ ok: false, index: 0 });
    expect(getState()).toBe(before);
  });

  it("history:false does not push; pushHistory does", () => {
    const d0 = getState().deck;
    commit([{ op: "addSlide" }], { history: false });
    expect(getState().history.past).toHaveLength(0);
    pushHistory(getState().deck);
    expect(getState().history.past).toHaveLength(1);
    expect(getState().history.past[0]).not.toBe(d0);
  });

  it("prunes selection after delete", () => {
    const r = addRect();
    if (!r.ok) throw new Error();
    select(r.created);
    commit([{ op: "delete", target: r.created[0] }]);
    expect(getState().selection).toEqual([]);
  });

  it("clamps slide after deleteSlide", () => {
    commit([{ op: "addSlide" }]);
    setSlide(1);
    commit([{ op: "deleteSlide", slide: 1 }]);
    expect(getState().slide).toBe(0);
  });

  describe("the viewed slide follows its id", () => {
    const viewSecond = () => {
      commit([{ op: "addSlide" }, { op: "addSlide" }]);
      setSlide(1);
      return getState().deck.slides[1].id;
    };
    const shown = () => getState().deck.slides[getState().slide].id;

    it("addSlide before it", () => {
      const id = viewSecond();
      commit([{ op: "addSlide", index: 0 }]);
      expect(shown()).toBe(id);
    });
    it("moveSlide of it", () => {
      const id = viewSecond();
      commit([{ op: "moveSlide", slide: id, index: 2 }]);
      expect(getState().slide).toBe(2);
      expect(shown()).toBe(id);
    });
    it("deleteSlide of an earlier slide", () => {
      const id = viewSecond();
      commit([{ op: "deleteSlide", slide: 0 }]);
      expect(shown()).toBe(id);
    });
    it("deleting it clamps", () => {
      viewSecond();
      commit([{ op: "deleteSlide", slide: 1 }, { op: "deleteSlide", slide: 1 }]);
      expect(getState().slide).toBe(0);
    });
  });

  it("a change to the viewed slide's elements or animations stops the preview", () => {
    commit([{ op: "addSlide" }, { op: "add", slide: 0, element: { type: "shape", name: "A" } }]);
    setPreviewing(true);
    commit([{ op: "add", slide: 1, element: { type: "shape" } }]);
    commit([{ op: "setTransition", slide: 0, transition: { effect: "fade" } }]);
    expect(getState().previewing).toBe(true);
    commit([{ op: "update", target: "A", props: { x: 5 } }]);
    expect(getState().previewing).toBe(false);
    setPreviewing(true);
    commit([{ op: "setAnimations", slide: 0, animations: [{ target: "A", kind: "entrance", effect: "fade" }] }]);
    expect(getState().previewing).toBe(false);
    setPreviewing(true);
    undo();
    expect(getState().previewing).toBe(false);
  });

  it("notifies subscribers and setDeck resets", () => {
    let n = 0;
    const off = subscribe(() => n++);
    addRect();
    expect(n).toBe(1);
    off();
    setDeck(newDeck(), "/a/b.colabo");
    expect(getState()).toMatchObject({ filePath: "/a/b.colabo", dirty: false, history: { past: [], future: [] } });
  });

  it("undo of addSlide while on that slide clamps slide and prunes selection", () => {
    const r = commit([{ op: "addSlide" }]);
    if (!r.ok) throw new Error();
    setSlide(1);
    const a = commit([{ op: "add", slide: 1, element: { type: "shape" } }]);
    if (!a.ok) throw new Error();
    select(a.created);
    undo();
    undo();
    expect(getState()).toMatchObject({ slide: 0, selection: [] });
  });

  it("markSaved keeps dirty when the deck changed during the write", () => {
    addRect();
    const saving = getState().deck;
    markSaved("/x.colabo", saving);
    expect(getState()).toMatchObject({ dirty: false, filePath: "/x.colabo" });
    addRect();
    const stale = getState().deck;
    addRect();
    markSaved("/x.colabo", stale);
    expect(getState().dirty).toBe(true);
  });

  it("dropCommit undoes without a redo entry, only if nothing came after", () => {
    const d0 = getState().deck;
    addRect();
    const d1 = getState().deck;
    expect(dropCommit(d1)).toBe(true);
    expect(getState().deck).toBe(d0);
    expect(getState().history.future).toHaveLength(0);
    addRect();
    const d2 = getState().deck;
    addRect();
    expect(dropCommit(d2)).toBe(false);
    expect(getState().deck.slides[0].elements).toHaveLength(2);
  });

  it("dropCommit on a clean deck leaves it clean", () => {
    expect(getState().dirty).toBe(false);
    addRect();
    expect(dropCommit(getState().deck)).toBe(true);
    expect(getState().dirty).toBe(false);
  });
});

describe("scrub preview overlay", () => {
  it("clears on setDeck and setSlide", () => {
    setPreview({ e1: { x: 5 } });
    setDeck(newDeck(), null);
    expect(getState().preview).toBeNull();
    commit([{ op: "addSlide" }]);
    setPreview({ e1: { x: 5 } });
    setSlide(1);
    expect(getState().preview).toBeNull();
  });

  it("keeps the entered group while it exists and leaves it when ungrouped", () => {
    commit([
      { op: "add", slide: 0, element: { type: "shape", name: "a" } },
      { op: "add", slide: 0, element: { type: "shape", name: "b" } },
      { op: "group", slide: 0, targets: ["a", "b"], name: "g" },
    ]);
    const g = getState().deck.slides[0].elements[0];
    if (g.type !== "group") throw new Error("not a group");
    setScope(g.id);
    select([g.children[0].id]);
    commit([{ op: "update", target: "a", props: { x: 0 } }]);
    expect(getState()).toMatchObject({ scope: g.id, selection: [g.children[0].id] });
    commit([{ op: "ungroup", target: "g" }]);
    expect(getState()).toMatchObject({ scope: null, selection: [g.children[0].id] });
  });
});

for (const opacity of [0,0.2]) it(`ungroup preserves inherited opacity ${opacity} through undo/redo`,()=>{
 const d=newDeck();d.slides[0].elements=[{id:'outer',name:'outer',type:'group',x:0,y:0,w:100,h:100,opacity,children:[{id:'inner',name:'inner',type:'group',x:0,y:0,w:100,h:100,opacity:0.5,children:[{id:'child',name:'child',type:'shape',geometry:'rect',x:0,y:0,w:100,h:100}]}]}];
 setDeck(d,null);commit([{op:'ungroup',target:'outer'}]);expect(getState().deck.slides[0].elements[0].opacity).toBe(opacity*0.5);
 undo();expect(getState().deck.slides[0].elements[0].opacity).toBe(opacity);redo();expect(getState().deck.slides[0].elements[0].opacity).toBe(opacity*0.5);
 commit([{op:'ungroup',target:'inner'}]);expect(getState().deck.slides[0].elements[0].opacity).toBe(opacity*0.5);
});


it("undo to saved baseline is clean and redo to edited content is dirty", () => {
  addRect(); undo(); expect(getState().dirty).toBe(false);
  redo(); expect(getState().dirty).toBe(true);
  markSaved("/saved.colabo", getState().deck);
  undo(); expect(getState().dirty).toBe(true);
  redo(); expect(getState().dirty).toBe(false);
});

it("restores a draft atomically dirty, without a clean notification or saved baseline", () => {
  addRect(); select([getState().deck.slides[0].elements[0].id]);
  const deck = newDeck(), generation = getState().documentGeneration;
  const dirty: boolean[] = [];
  const off = subscribe(() => dirty.push(getState().dirty));
  restoreDeck(deck, "/original.colabo"); off();
  expect(dirty).toEqual([true]);
  expect(getState()).toMatchObject({deck, filePath:"/original.colabo", dirty:true, documentGeneration:generation+1, selection:[], history:{past:[],future:[]}});
  addRect(); undo(); expect(getState().dirty).toBe(true);
});

it("releases old document images while preserving the new deck and clipboard", async () => {
  const { putAsset, getAsset, assetUrl } = await import("../core/assets");
  const { WIDE_PNG, TALL_PNG, WIDE_GIF } = await import("../core/fixtures/images");
  const { copy, pasteOps } = await import("./clipboard");
  const old = await putAsset(WIDE_PNG), copied = await putAsset(TALL_PNG);
  expect(commit([{op:"add",slide:0,element:{type:"image",assetId:old}},{op:"add",slide:0,element:{type:"image",assetId:copied}}]).ok).toBe(true);
  const slide = getState().deck.slides[0]; copy(slide, [slide.elements[1].id]);
  const oldUrl = assetUrl(old), revoke = vi.spyOn(URL, "revokeObjectURL");
  const nextId = await putAsset(WIDE_GIF);
  const next = newDeck(); next.slides[0].elements = [{id:"next",name:"next",x:0,y:0,w:100,h:100,type:"image",assetId:nextId,fit:"cover"}];
  setDeck(next, "/next.colabo");
  expect(getAsset(old)).toBeUndefined(); expect(revoke).toHaveBeenCalledWith(oldUrl);
  expect(getAsset(nextId)).toBeDefined(); expect(getAsset(copied)).toBeDefined();
  expect(commit(pasteOps(next.slides[0])).ok).toBe(true);
  undo(); redo(); expect(getAsset(copied)).toBeDefined();
  copy(getState().deck.slides[0], [next.slides[0].elements[0].id]);
  restoreDeck(newDeck(), null);
  expect(getAsset(copied)).toBeUndefined();
  revoke.mockRestore();
});
it("grows table rows to fit text in the same undo step as the commit", () => {
  setTextHeight((ps) => ps.some((p) => p.runs.some((r) => r.text)) ? 100 : 20);
  try {
    expect(commit([{op:"add",slide:0,element:{type:"table",w:300,h:120}}]).ok).toBe(true); // 3 rows of 40 fit 20 + 16
    const d1 = getState().deck, t = d1.slides[0].elements[0];
    expect(t).toMatchObject({rows:[40,40,40],h:120});
    const r = commit([{op:"updateCell",target:t.id,row:1,col:2,props:{paragraphs:[{runs:[{text:"tall"}]}]}}]);
    expect(r.ok && r.deck).toBe(getState().deck);
    expect(getState().deck.slides[0].elements[0]).toMatchObject({rows:[40,116,40],h:196});
    commit([{op:"update",target:t.id,props:{rows:[40,40,40]}}]); // a row cannot be set below its text
    expect(getState().deck.slides[0].elements[0]).toMatchObject({rows:[40,116,40]});
    undo(); undo();
    expect(getState().deck).toBe(d1);
  } finally { setTextHeight(null); }
});
