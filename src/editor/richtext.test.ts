// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { newDeck, type Paragraph } from "../core/model";
import { fromDom, insertSlideNumber } from "./richtext";
import { toDom } from "../render/paragraphDom";

const theme = newDeck().theme;
const html = (s: string) => {
  const root = document.createElement("div");
  root.innerHTML = s;
  return root;
};
const roundTrip = (ps: Paragraph[]) => {
  const root = document.createElement("div");
  root.append(toDom(ps, theme));
  return fromDom(root);
};

describe("rich text DOM round trip", () => {
  it("keeps line height, exact weights and letter spacing", () => {
    const ps: Paragraph[] = [
      { lineHeight: 0.95, runs: [{ text: "Big ", weight: 600, tracking: -20 }, { text: "title", weight: 800 }] },
      { align: "right", lineHeight: 1.5, runs: [{ text: "label", tracking: 60, bold: true }] },
    ];
    expect(roundTrip(ps)).toEqual(ps);
  });

  it("draws a heading run in the theme's weight without storing it", () => {
    const ps: Paragraph[] = [{ runs: [{ text: "Title", font: "heading", size: 56 }] }];
    const t = { ...theme, fonts: { heading: "Geist", headingEa: "Pretendard", body: "Pretendard", headingWeight: 600, headingEaWeight: 800 } };
    const root = document.createElement("div");
    root.append(toDom(ps, t));
    const span = root.querySelector("span")!;
    expect(span.style.fontWeight).toBe("600");
    expect(span.style.fontFamily).toContain("Pretendard@800");
    expect(fromDom(root)).toEqual(ps);
  });

  it("keeps a slide-number field whole (not editable inside, never merged with typed text beside it)", () => {
    const ps: Paragraph[] = [{ runs: [{ text: "Page " }, { text: "3", field: "slideNumber", size: 14 }, { text: " of 9" }] }];
    const root = document.createElement("div");
    root.append(toDom(ps, theme));
    const span = root.querySelector<HTMLElement>("[data-field]")!;
    expect(span.dataset.field).toBe("slideNumber");
    expect(span.contentEditable).toBe("false");
    expect(fromDom(root)).toEqual(ps);
    span.before("x"); // typed right before it, outside any span
    expect(fromDom(root)[0].runs.map((r) => [r.text, r.field])).toEqual([["Page x", undefined], ["3", "slideNumber"], [" of 9", undefined]]);
  });

  it("lets a nearer <b> or font-weight: normal win over an exact weight", () => {
    expect(fromDom(html('<div><span data-weight="300" style="font-weight:300">a<b>b</b><span style="font-weight:normal">c</span></span></div>'))).toEqual([
      { runs: [{ text: "a", weight: 300 }, { text: "b", bold: true }, { text: "c" }] },
    ]);
  });

  it("reads a pasted CSS weight as bold or not, never as an exact weight", () => {
    expect(fromDom(html('<div><span style="font-weight:600">a</span><span style="font-weight:300">b</span></div>'))).toEqual([{ runs: [{ text: "a", bold: true }, { text: "b" }] }]);
  });

  it("keeps a partly bold paragraph and its align", () => {
    const ps: Paragraph[] = [{ align: "center", runs: [{ text: "one " }, { text: "two", bold: true }, { text: " three" }] }];
    expect(roundTrip(ps)).toEqual(ps);
  });

  it("keeps theme tokens, sizes and fonts, and leaves absent keys absent", () => {
    const ps: Paragraph[] = [{ runs: [{ text: "a", color: "accent1", size: 40, font: "Inter" }, { text: "b", color: "#ff0000", italic: true, underline: true }] }];
    const root = document.createElement("div");
    root.append(toDom(ps, theme));
    expect(root.querySelector("span")!.getAttribute("data-color")).toBe("accent1");
    expect(fromDom(root)).toEqual(ps);
  });

  it("keeps empty paragraphs and several lines", () => {
    const ps: Paragraph[] = [{ runs: [{ text: "a" }] }, { runs: [{ text: "", size: 40 }] }, { align: "right", runs: [{ text: "c" }] }];
    expect(roundTrip(ps)).toEqual(ps);
  });

  it("merges adjacent runs with the same style", () => {
    expect(fromDom(html('<div><span data-size="30">a</span><span data-size="30">b</span>c</div>'))).toEqual([
      { runs: [{ text: "ab", size: 30 }, { text: "c" }] },
    ]);
  });

  it("reads bold from <b> around a data span and inside one", () => {
    expect(fromDom(html('<div><b><span data-color="accent1">x</span></b><span data-color="accent1">y<strong>z</strong></span></div>'))).toEqual([
      { runs: [{ text: "x", color: "accent1", bold: true }, { text: "y", color: "accent1" }, { text: "z", color: "accent1", bold: true }] },
    ]);
  });

  it("reads inline styles, nearest ancestor wins", () => {
    expect(fromDom(html('<div><span style="font-weight: 700">a<span style="font-weight: normal">b</span></span><i>c</i><u>d</u></div>'))).toEqual([
      { runs: [{ text: "a", bold: true }, { text: "b" }, { text: "c", italic: true }, { text: "d", underline: true }] },
    ]);
  });

  it("splits on <br> and newlines, ignoring a trailing <br>", () => {
    expect(fromDom(html('<div data-align="center">a<br>b<br></div><div>c\nd</div>'))).toEqual([
      { align: "center", runs: [{ text: "a" }] },
      { align: "center", runs: [{ text: "b" }] },
      { runs: [{ text: "c" }] },
      { runs: [{ text: "d" }] },
    ]);
  });

  it("wraps text typed outside any block, and an empty root is one empty paragraph", () => {
    expect(fromDom(html("hi<div>there</div>"))).toEqual([{ runs: [{ text: "hi" }] }, { runs: [{ text: "there" }] }]);
    expect(fromDom(html(""))).toEqual([{ runs: [{ text: "" }] }]);
  });

  it("keeps childless blocks as empty paragraphs, without extras around nested blocks", () => {
    expect(fromDom(html('<div>a</div><div data-align="center"></div><div><div>b</div><div></div></div>'))).toEqual([
      { runs: [{ text: "a" }] },
      { align: "center", runs: [{ text: "" }] },
      { runs: [{ text: "b" }] },
      { runs: [{ text: "" }] },
    ]);
  });

  it("recovers each of color/size/font from the nearest data-* ancestor", () => {
    expect(fromDom(html('<div><span data-color="accent1" data-font="Inter"><span data-size="40">x</span></span></div>'))).toEqual([
      { runs: [{ text: "x", color: "accent1", font: "Inter", size: 40 }] },
    ]);
  });

  it("falls back to inline styles when no data-* gives the property", () => {
    expect(
      fromDom(html('<div><span data-color="accent1"><span style="color: rgb(255, 0, 0); font-size: 40px; font-family: &quot;Inter&quot;, sans-serif">x</span></span><span style="color: #00ff00">y</span></div>')),
    ).toEqual([{ runs: [{ text: "x", color: "accent1", size: 40, font: "Inter" }, { text: "y", color: "#00ff00" }] }]);
  });
});

import { replaceTextRange } from "./richtext";
it("replaces a cross-paragraph logical range while preserving surrounding run styles", () => {
  const ps: Paragraph[] = [
    { align: "center", runs: [{ text: "bold", bold: true }, { text: "plain" }] },
    { align: "right", runs: [{ text: "tail", italic: true }] },
  ];
  expect(replaceTextRange(ps, theme, 2, 12, "<>&🙂\n한글")).toEqual([
    { align: "center", runs: [{ text: "bo<>&🙂", bold: true }] },
    { align: "center", runs: [{ text: "한글", bold: true }, { text: "il", italic: true }] },
  ]);
  expect(replaceTextRange(ps, theme, 0, 14, "")).toEqual([{ align: "center", runs: [{ text: "", bold: true }] }]);
});
it("text typed right after a slide-number field is plain text in the field's style", () => {
  const ps: Paragraph[] = [{ runs: [{ text: "p. " }, { text: "3", field: "slideNumber", size: 14 }] }];
  expect(replaceTextRange(ps, theme, 4, 4, "!")).toEqual([{ runs: [{ text: "p. " }, { text: "3", field: "slideNumber", size: 14 }, { text: "!", size: 14 }] }]);
});

// The editor's paragraph blocks carry the same line box as SlideView's <p> (largest run), so entering
// edit mode does not make small text jump; the block size never leaks into runs that had none.
describe("toDom paragraph size", () => {
  const blocks = (ps: Paragraph[]) => {
    const root = document.createElement("div");
    root.append(toDom(ps, theme));
    return [...root.children].map((b) => (b as HTMLElement).style.fontSize);
  };

  it("sizes a block to its largest run when every run has a size", () => {
    expect(blocks([{ runs: [{ text: "a", size: 10 }, { text: "b", size: 14 }] }])).toEqual(["14px"]);
  });

  it("leaves the block at the editor's default size when a run has none or the paragraph is empty", () => {
    expect(blocks([{ runs: [{ text: "a" }, { text: "b", size: 8 }] }, { runs: [] }, { runs: [{ text: "" }] }])).toEqual(["", "", ""]);
  });

  it("round-trips without giving the block size to the runs", () => {
    const ps: Paragraph[] = [{ runs: [{ text: "a", size: 10 }, { text: "b", size: 14 }] }, { runs: [{ text: "c" }] }];
    expect(roundTrip(ps)).toEqual(ps);
  });
});

it("puts a slide-number field at the caret of the text being typed in, in the style there", () => {
  const root = document.body.appendChild(document.createElement("div"));
  root.contentEditable = "true";
  root.append(toDom([{ runs: [{ text: "p. ", size: 14, color: "muted" }] }], theme));
  root.focus();
  const text = root.querySelector("span")!.firstChild!;
  getSelection()!.collapse(text, 3);
  expect(insertSlideNumber(4)).toBe(true);
  expect(fromDom(root)).toEqual([{ runs: [{ text: "p. ", size: 14, color: "muted" }, { text: "4", size: 14, color: "muted", field: "slideNumber" }] }]);
  root.blur();
  expect(insertSlideNumber(4)).toBe(false); // no caret in a text: nothing to do here
  root.remove();
});
