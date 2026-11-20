// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck } from "../core/model";
import { Canvas } from "./Canvas";
import { commit, getState, select, setDeck, setEditing, setSlide } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deckWithText = (): Deck => {
  const d = newDeck();
  d.slides[0].elements.push({ id: "t", type: "text", name: "t", x: 0, y: 0, w: 200, h: 50, paragraphs: [{ runs: [{ text: "hi" }] }] } as never);
  d.slides.push(newSlide());
  return d;
};
const text = () => getState().deck.slides[0].elements.find((e) => e.id === "t")?.paragraphs;
const editor = () => document.querySelector<HTMLElement>("[contenteditable]")!;

const type = (s: string) => (editor().querySelector("span")!.textContent = s);

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  setDeck(deckWithText(), null);
  const host = document.body.appendChild(document.createElement("div"));
  act(() => (root = createRoot(host)).render(createElement(Canvas)));
  act(() => setEditing("t"));
});
afterEach(() => act(() => root.unmount()));

describe("text editor commit", () => {
  it("commits once on blur, not again on unmount", () => {
    type("hello");
    act(() => editor().blur());
    expect(text()).toEqual([{ runs: [{ text: "hello" }] }]);
    expect(getState().editing).toBe(null);
    expect(getState().history.past.length).toBe(1);
    expect(editor()).toBe(null); // ending the edit unmounted the editor without a second commit
  });

  it("commits once when unmounted without a blur (slide switch)", () => {
    type("bye");
    act(() => setSlide(1));
    expect(text()).toEqual([{ runs: [{ text: "bye" }] }]);
    expect(getState().history.past.length).toBe(1);
  });

  it("drops the edit when the element is gone", () => {
    type("lost");
    const other = newDeck();
    act(() => setDeck(other, null));
    expect(getState().deck).toBe(other);
    expect(getState().history.past.length).toBe(0);
  });
});


it("does not write discarded text into an opened revision with the same ids", () => {
  type("discarded draft");
  const replacement=structuredClone(getState().deck);
  replacement.slides[0].elements[0].paragraphs=[{runs:[{text:"opened revision"}]}];
  act(()=>setDeck(replacement,"/tmp/reopened.colabo"));
  expect(getState().deck).toBe(replacement);
  expect(text()).toEqual([{runs:[{text:"opened revision"}]}]);
  expect(getState().dirty).toBe(false);
  expect(getState().history.past).toHaveLength(0);
});
it("old cleanup cannot end a replacement document's newer editor", () => {
  type("discarded draft");
  const replacement=structuredClone(getState().deck);
  replacement.slides[0].elements[0].paragraphs=[{runs:[{text:"new edit"}]}];
  act(()=>{setDeck(replacement,"/tmp/reopened.colabo");setEditing("t");});
  expect(getState().editing).toBe("t");
  expect(editor().textContent).toBe("new edit");
  expect(text()).toEqual([{runs:[{text:"new edit"}]}]);
  expect(getState().history.past).toHaveLength(0);
  type("new owned draft");act(()=>editor().blur());
  expect(text()).toEqual([{runs:[{text:"new owned draft"}]}]);
});
it("keeps document ownership across unrelated ops and flushes the selected edit", () => {
  type("keep pending");
  act(()=>commit([{op:"add",slide:0,element:{type:"shape"}}]));
  act(()=>{select([]);setEditing(null);});
  expect(text()).toEqual([{runs:[{text:"keep pending"}]}]);
  expect(getState().history.past).toHaveLength(2);
});

it("an edit that drops a style keeps it dropped (the editor commits exactly, r2: agents' paragraphs inherit)", () => {
  act(() => setEditing(null));
  const d = deckWithText();
  (d.slides[0].elements[0] as { paragraphs: unknown }).paragraphs = [{ list: "bullet", runs: [{ text: "굵게", bold: true }] }];
  act(() => setDeck(d, null));
  act(() => setEditing("t"));
  // The user cleared the formatting: plain text, no bold run, no list block.
  editor().innerHTML = "<div>보통</div>";
  act(() => editor().blur());
  const ps = text()!;
  expect(ps.map((p) => p.runs.map((r) => r.text).join(""))).toEqual(["보통"]);
  expect(ps[0].list).toBeUndefined();
  expect(ps[0].runs.some((r) => r.bold || r.weight)).toBe(false);
});
