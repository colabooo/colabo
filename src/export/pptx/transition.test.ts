import { describe, expect, it } from "vitest";
import { transitionXml } from "./transition";

describe("transitionXml", () => {
  it("writes nothing for none", () => {
    expect(transitionXml({ effect: "none", duration: 0 })).toBe("");
  });

  it("matches PowerPoint's Fade: p14 choice with the duration, spd-only fallback", () => {
    // office-kit/pptx test/fixtures/native/transitions/03-fade.xml (PowerPoint-saved, 700 ms).
    expect(transitionXml({ effect: "fade", duration: 700 })).toBe(
      '<mc:AlternateContent><mc:Choice Requires="p14"><p:transition spd="med" p14:dur="700"><p:fade/></p:transition></mc:Choice><mc:Fallback><p:transition spd="med"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>',
    );
  });

  it("picks the fallback speed nearest the duration (fast 500, med 750, slow 1000 ms)", () => {
    // PowerPoint saves 700 ms Fade as med and 1000 ms Push as slow (office-kit captures 03-fade, 04-push).
    const spd = (duration: number) => /<mc:Fallback><p:transition spd="(\w+)"/.exec(transitionXml({ effect: "fade", duration }))![1];
    expect([0, 625, 626, 700, 875, 876, 1000].map(spd)).toEqual(["fast", "fast", "med", "med", "med", "slow", "slow"]);
  });

  it("writes push/wipe dir as the direction of travel, opposite the side the slide comes from", () => {
    const dir = (effect: "push" | "wipe", from?: "left" | "right" | "top" | "bottom") =>
      [...transitionXml({ effect, duration: 400, ...(from && { from }) }).matchAll(new RegExp(`<p:${effect} dir="(\\w)"/>`, "g"))].map((m) => m[1]);
    expect(dir("push", "bottom")).toEqual(["u", "u"]);
    expect(dir("push", "top")).toEqual(["d", "d"]);
    expect(dir("push", "left")).toEqual(["r", "r"]);
    expect(dir("wipe", "right")).toEqual(["l", "l"]);
    expect(dir("push")).toEqual(["u", "u"]); // PowerPoint's default Push: from bottom, dir="u"
    expect(dir("wipe")).toEqual(["l", "l"]); // PowerPoint's default Wipe: from right, dir="l"
  });

  it("matches PowerPoint's Morph: p159 choice, fade fallback", () => {
    // office-kit/pptx test/fixtures/native/transitions/02-morph.xml (PowerPoint-saved, 2000 ms).
    expect(transitionXml({ effect: "morph", duration: 2000 })).toBe(
      '<mc:AlternateContent><mc:Choice Requires="p159"><p:transition spd="slow" p14:dur="2000"><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>',
    );
    expect(transitionXml({ effect: "morph", duration: 700 })).toContain('<mc:Fallback><p:transition spd="med"><p:fade/></p:transition></mc:Fallback>');
  });
});
