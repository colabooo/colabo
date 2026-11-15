import { describe, expect, it } from "vitest";
import { applyOps } from "../core/ops";
import { newDeck, type Deck } from "../core/model";
import { copy, copyOps, pasteOps, zOrderOps } from "./clipboard";

function deck(): Deck {
  const r = applyOps(newDeck(), [
    { op: "addSlide" },
    { op: "add", slide: 0, element: { type: "text", name: "title", x: 10, y: 20, w: 300, h: 80 } },
    { op: "add", slide: 0, element: { type: "shape", name: "box", x: 50, y: 60, w: 100, h: 100 } },
  ]);
  if (!r.ok) throw new Error(r.message);
  const r2 = applyOps(r.deck, [
    { op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade" }] },
  ]);
  if (!r2.ok) throw new Error(r2.message);
  return r2.deck;
}

describe("clipboard", () => {
  it("paste on the same slide moves +16 and renames", () => {
    const d = deck();
    const s0 = d.slides[0];
    copy(s0, [s0.elements[0].id]);
    const ops = pasteOps(s0);
    expect(ops).toEqual([{ op: "add", slide: s0.id, element: expect.objectContaining({ name: "title-2", x: 26, y: 36 }) }]);
    expect(JSON.stringify(ops)).not.toContain(s0.elements[0].id);
    const r = applyOps(d, ops);
    expect(r.ok && r.deck.slides[0].animations).toHaveLength(1); // the copy's animation is not copied
  });

  it("paste on another slide keeps name and position (a morph pair)", () => {
    const d = deck();
    copy(d.slides[0], [d.slides[0].elements[0].id]);
    const ops = pasteOps(d.slides[1]);
    expect(ops).toEqual([{ op: "add", slide: d.slides[1].id, element: expect.objectContaining({ name: "title", x: 10, y: 20 }) }]);
    expect(applyOps(d, ops).ok).toBe(true);
  });

  it("pastes the serialized payload from the clipboard data", () => {
    const d = deck();
    const payload = copy(d.slides[0], [d.slides[0].elements[1].id])!;
    copy(d.slides[0], [d.slides[0].elements[0].id]); // in-memory copy now differs
    expect(pasteOps(d.slides[1], payload)).toEqual([
      { op: "add", slide: d.slides[1].id, element: expect.objectContaining({ name: "box", x: 50, y: 60 }) },
    ]);
    expect(copy(d.slides[0], ["nope"])).toBeNull();
  });

  it("repeated same-slide paste cascades; paste after cut lands in place first", () => {
    const d = deck();
    const s0 = d.slides[0];
    copy(s0, [s0.elements[0].id]);
    expect(pasteOps(s0)[0].element).toMatchObject({ x: 26, y: 36 });
    expect(pasteOps(s0)[0].element).toMatchObject({ x: 42, y: 52 });
    copy(s0, [s0.elements[0].id], true);
    expect(pasteOps(s0)[0].element).toMatchObject({ x: 10, y: 20 });
    expect(pasteOps(s0)[0].element).toMatchObject({ x: 26, y: 36 });
  });

  it("falls back to the in-memory copy when the payload is not ours or is malformed", () => {
    const d = deck();
    copy(d.slides[0], [d.slides[0].elements[0].id]);
    expect(pasteOps(d.slides[1], "{not json")[0].element).toMatchObject({ name: "title" });
    expect(pasteOps(d.slides[1], "{}")[0].element).toMatchObject({ name: "title" });
    expect(pasteOps(d.slides[1], '{"elements":5}')[0].element).toMatchObject({ name: "title" });
  });

  it("copyOps names each copy uniquely within one batch", () => {
    const d = deck();
    const s0 = d.slides[0];
    const els = [s0.elements[0], s0.elements[0]];
    const names = copyOps(s0, els, 16, 16).map((o) => o.element.name);
    expect(names).toEqual(["title-2", "title-3"]);
  });
});

describe("zOrderOps", () => {
  const els = ["a", "b", "c", "d"].map((id) => ({ id }));
  const run = (ids: string[], dir: Parameters<typeof zOrderOps>[2]) => {
    const order = els.map((e) => e.id);
    for (const o of zOrderOps(els, ids, dir)) order.splice(o.index, 0, ...order.splice(order.indexOf(o.target), 1));
    return order.join("");
  };
  it("forward / backward one step", () => {
    expect(run(["b"], "forward")).toBe("acbd");
    expect(run(["b", "c"], "forward")).toBe("adbc");
    expect(run(["c"], "backward")).toBe("acbd");
    expect(run(["d"], "forward")).toBe("abcd");
  });
  it("to front / back", () => {
    expect(run(["a", "c"], "front")).toBe("bdac");
    expect(run(["b", "d"], "back")).toBe("bdac");
  });
  it("no ops when nothing changes", () => expect(zOrderOps(els, ["a"], "back")).toEqual([]));

  it("copies a group with its subtree; a copied child goes back into its group", () => {
    const r = applyOps(deck(), [{ op: "group", slide: 0, targets: ["title", "box"], name: "g" }]);
    if (!r.ok) throw new Error(r.message);
    const s0 = r.deck.slides[0];
    const g = s0.elements[0];
    if (g.type !== "group") throw new Error("not a group");
    const dup = applyOps(r.deck, copyOps(s0, [g], 16, 16));
    if (!dup.ok) throw new Error(dup.message);
    const copyG = dup.deck.slides[0].elements[1];
    if (copyG.type !== "group") throw new Error("not a group");
    expect(copyG).toMatchObject({ name: "g-2", x: g.x + 16, y: g.y + 16 });
    expect(copyG.children.map((c) => [c.name, c.x])).toEqual([["title-2", 26], ["box-2", 66]]);
    const child = applyOps(r.deck, copyOps(s0, [g.children[1]], 16, 16));
    if (!child.ok) throw new Error(child.message);
    const g2 = child.deck.slides[0].elements[0];
    expect(g2.type === "group" && g2.children.map((c) => c.name)).toEqual(["title", "box", "box-2"]);
  });

  it("names a copied group's children before the next copied root (g(a) with sibling a-2)", () => {
    const r = applyOps(newDeck(), [
      { op: "add", slide: 0, element: { type: "shape", name: "a" } },
      { op: "add", slide: 0, element: { type: "shape", name: "a-2" } },
      { op: "group", slide: 0, targets: ["a"], name: "g" },
    ]);
    if (!r.ok) throw new Error(r.message);
    const s0 = r.deck.slides[0];
    const copied = applyOps(r.deck, copyOps(s0, s0.elements, 16, 16));
    if (!copied.ok) throw new Error(copied.message);
    const names = (els: { name: string; type: string; children?: unknown }[]): unknown[] =>
      els.map((e) => (e.type === "group" ? { [e.name]: names(e.children as never) } : e.name));
    expect(names(copied.deck.slides[0].elements)).toEqual([{ g: ["a"] }, "a-2", { "g-2": ["a-3"] }, "a-4"]);
  });
});
