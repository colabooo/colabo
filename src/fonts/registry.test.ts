import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FONTS, SHA256, bundled, cssFamily, faceFor, fontFaceCss, handoffFiles, matchWeight, pptxFace, weightsOf } from "./registry";

const pub = (path: string) => readFileSync(new URL(`../../public${path}`, import.meta.url));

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
    expect(cssFamily("Black Han Sans")).toBe("Black Han Sans, sans-serif");
    expect(cssFamily("Arial")).toBe("Arial, sans-serif");
  });

  it("declares a face per file, never Pretendard (app.css has its variable font)", () => {
    const css = fontFaceCss();
    expect(css).toContain('@font-face{font-family:"Inter";font-weight:600;font-style:normal;font-display:block;src:url("/fonts/inter/Inter-SemiBold.ttf") format("truetype")}');
    expect(css).toContain('src:url("/fonts/maruburi/MaruBuri-Bold.woff2") format("woff2")');
    expect(css).toContain('font-family:"Instrument Serif";font-weight:400;font-style:italic');
    expect(css).not.toContain("Pretendard");
    expect(css.split("@font-face").length - 1).toBe(FONTS.filter((f) => f.id !== "pretendard").reduce((n, f) => n + f.faces.length, 0));
  });
});

it("hands off the used faces' files and licences, and names the ones it has none for", () => {
  expect(handoffFiles([{ font: "Pretendard", weight: 400 }, { font: "Pretendard", weight: 700 }, { font: "Pretendard", weight: 900 }, { font: "MaruBuri", weight: 400 }, { font: "Arial", weight: 400 }])).toEqual({
    files: ["/fonts/pretendard/OFL.txt", "/fonts/pretendard/Pretendard-Bold.otf", "/fonts/pretendard/Pretendard-Regular.otf"],
    missing: ["MaruBuri Regular", "Pretendard Black"],
  });
});
