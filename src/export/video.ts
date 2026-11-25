import { invoke } from "@tauri-apps/api/core";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { pinAssets, referencedAssets } from "../core/assets";
import type { Deck } from "../core/model";
import { asciiJson, writeBytes } from "../editor/fileio";
import { getState } from "../editor/store";
import { buildSteps } from "../motion/timeline";
import { drawFrame, type Frame } from "../render/capture";
import { withTimeout } from "../render/offscreen";
import { NoticeError } from "../i18n";

export const FPS = 30;
export const VIDEO = { width: 1920, height: 1080 }; // 1280×720 slides at 1.5×
const RATIO = VIDEO.width / 1280;
// H.264 High, then Main and Baseline, at level 4.0 (1080p30).
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.420028"];
// Constant quality where the encoder takes it: given only a bit rate, a hardware one tints flat colours (a near-black
// slide came out bluish, a cream band pink) and spends a tenth of the rate.
const QUANTIZER = 14;
const KEY_EVERY = 2 * FPS;
// What players expect of a 1080p file: BT.709, limited range. Left to the encoder, RGB frames become full-range video,
// which a player that goes by the size alone shows with crushed blacks.
const COLOR: VideoColorSpaceInit = { primaries: "bt709", transfer: "iec61966-2-1", matrix: "bt709", fullRange: false };

/** One distinct picture of the video, shown for `frames` frames. */
export type Shot = { frames: number; frame: Frame };

/** The video as the presenter plays the deck: the transition into each slide frame by frame, then each click state
 * (0 = on entering it) for `hold` seconds, its step's animations playing from the start of that time (a step
 * longer than `hold` keeps its own length). Pure: nothing is drawn until a shot is. */
export function videoPlan(deck: Deck, hold: number): Shot[] {
  const shots: Shot[] = [], at = (ms: number) => Math.round((ms * FPS) / 1000);
  deck.slides.forEach((slide, i) => {
    const t = slide.transition, n = at(t.duration);
    if (i > 0 && t.effect !== "none")
      for (let f = 0; f < n; f++) shots.push({ frames: 1, frame: { slide, from: deck.slides[i - 1], at: f / n } });
    buildSteps(slide.animations).forEach((s, step) => {
      const moving = at(s.length), total = Math.max(at(hold * 1000), moving);
      for (let f = 0; f < moving; f++) shots.push({ frames: 1, frame: { slide, step, ms: (f * 1000) / FPS } });
      if (total > moving) shots.push({ frames: total - moving, frame: { slide, step } });
    });
  });
  return shots;
}

export const planSeconds = (shots: Shot[]) => shots.reduce((t, s) => t + s.frames, 0) / FPS;

/** The first H.264 config this web view's VideoEncoder takes, or null (no WebCodecs, or no H.264 encoder). */
export async function webCodecsConfig(): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const codec of CODECS)
    for (const quality of [{ bitrateMode: "quantizer" }, { bitrate: 8_000_000 }] as Partial<VideoEncoderConfig>[]) {
      const config: VideoEncoderConfig = { codec, ...VIDEO, framerate: FPS, avc: { format: "avc" }, ...quality };
      if (await VideoEncoder.isConfigSupported(config).then((r) => r.supported, () => false)) return config;
    }
  return null;
}

const NO_ENCODER =
  "mp4_unsupported: this system's web view has no H.264 video encoder (WebCodecs VideoEncoder), and ffmpeg is not on Colabo's PATH; install ffmpeg (e.g. `brew install ffmpeg`, `winget install ffmpeg`) and start Colabo from a shell that has it, or export PDF or PPTX instead";

/** The export being drawn: one at a time (each holds a web view's worth of memory, and two could write one file). */
let job: { path: string; done: number; total: number; at: number } | null = null;
export const videoJob = () => job;

/** Writes the deck to `path` as an H.264 MP4 at 1920×1080, 30 fps (no audio): WebCodecs and mp4-muxer in the web
 * view, else the frames handed to ffmpeg when it is on PATH, else an mp4_unsupported error before anything is drawn.
 * The video is of `deck` as given, whatever is edited or opened while it is drawn; the file is written whole at the
 * end, once `before` agrees. While the user presents, drawing waits.
 * ponytail: every animated frame is its own capture (about half a second each; the ffmpeg fallback holds them all in
 * memory); a one-pass DOM recorder if that matters. */
export async function saveMp4(deck: Deck, path: string, { hold = 3, config, before }: { hold?: number; config?: VideoEncoderConfig | null; before?: () => Promise<void> } = {}): Promise<{ seconds: number; encoder: string }> {
  if (job) throw new NoticeError(`export_busy: ${job.path} is still being exported (${job.done} of ${job.total} frames drawn); wait for it`, "videoBusy");
  const shots = videoPlan(deck, hold), seconds = planSeconds(shots), unpin = pinAssets(referencedAssets(deck));
  const mine = (job = { path, done: 0, total: shots.length, at: Date.now() });
  const draw = async ({ frame }: Shot) => {
    while (getState().presenting) await new Promise((r) => setTimeout(r, 500));
    const canvas = await drawFrame(frame, deck.theme, RATIO);
    mine.done++;
    return canvas;
  };
  try {
    await invoke("check_writable", { path });
    const codec = config === undefined ? await webCodecsConfig() : config;
    if (codec) {
      const bytes = await encodeWebCodecs(shots, draw, codec);
      await before?.();
      await writeBytes(path, bytes);
      return { seconds, encoder: `WebCodecs ${codec.codec}` };
    }
    if (!(await invoke<boolean>("ffmpeg_available").catch(() => false))) throw new NoticeError(NO_ENCODER, "mp4Unsupported");
    // The distinct frames as PNGs, each with how many frames it lasts; the app runs ffmpeg and writes `path`.
    const pngs: Blob[] = [];
    for (const s of shots) pngs.push(await png(await draw(s)));
    await before?.();
    // The body (src-tauri video.rs): the length of the list, the list, the frames.
    const list = new TextEncoder().encode(JSON.stringify(shots.map((s, i) => [pngs[i].size, s.frames])));
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, list.length, true);
    await invoke("ffmpeg_mp4", new Uint8Array(await new Blob([size, list, ...pngs]).arrayBuffer()), { headers: { "x-colabo-path": asciiJson(path) } });
    return { seconds, encoder: "ffmpeg libx264" };
  } finally {
    job = null;
    unpin();
  }
}

const png = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("a frame could not be encoded as PNG"))), "image/png"));

/** RGBA pixels (opaque) as I420, BT.709 limited range: luma a pixel, chroma the mean of each 2 × 2. */
export function toI420(d: Uint8ClampedArray, w: number, h: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array((w * h * 3) / 2);
  let u = w * h, v = u + (w * h) / 4;
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      let R = 0, G = 0, B = 0;
      for (let k = 0; k < 4; k++) {
        const at = (y + (k >> 1)) * w + x + (k & 1), r = d[at * 4], g = d[at * 4 + 1], b = d[at * 4 + 2];
        R += r; G += g; B += b;
        out[at] = 16.5 + 0.182586 * r + 0.614231 * g + 0.062007 * b;
      }
      out[u++] = 128.5 + (-0.100644 * R - 0.338572 * G + 0.439216 * B) / 4;
      out[v++] = 128.5 + (0.439216 * R - 0.398942 * G - 0.040274 * B) / 4;
    }
  return out;
}

async function encodeWebCodecs(shots: Shot[], draw: (s: Shot) => Promise<HTMLCanvasElement>, config: VideoEncoderConfig): Promise<Uint8Array> {
  const { width, height } = VIDEO;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width, height, frameRate: FPS }, fastStart: "in-memory" });
  let failed: unknown;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failed ??= e) });
  const quality = config.bitrateMode === "quantizer" ? { avc: { quantizer: QUANTIZER } } : {};
  const flush = () => withTimeout(encoder.flush(), 60_000, "it stopped answering");
  const encoding = async (f: () => void | Promise<void>) => {
    try {
      await f();
      if (failed) throw failed;
    } catch (e) {
      const cause = failed ?? e; // the encoder's own error says more than "closed"
      throw new Error(`mp4_failed: the video encoder failed: ${cause instanceof Error ? cause.message : cause}`);
    }
  };
  let n = 0;
  try {
    await encoding(() => encoder.configure(config));
    for (const shot of shots) {
      const canvas = await draw(shot), data = toI420(canvas.getContext("2d")!.getImageData(0, 0, width, height).data, width, height);
      await encoding(async () => {
        for (let f = 0; f < shot.frames; f++, n++) {
          const frame = new VideoFrame(data, { format: "I420", codedWidth: width, codedHeight: height, timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS), colorSpace: COLOR });
          encoder.encode(frame, { keyFrame: n % KEY_EVERY === 0, ...quality });
          frame.close();
          // Bounded queue: a long hold is hundreds of frames.
          if (encoder.encodeQueueSize > FPS) await flush();
        }
      });
    }
    await encoding(flush);
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  muxer.finalize();
  return new Uint8Array(muxer.target.buffer);
}
