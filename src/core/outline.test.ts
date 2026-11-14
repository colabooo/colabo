import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Paragraph } from "./model";
import { outline } from "./outline";

const p = (...runs: string[]): Paragraph => ({ runs: runs.map((text) => ({ text })) });

describe("outline", () => {
  it("formats slides and elements", () => {
    const long = "가".repeat(90);
    const deck: Deck = {
      ...newDeck(),
      slides: [
        {
          id: "s_ab12",
          background: "bg",
          notes: "",
          elements: [
            { id: "e_x", name: "title", type: "text", x: 64, y: 64, w: 1152, h: 120, paragraphs: [p("분기 ", "실적")] },
            { id: "e_y", name: "box-1", type: "shape", geometry: "rect", x: 100.4, y: 199.6, w: 300, h: 150, fill: "accent1", paragraphs: [p("hi")] },
            { id: "e_z", name: "line", type: "shape", geometry: "line", x: 0, y: 0, w: 10, h: 0 },
            { id: "e_m", name: "body", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p("a"), p("b", "c")] },
            { id: "e_l", name: "long", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p(long)] },
            { id: "e_e", name: "empty", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [] },
            { id: "e_s", name: "blank", type: "shape", geometry: "ellipse", x: 0, y: 0, w: 1, h: 1, fill: "#fff", paragraphs: [p("")] },
          ],
        },
        { id: "s_cd34", background: "#000000", notes: "", elements: [] },
      ],
    };
    expect(outline(deck)).toBe(
      [
        "Slide 1 [s_ab12] bg=bg",
        '  text "title" [e_x] (64,64 1152×120): 분기 실적',
        '  shape:rect "box-1" [e_y] (100,200 300×150) fill=accent1: hi',
        '  shape:line "line" [e_z] (0,0 10×0)',
        '  text "body" [e_m] (0,0 1×1): a / bc',
        `  text "long" [e_l] (0,0 1×1): ${"가".repeat(80)}…`,
        '  text "empty" [e_e] (0,0 1×1): ""',
        '  shape:ellipse "blank" [e_s] (0,0 1×1) fill=#fff',
        "Slide 2 [s_cd34] bg=#000000",
        "  (empty)",
      ].join("\n"),
    );
  });
});
