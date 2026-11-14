import { expect, it } from "vitest";
import { writePdf } from "./pdf";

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
