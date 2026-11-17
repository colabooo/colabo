import { zlibSync } from "fflate";
import { ASCENT, BASELINE, DESCENT, glyphlessTtf } from "./glyphless";

// Minimal PDF 1.4 writer: one full-page JPEG (DCTDecode image XObject) per page, under an optional invisible
// (render mode 3) text layer so the text can be selected, searched, copied and extracted. Pure, no DOM.
// A text line is in page points from the top-left, y down: the unrotated line box at (x, y), w × h, turned
// `angle` degrees clockwise (as CSS rotate) about (x, y).
export type PdfText = { str: string; x: number; y: number; w: number; h: number; angle?: number };
export type PdfPage = { jpeg: Uint8Array; width: number; height: number; text?: PdfText[] };

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const num = (v: number) => String(+v.toFixed(3));
const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
const utf16 = (cp: number) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp));

// East Asian wide characters (Hangul, CJK, kana, fullwidth forms, emoji) advance 1 em and the rest 1/2 em, so a
// line stretched to its drawn width puts mixed Korean and Latin characters close to where they are drawn.
const wide = (cp: number) =>
  (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || cp >= 0x1f300;

// Code points worth a glyph: tabs read as spaces; controls, lone surrogates and zero-width marks are dropped.
const chars = (s: string) =>
  Array.from(s, (c) => (c === "\t" ? 32 : c.codePointAt(0)!)).filter((cp) => cp >= 0x20 && !(cp >= 0x7f && cp < 0xa0) && !(cp >= 0xd800 && cp <= 0xdfff) && cp !== 0x200b && cp !== 0xfeff);

const toUnicode = (map: Map<number, number>) => {
  const cids = [...map.keys()].sort((a, b) => a - b);
  const blocks = Array.from({ length: Math.ceil(cids.length / 100) }, (_, i) => cids.slice(i * 100, i * 100 + 100))
    .map((b) => `${b.length} beginbfchar\n${b.map((c) => `<${hex4(c)}> <${utf16(map.get(c)!)}>`).join("\n")}\nendbfchar\n`);
  return "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
    "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
    `${blocks.join("")}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
};

export function writePdf(pages: PdfPage[], pageSize = { w: 960, h: 540 }): Uint8Array {
  const { w, h } = pageSize;
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (b: Uint8Array | string) => {
    const u = typeof b === "string" ? latin1(b) : b;
    chunks.push(u);
    size += u.length;
  };
  const obj = (n: number, dict: string, stream?: Uint8Array) => {
    offsets[n] = size;
    if (!stream) return put(`${n} 0 obj\n${dict}\nendobj\n`);
    put(`${n} 0 obj\n<< ${dict ? `${dict} ` : ""}/Length ${stream.length} >>\nstream\n`);
    put(stream);
    put("\nendstream\nendobj\n");
  };

  // Identity-H CIDs: a BMP character is its own CID; one outside the BMP takes the next free CID in D800–DFFF,
  // which no character uses. The ToUnicode CMap maps every CID used back to its character.
  const uni = new Map<number, number>(), astral = new Map<number, number>();
  const cidOf = (cp: number) => {
    if (cp <= 0xffff) return uni.set(cp, cp), cp;
    let c = astral.get(cp);
    if (c === undefined && astral.size < 0x800) astral.set(cp, (c = 0xd800 + astral.size)), uni.set(c, cp);
    return c;
  };
  const advance = (cid: number) => (wide(uni.get(cid)!) ? 1000 : 500);
  // Font size = box height (glyphless ascent + descent), baseline BASELINE of it down the turned box, Tz stretches the
  // line to the box width.
  const layers = pages.map((p) =>
    (p.text ?? []).flatMap((t) => {
      const cps = chars(t.str);
      if (!cps.some((c) => c !== 32) || !(t.w > 0) || !(t.h > 0)) return [];
      const cids = cps.map(cidOf).filter((c) => c !== undefined);
      if (!cids.some((c) => c !== 32)) return [];
      const tz = (100 * t.w) / ((cids.reduce((n, c) => n + advance(c), 0) / 1000) * t.h);
      const a = ((t.angle ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const tm = [cos, -sin, sin, cos, t.x - BASELINE * t.h * sin, h - (t.y + BASELINE * t.h * cos)];
      return [`/F0 ${num(t.h)} Tf ${num(tz)} Tz ${tm.map(num).join(" ")} Tm <${cids.map(hex4).join("")}> Tj`];
    }),
  );
  const font = 3 + pages.length * 3;
  const hasText = layers.some((l) => l.length);

  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const info = font + (hasText ? 6 : 0);
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, ops = layers[i];
    const fonts = ops.length ? ` /Font << /F0 ${font} 0 R >>` : "";
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >>${fonts} >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, "", latin1(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q${ops.length ? `\nBT\n3 Tr\n${ops.join("\n")}\nET` : ""}`));
    obj(
      n + 2,
      `/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      p.jpeg,
    );
  });
  if (hasText) {
    // Glyphless font (as Tesseract's): every CID draws the blank glyph 1; text is found through ToUnicode.
    const ttf = glyphlessTtf();
    const gids = new Uint8Array(0x20000);
    for (let i = 1; i < gids.length; i += 2) gids[i] = 1;
    const widths = [...uni.keys()].filter((c) => advance(c) === 1000).sort((a, b) => a - b).map((c) => `${c} ${c} 1000`).join(" ");
    obj(font, `<< /Type /Font /Subtype /Type0 /BaseFont /GlyphLessFont /Encoding /Identity-H /DescendantFonts [${font + 1} 0 R] /ToUnicode ${font + 5} 0 R >>`);
    obj(font + 1, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /GlyphLessFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${font + 2} 0 R /DW 500 /W [${widths}] /CIDToGIDMap ${font + 4} 0 R >>`);
    obj(font + 2, `<< /Type /FontDescriptor /FontName /GlyphLessFont /Flags 4 /FontBBox [0 ${DESCENT} 1000 ${ASCENT}] /ItalicAngle 0 /Ascent ${ASCENT} /Descent ${DESCENT} /CapHeight ${ASCENT} /StemV 80 /FontFile2 ${font + 3} 0 R >>`);
    obj(font + 3, `/Length1 ${ttf.length}`, ttf);
    obj(font + 4, "/Filter /FlateDecode", zlibSync(gids));
    obj(font + 5, "", latin1(toUnicode(uni)));
  }
  obj(info, "<< /Producer (Colabo) >>");

  const xref = size;
  put(`xref\n0 ${info + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= info; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
