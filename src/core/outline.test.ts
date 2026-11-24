import { describe, expect, it } from "vitest";
import { newDeck, type Deck, type Paragraph } from "./model";
import { outline, styleLine, viewLine } from "./outline";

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
          animations: [],
          transition: { effect: "none", duration: 0 },
          elements: [
            { id: "e_x", name: "title", type: "text", x: 64, y: 64, w: 1152, h: 120, paragraphs: [p("분기 ", "실적")] },
            { id: "e_y", name: "box-1", type: "shape", geometry: "rect", x: 100.4, y: 199.6, w: 300, h: 150, fill: "accent1", paragraphs: [p("hi")] },
            { id: "e_z", name: "line", type: "shape", geometry: "line", x: 0, y: 0, w: 10, h: 0 },
            { id: "e_m", name: "body", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p("a"), p("b", "c")] },
            { id: "e_l", name: "long", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p(long)] },
            { id: "e_e", name: "empty", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [] },
            { id: "e_s", name: "blank", type: "shape", geometry: "ellipse", x: 0, y: 0, w: 1, h: 1, fill: "#fff", paragraphs: [p("")] },
            { id: "e_d", name: "card", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1, fill: "bg", shadow: { color: "#00000040", blur: 8, x: 0, y: 4 } },
          ],
        },
        { id: "s_cd34", background: "#000000", notes: "", elements: [], animations: [], transition: { effect: "none", duration: 0 } },
      ],
    };
    expect(outline(deck)).toBe(
      [
        "Slide 1 [s_ab12] index 0 bg=bg",
        '  text "title" [e_x] (64,64 1152×120): 분기 실적',
        '  shape:rect "box-1" [e_y] (100,200 300×150) fill=accent1: hi',
        '  shape:line "line" [e_z] (0,0 10×0)',
        '  text "body" [e_m] (0,0 1×1): a / bc',
        `  text "long" [e_l] (0,0 1×1): ${"가".repeat(80)}…`,
        '  text "empty" [e_e] (0,0 1×1): ""',
        '  shape:ellipse "blank" [e_s] (0,0 1×1) fill=#fff',
        '  shape:rect "card" [e_d] (0,0 1×1) fill=bg shadow=#00000040 0,4 blur 8',
        "Slide 2 [s_cd34] index 1 bg=#000000",
        "  (empty)",
      ].join("\n"),
    );
  });

  it("lists transitions and animations", () => {
    const base = newDeck();
    const deck: Deck = {
      ...base,
      slides: [
        {
          ...base.slides[0],
          id: "s_1",
          transition: { effect: "morph", duration: 700 },
          elements: [
            { id: "e_t", name: "title", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p("hi")] },
            { id: "e_b", name: "box", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1 },
          ],
          animations: [
            { id: "a_1", target: "e_t", kind: "entrance", effect: "fade", trigger: "onClick", delay: 0, duration: 500 },
            { id: "a_2", target: "e_b", kind: "entrance", effect: "fly", from: "bottom", trigger: "afterPrevious", delay: 200, duration: 500 },
            { id: "a_3", target: "e_t", kind: "emphasis", effect: "pulse", trigger: "withPrevious", delay: 0, duration: 800 },
          ],
        },
        { ...base.slides[0], id: "s_2", transition: { effect: "push", duration: 400, from: "right" } },
      ],
    };
    expect(outline(deck)).toBe(
      [
        "Slide 1 [s_1] index 0 bg=bg",
        "  transition: morph 700ms",
        '  text "title" [e_t] (0,0 1×1): hi',
        '  shape:rect "box" [e_b] (0,0 1×1)',
        '  anim 1: "title" entrance fade (onClick, 500ms)',
        '  anim 2: "box" entrance fly from bottom (afterPrevious, +200ms, 500ms)',
        '  anim 3: "title" emphasis pulse (withPrevious, 800ms)',
        "Slide 2 [s_2] index 1 bg=bg",
        "  transition: push 400ms from right",
        "  (empty)",
      ].join("\n"),
    );
  });

  it("indents group children two spaces per level", () => {
    const base = newDeck();
    const box = (id: string, x: number) => ({ id, name: id, type: "shape" as const, geometry: "rect" as const, x, y: 0, w: 10, h: 10 });
    const deck: Deck = {
      ...base,
      slides: [
        {
          ...base.slides[0],
          id: "s_1",
          elements: [
            {
              id: "e_g", name: "cards", type: "group", x: 0, y: 0, w: 30, h: 10,
              children: [box("a", 0), { id: "e_h", name: "inner", type: "group", x: 20, y: 0, w: 10, h: 10, children: [box("b", 20)] }],
            },
            box("c", 50),
          ],
        },
      ],
    };
    expect(outline(deck)).toBe(
      [
        "Slide 1 [s_1] index 0 bg=bg",
        '  group "cards" [e_g] (0,0 30×10)',
        '    shape:rect "a" [a] (0,0 10×10)',
        '    group "inner" [e_h] (20,0 10×10)',
        '      shape:rect "b" [b] (20,0 10×10)',
        '  shape:rect "c" [c] (50,0 10×10)',
      ].join("\n"),
    );
  });

  it("lists only the slides a filter keeps, with their deck numbers", () => {
    const base = newDeck();
    const deck: Deck = { ...base, slides: ["s_1", "s_2", "s_3"].map((id) => ({ ...base.slides[0], id })) };
    expect(outline(deck, (s) => s.id !== "s_2")).toBe(["Slide 1 [s_1] index 0 bg=bg", "  (empty)", "Slide 3 [s_3] index 2 bg=bg", "  (empty)"].join("\n"));
    expect(outline(deck, () => false)).toBe("");
  });

  it("marks locked elements and shows image asset ids", () => {
    const base = newDeck();
    const deck: Deck = {
      ...base,
      slides: [{
        ...base.slides[0],
        id: "s_1",
        elements: [
          { id: "e_i", name: "photo", type: "image", assetId: "a_9f", fit: "cover", x: 0, y: 0, w: 10, h: 10, locked: true },
          { id: "e_t", name: "title", type: "text", x: 0, y: 0, w: 1, h: 1, paragraphs: [p("hi")], locked: false },
          { id: "e_g", name: "g", type: "group", x: 0, y: 0, w: 1, h: 1, locked: true, children: [
            { id: "e_b", name: "b", type: "shape", geometry: "rect", x: 0, y: 0, w: 1, h: 1, locked: true },
          ] },
        ],
      }],
    };
    expect(outline(deck)).toBe(
      [
        "Slide 1 [s_1] index 0 bg=bg",
        '  image "photo" [e_i] (0,0 10×10) locked fit=cover asset=a_9f',
        '  text "title" [e_t] (0,0 1×1): hi',
        '  group "g" [e_g] (0,0 1×1) locked',
        '    shape:rect "b" [e_b] (0,0 1×1) locked',
      ].join("\n"),
    );
  });
});

describe("viewLine", () => {
  const base = newDeck();
  const el = (id: string, name: string) => ({ id, name, type: "text" as const, x: 0, y: 0, w: 1, h: 1, paragraphs: [] });
  const deck: Deck = {
    ...base,
    slides: [
      { ...base.slides[0], id: "s_a" },
      { ...base.slides[0], id: "s_b", elements: [el("e_y", "title"), { id: "e_g", name: "card", type: "group", x: 0, y: 0, w: 1, h: 1, children: [el("e_z", "body")] }] },
    ],
  };

  it("names the slide, the selection and the element being edited", () => {
    expect(viewLine(deck, { slide: 1, selection: ["e_y", "e_z"], editing: "e_z" }))
      .toBe('Viewing: slide 2 [s_b] index 1; selected: "title" [e_y], "body" [e_z]; editing: "body" [e_z]');
  });

  it("omits empty parts and ids it cannot resolve", () => {
    expect(viewLine(deck, { slide: 0, selection: [], editing: null })).toBe("Viewing: slide 1 [s_a] index 0");
    expect(viewLine(deck, { slide: 1, selection: ["gone"], editing: "gone" })).toBe("Viewing: slide 2 [s_b] index 1");
  });
});

describe("styleLine", () => {
  it("names the theme preset and the recipe's layouts, and is empty with neither", () => {
    const d = newDeck();
    expect(styleLine(d, undefined)).toBe("");
    expect(styleLine(d, "ink")).toBe("Style: theme ink");
    d.recipe = "keynote";
    const line = styleLine(d, "noir");
    expect(line).toMatch(/^Style: theme noir; recipe keynote \(conference talks.*; show type scale; themes night\/noir\/daylight\/graphite; ≤ 12 words a slide, aim 6;/);
    expect(line).toContain("open cover/cover-image → premise statement");
    expect(line).toContain("no page numbers or section labels");
    expect(line).toContain("1 slide; at 15–30 s a slide about 15–30 seconds");
    d.minutes = 15;
    expect(styleLine(d, "noir")).toContain("≈ 30–60 slides for 15 minutes");
    d.recipe = "ir";
    expect(styleLine(d, "report")).toContain("recipe ir (earnings releases");
  });
});
