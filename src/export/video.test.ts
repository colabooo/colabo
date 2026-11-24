import { describe, expect, it, vi } from "vitest";
import { newDeck, newSlide, type Deck } from "../core/model";
import { applyOps } from "../core/ops";
import { FPS, planSeconds, saveMp4, videoPlan } from "./video";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
const capture = vi.fn(async () => "AAAA");
vi.mock("../render/capture", () => ({ captureSlide: () => capture(), captureStepAt: () => capture(), captureTransition: () => capture(), toBytes: () => new Uint8Array([1, 2, 3]) }));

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
    invoke.mockReset().mockResolvedValue(false);
    capture.mockClear();
    await expect(saveMp4(demo(), "/tmp/a.mp4", { config: null })).rejects.toThrow(/^mp4_unsupported: .*no H\.264 video encoder.*ffmpeg is not on Colabo's PATH/);
    expect(invoke).toHaveBeenCalledWith("ffmpeg_available");
    expect(capture).not.toHaveBeenCalled();
  });
  it("hands the distinct frames to ffmpeg when only it is there", async () => {
    invoke.mockReset().mockImplementation(async (cmd: string) => cmd === "ffmpeg_available");
    const d = newDeck(); d.slides.push(newSlide());
    expect(await saveMp4(d, "/tmp/a.mp4", { config: null, hold: 2 })).toEqual({ seconds: 4, encoder: "ffmpeg libx264" });
    const [, body, opts] = invoke.mock.calls.find((c) => c[0] === "ffmpeg_mp4")!;
    expect(body).toEqual(new Uint8Array([1, 2, 3, 1, 2, 3]));
    expect(opts.headers).toEqual({ "x-colabo-path": '"/tmp/a.mp4"', "x-colabo-frames": "[[3,60],[3,60]]" });
  });
});
