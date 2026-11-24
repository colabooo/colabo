import { invoke } from "@tauri-apps/api/core";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import type { Deck, Slide, Theme } from "../core/model";
import { buildSteps, hiddenAt } from "../motion/timeline";
import { captureSlide, captureStepAt, captureTransition, toBytes } from "../render/capture";
import { asciiJson, writeBytes } from "../editor/fileio";

export const FPS = 30;
export const VIDEO = { width: 1920, height: 1080 }; // 1280×720 slides at 1.5×
const RATIO = VIDEO.width / 1280;
// H.264 High, then Main and Baseline, at level 4.0 (1080p30).
const CODECS = ["avc1.640028", "avc1.4d0028", "avc1.420028"];
const KEY_EVERY = 2 * FPS;

/** One distinct picture of the video, shown for `frames` frames. */
export type Shot = { frames: number; capture: (slide: Slide, theme: Theme) => Promise<string>; slide: number };

/** The video as the presenter plays the deck: the transition into each slide frame by frame, then each click state
 * (0 = on entering it) for `hold` seconds, its step's animations playing from the start of that time (a step
 * longer than `hold` keeps its own length). Pure: no capture runs until a shot is drawn. */
export function videoPlan(deck: Deck, hold: number): Shot[] {
  const shots: Shot[] = [], at = (ms: number) => Math.round((ms * FPS) / 1000);
  deck.slides.forEach((slide, i) => {
    const t = slide.transition, n = at(t.duration);
    if (i > 0 && t.effect !== "none" && n > 0)
      for (let f = 0; f < n; f++) shots.push({ slide: i, frames: 1, capture: (s, theme) => captureTransition(deck.slides[i - 1], s, theme, f / n, RATIO) });
    buildSteps(slide.animations).forEach((step, k) => {
      const moving = at(step.length), total = Math.max(at(hold * 1000), moving);
      for (let f = 0; f < moving; f++) shots.push({ slide: i, frames: 1, capture: (s, theme) => captureStepAt(s, theme, k, (f * 1000) / FPS, RATIO) });
      if (total > moving) shots.push({ slide: i, frames: total - moving, capture: (s, theme) => captureSlide(s, theme, { hidden: hiddenAt(s, k), pixelRatio: RATIO }) });
    });
  });
  return shots;
}

export const planSeconds = (shots: Shot[]) => shots.reduce((t, s) => t + s.frames, 0) / FPS;

/** The first H.264 config this web view's VideoEncoder takes, or null (no WebCodecs, or no H.264 encoder). */
export async function webCodecsConfig(): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = { codec, ...VIDEO, bitrate: 8_000_000, framerate: FPS, avc: { format: "avc" } };
    const ok = await VideoEncoder.isConfigSupported(config).then((r) => r.supported, () => false);
    if (ok) return config;
  }
  return null;
}

const NO_ENCODER =
  "mp4_unsupported: this system's web view has no H.264 video encoder (WebCodecs VideoEncoder), and ffmpeg is not on Colabo's PATH; install ffmpeg (e.g. `brew install ffmpeg`, `winget install ffmpeg`) and start Colabo from a shell that has it, or export PDF or PPTX instead";

/** Writes the deck to `path` as an H.264 MP4 at 1920×1080, 30 fps (no audio): WebCodecs and mp4-muxer in the web
 * view, else the frames handed to ffmpeg when it is on PATH, else an mp4_unsupported error before anything is drawn.
 * ponytail: every animated frame is its own capture (WebKit keeps each SVG it drew); a long animated deck costs
 * memory and minutes, a one-pass DOM recorder if that matters. */
export async function saveMp4(deck: Deck, path: string, { hold = 3, config }: { hold?: number; config?: VideoEncoderConfig | null } = {}): Promise<{ seconds: number; encoder: string }> {
  const shots = videoPlan(deck, hold), seconds = planSeconds(shots);
  const codec = config === undefined ? await webCodecsConfig() : config;
  if (codec) {
    await writeBytes(path, await encodeWebCodecs(deck, shots, codec));
    return { seconds, encoder: `WebCodecs ${codec.codec}` };
  }
  if (!(await invoke<boolean>("ffmpeg_available").catch(() => false))) throw new Error(NO_ENCODER);
  // The distinct frames as PNGs, each with how many frames it lasts; the app runs ffmpeg and writes `path`.
  const pngs: Uint8Array[] = [];
  for (const s of shots) pngs.push(toBytes(await s.capture(deck.slides[s.slide], deck.theme)));
  const body = new Uint8Array(pngs.reduce((n, p) => n + p.length, 0));
  pngs.reduce((at, p) => (body.set(p, at), at + p.length), 0);
  const frames = JSON.stringify(shots.map((s, i) => [pngs[i].length, s.frames]));
  await invoke("ffmpeg_mp4", body, { headers: { "x-colabo-path": asciiJson(path), "x-colabo-frames": frames } });
  return { seconds, encoder: "ffmpeg libx264" };
}

async function encodeWebCodecs(deck: Deck, shots: Shot[], config: VideoEncoderConfig): Promise<Uint8Array> {
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width: VIDEO.width, height: VIDEO.height, frameRate: FPS }, fastStart: "in-memory" });
  let failed: unknown;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failed = e) });
  encoder.configure(config);
  let n = 0;
  try {
    for (const shot of shots) {
      const png = await shot.capture(deck.slides[shot.slide], deck.theme);
      const bitmap = await createImageBitmap(new Blob([toBytes(png)], { type: "image/png" }));
      try {
        for (let f = 0; f < shot.frames; f++, n++) {
          const frame = new VideoFrame(bitmap, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
          encoder.encode(frame, { keyFrame: n % KEY_EVERY === 0 });
          frame.close();
          // Bounded queue: a long hold is hundreds of frames.
          if (encoder.encodeQueueSize > FPS) await encoder.flush();
          if (failed) throw failed;
        }
      } finally {
        bitmap.close();
      }
    }
    await encoder.flush();
    if (failed) throw failed;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  muxer.finalize();
  return new Uint8Array(muxer.target.buffer);
}
