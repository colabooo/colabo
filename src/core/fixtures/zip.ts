// Rewrites the uncompressed size a zip's central directory declares for `name` (what unzip allocates from).
export function declare(zip: Uint8Array, name: string, size: number): Uint8Array<ArrayBuffer> {
  const out = zip.slice(), view = new DataView(out.buffer);
  for (let at = 0; at + 46 <= out.length; at++) {
    if (view.getUint32(at, true) !== 0x02014b50) continue;
    const n = view.getUint16(at + 28, true);
    if (new TextDecoder().decode(out.subarray(at + 46, at + 46 + n)) === name) view.setUint32(at + 24, size, true);
  }
  return out;
}
// Makes the deflated data of `name` invalid (reserved block type), so inflating it would throw.
export function poison(zip: Uint8Array, name: string): Uint8Array<ArrayBuffer> {
  const out = zip.slice(), view = new DataView(out.buffer);
  for (let at = 0; at + 30 <= out.length; at++) {
    if (view.getUint32(at, true) !== 0x04034b50) continue;
    const n = view.getUint16(at + 26, true), extra = view.getUint16(at + 28, true);
    if (new TextDecoder().decode(out.subarray(at + 30, at + 30 + n)) === name) out[at + 30 + n + extra] = 0xff;
  }
  return out;
}
