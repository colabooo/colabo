import { describe, it, expect } from "vitest";
import { newDeck } from "../../core/model";
import { color, el, emu, esc, lnW, rot, sz } from "./xml";

describe("units", () => {
  it("converts px to EMU", () => {
    expect(emu(1)).toBe(9525);
    expect(emu(1280)).toBe(12192000);
    expect(emu(720)).toBe(6858000);
    expect(emu(0.5)).toBe(4763);
  });
  it("converts px font size to hundredths of a point", () => {
    expect(sz(24)).toBe(1800);
    expect(sz(13)).toBe(975);
  });
  it("clamps font size to ST_TextFontSize 100..400000", () => {
    expect(sz(0)).toBe(100);
    expect(sz(10000)).toBe(400000);
  });
  it("clamps line width to ST_LineWidth 0..20116800", () => {
    expect(lnW(-1)).toBe(0);
    expect(lnW(4)).toBe(38100);
    expect(lnW(1e6)).toBe(20116800);
  });
  it("converts degrees to 60000ths, normalised to [0, 360)", () => {
    expect(rot(90)).toBe(5400000);
    expect(rot(-90)).toBe(16200000);
    expect(rot(360)).toBe(0);
  });
});

describe("esc", () => {
  it("escapes the five XML specials", () => {
    expect(esc(`a & b < c > d " e ' f`)).toBe("a &amp; b &lt; c &gt; d &quot; e &apos; f");
  });
  it("drops characters XML 1.0 forbids but keeps tab, newline, emoji", () => {
    expect(esc("a\u0000b\u0008c\u000Bd\u001Fe\tf\ng￾h")).toBe("abcde\tf\ngh");
    expect(esc("🎉")).toBe("🎉");
    expect(esc("x\uD800y\uDC00z")).toBe("xyz");
  });
});

describe("el", () => {
  it("self-closes without children and skips undefined attrs", () => {
    expect(el("a:off", { x: 1, y: undefined })).toBe('<a:off x="1"/>');
  });
  it("escapes attribute values and nests children", () => {
    expect(el("p:cNvPr", { name: `<"&'>` }, [el("a:b"), "c"])).toBe('<p:cNvPr name="&lt;&quot;&amp;&apos;&gt;"><a:b/>c</p:cNvPr>');
  });
});

describe("color", () => {
  const theme = { ...newDeck().theme, colors: { ...newDeck().theme.colors, brand: "#ff0000" } };
  it("maps scheme tokens to schemeClr slots", () => {
    expect(color(theme, "bg")).toBe('<a:schemeClr val="lt1"/>');
    expect(color(theme, "text")).toBe('<a:schemeClr val="dk1"/>');
    expect(color(theme, "surface")).toBe('<a:schemeClr val="lt2"/>');
    expect(color(theme, "muted")).toBe('<a:schemeClr val="dk2"/>');
    expect(color(theme, "accent1")).toBe('<a:schemeClr val="accent1"/>');
    expect(color(theme, "accent6")).toBe('<a:schemeClr val="accent6"/>');
  });
  it("resolves other tokens and hex to srgbClr", () => {
    expect(color(theme, "brand")).toBe('<a:srgbClr val="FF0000"/>');
    expect(color(theme, "#abc")).toBe('<a:srgbClr val="AABBCC"/>');
  });
  it("turns opacity and hex alpha into a:alpha", () => {
    expect(color(theme, "text", 0.5)).toBe('<a:schemeClr val="dk1"><a:alpha val="50000"/></a:schemeClr>');
    expect(color(theme, "#00000080")).toBe('<a:srgbClr val="000000"><a:alpha val="50196"/></a:srgbClr>');
    expect(color(theme, "#0008", 0.5)).toBe('<a:srgbClr val="000000"><a:alpha val="26667"/></a:srgbClr>');
  });
  it("carries theme-slot hex alpha onto schemeClr, times opacity", () => {
    const t = { ...theme, colors: { ...theme.colors, surface: "#ffffff80" } };
    expect(color(t, "surface")).toBe('<a:schemeClr val="lt2"><a:alpha val="50196"/></a:schemeClr>');
    expect(color(t, "surface", 0.5)).toBe('<a:schemeClr val="lt2"><a:alpha val="25098"/></a:schemeClr>');
  });
  it("returns undefined for an unknown token", () => {
    expect(color(theme, "nope")).toBeUndefined();
  });
});
