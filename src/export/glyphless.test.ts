import { expect, it } from "vitest";
import { glyphlessTtf } from "./glyphless";

const sum = (b: Uint8Array, at: number, len: number) => {
  const p = new Uint8Array((len + 3) & ~3);
  p.set(b.subarray(at, at + len));
  const v = new DataView(p.buffer);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + v.getUint32(i)) >>> 0;
  return s;
};

it("is a TrueType program with sorted, aligned, checksummed tables and two empty glyphs", () => {
  const b = glyphlessTtf();
  const v = new DataView(b.buffer, b.byteOffset);
  expect(v.getUint32(0)).toBe(0x00010000);
  const n = v.getUint16(4);
  expect([v.getUint16(6), v.getUint16(8), v.getUint16(10)]).toEqual([64, 2, n * 16 - 64]);
  const tables = Object.fromEntries(Array.from({ length: n }, (_, i) => {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...b.slice(at, at + 4));
    return [tag, { sum: v.getUint32(at + 4), off: v.getUint32(at + 8), len: v.getUint32(at + 12) }];
  }));
  const tags = Object.keys(tables);
  expect(tags).toEqual(["glyf", "head", "hhea", "hmtx", "loca", "maxp"]);
  for (const t of tags) {
    expect(tables[t].off % 4).toBe(0);
    if (t !== "head") expect(sum(b, tables[t].off, tables[t].len)).toBe(tables[t].sum);
  }
  const head = tables.head.off;
  expect(v.getUint32(head + 12)).toBe(0x5f0f3cf5);
  expect(v.getUint16(head + 18)).toBe(1000);
  expect(sum(b, 0, b.length)).toBe(0xb1b0afba);
  expect(v.getUint16(tables.maxp.off + 4)).toBe(2);
  expect([v.getInt16(tables.hhea.off + 4), v.getInt16(tables.hhea.off + 6)]).toEqual([800, -200]);
  expect(tables.loca.len).toBe(6);
  expect(Array.from(b.slice(tables.loca.off, tables.loca.off + 6))).toEqual([0, 0, 0, 0, 0, 0]);
});
