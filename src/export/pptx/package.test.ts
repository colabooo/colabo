import { describe, it, expect } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { newDeck, newSlide, type Deck } from "../../core/model";
import { exportPptx } from "./package";

function parts(deck: Deck) {
  const files = unzipSync(exportPptx(deck));
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strFromU8(v)]));
}

const attrs = (xml: string, tag: string, name: string) => [...xml.matchAll(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`, "g"))].map((m) => m[1]);

function relsFor(path: string) {
  const i = path.lastIndexOf("/");
  return `${path.slice(0, i + 1)}_rels/${path.slice(i + 1)}.rels`;
}

function resolve(from: string, target: string) {
  const out = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) seg === ".." ? out.pop() : out.push(seg);
  return out.join("/");
}

function twoSlides(notes: string): Deck {
  const deck = newDeck();
  deck.slides.push({ ...newSlide(), notes });
  return deck;
}

describe("exportPptx package", () => {
  it("puts [Content_Types].xml first", () => {
    expect(Object.keys(unzipSync(exportPptx(newDeck())))[0]).toBe("[Content_Types].xml");
  });

  it("declares a content type for every part and every override exists", () => {
    const p = parts(twoSlides("hi"));
    const ct = p["[Content_Types].xml"];
    const overrides = attrs(ct, "Override", "PartName").map((n) => n.slice(1));
    const xmlParts = Object.keys(p).filter((k) => k.endsWith(".xml") && k !== "[Content_Types].xml");
    expect(overrides.sort()).toEqual(xmlParts.sort());
    expect(attrs(ct, "Default", "Extension").sort()).toEqual(["rels", "xml"]);
  });

  it("every relationship target exists and every non-rels part is reachable", () => {
    const p = parts(twoSlides("hi"));
    const reached = new Set<string>();
    const walk = (src: string) => {
      const rels = p[src === "" ? "_rels/.rels" : relsFor(src)];
      if (!rels) return;
      for (const t of attrs(rels, "Relationship", "Target")) {
        const target = resolve(src === "" ? "x" : src, t);
        expect(p[target], `${src} -> ${t}`).toBeDefined();
        if (!reached.has(target)) {
          reached.add(target);
          walk(target);
        }
      }
    };
    walk("");
    const all = Object.keys(p).filter((k) => !k.endsWith(".rels") && k !== "[Content_Types].xml");
    expect([...reached].sort()).toEqual(all.sort());
  });

  it("has one slide part per slide with the 16:9 slide size", () => {
    const p = parts(twoSlides(""));
    expect(p["ppt/slides/slide1.xml"]).toBeDefined();
    expect(p["ppt/slides/slide2.xml"]).toBeDefined();
    expect(p["ppt/presentation.xml"]).toContain('<p:sldSz cx="12192000" cy="6858000"/>');
    expect(attrs(p["ppt/presentation.xml"], "p:sldId", "id")).toEqual(["256", "257"]);
  });

  it("writes notes parts only for slides that have notes", () => {
    const none = parts(twoSlides(""));
    expect(Object.keys(none).some((k) => k.includes("notes"))).toBe(false);
    expect(none["ppt/presentation.xml"]).not.toContain("notesMasterIdLst");

    const some = parts(twoSlides("say <hi> & bye"));
    expect(some["ppt/notesMasters/notesMaster1.xml"]).toBeDefined();
    expect(some["ppt/theme/theme2.xml"]).toBeDefined();
    expect(some["ppt/notesSlides/notesSlide1.xml"]).toBeUndefined();
    expect(some["ppt/notesSlides/notesSlide2.xml"]).toContain("say &lt;hi&gt; &amp; bye");
    expect(some["ppt/slides/_rels/slide1.xml.rels"]).not.toContain("notesSlide");
    expect(some["ppt/slides/_rels/slide2.xml.rels"]).toContain("../notesSlides/notesSlide2.xml");
  });

  it("drops carriage returns in notes", () => {
    const notes = parts(twoSlides("one\r\ntwo"))["ppt/notesSlides/notesSlide2.xml"];
    expect(notes).not.toContain("\r");
    expect(notes).toContain("<a:t>one</a:t>");
  });

  it("writes theme colours and fonts from the deck theme", () => {
    const deck = newDeck();
    deck.theme.fonts = { heading: "Head Font", body: "Body Font" };
    const theme = parts(deck)["ppt/theme/theme1.xml"];
    expect(theme).toContain('<a:dk1><a:srgbClr val="18181B"/></a:dk1>');
    expect(theme).toContain('<a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>');
    expect(theme).toContain('<a:accent1><a:srgbClr val="2563EB"/></a:accent1>');
    for (const slot of ["dk2", "lt2", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"]) expect(theme).toContain(`<a:${slot}>`);
    expect(theme).toMatch(/<a:majorFont><a:latin typeface="Head Font"\/><a:ea typeface="Head Font"\/><a:cs typeface="Head Font"\/>/);
    expect(theme).toMatch(/<a:minorFont><a:latin typeface="Body Font"\/>/);
    expect(theme).toContain('<a:cs typeface="Body Font"/></a:minorFont>');
  });

  // PowerPoint draws ko-KR text in a theme's script="Hang" font in preference to its a:ea (PowerPoint 2016 on Windows
  // set every +mn-ea/+mj-ea Hangul run in Malgun Gothic even with Pretendard installed), so there is none.
  it("leaves Hangul to the theme's a:ea font, with no script override", () => {
    const theme = parts(newDeck())["ppt/theme/theme1.xml"];
    expect(theme).not.toContain('script="Hang"');
  });

  it("gives a Latin-only bundled theme font Pretendard for Hangul", () => {
    const deck = newDeck();
    deck.theme.fonts = { heading: "Geist", body: "Inter" };
    const theme = parts(deck)["ppt/theme/theme1.xml"];
    expect(theme).toContain('<a:majorFont><a:latin typeface="Geist"/><a:ea typeface="Pretendard"/><a:cs typeface="Geist"/>');
    expect(theme).toContain('<a:minorFont><a:latin typeface="Inter"/><a:ea typeface="Pretendard"/>');
  });

  it("marks only elements paired by a morph transition with !!, on both slides", () => {
    const deck = newDeck();
    const box = (id: string, name: string, x = 0) => ({ id, name, type: "shape" as const, geometry: "rect" as const, x, y: 0, w: 10, h: 10 });
    deck.slides = [
      { ...newSlide(), elements: [box("a", "hero"), box("b", "gone")] },
      { ...newSlide(), elements: [box("c", "hero", 300), box("d", "new")], transition: { effect: "morph", duration: 700 } },
      { ...newSlide(), elements: [box("e", "hero")], transition: { effect: "fade", duration: 300 } },
    ];
    const p = parts(deck);
    const names = (k: number) => attrs(p[`ppt/slides/slide${k}.xml`], "p:cNvPr", "name").slice(1);
    expect(names(1)).toEqual(["!!hero", "gone"]);
    expect(names(2)).toEqual(["!!hero", "new"]);
    expect(names(3)).toEqual(["hero"]);
    expect(p["ppt/slides/slide2.xml"]).toContain("<p159:morph");
  });

  it("marks morph pairs by element, so a duplicate name stays unpaired", () => {
    const deck = newDeck();
    const box = (id: string, name: string) => ({ id, name, type: "shape" as const, geometry: "rect" as const, x: 0, y: 0, w: 10, h: 10 });
    deck.slides = [
      { ...newSlide(), elements: [box("a", "hero")] },
      { ...newSlide(), elements: [box("b", "hero"), box("c", "hero")], transition: { effect: "morph", duration: 700 } },
    ];
    const p = parts(deck);
    expect(attrs(p["ppt/slides/slide1.xml"], "p:cNvPr", "name").slice(1)).toEqual(["!!hero"]);
    expect(attrs(p["ppt/slides/slide2.xml"], "p:cNvPr", "name").slice(1)).toEqual(["!!hero", "hero"]);
  });
});
