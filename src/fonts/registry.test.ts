import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GENERIC_ADVANCES, familyAdvances, runAdvances, textAdvance, runCss, runType, FONTS, SHA256, bundled, cssFamily, faceFor, fontFaceCss, handoffFiles, matchWeight, pptxFace, weightsOf } from "./registry";

const pub = (path: string) => readFileSync(new URL(`../../public${path}`, import.meta.url));

/** The code points of a TrueType file's format-4 cmap subtables. */
function cmap(bytes: Buffer): Set<number> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = new Set<number>();
  let at = 0;
  for (let i = 0; i < dv.getUint16(4); i++) if (bytes.toString("latin1", 12 + 16 * i, 16 + 16 * i) === "cmap") at = dv.getUint32(12 + 16 * i + 8);
  for (let i = 0; i < dv.getUint16(at + 2); i++) {
    const off = at + dv.getUint32(at + 4 + 8 * i + 4);
    if (dv.getUint16(off) !== 4) continue;
    const segs = dv.getUint16(off + 6) / 2, ends = off + 14, starts = ends + 2 * segs + 2;
    for (let k = 0; k < segs; k++) for (let c = dv.getUint16(starts + 2 * k); c <= dv.getUint16(ends + 2 * k) && c < 0xffff; c++) out.add(c);
  }
  return out;
}
describe("partial Hangul families", () => {
  it("cover every KS X 1001 syllable, which the width estimate counts at their own advance", async () => {
    const { ksSyllables } = await import("./registry");
    expect(ksSyllables().size).toBe(2350);
    for (const f of FONTS.filter((x) => x.hangulFallback)) {
      const has = cmap(pub(`/fonts/${f.id}/${f.faces[0].file}`));
      expect([...ksSyllables()].filter((ch) => !has.has(ch.codePointAt(0)!)), f.family).toEqual([]);
    }
  });
});

describe("bundled font files", () => {
  it("are byte-for-byte the files the foundries publish (SHA-256), licences included", () => {
    const onDisk = readdirSync(new URL("../../public/fonts", import.meta.url)).filter((d) => d !== "NOTICE.txt").flatMap((d) =>
      readdirSync(new URL(`../../public/fonts/${d}`, import.meta.url)).map((f) => `/fonts/${d}/${f}`));
    expect(onDisk.sort()).toEqual(Object.keys(SHA256).sort());
    for (const [path, sha] of Object.entries(SHA256)) expect(createHash("sha256").update(pub(path)).digest("hex"), path).toBe(sha);
  });

  it("every face file is shipped, every family has its OFL licence with a copyright line", () => {
    for (const f of FONTS) {
      for (const x of f.faces) for (const file of [x.file, x.web]) if (file) expect(SHA256, `${f.id}/${file}`).toHaveProperty([`/fonts/${f.id}/${file}`]);
      const ofl = pub(`/fonts/${f.id}/OFL.txt`).toString("utf8");
      expect(ofl).toContain("SIL OPEN FONT LICENSE Version 1.1");
      expect(ofl).toMatch(/^Copyright/);
      if (f.rfn) expect(ofl).toContain(`Reserved Font Name`);
    }
  });

  it("are listed with their copyright in the third-party notice", () => {
    const notice = pub("/fonts/NOTICE.txt").toString("utf8");
    for (const f of FONTS) {
      expect(notice).toContain(`${f.family} (fonts/${f.id})`);
      expect(notice).toContain(pub(`/fonts/${f.id}/OFL.txt`).toString("utf8").split("\n")[0].replace(/,$/, "").replace(/ with Reserved.*/, ""));
    }
  });
});

describe("weights and PowerPoint names", () => {
  it("matches weights as CSS does", () => {
    expect(matchWeight(600, [400, 700])).toBe(700);
    expect(matchWeight(500, [400, 700])).toBe(400);
    expect(matchWeight(450, [300, 500, 700])).toBe(500);
    expect(matchWeight(300, [400, 700])).toBe(400);
    expect(matchWeight(800, [400, 700])).toBe(700);
    expect(matchWeight(900, [400])).toBe(400);
  });

  it("names static families for weights other than 400/700, b=1 for the family's bold", () => {
    expect(pptxFace("Pretendard", 400)).toEqual({ typeface: "Pretendard", bold: false });
    expect(pptxFace("Pretendard", 700)).toEqual({ typeface: "Pretendard", bold: true });
    expect(pptxFace("Pretendard", 600)).toEqual({ typeface: "Pretendard SemiBold", bold: false });
    expect(pptxFace("pretendard", 300)).toEqual({ typeface: "Pretendard Light", bold: false });
    expect(pptxFace("Paperlogy", 700)).toEqual({ typeface: "Paperlogy 7 Bold", bold: false });
    expect(pptxFace("Paperlogy", 400)).toEqual({ typeface: "Paperlogy 4 Regular", bold: false });
    expect(pptxFace("MaruBuri", 600)).toEqual({ typeface: "MaruBuri Bold", bold: false }); // CSS draws 600 with the 700 face
    expect(pptxFace("Inter", 300)).toEqual({ typeface: "Inter Light", bold: false });
    // A one-weight family is faked bold by the browser; PowerPoint is asked to do the same.
    expect(pptxFace("Instrument Serif", 700)).toEqual({ typeface: "Instrument Serif", bold: true });
    expect(pptxFace("Black Han Sans", 400)).toEqual({ typeface: "Black Han Sans", bold: false });
    expect(pptxFace("Arial", 700)).toEqual({ typeface: "Arial", bold: true });
    expect(pptxFace("Arial", 500)).toEqual({ typeface: "Arial", bold: false });
  });

  it("picks the italic face when there is one", () => {
    expect(faceFor(bundled("Instrument Serif")!, 400, true).file).toBe("InstrumentSerif-Italic.ttf");
    expect(faceFor(bundled("Inter")!, 400, true).file).toBe("Inter-Regular.ttf");
  });

  it("offers the weights it has files for", () => {
    expect(weightsOf(bundled("Pretendard"))).toEqual([400, 500, 600, 700, 800]);
    expect(weightsOf(bundled("Inter"))).toEqual([300, 400, 500, 600, 700]);
    expect(weightsOf(bundled("Instrument Serif"))).toEqual([400]);
    expect(weightsOf(undefined)).toEqual([400, 700]);
  });
});

describe("CSS", () => {
  it("falls back to Pretendard only for bundled families without Hangul", () => {
    expect(cssFamily("Pretendard")).toBe("Pretendard, sans-serif");
    expect(cssFamily("Inter")).toBe("Inter, Pretendard, sans-serif");
    expect(cssFamily("JetBrains Mono")).toBe("JetBrains Mono, Pretendard, sans-serif");
    // partial Hangul: missing syllables in a Pretendard weight that matches the display stroke
    expect(cssFamily("Black Han Sans")).toBe('"Black Han Sans", "Pretendard@800", Pretendard, sans-serif');
    expect(cssFamily("Arial")).toBe("Arial, sans-serif");
  });

  it("declares a face per file, Pretendard's only pinned (app.css has its variable font)", () => {
    const css = fontFaceCss();
    expect(css).toContain('@font-face{font-family:"Inter";font-weight:600;font-style:normal;font-display:block;src:url("/fonts/inter/Inter-SemiBold.ttf") format("truetype")}');
    expect(css).toContain('src:url("/fonts/maruburi/MaruBuri-Bold.woff2") format("woff2")');
    expect(css).toContain('font-family:"Instrument Serif";font-weight:400;font-style:italic');
    expect(css).not.toContain('font-family:"Pretendard";');
    // Hangul faces pinned to their weight answer every requested weight (runCss)
    expect(css).toContain('@font-face{font-family:"Pretendard@800";font-weight:100 900;font-style:normal;font-display:block;src:url("/fonts/pretendard/Pretendard-ExtraBold.otf") format("opentype")}');
    expect(css).toContain('font-family:"MaruBuri@400";font-weight:100 900');
    expect(css).not.toContain('"Inter@');
    const own = FONTS.filter((f) => f.id !== "pretendard").reduce((n, f) => n + f.faces.filter((x) => x.file || x.web).length, 0);
    const pins = FONTS.filter((f) => f.hangul > 0).reduce((n, f) => n + f.faces.filter((x) => (x.file || x.web) && !x.italic).length, 0);
    expect(css.split("@font-face").length - 1).toBe(own + pins);
  });
});

it("hands off the used faces' files and licences, and names the ones it has none for", () => {
  expect(handoffFiles([{ font: "Pretendard", weight: 400 }, { font: "Pretendard", weight: 700 }, { font: "Pretendard", weight: 900 }, { font: "MaruBuri", weight: 400 }, { font: "Arial", weight: 400 }])).toEqual({
    files: ["/fonts/pretendard/OFL.txt", "/fonts/pretendard/Pretendard-Bold.otf", "/fonts/pretendard/Pretendard-Regular.otf"],
    missing: ["MaruBuri Regular", "Pretendard Black"],
  });
});

describe("theme fonts on runs", () => {
  const noir = { colors: {}, fonts: { heading: "Geist", headingEa: "Pretendard", body: "Pretendard", mono: "JetBrains Mono", headingWeight: 600, headingEaWeight: 800 } };
  const plain = { colors: {}, fonts: { heading: "Pretendard", body: "Pretendard" } };
  it("resolves heading and mono tokens with the theme's weights, a run's own weight winning", () => {
    expect(runType({ text: "", font: "heading" }, noir)).toEqual({ font: "Geist", weight: 600, ea: "Pretendard", eaWeight: 800 });
    expect(runType({ text: "", font: "heading", weight: 400 }, noir)).toEqual({ font: "Geist", weight: 400, ea: "Pretendard", eaWeight: 400 });
    expect(runType({ text: "", font: "heading", bold: true }, noir)).toMatchObject({ weight: 700, eaWeight: 700 });
    expect(runType({ text: "", font: "heading" }, plain)).toEqual({ font: "Pretendard", weight: 700, ea: "Pretendard", eaWeight: 700 });
    expect(runType({ text: "", font: "mono", weight: 500 }, noir)).toEqual({ font: "JetBrains Mono", weight: 500, ea: "Pretendard", eaWeight: 500 });
    expect(runType({ text: "", font: "mono" }, plain)).toMatchObject({ font: "Pretendard", weight: 400 });
    expect(runType({ text: "" }, noir)).toEqual({ font: "Pretendard", weight: 400, ea: "Pretendard", eaWeight: 400 });
  });
  it("sets a heading below the theme's headingMin in the body family, heavy (display-only faces)", () => {
    const cobalt = { colors: {}, fonts: { heading: "Black Han Sans", body: "Pretendard", headingWeight: 400, headingMin: 56 } };
    expect(runType({ text: "", font: "heading", size: 56 }, cobalt)).toEqual({ font: "Black Han Sans", weight: 400, ea: "Black Han Sans", eaWeight: 400 });
    expect(runType({ text: "", font: "heading", size: 48 }, cobalt)).toEqual({ font: "Pretendard", weight: 800, ea: "Pretendard", eaWeight: 800 });
    expect(runType({ text: "", font: "heading" }, cobalt)).toMatchObject({ font: "Pretendard", weight: 800 }); // no size: small
    expect(runType({ text: "", font: "heading", size: 32, weight: 600 }, cobalt)).toMatchObject({ font: "Pretendard", weight: 600 });
    expect(runType({ text: "", font: "heading", size: 20 }, noir)).toMatchObject({ font: "Geist", weight: 600 }); // no headingMin
    expect(pptxFace("Pretendard", 800)).toEqual({ typeface: "Pretendard ExtraBold", bold: false });
  });
  it("draws a heading's Hangul in its own pinned weight", () => {
    expect(runCss({ text: "", font: "heading" }, noir)).toBe('"Geist", "Pretendard@800", Pretendard, sans-serif');
    expect(runCss({ text: "", font: "heading", weight: 700 }, noir)).toBe("Geist, Pretendard, sans-serif");
    expect(runCss({ text: "", font: "heading" }, plain)).toBe("Pretendard, sans-serif");
    expect(runCss({ text: "", font: "Inter" }, plain)).toBe("Inter, Pretendard, sans-serif");
    // no static file for that weight: same weight as the Latin
    expect(runCss({ text: "", font: "heading" }, { ...noir, fonts: { ...noir.fonts, headingEaWeight: 900 } })).toBe("Geist, Pretendard, sans-serif");
  });
});

describe("text-width estimate", () => {
  // Advance sums measured from the font files (scripts/font-advances.py, fontTools hmtx); Hangul a Latin-only face lacks
  // is drawn in Pretendard, whose syllables all take the same advance.
  const measured = JSON.parse(readFileSync(new URL("./advances.measured.json", import.meta.url), "utf8")) as {
    families: Record<string, Record<string, number>>; samples: Record<string, Record<string, number> & { missing: string[] }> };
  it("keeps each family's measured class advances", () => {
    for (const f of FONTS) {
      const { hangul, ...latin } = measured.families[f.id];
      expect(f.advances, f.id).toMatchObject(latin);
      expect(f.advances.hangul, f.id).toBe(hangul);
    }
  });
  it("is close to the measured width of every face, never more than 4% short", () => {
    const pretendardHangul = measured.families.pretendard.hangul;
    for (const [face, samples] of Object.entries(measured.samples)) {
      const f = FONTS.find((x) => x.id === face.split("/")[0])!;
      const a = familyAdvances(f.family);
      for (const [s, w] of Object.entries(samples)) {
        if (s === "missing") continue;
        const real = (w as number) + [...s].filter((c) => samples.missing.includes(c)).length * pretendardHangul;
        const est = textAdvance(s, a);
        expect(est, `${face} "${s}"`).toBeGreaterThanOrEqual(real * 0.96);
        expect(est, `${face} "${s}"`).toBeLessThanOrEqual(real * 1.2 + 0.3);
      }
    }
  });
  it("counts the plain theme's ASCII at the font's own advances, its tracking in each character", () => {
    const ascii = (measured as unknown as { ascii: Record<string, number[]> }).ascii;
    expect(bundled("Pretendard")!.ascii).toEqual({ 400: ascii["pretendard/Pretendard-Regular.otf"], 600: ascii["pretendard/Pretendard-SemiBold.otf"] });
    const plain = { colors: {}, fonts: { heading: "Pretendard", body: "Pretendard", headingWeight: 600 } };
    for (const [face, weight] of [["pretendard/Pretendard-Regular.otf", 400], ["pretendard/Pretendard-SemiBold.otf", 600]] as const)
      for (const s of ["Revenue grew in the third quarter", "Define the problem", "MARKET SHARE", "Total 2,481"])
        expect(textAdvance(s, runAdvances({ text: "", weight }, plain)), `${face} "${s}"`).toBeCloseTo(measured.samples[face][s], 2);
    // "Help us" in SemiBold, from the file's units (2048 an em): H 1464, e 1162, l 500, p 1226, space 486, u 1192, s 1074.
    const help = (1464 + 1162 + 500 + 1226 + 486 + 1192 + 1074) / 2048;
    expect(textAdvance("Help us", runAdvances({ text: "", font: "heading" }, plain))).toBeCloseTo(help, 3);
    // The heading's tracking (−10: 0.01 em) narrows every character, as the renderer's letter-spacing does.
    expect(textAdvance("Help us", runAdvances({ text: "", font: "heading", tracking: -10 }, plain))).toBeCloseTo(help - 7 * 0.01, 3);
    // Hangul and other weights keep the estimate.
    expect(textAdvance("가 나", runAdvances({ text: "", weight: 600 }, plain))).toBeCloseTo(2 * 0.864 + 0.2373, 3);
    expect(runAdvances({ text: "", weight: 700 }, plain).ascii).toBeUndefined();
  });
  it("follows the run's theme face: Latin from the heading or body family, Hangul from its own", () => {
    const paper = { colors: {}, fonts: { heading: "Instrument Serif", headingEa: "MaruBuri", body: "Pretendard", headingWeight: 400 } };
    expect(runAdvances({ text: "", font: "heading", size: 48 }, paper)).toMatchObject({ upper: 0.483, hangul: 0.97 });
    expect(runAdvances({ text: "" }, paper)).toMatchObject({ upper: 0.683, hangul: 0.864 });
    // Black Han Sans draws KS X 1001's syllables itself (0.831); the rest are Pretendard 800, the wider of the two (r4,
    // C13: the wider for every syllable laid a one-line section title out as two)
    const cobalt = { colors: {}, fonts: { heading: "Black Han Sans", body: "Pretendard", headingWeight: 400, headingMin: 56 } };
    const bhs = runAdvances({ text: "", font: "heading", size: 96 }, cobalt);
    expect(bhs).toMatchObject({ upper: 0.696, hangul: 0.831, rare: 0.864 });
    expect(textAdvance("루트온과 시작하는 방법", bhs)).toBeCloseTo(10 * 0.831 + 2 * 0.3);
    expect(textAdvance("똠", bhs)).toBeCloseTo(0.864); // not in KS X 1001
    expect(runAdvances({ text: "", font: "heading", size: 40 }, cobalt).upper).toBe(0.683); // below headingMin: Pretendard
    expect(runAdvances({ text: "", font: "Comic Sans" }, paper)).toBe(GENERIC_ADVANCES);
    expect(textAdvance("가A1 .a%+", GENERIC_ADVANCES)).toBeCloseTo(0.96 + 0.68 + 0.7 + 0.28 + 0.34 + 0.56 * 3);
  });
});
