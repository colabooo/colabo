import { describe, expect, it } from "vitest";
import { contrastRatio, hue, luminance } from "./color";
import { lintDeck } from "../lint/rules";
import { en, ko } from "../i18n";
import { newDeck, type Theme } from "./model";
import { DEFAULT_THEME, THEMES, matchPreset, presetTheme, startingDeck } from "./themes";
import { getState } from "../editor/store";
import { bundled, pptxFace, runType } from "../fonts/registry";
import { TYPE_SCALE } from "../kb";

describe("built-in themes", () => {
  for (const { id } of THEMES) {
    const c = presetTheme(id).colors;
    it(`${id}: WCAG AA for text, muted and text on the accent`, () => {
      expect(contrastRatio(c.text, c.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.text, c.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.muted, c.bg)).toBeGreaterThanOrEqual(4.5);
      // plain sets no text on a surface fill (house style: nothing behind text), and its muted #757575 on #f2f2f2 is 4.1.
      if (id !== "plain") expect(contrastRatio(c.muted, c.surface)).toBeGreaterThanOrEqual(4.5);
      // Accent as text on the background, and white or bg-coloured text on an accent fill.
      expect(contrastRatio(c.accent1, c.bg)).toBeGreaterThanOrEqual(4.5);
      expect(Math.max(contrastRatio("#ffffff", c.accent1), contrastRatio(c.bg, c.accent1))).toBeGreaterThanOrEqual(4.5);
      // Chart series and pie slices are graphics: 3:1 (WCAG 1.4.11).
      // plain's accent3 is its pale grey (#e6e6e6, house style), set by hand where it is used: not a chart series tone.
      for (const a of id === "plain" ? [c.accent2] : [c.accent2, c.accent3]) expect(contrastRatio(a, c.bg)).toBeGreaterThanOrEqual(3);
    });
    it(`${id}: surface panels stand out from the background`, () => {
      // CIE L* step; a dark background needs a bigger one to read as a panel (harbor's ~7 does, 5.7 did not).
      const L = (hex: string) => { const y = luminance(hex); return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
      const dark = luminance(c.bg) < 0.18;
      expect(Math.abs(L(c.surface) - L(c.bg))).toBeGreaterThanOrEqual(dark ? 6.5 : 3.5);
    });
    it(`${id}: no purple or indigo, and lint has nothing to say about it`, () => {
      for (const hex of Object.values(c)) {
        const { h, s } = hue(hex);
        expect(h >= 235 && h <= 290 && s >= 20, `${hex} is purple-blue`).toBe(false);
      }
      const d = newDeck();
      d.theme = presetTheme(id);
      expect(lintDeck(d)).toEqual([]);
    });
    it(`${id}: bundled fonts whose heading faces export as one PPTX style`, () => {
      const f = presetTheme(id).fonts;
      for (const font of [f.heading, f.body, f.headingEa, f.mono]) if (font) expect(bundled(font), font).toBeDefined();
      const t = runType({ text: "", font: "heading" }, presetTheme(id));
      // b="1" is one flag for a:latin and a:ea: both faces must be bold-style or neither (else PowerPoint fakes bold).
      expect(pptxFace(t.font, t.weight).bold, id).toBe(pptxFace(t.ea, t.eaWeight).bold);
      // Korean never lighter than 400 (plan repo specs/design-system.md 4.3, rule 4)
      expect(t.eaWeight).toBeGreaterThanOrEqual(400);
    });
    it(`${id}: has a name in both languages`, () => {
      expect(Object.hasOwn(en, `theme.${id}`) && Object.hasOwn(ko, `theme.${id}`)).toBe(true);
    });
  }

  it("headings in Pretendard, Paperlogy or MaruBuri, body in Pretendard; no type role sets mono or capitals", () => {
    for (const p of THEMES) {
      const f: Theme["fonts"] = p.fonts;
      expect(["Pretendard", "Paperlogy", "MaruBuri"], p.id).toContain(f.heading);
      expect(f.body, p.id).toBe("Pretendard");
    }
    for (const [scale, { roles }] of Object.entries(TYPE_SCALE.scales)) for (const [role, faces] of Object.entries(roles))
      for (const f of [faces.latin, faces.hangul]) expect([f.font, f.caps], `${scale} ${role}`).toEqual([undefined, undefined]);
  });

  it("sets the same tokens in every theme, ids unique", () => {
    // receded (ledger): the first grey outside a chart highlight, an optional extra.
    const keys = THEMES.map((p) => Object.keys(p.colors).filter((k) => k !== "receded").sort().join());
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBe("accent1,accent2,accent3,bg,muted,surface,text");
    expect(new Set(THEMES.map((p) => p.id)).size).toBe(THEMES.length);
  });

  it("stage themes set Hangul headings at semibold or lighter (Korean conference statements sit at 500–600)", () => {
    for (const id of ["noir", "night", "daylight"] as const) expect(runType({ text: "가", font: "heading" }, presetTheme(id)).eaWeight, id).toBeLessThanOrEqual(600);
  });

  it("has light and dark themes", () => {
    const dark = THEMES.filter((p) => contrastRatio(p.colors.bg, "#000000") < contrastRatio(p.colors.bg, "#ffffff"));
    expect(dark.length).toBeGreaterThanOrEqual(2);
    expect(THEMES.length - dark.length).toBeGreaterThanOrEqual(2);
  });

  it("matchPreset finds the preset a theme is, and none after an override", () => {
    for (const { id } of THEMES) expect(matchPreset(presetTheme(id))).toBe(id);
    const t: Theme = presetTheme("forest");
    expect(matchPreset({ ...t, colors: { ...t.colors, brand: "#123456" } })).toBe("forest");
    expect(matchPreset({ ...t, colors: { ...t.colors, accent1: "#000000" } })).toBeUndefined();
    expect(matchPreset({ ...t, fonts: { heading: "Georgia", body: "Pretendard" } })).toBeUndefined();
  });

  it("decks the user or agent start use the default built-in theme; newDeck keeps the plain palette", () => {
    expect(matchPreset(startingDeck().theme)).toBe(DEFAULT_THEME);
    expect(matchPreset(getState().deck.theme)).toBe(DEFAULT_THEME); // the app's first deck
    expect(newDeck().theme.colors.accent1).toBe("#2563eb");
  });

  it("presetTheme returns a copy", () => {
    presetTheme("ink").colors.bg = "#000000";
    expect(presetTheme("ink").colors.bg).toBe("#fbf9f6");
  });
});
