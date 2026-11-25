// Design system v2 element-model additions: image radius/mask/stroke, empty image slots (and filling them from
// components), per-category chart highlight, slide-number fields.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { putAsset } from "./assets";
import { removeCategory, renameCategory, withKind } from "./chart";
import { decodeComponent, dropUserComponent, encodeComponent, listComponents, putUserComponent, snapshot, userComponents, withText, type Component } from "./components";
import { WIDE_PNG } from "./fixtures/images";
import { newDeck, type ChartEl, type Deck, type GroupEl, type ImageEl, type TextEl } from "./model";
import { applyOps } from "./ops";
import { outline } from "./outline";
import { walk } from "./tree";

function ok(deck: Deck, ops: unknown[]) {
  const r = applyOps(deck, ops);
  if (!r.ok) throw new Error(`op ${r.index}: ${r.message}`);
  return r;
}
const fail = (deck: Deck, ops: unknown[]) => {
  const r = applyOps(deck, ops);
  if (r.ok) throw new Error("expected a failure");
  return r.message;
};
let asset = "";
beforeAll(async () => { asset = await putAsset(WIDE_PNG); });
afterEach(() => { for (const c of userComponents()) dropUserComponent(c.id); });

describe("image radius, mask and stroke", () => {
  it("are optional image fields, validated like a shape's", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "p", assetId: asset, x: 0, y: 0, w: 200, h: 100, radius: 12, stroke: { color: "muted", width: 1 } } },
      { op: "add", slide: 0, element: { type: "image", name: "q", assetId: asset, mask: "ellipse" } }]).deck;
    expect(d.slides[0].elements[0]).toMatchObject({ radius: 12, stroke: { color: "muted", width: 1 } });
    expect(d.slides[0].elements[1]).toMatchObject({ mask: "ellipse" });
    expect(fail(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId: asset, radius: -1 } }])).toMatch(/radius/);
    expect(fail(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId: asset, mask: "arch" } }])).toMatch(/mask/);
    expect(fail(newDeck(), [{ op: "add", slide: 0, element: { type: "image", assetId: asset, stroke: { color: "accent9", width: 1 } } }])).toMatch(/accent9.*not a theme token/);
  });
});

describe("empty image slots", () => {
  it("an image without an asset is an empty slot; update assetId fills it and keeps its box, name and corners", () => {
    let d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "photo", x: 640, y: 0, w: 640, h: 720, radius: 8 } }]).deck;
    const slot = d.slides[0].elements[0] as ImageEl;
    expect(slot.assetId).toBeUndefined();
    expect(slot).toMatchObject({ name: "photo", fit: "cover", x: 640, y: 0, w: 640, h: 720, radius: 8 });
    d = ok(d, [{ op: "update", target: "photo", props: { assetId: asset } }]).deck;
    expect(d.slides[0].elements[0]).toMatchObject({ id: slot.id, assetId: asset, fit: "cover", x: 640, w: 640, h: 720, radius: 8 });
    expect(fail(d, [{ op: "update", target: "photo", props: { assetId: "img_0000000000000000" } }])).toBe("no image asset 'img_0000000000000000'");
  });

  it("the outline marks an empty slot", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "image", name: "photo" } }]).deck;
    expect(outline(d)).toMatch(/image "photo" .* empty slot/);
  });
});

describe("image slots in components", () => {
  const card = (): Component => ({
    id: "my-card", name: "Card", x: 80, y: 120, w: 600, h: 400, elements: [
      { id: "", name: "photo", type: "image", fit: "cover", x: 80, y: 120, w: 300, h: 400, radius: 8 },
      { id: "", name: "caption", type: "text", x: 400, y: 120, w: 280, h: 40, paragraphs: [{ runs: [{ text: "Caption" }] }] },
    ],
  });

  it("insertComponent fills a named slot from an asset, leaves the others empty, and lists them", () => {
    putUserComponent(card());
    putUserComponent({ ...card(), id: "my-pair", name: "Pair", elements: [...card().elements, { id: "", name: "photo-2", type: "image", fit: "cover", x: 700, y: 120, w: 300, h: 400 }] });
    const d = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "my-pair", images: { photo: asset }, text: { caption: "Our team" } }]).deck;
    const g = d.slides[0].elements[0] as GroupEl;
    const photo = walk(g.children).find((n) => n.el.name === "photo")!.el as ImageEl;
    expect(photo).toMatchObject({ assetId: asset, fit: "cover", radius: 8, w: 300, h: 400 });
    expect((walk(g.children).find((n) => n.el.name === "photo-2")!.el as ImageEl).assetId).toBeUndefined();
    expect(listComponents()).toMatch(/mine my-pair "Pair" .*; image slots: photo \(empty\), photo-2 \(empty\)/);
  });

  it("names the valid image slots on a wrong one and refuses an unknown asset", () => {
    putUserComponent(card());
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "my-card", images: { hero: asset } }]))
      .toBe("insertComponent: component 'my-card' has no image slot 'hero'; image slots: photo");
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "quote", images: { photo: asset } }]))
      .toBe("insertComponent: component 'quote' has no image slot 'photo'; image slots: none");
    expect(fail(newDeck(), [{ op: "insertComponent", slide: 0, component: "my-card", images: { photo: "/abs/x.png" } }])).toBe("no image asset '/abs/x.png'");
  });

  it("an inserted empty slot can be filled afterwards", () => {
    putUserComponent(card());
    let d = ok(newDeck(), [{ op: "insertComponent", slide: 0, component: "my-card" }]).deck;
    d = ok(d, [{ op: "update", target: "photo", props: { assetId: asset } }]).deck;
    expect(walk(d.slides[0].elements).find((n) => n.el.name === "photo")!.el).toMatchObject({ assetId: asset });
  });

  it("saving a component with an empty slot writes no asset and reads back the slot", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "group", name: "g", children: [
      { type: "image", name: "photo", x: 0, y: 0, w: 100, h: 100, mask: "ellipse" },
      { type: "image", name: "logo", assetId: asset, x: 120, y: 0, w: 100, h: 50 },
    ] } }]).deck;
    const c = snapshot(d.theme, d.slides[0].elements, "Two", "my-two");
    const back = decodeComponent(encodeComponent(c, () => ({ bytes: WIDE_PNG, mime: "image/png", width: 160, height: 80 })));
    expect(back.assets.map((a) => a.id)).toEqual([asset]);
    expect(back.component.elements.map((e) => [e.name, (e as ImageEl).assetId, (e as ImageEl).mask])).toEqual([["photo", undefined, "ellipse"], ["logo", asset, undefined]]);
  });
});

describe("chart highlight", () => {
  const add = (over: object) => ({ op: "add", slide: 0, element: { type: "chart", name: "c", categories: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "Sales", values: [1, 2, 3, 4] }], ...over } });

  it("names categories (or series) of a bar or line chart; a wrong one lists the valid ones; a pie names its slices (round r7 A10)", () => {
    expect((ok(newDeck(), [add({ highlight: ["Q4"] })]).deck.slides[0].elements[0] as ChartEl).highlight).toEqual(["Q4"]);
    ok(newDeck(), [add({ kind: "line", highlight: ["Q1", "Q3"] })]);
    expect(fail(newDeck(), [add({ highlight: ["Q5"] })])).toBe("new chart element: value: highlight 'Q5' is not a category or a series; categories: Q1, Q2, Q3, Q4; series: Sales");
    expect((ok(newDeck(), [add({ kind: "pie", highlight: ["Q1"] })]).deck.slides[0].elements[0] as ChartEl).highlight).toEqual(["Q1"]);
    expect(fail(newDeck(), [add({ kind: "pie", highlight: ["Sales"] })])).toMatch(/a pie's highlight names its categories/);
  });

  it("editing helpers keep it pointing at the same categories", () => {
    const c = { id: "c", name: "c", type: "chart", kind: "bar", x: 0, y: 0, w: 400, h: 300, categories: ["Q1", "Q2", "Q3"], series: [{ name: "s", values: [1, 2, 3] }], highlight: ["Q3"] } as ChartEl;
    expect(renameCategory(c, 2, "Q3 (est.)")).toMatchObject({ highlight: ["Q3 (est.)"] });
    expect(renameCategory(c, 0, "First")).not.toHaveProperty("highlight");
    expect(removeCategory(c, 2)).toMatchObject({ highlight: null });
    expect(removeCategory(c, 0)).not.toHaveProperty("highlight");
    expect(withKind(c, "pie")).toMatchObject({ highlight: null });
    expect(withKind(c, "line")).not.toHaveProperty("highlight");
  });
});

describe("slide-number fields", () => {
  const numberOf = (d: Deck, slide: number) => (walk(d.slides[slide].elements).find((n) => n.el.name === "page")!.el as TextEl).paragraphs[0].runs.map((r) => r.text).join("");
  const page = { op: "add", slide: 0, element: { type: "text", name: "page", paragraphs: [{ runs: [{ text: "Page " }, { text: "", field: "slideNumber" }] }] } };

  it("a field run's text is its slide's number, kept up to date by duplicate, move and delete", () => {
    let d = ok(newDeck(), [{ op: "addSlide", index: 0 }, { ...page, slide: 1 }]).deck;
    expect(numberOf(d, 1)).toBe("Page 2");
    d = ok(d, [{ op: "duplicateSlide", slide: 1 }, { op: "addSlide", index: 0 }]).deck; // slides: new, blank, page, page-copy
    expect([numberOf(d, 2), numberOf(d, 3)]).toEqual(["Page 3", "Page 4"]);
    d = ok(d, [{ op: "moveSlide", slide: 3, index: 0 }]).deck;
    expect([numberOf(d, 0), numberOf(d, 3)]).toEqual(["Page 1", "Page 4"]);
    d = ok(d, [{ op: "deleteSlide", slide: 1 }]).deck;
    expect([numberOf(d, 0), numberOf(d, 2)]).toEqual(["Page 1", "Page 3"]);
    expect((d.slides[2].elements[0] as TextEl).paragraphs[0].runs[1]).toEqual({ text: "3", field: "slideNumber" });
  });

  it("leaves slides without fields shared (copy on write)", () => {
    const d = ok(newDeck(), [{ op: "addSlide" }, { ...page, slide: 1 }]).deck;
    const after = ok(d, [{ op: "addSlide", index: 0 }]).deck;
    expect(after.slides[1]).toBe(d.slides[0]);
    expect(after.slides[2]).not.toBe(d.slides[1]);
    expect(numberOf(after, 2)).toBe("Page 3");
  });

  it("works in shapes and table cells; filling a slot with text does not carry the field", () => {
    const d = ok(newDeck(), [{ op: "add", slide: 0, element: { type: "shape", name: "s", paragraphs: [{ runs: [{ text: "x", field: "slideNumber" }] }] } }]).deck;
    expect(d.slides[0].elements[0].paragraphs![0].runs[0].text).toBe("1");
    expect(withText([{ runs: [{ text: "1", field: "slideNumber", size: 14 }] }], "Source")).toEqual([{ runs: [{ text: "Source", size: 14 }] }]);
    expect(fail(newDeck(), [{ ...page, element: { type: "text", paragraphs: [{ runs: [{ text: "", field: "total" }] }] } }])).toMatch(/field/);
  });

  it("the outline shows a field as such", () => {
    expect(outline(ok(newDeck(), [page]).deck)).toContain("Page {slideNumber=1}");
  });
});
