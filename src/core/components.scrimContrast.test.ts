// How dense the scrim is set for contrast: only as much as, and where, the words need; dense enough that every run
// passes at it. Each case is worked by hand from the theme's colours in the comments (round r1b).
import { describe, expect, it } from "vitest";
import { newDeck } from "./model";
import { applyOps } from "./ops";
import { walk } from "./tree";
import { getAsset, putAsset } from "./assets";
import { lintDeck } from "../lint/rules";

describe("a photo behind text: the scrim shades only as much as, and where, the words need", () => {
  // A 1 × 1 PNG whose 8 × 8 colour grid each case sets (as lint's tests do), so the photo's brightness is known.
  let id = "";
  const photo = async (cell: string) => {
    id ||= await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    getAsset(id)!.grid = Array(64).fill(cell);
    return id;
  };
  const scrimOn = async (recipe: string, preset: string, cell: string) => {
    const d = applyOps(newDeck(), [{ op: "setTheme", preset, recipe }]);
    if (!d.ok) throw new Error(d.message);
    const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "밤에도 환하면\n잠이 얕아집니다", support: "빛이 멜라토닌 분비를 줄입니다" }, images: { image: await photo(cell) } }]);
    if (!r.ok) throw new Error(r.message);
    const els = walk(r.deck.slides[0].elements).map((x) => x.el), scrim = els.find((e) => e.name === "scrim") as { fill: { stops: { alpha: number; color: string }[] } };
    const colours = els.flatMap((e) => (e.type === "text" ? e.paragraphs.flatMap((p) => p.runs.map((u) => u.color ?? "text")) : []));
    return { alphas: scrim.fill.stops.map((s) => s.alpha), scrim: scrim.fill.stops[0].color, colours, lint: lintDeck(r.deck).filter((w) => w.rule === "text-on-image" || w.rule === "contrast") };
  };
  it("night (text #f3f3f0 on bg #050506): over a dark photo (#14161a) the text already clears 3:1, so the scrim is clear", async () => {
    // contrast(#f3f3f0, #14161a) ≈ 16:1 ≥ 3 × 1.05 everywhere: every point needs alpha 0.
    const { alphas, lint } = await scrimOn("keynote", "night", "#14161aff");
    expect(alphas).toEqual([0, 0, 0]);
    expect(lint).toEqual([]);
  });
  it("night over a bright photo (#e8e8e8): the words flip to the dark side instead of fogging the photo (r2)", async () => {
    // Its own way, #f3f3f0 on #e8e8e8 is about 1.1:1 and needs the #050506 scrim at about 0.62 (over FLIP_AT 0.25).
    // Flipped, #050506 on #e8e8e8 is about 16:1 bare: no scrim at all. The payoff's accent1 #5ec8f2 is 1.6:1 there, past any
    // scrim in #f3f3f0: it is set darker in its own hue, to 5:1 (W6b item 3).
    const r = await scrimOn("keynote", "night", "#e8e8e8ff");
    expect(r.alphas).toEqual([0, 0, 0]);
    expect(r.scrim).toBe("text");
    expect(r.colours).toEqual(["bg", "#006f90", "bg"]);
    expect(r.lint).toEqual([]);
  });
  it("daylight (text #121214): a bright photo needs nothing; on a dark one (#14161a) the words go light, bare", async () => {
    expect((await scrimOn("launch", "daylight", "#e8e8e8ff")).alphas).toEqual([0, 0, 0]);
    // #f4f4f1 on #14161a is about 16:1. The payoff's accent1 #0a62c2 (L 0.120) is 2.9:1 on #14161a (L 0.0078), under
    // 3 × 1.05, and a scrim in #121214 only darkens what is behind it: it never passes as it is, and is set lighter in its
    // own hue, to 7:1 (W6b item 3).
    const dark = await scrimOn("launch", "daylight", "#14161aff");
    expect(dark.alphas).toEqual([0, 0, 0]);
    expect(dark.colours).toEqual(["bg", "#5ba1ff", "bg"]);
    expect(dark.lint).toEqual([]);
  });
});

describe("the scrim when contrast does not grow with it (r1b, in-app daylight × night-city photo)", () => {
  // daylight accent #0a62c2 on a dark cell #0e0f1d is 3.2:1 bare (passes 3:1); the dark text above it needs the light
  // scrim at ~0.73, where the accent drops to 2.9:1. The scrim must be dense enough that every run passes at it.
  it("an accent payoff over a dark part of the photo still clears 3:1 once the scrim is set for the dark text", async () => {
    const id = await putAsset(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)));
    getAsset(id)!.grid = Array(64).fill("#0e0f1dff");
    const d = applyOps(newDeck(), [{ op: "setTheme", preset: "daylight", recipe: "launch" }]);
    if (!d.ok) throw new Error(d.message);
    const r = applyOps(d.deck, [{ op: "insertComponent", slide: 0, component: "statement-center", text: { claim: "밤에도 환하면\n잠이 얕아집니다" }, images: { image: id } }]);
    if (!r.ok) throw new Error(r.message);
    expect(lintDeck(r.deck).filter((w) => w.rule === "text-on-image")).toEqual([]);
  });
});
