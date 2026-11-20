import { beforeEach, expect, it } from "vitest";
import { clearAssets, getAsset, putAsset, putAssets, inspectImage } from "./assets";
import { WIDE_PNG, TALL_PNG, WIDE_JPEG, WIDE_GIF } from "./fixtures/images";

beforeEach(() => clearAssets());
it("deduplicates by SHA256 and copies the caller's bytes", async () => {
  const input = WIDE_PNG.slice();
  const id = await putAsset(input);
  expect(id).toBe("img_b712af5bff862eeb");
  expect(await putAsset(WIDE_PNG)).toBe(id);
  expect(getAsset(id)).toMatchObject({ mime: "image/png", width: 160, height: 80 });
  input.fill(0);
  expect(getAsset(id)!.bytes).toEqual(WIDE_PNG);
});
it("rejects truncated, zero-size and disguised bytes before registration", async () => {
  await expect(putAsset(WIDE_PNG.slice(0, 30))).rejects.toThrow(/invalid image/);
  const zero = WIDE_PNG.slice(); zero.fill(0, 16, 20);
  await expect(putAsset(zero)).rejects.toThrow(/invalid image/);
  expect(() => inspectImage(new TextEncoder().encode('<svg/>'))).toThrow(/not an image/);
});

it("reads JPEG/GIF dimensions and rejects a corrupted PNG chunk", async () => {
  expect(inspectImage(WIDE_JPEG)).toEqual({mime:"image/jpeg",width:160,height:80});
  expect(inspectImage(WIDE_GIF)).toEqual({mime:"image/gif",width:160,height:80});
  const broken=WIDE_PNG.slice(); broken[45]^=1;
  await expect(putAsset(broken)).rejects.toThrow(/invalid image/);
});
it("publishes none of a hash-mismatched archive batch and never overwrites existing bytes", async () => {
  const tall=await putAsset(TALL_PNG);
  const old=getAsset(tall);
  await expect(putAssets([{bytes:WIDE_PNG},{bytes:TALL_PNG,id:"img_0000000000000000"}])).rejects.toThrow(/hash mismatch/);
  expect(getAsset("img_b712af5bff862eeb")).toBeUndefined();
  expect(getAsset(tall)).toBe(old);
});

it("rejects images over 100 megapixels before anything decodes them", async () => {
  // A GIF header is enough for inspectImage: 12000 × 12000 = 144 MP.
  const gif = new Uint8Array(20);
  gif.set(strBytes("GIF89a"));
  new DataView(gif.buffer).setUint16(6, 12000, true);
  new DataView(gif.buffer).setUint16(8, 12000, true);
  gif[19] = 59;
  expect(() => inspectImage(gif)).toThrow("image too large: 12000 × 12000 px is over 100 megapixels");
  await expect(putAsset(gif)).rejects.toThrow("image too large");
  new DataView(gif.buffer).setUint16(8, 8000, true); // 96 MP
  expect(inspectImage(gif)).toEqual({ mime: "image/gif", width: 12000, height: 8000 });
});
const strBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

// r3 A4: tester A's 3200 × 1534 photo ended "FF D9 0D 0A" (a CRLF after the end-of-image marker) and was refused as
// "damaged header or dimensions"; its Exif says 11462 × 5495 (the camera's), the frame 3200 × 1534. The frame's size is
// the image's, bytes after the end marker are not part of it, and a scan cut short (no end marker after the scan's start) still fails.
it("reads a JPEG by its frame, with bytes after its end marker, and still refuses a cut-off scan", () => {
  const crlf = new Uint8Array([...WIDE_JPEG, 0x0d, 0x0a]);
  expect(inspectImage(crlf)).toEqual({ mime: "image/jpeg", width: 160, height: 80 });
  expect(() => inspectImage(WIDE_JPEG.slice(0, WIDE_JPEG.length - 2))).toThrow(/invalid image/);
  expect(() => inspectImage(new Uint8Array([...WIDE_JPEG.slice(0, WIDE_JPEG.length - 2), 0x0d, 0x0a]))).toThrow(/invalid image/);
  expect(inspectImage(new Uint8Array([...WIDE_PNG, 0x0d, 0x0a]))).toEqual({ mime: "image/png", width: 160, height: 80 });
});
