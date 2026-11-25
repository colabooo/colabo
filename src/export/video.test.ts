// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssets, getAsset, putAsset } from "../core/assets";
import { WIDE_PNG } from "../core/fixtures/images";
import { newDeck, newSlide, type Deck } from "../core/model";
import { applyOps } from "../core/ops";
import { setPresenting } from "../editor/store";
import type { Frame } from "../render/capture";
import { FPS, planSeconds, saveMp4, toI420, videoJob, videoPlan, webCodecsConfig } from "./video";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
const canvas = { toBlob: (f: (b: Blob) => void) => f(new Blob([new Uint8Array([1, 2, 3])])), getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(1920 * 1080 * 4).fill(255) }) }) };
const capture = vi.fn(async (_f: Frame) => canvas as unknown as HTMLCanvasElement);
vi.mock("../render/capture", () => ({ drawFrame: (f: Frame) => capture(f) }));
const muxed = vi.fn();
vi.mock("mp4-muxer", () => ({ ArrayBufferTarget: class { buffer = new Uint8Array([7]).buffer; }, Muxer: class { target = new (class { buffer = new Uint8Array([7]).buffer; })(); addVideoChunk = muxed; finalize() {} } }));
beforeEach(() => { invoke.mockReset().mockResolvedValue(undefined); capture.mockClear(); });
afterEach(() => { vi.unstubAllGlobals(); expect(videoJob()).toBeNull(); });

/** A VideoEncoder that takes the configs `takes` says and keeps what it was given. */
function encoder(takes: (c: VideoEncoderConfig) => boolean, fail?: string) {
  const seen = { config: null as VideoEncoderConfig | null, frames: [] as VideoFrameBufferInit[], encoded: [] as VideoEncoderEncodeOptions[] };
  vi.stubGlobal("VideoFrame", class { constructor(_d: unknown, init: VideoFrameBufferInit) { seen.frames.push(init); } close() {} });
  vi.stubGlobal("VideoEncoder", class {
    static isConfigSupported = async (c: VideoEncoderConfig) => ({ supported: takes(c) });
    state = "configured"; encodeQueueSize = 0;
    constructor(private init: VideoEncoderInit) {}
    configure(c: VideoEncoderConfig) { seen.config = c; }
    encode(_f: unknown, o: VideoEncoderEncodeOptions) { if (fail) this.init.error(new DOMException(fail)); seen.encoded.push(o); }
    async flush() {}
    close() { this.state = "closed"; }
  });
  return seen;
}

// Three slides: a fade in on entering slide 1, a click on slide 2 after a 400 ms fade transition, a 700 ms morph into 3.
function demo(): Deck {
  const r = applyOps(newDeck(), [
    { op: "addSlide" }, { op: "addSlide" },
    ...[0, 1, 2].map((slide) => ({ op: "add", slide, element: { type: "text", name: "title" } })),
    { op: "add", slide: 1, element: { type: "text", name: "body", y: 300 } },
    { op: "setAnimations", slide: 0, animations: [{ target: "title", kind: "entrance", effect: "fade", trigger: "withPrevious", duration: 400 }] },
    { op: "setAnimations", slide: 1, animations: [{ target: "body", kind: "entrance", effect: "float", duration: 400 }] },
    { op: "setTransition", slide: 1, transition: { effect: "fade", duration: 400 } },
    { op: "setTransition", slide: 2, transition: { effect: "morph", duration: 700 } },
  ]);
  if (!r.ok) throw new Error(r.message);
  return r.deck;
}

describe("videoPlan", () => {
  it("holds each click state `hold` seconds, its animation inside it, with each transition's length between", () => {
    const shots = videoPlan(demo(), 3);
    // 4 click states (slide 1, slide 2 before and after its click, slide 3) × 3 s + 0.4 s fade + 0.7 s morph.
    expect(planSeconds(shots)).toBeCloseTo(4 * 3 + 0.4 + 0.7, 5);
    // Slide 1: 12 animated frames (400 ms) then the rest of 3 s as one held picture.
    expect(shots.slice(0, 13).map((s) => s.frames)).toEqual([...Array(12).fill(1), 3 * FPS - 12]);
    expect(shots.filter((s) => s.frames === 1)).toHaveLength(12 + 12 + 12 + 21); // slide-1 fade, fade transition, float, morph
  });
  it("a step longer than hold keeps its own length; a slide without animation is one held picture", () => {
    const d = demo();
    expect(planSeconds(videoPlan(d, 0.2))).toBeCloseTo(0.4 + 0.2 + 0.4 + 0.4 + 0.7 + 0.2, 5);
    const plain = newDeck();
    expect(videoPlan(plain, 3)).toEqual([expect.objectContaining({ frames: 90 })]);
  });
});

describe("saveMp4", () => {
  it("without a web view encoder or ffmpeg, fails saying why before drawing anything", async () => {
    invoke.mockResolvedValue(false);
    await expect(saveMp4(demo(), "/tmp/a.mp4", { config: null })).rejects.toThrow(/^mp4_unsupported: .*no H\.264 video encoder.*ffmpeg is not on Colabo's PATH/);
    expect(invoke).toHaveBeenCalledWith("ffmpeg_available");
    expect(capture).not.toHaveBeenCalled();
  });
  it("hands the distinct frames to ffmpeg when only it is there", async () => {
    invoke.mockImplementation(async (cmd: string) => cmd === "ffmpeg_available");
    const d = newDeck(); d.slides.push(newSlide());
    expect(await saveMp4(d, "/tmp/a.mp4", { config: null, hold: 2 })).toEqual({ seconds: 4, encoder: "ffmpeg libx264" });
    const [, body, opts] = invoke.mock.calls.find((c) => c[0] === "ffmpeg_mp4")!;
    const list = "[[3,60],[3,60]]"; // in the body: a long deck's list does not fit a header
    expect(body).toEqual(new Uint8Array([list.length, 0, 0, 0, ...new TextEncoder().encode(list), 1, 2, 3, 1, 2, 3]));
    expect(opts.headers).toEqual({ "x-colabo-path": '"/tmp/a.mp4"' });
  });

  it("asks the encoder for constant quality where it takes it, else a bit rate, and gives it limited-range BT.709 frames", async () => {
    const seen = encoder(() => true);
    expect(await saveMp4(newDeck(), "/tmp/a.mp4", { hold: 1 })).toEqual({ seconds: 1, encoder: "WebCodecs avc1.640028" });
    expect(seen.config).toMatchObject({ bitrateMode: "quantizer" });
    expect(seen.encoded[0]).toEqual({ keyFrame: true, avc: { quantizer: 14 } });
    expect(seen.frames).toHaveLength(30);
    expect(seen.frames[1]).toMatchObject({ format: "I420", codedWidth: 1920, codedHeight: 1080, timestamp: 33333, colorSpace: { matrix: "bt709", primaries: "bt709", fullRange: false } });
    expect(invoke.mock.calls.at(-1)![0]).toBe("write_file");
    encoder((c) => c.bitrateMode !== "quantizer" && c.codec === "avc1.4d0028");
    expect(await webCodecsConfig()).toMatchObject({ codec: "avc1.4d0028", bitrate: 8_000_000 });
  });

  it("an encoder that fails is an error in its own words, and nothing is written", async () => {
    encoder(() => true, "out of hardware sessions");
    await expect(saveMp4(newDeck(), "/tmp/a.mp4")).rejects.toThrow("mp4_failed: the video encoder failed: out of hardware sessions");
    expect(invoke.mock.calls.map((c) => c[0])).toEqual(["check_writable"]);
  });

  it("a place that cannot be written is said before anything is drawn, and one `before` refuses at the end is not written", async () => {
    encoder(() => true);
    invoke.mockRejectedValueOnce("/tmp/none/a.mp4: not found");
    await expect(saveMp4(newDeck(), "/tmp/none/a.mp4")).rejects.toBe("/tmp/none/a.mp4: not found");
    expect(capture).not.toHaveBeenCalled();
    await expect(saveMp4(newDeck(), "/tmp/a.mp4", { before: async () => { throw new Error("exists"); } })).rejects.toThrow("exists");
    expect(invoke).not.toHaveBeenCalledWith("write_file", expect.anything(), expect.anything());
  });

  it("is one at a time, keeps its pictures whatever document is opened, and waits while the user presents", async () => {
    encoder(() => true);
    const id = await putAsset(WIDE_PNG), d = newDeck();
    d.slides[0].elements = [{ id: "e", name: "photo", type: "image", assetId: id, x: 0, y: 0, w: 640, h: 360, fit: "fill" }];
    setPresenting(true);
    const one = saveMp4(d, "/tmp/a.mp4");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    await expect(saveMp4(d, "/tmp/b.mp4")).rejects.toThrow("export_busy: /tmp/a.mp4 is still being exported (0 of 1 frames drawn)");
    clearAssets(); // another document
    expect(getAsset(id)).toBeDefined();
    await new Promise((r) => setTimeout(r, 50));
    expect(capture).not.toHaveBeenCalled();
    setPresenting(false);
    await one;
    clearAssets();
    expect(getAsset(id)).toBeUndefined();
  });
});

describe("toI420", () => {
  it("is BT.709 limited range: black 16, white 235, grey without colour, red as the standard has it", () => {
    const px = (r: number, g: number, b: number) => [...toI420(new Uint8ClampedArray([...Array(4)].flatMap(() => [r, g, b, 255])), 2, 2)];
    expect(px(0, 0, 0)).toEqual([16, 16, 16, 16, 128, 128]);
    expect(px(255, 255, 255)).toEqual([235, 235, 235, 235, 128, 128]);
    expect(px(18, 18, 18)).toEqual([31, 31, 31, 31, 128, 128]);
    expect(px(255, 0, 0)).toEqual([63, 63, 63, 63, 102, 240]);
  });
  it("puts each pixel's luma where it is, and one chroma for each 2 × 2", () => {
    const d = new Uint8ClampedArray(4 * 2 * 4).fill(255); // 4 × 2, white …
    d.set([0, 0, 0, 255], 4 * 6); // … but for one
    expect([...toI420(d, 4, 2).slice(0, 8)]).toEqual([235, 235, 235, 235, 235, 235, 16, 235]);
    expect(toI420(d, 4, 2)).toHaveLength(12);
  });
});
