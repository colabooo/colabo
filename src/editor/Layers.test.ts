// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newDeck, newSlide, type Deck, type Element } from "../core/model";
import { prepareBatch } from "../ai/batch";
import { busyError } from "../ai/player";
import { Layers } from "./Layers";
import { Canvas } from "./Canvas";
import { SlideList } from "./SlideList";
import { commit, getState, select, setDeck, beginInteraction, setSlide, undo } from "./store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const box = (id: string): Element => ({ id, name: id, type: "shape", geometry: "rect", x: 0, y: 0, w: 10, h: 10 });
const deck = (): Deck => {
  const d = newDeck();
  d.slides[0].elements = [box("a"), { id: "g", name: "g", type: "group", x: 0, y: 0, w: 10, h: 10, children: [box("b"), box("c")] }, box("d")];
  d.slides.push(newSlide());
  return d;
};
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const row = (name: string) => [...host.querySelectorAll<HTMLElement>(".layer")].find((r) => r.textContent?.replace(/[▾▸]/g, "").trim() === name)!;
const click = (name: string, opts: MouseEventInit = {}) => act(() => row(name).dispatchEvent(new MouseEvent("click", { bubbles: true, ...opts })));
const key = (el: HTMLElement, value: string, opts: KeyboardEventInit = {}) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: value, ...opts })));
const startRename = (name: string) => {
  act(() => row(name).querySelector(".layer-name")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
  return host.querySelector<HTMLInputElement>(".layer input")!;
};
const drag = (el: HTMLElement, type: string) => act(() => {
  vi.spyOn(document, "elementFromPoint").mockReturnValue(el);
  if (type === "dragstart") {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 10, clientY: 10 }));
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 20, clientY: 20 }));
  } else if (type === "drop") {
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 30, clientY: 30 }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
  } else window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));
});
beforeEach(() => {
  localStorage.clear();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  setDeck(deck(), null);
  host = document.body.appendChild(document.createElement("div"));
  act(() => (root = createRoot(host)).render(createElement(Layers)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("layers interactions", () => {
  it("selects, toggles, and ranges within one parent and follows canvas selection into groups", () => {
    click("d");
    click("a", { shiftKey: true });
    expect(getState().selection).toEqual(["d", "g", "a"]);
    click("g", { metaKey: true });
    expect(getState().selection).toEqual(["d", "a"]);
    act(() => select(["b"]));
    expect(row("b").classList.contains("selected")).toBe(true);
    expect(row("b").scrollIntoView).toHaveBeenCalled();
    click("c");
    expect(getState().scope).toBe("g");
    expect(getState().selection).toEqual(["c"]);
    click("a", { metaKey: true });
    expect(getState().scope).toBe(null);
    expect(getState().selection).toEqual(["a"]);
  });

  it("discards asynchronous scrollIntoView results instead of registering them as effect cleanup", () => {
    vi.mocked(HTMLElement.prototype.scrollIntoView).mockImplementation(() => Promise.resolve());
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => select(["d"]));
    expect(() => act(() => root.render(createElement("div")))).not.toThrow();
    expect(errors).not.toHaveBeenCalled();
  });

  it("blocks AI edits during rename, commits once, and supports undo", () => {
    const input = startRename("a");
    expect(busyError(prepareBatch(getState().deck, [{ op: "update", target: "a", props: { name: "other" } }]).steps)).not.toBeNull();
    expect(getState().editing).toBeNull();
    input.value = "renamed";
    key(input, "Enter");
    expect(row("renamed")).toBeDefined();
    expect(getState().history.past).toHaveLength(1);
    expect(getState().interaction).toBeNull();
    expect(document.activeElement).toBe(row("renamed"));
    act(() => undo());
    expect(row("a")).toBeDefined();
  });

  it("shows core duplicate errors below the row and keeps the old name", () => {
    const input = startRename("a");
    input.value = "d";
    key(input, "Enter");
    expect(row("a")).toBeDefined();
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/duplicate|name/i);
    expect(getState().history.past).toHaveLength(0);
  });

  it("cancels rename with Escape without changing the document", () => {
    const input = startRename("a");
    input.value = "discard";
    key(input, "Escape");
    expect(row("a")).toBeDefined();
    expect(getState().history.past).toHaveLength(0);
    expect(getState().interaction).toBeNull();
  });

  it.each(["slide", "deck", "change"])("does not rename stale rows after a %s switch/change", (change) => {
    const input = startRename("a");
    input.value = "stale";
    act(() => {
      if (change === "slide") setSlide(1);
      else if (change === "deck") setDeck(deck(), null); // deliberately reuse element ids
      else commit([{ op: "update", target: "a", props: { name: "fresh" } }]);
      input.blur();
    });
    expect(getState().deck.slides[0].elements[0].name).toBe(change === "change" ? "fresh" : "a");
    expect(host.querySelector(".layer input")).toBeNull();
    expect(getState().interaction).toBeNull();
  });

  it("reorders siblings as one undo step and clears busy state on dragend", () => {
    drag(row("a"), "dragstart");
    expect(getState().interaction?.ids).toEqual(["a"]);
    drag(row("d"), "drop");
    expect(getState().deck.slides[0].elements.map((el) => el.id)).toEqual(["g", "d", "a"]);
    expect(getState().history.past).toHaveLength(1);
    expect(getState().interaction).toBeNull();
    act(() => undo());
    expect(getState().deck.slides[0].elements.map((el) => el.id)).toEqual(["a", "g", "d"]);
    drag(row("a"), "dragstart");
    drag(row("a"), "dragend");
    expect(getState().interaction).toBeNull();
  });

  it.each(["slide", "deck", "change"])("does not drop stale drag rows after a %s switch/change", (change) => {
    const target = row("d");
    drag(row("a"), "dragstart");
    act(() => {
      if (change === "slide") setSlide(1);
      else if (change === "deck") setDeck(deck(), null);
      else commit([{ op: "reorder", target: "d", index: 0 }]);
      drag(target, "drop");
    });
    expect(getState().deck.slides[0].elements.map((el) => el.id)).toEqual(change === "change" ? ["d", "a", "g"] : ["a", "g", "d"]);
    expect(getState().interaction).toBeNull();
  });

  it("never reparents a dragged row", () => {
    act(() => select(["b"]));
    drag(row("b"), "dragstart");
    drag(row("a"), "drop");
    expect(getState().history.past).toHaveLength(0);
    expect(getState().interaction).toBeNull();
  });

  it("leaves a different gesture's busy state intact on cleanup", () => {
    startRename("a");
    act(() => beginInteraction("drag", ["d"]));
    act(() => root.render(createElement("div")));
    expect(getState().interaction?.ids).toEqual(["d"]);
  });

  it("supports keyboard navigation, expansion, rename, and sibling reorder without bubbling canvas keys", () => {
    const bubble = vi.fn();
    window.addEventListener("keydown", bubble);
    const d = row("d");
    act(() => d.focus());
    key(d, "ArrowDown");
    expect(document.activeElement).toBe(row("g"));
    expect(getState().selection).toEqual(["g"]);
    key(row("g"), "ArrowRight");
    expect(row("c")).toBeDefined();
    key(row("g"), "ArrowRight");
    expect(document.activeElement).toBe(row("c"));
    key(row("c"), "ArrowLeft");
    expect(document.activeElement).toBe(row("g"));
    key(row("g"), "ArrowLeft");
    expect(row("c")).toBeUndefined();
    key(row("g"), "F2");
    expect(host.querySelector(".layer input")).not.toBeNull();
    key(host.querySelector("input")!, "Escape");
    key(row("g"), "ArrowUp", { altKey: true });
    expect(getState().deck.slides[0].elements.map((el) => el.id)).toEqual(["a", "d", "g"]);
    expect(bubble).not.toHaveBeenCalled();
    window.removeEventListener("keydown", bubble);
  });

  it("returns disclosure pointer focus to the tree row so navigation and F2 remain available", () => {
    const disclosure = row("g").querySelector("button")!;
    act(() => {
      disclosure.focus(); // Native pointer clicks focus the disclosure before its click handler runs.
      disclosure.click();
    });
    expect(document.activeElement).toBe(row("g"));
    key(document.activeElement as HTMLElement, "ArrowRight");
    expect(document.activeElement).toBe(row("c"));
    key(document.activeElement as HTMLElement, "F2");
    expect(host.querySelector(".layer input")?.getAttribute("aria-label")).toBe("Rename c");
  });

  it("ignores a stale keyboard reorder before React has rendered a replacement deck", () => {
    const old = row("a");
    act(() => {
      setDeck(deck(), null);
      old.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp", altKey: true }));
    });
    expect(getState().deck.slides[0].elements.map((el) => el.id)).toEqual(["a", "g", "d"]);
    expect(getState().history.past).toHaveLength(0);
  });

  it("outlines a hovered child inside a collapsed canvas group", () => {
    act(() => root.render(createElement("div", null, createElement(Layers), createElement(Canvas))));
    act(() => select(["b"]));
    act(() => row("b").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(host.querySelector(".hover-sel")).not.toBeNull();
    expect(getState().hoverTarget).toBe("b");
  });

  it("sets and clears hover on rows, deletion, and unmount", () => {
    act(() => row("a").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(getState().hoverTarget).toBe("a");
    act(() => commit([{ op: "delete", target: "a" }]));
    expect(getState().hoverTarget).toBeNull();
    act(() => row("d").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    act(() => root.render(createElement("div")));
    expect(getState().hoverTarget).toBeNull();
  });

  it("persists the panel tab and connects accessible tabs to their panel", () => {
    act(() => root.render(createElement(SlideList)));
    const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    act(() => tabs()[1].click());
    expect(localStorage.getItem("colabo.leftTab")).toBe("layers");
    expect(host.querySelector('[role="tabpanel"]')?.id).toBe(tabs()[1].getAttribute("aria-controls"));
    act(() => root.render(createElement("div")));
    act(() => root.render(createElement(SlideList)));
    expect(tabs()[1].getAttribute("aria-selected")).toBe("true");
    key(tabs()[1], "ArrowLeft");
    expect(tabs()[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs()[0]);
  });
});

it("abandons a physical press before capture if its document is replaced", () => {
  const node = row("a");
  act(() => node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 10, clientY: 10 })));
  act(() => setDeck(deck(), null));
  act(() => window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 30, clientY: 30 })));
  act(() => window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 })));
  expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled(); expect(getState().history.past).toHaveLength(0);
});
it("cancels a reorder on lost pointer capture", () => {
  const node = row("a"); drag(node, "dragstart");
  act(() => node.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1 })));
  drag(row("d"), "drop");
  expect(getState().history.past).toHaveLength(0); expect(getState().interaction).toBeNull();
});

describe("layer kind icons", () => {
  it("marks each row with its element kind and draws an icon", () => {
    const d = deck();
    d.slides[0].elements.push({ id: "t", name: "t", type: "shape", geometry: "triangle", x: 0, y: 0, w: 10, h: 10 });
    act(() => setDeck(d, null));
    expect(row("a").dataset.kind).toBe("rect");
    expect(row("g").dataset.kind).toBe("group");
    expect(row("t").dataset.kind).toBe("triangle");
    expect(row("a").querySelector("svg.icon")).not.toBeNull();
  });
});

describe("layer lock", () => {
  const lock = (name: string) => row(name).querySelector<HTMLButtonElement>("button.layer-lock")!;
  it("toggles the row's lock as one undo step each, without changing the selection", () => {
    click("d");
    const b = lock("a");
    expect(b.getAttribute("aria-label")).toBe("Lock a");
    expect(b.getAttribute("aria-pressed")).toBe("false");
    act(() => b.click());
    expect(getState().deck.slides[0].elements[0].locked).toBe(true);
    expect(lock("a").getAttribute("aria-pressed")).toBe("true");
    expect(lock("a").title).toBe("Unlock");
    expect(getState().selection).toEqual(["d"]);
    act(() => lock("a").click());
    expect(getState().deck.slides[0].elements[0].locked).toBeUndefined();
    expect(getState().history.past).toHaveLength(2);
    act(() => undo());
    expect(getState().deck.slides[0].elements[0].locked).toBe(true);
  });

  it("keeps keys on the button away from the row and the canvas shortcuts", () => {
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    key(lock("g"), "Enter");
    window.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();
    expect(getState().selection).toEqual([]);
  });

  it("keeps the keyboard in the tree when Delete removes the focused row", () => {
    act(() => row("d").focus());
    act(() => { commit([{ op: "delete", target: "d" }]); });
    expect(document.activeElement).toBe(row("g"));
  });

  it("puts the tab-stop row's lock in the tab order and keeps the others out", () => {
    click("a");
    expect(lock("a").tabIndex).toBe(0);
    expect(lock("d").tabIndex).toBe(-1);
  });
});
