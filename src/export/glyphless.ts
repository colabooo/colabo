// Smallest TrueType program a PDF viewer accepts for an invisible text layer (after Tesseract's GlyphLessFont):
// 1000 units/em, ascent 800, descent -200, two glyphs (.notdef and a blank) without outlines. Pure.
type Field = [bytes: 2 | 4, value: number];

/** Vertical metrics in font units (1000/em): ascent + descent span the em, so font size = text box height. */
export const ASCENT = 800, DESCENT = -200;
/** Baseline position as a fraction of the box height from its top. */
export const BASELINE = ASCENT / (ASCENT - DESCENT);

const pack = (fields: Field[]) => {
  const out = new Uint8Array(fields.reduce((n, [b]) => n + b, 0));
  const v = new DataView(out.buffer);
  let at = 0;
  for (const [b, x] of fields) {
    if (b === 2) v.setUint16(at, x & 0xffff);
    else v.setUint32(at, x >>> 0);
    at += b;
  }
  return out;
};

const checksum = (b: Uint8Array) => {
  const p = new Uint8Array((b.length + 3) & ~3);
  p.set(b);
  const v = new DataView(p.buffer);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + v.getUint32(i)) >>> 0;
  return s;
};

export function glyphlessTtf(): Uint8Array {
  const u16 = (x: number): Field => [2, x], u32 = (x: number): Field => [4, x];
  const tables: [string, Uint8Array][] = [
    ["glyf", new Uint8Array()],
    // version, revision, checkSumAdjustment, magic, flags, unitsPerEm, created and modified (2 × 8 bytes),
    // bbox, macStyle, lowestRecPPEM, fontDirectionHint, indexToLocFormat (short), glyphDataFormat
    ["head", pack([u32(0x10000), u32(0x10000), u32(0), u32(0x5f0f3cf5), u16(3), u16(1000), u32(0), u32(0), u32(0), u32(0), u16(0), u16(DESCENT), u16(500), u16(ASCENT), u16(0), u16(8), u16(2), u16(0), u16(0)])],
    // version, ascender, descender, lineGap, advanceWidthMax, minLSB, minRSB, xMaxExtent, caret rise/run/offset,
    // 4 reserved, metricDataFormat, numberOfHMetrics
    ["hhea", pack([u32(0x10000), u16(ASCENT), u16(DESCENT), u16(0), u16(500), u16(0), u16(0), u16(0), u16(1), u16(0), u16(0), u16(0), u16(0), u16(0), u16(0), u16(0), u16(2)])],
    ["hmtx", pack([u16(500), u16(0), u16(500), u16(0)])],
    ["loca", pack([u16(0), u16(0), u16(0)])],
    // version 1.0, numGlyphs, then limits: points, contours, composite points/contours, zones 2, all others 0
    ["maxp", pack([u32(0x10000), u16(2), u16(0), u16(0), u16(0), u16(0), u16(2), ...Array.from({ length: 8 }, () => u16(0))])],
  ];
  const n = tables.length, dir = 12 + n * 16;
  const offsets: number[] = [];
  let size = dir;
  for (const [, t] of tables) {
    offsets.push(size);
    size += (t.length + 3) & ~3;
  }
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(n));
  out.set(pack([u32(0x10000), u16(n), u16(pow * 16), u16(Math.log2(pow)), u16(n * 16 - pow * 16)]));
  tables.forEach(([tag, t], i) => {
    out.set(Uint8Array.from(tag, (c) => c.charCodeAt(0)), 12 + i * 16);
    v.setUint32(16 + i * 16, checksum(t));
    v.setUint32(20 + i * 16, offsets[i]);
    v.setUint32(24 + i * 16, t.length);
    out.set(t, offsets[i]);
  });
  const head = offsets[tables.findIndex(([tag]) => tag === "head")];
  v.setUint32(head + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}
