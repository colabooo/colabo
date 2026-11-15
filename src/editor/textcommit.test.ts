// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newDeck, newSlide, type Deck } from "../core/model";
import { Canvas } from "./Canvas";
import { getState, setDeck, setEditing, setSlide } from "./store";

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
