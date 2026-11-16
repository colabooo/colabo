// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newDeck, type Paragraph } from "../core/model";
import { Editable } from "../render/SlideView";
import { onPendingEdit, pendingEdit } from "./pending-edit";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
const onCommit = vi.fn<(id: string, ps: Paragraph[]) => void>();
let owned = true;
const changed = vi.fn();
let off: () => void;
beforeEach(() => {
  owned = true; onCommit.mockClear(); changed.mockClear(); off = onPendingEdit(changed);
  host = document.body.appendChild(document.createElement("div"));
  act(() => (root = createRoot(host)).render(createElement(Editable, { id: "t", ps: [{ runs: [{ text: "hi" }] }], theme: newDeck().theme, onCommit, canCommit: () => owned })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); off(); });
const editor = () => host.querySelector<HTMLElement>("[contenteditable]")!;
const type = (text: string) => act(() => { editor().querySelector("span")!.textContent = text; editor().dispatchEvent(new Event("input", { bubbles: true })); });

it("exposes the open editor's uncommitted text and reports each change", () => {
  expect(pendingEdit()).toBeNull(); // nothing typed yet
  type("hello");
  expect(changed).toHaveBeenCalledOnce();
  expect(pendingEdit()).toEqual({ id: "t", paragraphs: [{ runs: [{ text: "hello" }] }] });
  expect(onCommit).not.toHaveBeenCalled();
});

it("stops exposing text once the edit is committed, and says so", () => {
  type("bye"); changed.mockClear();
  act(() => editor().blur());
  expect(onCommit).toHaveBeenCalledOnce();
  expect(pendingEdit()).toBeNull();
  act(() => root.unmount()); root = createRoot(host);
  expect(changed).toHaveBeenCalledOnce();
});

it("exposes nothing for an editor whose document was replaced", () => {
  type("stale"); owned = false;
  expect(pendingEdit()).toBeNull();
});
