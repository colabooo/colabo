import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { writePdf, type PdfText } from "./pdf";

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
const fake = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + seed) & 0xff);
const pages = [
  { jpeg: fake(50, 1), width: 2560, height: 1440 },
  { jpeg: fake(73, 9), width: 2560, height: 1440 },
];

it("starts with the PDF 1.4 header and a binary comment", () => {
  const b = writePdf(pages);
  expect(latin1(b.slice(0, 15))).toBe("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  expect(latin1(b).endsWith("%%EOF\n")).toBe(true);
});

it("writes catalog, pages, three objects per page and info", () => {
  const s = latin1(writePdf(pages));
  const objs = [...s.matchAll(/^(\d+) 0 obj/gm)].map((m) => Number(m[1]));
  expect(objs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(s).toMatch(/\/Type \/Pages \/Kids \[3 0 R 6 0 R\] \/Count 2/);
  expect(s).toMatch(/\/Size 10 \/Root 1 0 R \/Info 9 0 R/);
  expect(s).toContain("/MediaBox [0 0 960 540]");
  expect(s).toContain("q 960 0 0 540 0 0 cm /Im0 Do Q");
  expect(s).toContain("/Width 2560 /Height 1440 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode");
});

it("points every xref entry at its object and startxref at the table", () => {
  const s = latin1(writePdf(pages));
  const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
  expect(s.startsWith("xref\n", xref)).toBe(true);
  const rows = s.slice(xref).split("\n").slice(2, 12);
  expect(rows[0]).toBe("0000000000 65535 f ");
  rows.slice(1).forEach((row, i) => {
    expect(row).toMatch(/^\d{10} 00000 n $/);
    expect(s.startsWith(`${i + 1} 0 obj`, Number(row.slice(0, 10)))).toBe(true);
  });
});

it("gives each stream its exact byte length and embeds the JPEG bytes unchanged", () => {
  const b = writePdf(pages);
  const s = latin1(b);
  const streams = [...s.matchAll(/\/Length (\d+) >>\nstream\n/g)];
  expect(streams).toHaveLength(4);
  for (const m of streams) {
    const start = m.index! + m[0].length;
    expect(s.startsWith("\nendstream", start + Number(m[1]))).toBe(true);
  }
  const img = streams.filter((m) => s.lastIndexOf("/DCTDecode", m.index!) > s.lastIndexOf("obj", m.index!));
  expect(img.map((m) => b.slice(m.index! + m[0].length, m.index! + m[0].length + Number(m[1])))).toEqual(pages.map((p) => p.jpeg));
});

it("uses the given page size", () => {
  const s = latin1(writePdf(pages.slice(0, 1), { w: 720, h: 405 }));
  expect(s).toContain("/MediaBox [0 0 720 405]");
  expect(s).toContain("q 720 0 0 405 0 0 cm /Im0 Do Q");
});

describe("invisible text layer", () => {
  const page = (text: PdfText[]) => ({ jpeg: fake(20, 3), width: 2560, height: 1440, text });
  const hi: PdfText = { str: "Hi 한", x: 75, y: 30, w: 60, h: 20 };

  it("adds no font objects when no page has text", () => {
    const s = latin1(writePdf([page([]), page([{ ...hi, str: " ​" }])]));
    expect(s).not.toContain("/Font");
    expect(s).not.toContain("BT");
    expect(s).toMatch(/\/Size 10 \/Root 1 0 R \/Info 9 0 R/);
  });

  it("writes one shared Type0 / Identity-H font with a ToUnicode CMap and a glyphless TrueType program", () => {
    const s = latin1(writePdf([page([hi]), page([])]));
    const objs = [...s.matchAll(/^(\d+) 0 obj/gm)].map((m) => Number(m[1]));
    expect(objs).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(s).toContain("/Resources << /XObject << /Im0 5 0 R >> /Font << /F0 9 0 R >> >>");
    expect(s).toContain("/Resources << /XObject << /Im0 8 0 R >> >>");
    expect(s).toContain("<< /Type /Font /Subtype /Type0 /BaseFont /GlyphLessFont /Encoding /Identity-H /DescendantFonts [10 0 R] /ToUnicode 14 0 R >>");
    expect(s).toMatch(/\/Subtype \/CIDFontType2 \/BaseFont \/GlyphLessFont \/CIDSystemInfo << \/Registry \(Adobe\) \/Ordering \(Identity\) \/Supplement 0 >> \/FontDescriptor 11 0 R \/DW 500 \/W \[54620 54620 1000\] \/CIDToGIDMap 13 0 R/);
    expect(s).toMatch(/\/Type \/FontDescriptor \/FontName \/GlyphLessFont .*\/FontFile2 12 0 R/);
    expect(s).toMatch(/12 0 obj\n<< \/Length1 (\d+) \/Length \1 >>/);
    expect(s).toMatch(/13 0 obj\n<< \/Filter \/FlateDecode \/Length \d+ >>/);
    expect(s).toMatch(/\/Size 16 \/Root 1 0 R \/Info 15 0 R/);
    expect(s).toContain("/CMapName /Adobe-Identity-UCS def");
    expect(s).toContain("1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange");
    expect(s).toContain("4 beginbfchar\n<0020> <0020>\n<0048> <0048>\n<0069> <0069>\n<D55C> <D55C>\nendbfchar");
  });

  it("maps every CID to the blank glyph 1", () => {
    const b = writePdf([page([hi])]);
    const s = latin1(b);
    const m = /10 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(s)!;
    const map = unzlibSync(b.slice(m.index + m[0].length, m.index + m[0].length + Number(m[1])));
    expect(map.length).toBe(0x20000);
    expect(new Set(Array.from({ length: 0x10000 }, (_, i) => (map[2 * i] << 8) | map[2 * i + 1]))).toEqual(new Set([1]));
  });

  it("draws each line in render mode 3, stretched with Tz to its box, baseline 0.8 of the box down", () => {
    const s = latin1(writePdf([page([hi])]));
    // H, i, space: 500 each; 한: 1000 → natural width 2.5 × 20 = 50 pt; the box is 60 → 120 %.
    expect(s).toContain("q 960 0 0 540 0 0 cm /Im0 Do Q\nBT\n3 Tr\n/F0 20 Tf 120 Tz 1 0 0 1 75 494 Tm <004800690020D55C> Tj\nET");
  });

  it("turns a rotated line about its top-left corner, clockwise like CSS", () => {
    const s = latin1(writePdf([page([{ str: "ab", x: 100, y: 100, w: 50, h: 10, angle: 90 }])]));
    expect(s).toContain("/F0 10 Tf 500 Tz 0 -1 1 0 92 440 Tm <00610062> Tj");
  });

  it("gives characters outside the BMP their own CIDs from D800 and drops lone surrogates and controls", () => {
    const s = latin1(writePdf([page([{ str: "a😀\uD800b\t😀\n", x: 0, y: 0, w: 10, h: 10 }])]));
    expect(s).toContain("<0061D80000620020D800> Tj");
    expect(s).toContain("<D800> <D83DDE00>");
  });

  it("keeps xref offsets and stream lengths exact with a text layer", () => {
    const b = writePdf([page([hi, { str: "둘째 줄", x: 75, y: 60, w: 80, h: 20 }]), page([{ str: "Hello", x: 1, y: 2, w: 3, h: 4 }])]);
    const s = latin1(b);
    const xref = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
    expect(s.startsWith("xref\n", xref)).toBe(true);
    const n = Number(/^xref\n0 (\d+)$/m.exec(s.slice(xref))![1]);
    const rows = s.slice(xref).split("\n").slice(2, 2 + n);
    expect(rows).toHaveLength(n);
    rows.slice(1).forEach((row, i) => expect(s.startsWith(`${i + 1} 0 obj`, Number(row.slice(0, 10)))).toBe(true));
    for (const m of s.matchAll(/\/Length (\d+) >>\nstream\n/g)) expect(s.startsWith("\nendstream", m.index! + m[0].length + Number(m[1]))).toBe(true);
  });

  // Checked against poppler's tools when they are on PATH; skipped otherwise.
  const has = (tool: string) => !spawnSync(tool, ["-v"]).error;
  const run = (tool: string, ...args: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), "colabo-pdf-"));
    try {
      const file = join(dir, "t.pdf");
      writeFileSync(file, writePdf([page([
        { str: "분기 실적 Q3 Report", x: 60, y: 40, w: 400, h: 36 },
        { str: "매출 120% 성장", x: 60, y: 100, w: 200, h: 20 },
      ])]));
      return spawnSync(tool, [...args, file, ...(tool === "pdftotext" ? ["-"] : [])], { encoding: "utf8" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  it.skipIf(!has("pdftotext"))("pdftotext extracts the Korean and English lines", () => {
    const { stdout, stderr } = run("pdftotext", "-enc", "UTF-8");
    expect(stderr).toBe("");
    expect(stdout).toContain("분기 실적 Q3 Report");
    expect(stdout).toContain("매출 120% 성장");
  });
  it.skipIf(!has("pdffonts"))("pdffonts lists the embedded Identity-H font with a ToUnicode map", () => {
    const { stdout, stderr } = run("pdffonts");
    expect(stderr).toBe("");
    expect(stdout).toMatch(/GlyphLessFont\s+CID TrueType\s+Identity-H\s+yes\s+no\s+yes/);
  });
});
