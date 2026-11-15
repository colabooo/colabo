import { expect, it } from "vitest";
import { WIDE_JPEG } from "./fixtures/images";
import { orientedJpeg } from "./fixtures/jpeg";
import { jpegOrientation } from "./jpeg";

it("reads all standard orientations in either TIFF byte order; ordinary JPEG defaults to 1", () => {
  expect(jpegOrientation(WIDE_JPEG)).toBe(1);
  for (const littleEndian of [true, false]) for (let orientation = 1; orientation <= 8; orientation++) {
    expect(jpegOrientation(orientedJpeg(orientation, littleEndian))).toBe(orientation);
  }
});
it("refuses malformed EXIF bounds, tag types and values instead of reading outside APP1", () => {
  const edits: [number, number, number][] = [[16, 4, 0xfffffff0], [20, 2, 0xffff], [24, 2, 4], [26, 4, 100], [30, 2, 9], [14, 2, 43]];
  for (const [offset, size, value] of edits) {
    const bytes = orientedJpeg(6), view = new DataView(bytes.buffer);
    if (size === 4) view.setUint32(offset, value, true); else view.setUint16(offset, value, true);
    expect(() => jpegOrientation(bytes)).toThrow(/invalid image:.*EXIF/);
  }
  const broken = orientedJpeg(6); broken[12] = 0;
  expect(() => jpegOrientation(broken)).toThrow(/invalid image:.*EXIF/);
  const truncated = orientedJpeg(6).subarray(0, 25);
  expect(() => jpegOrientation(truncated)).toThrow(/invalid image/);
});
