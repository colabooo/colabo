import { WIDE_JPEG } from "./images";

/** Standard TIFF IFD0 SHORT orientation tag, prepended before the fixture's existing metadata. */
export function orientedJpeg(orientation: number, littleEndian = true): Uint8Array {
  const segment = new Uint8Array(36);
  segment.set([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0]);
  const tiff = new DataView(segment.buffer, 10);
  tiff.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, littleEndian);
  tiff.setUint32(4, 8, littleEndian);
  tiff.setUint16(8, 1, littleEndian);
  tiff.setUint16(10, 0x0112, littleEndian);
  tiff.setUint16(12, 3, littleEndian);
  tiff.setUint32(14, 1, littleEndian);
  tiff.setUint16(18, orientation, littleEndian);
  const bytes = new Uint8Array(WIDE_JPEG.length + segment.length);
  bytes.set(WIDE_JPEG.subarray(0, 2)); bytes.set(segment, 2); bytes.set(WIDE_JPEG.subarray(2), 38);
  return bytes;
}
