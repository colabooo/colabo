import { invalidImage } from "./assets";

/** Only JPEG APP1 / Exif TIFF IFD0 orientation is needed; never follow Exif subdirectories or thumbnails. */
export function jpegOrientation(bytes: Uint8Array): number {
  const invalid = (): never => { throw invalidImage("malformed JPEG EXIF metadata"); };
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at++] !== 0xff) return invalid();
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 2 > bytes.length) return invalid();
    const size = view.getUint16(at), end = at + size;
    if (size < 2 || end > bytes.length) return invalid();
    if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(at + 2, at + 8)) === "Exif\0\0") {
      const start = at + 8;
      if (start + 8 > end) return invalid();
      // Restrict all TIFF offsets to this APP1 segment, not the rest of the JPEG buffer.
      const tiff = new DataView(bytes.buffer, bytes.byteOffset + start, end - start);
      const order = tiff.getUint16(0), little = order === 0x4949;
      if ((order !== 0x4949 && order !== 0x4d4d) || tiff.getUint16(2, little) !== 42) return invalid();
      const ifd = tiff.getUint32(4, little);
      if (ifd !== 0) {
        if (ifd < 8 || ifd + 2 > tiff.byteLength) return invalid();
        const count = tiff.getUint16(ifd, little);
        if (ifd + 2 + count * 12 + 4 > tiff.byteLength) return invalid();
        for (let i = 0; i < count; i++) {
          const entry = ifd + 2 + i * 12;
          if (tiff.getUint16(entry, little) !== 0x0112) continue;
          if (tiff.getUint16(entry + 2, little) !== 3 || tiff.getUint32(entry + 4, little) !== 1) return invalid();
          const orientation = tiff.getUint16(entry + 8, little);
          if (orientation < 1 || orientation > 8) return invalid();
          return orientation;
        }
      }
    }
    at = end;
  }
  return 1;
}
