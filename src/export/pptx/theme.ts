// Theme part skeleton: ECMA-376 Part 1, 20.1.6 (a:theme, a:clrScheme, a:fontScheme, a:fmtScheme).
// Structure follows the theme1.xml PowerPoint writes for a blank deck ("Office Theme"), trimmed to
// the schema minimum: fmtScheme needs >= 3 entries in each of its four style lists (20.1.4.1.14).
import { newDeck, type Theme } from "../../core/model";
import { NS, XML_DECL, el, parseHex } from "./xml";
import { eaFont, majorEa } from "./text";

const DEFAULTS = newDeck().theme.colors;

export function themeXml(theme: Theme): string {
  const c = (token: string, fallback = DEFAULTS[token]) => {
    const hex = parseHex(theme.colors[token] ?? fallback)?.[0] ?? "000000";
    return el("a:srgbClr", { val: hex });
  };
  const accent1 = theme.colors.accent1 ?? DEFAULTS.accent1;
  const slots: [string, string][] = [
    ["dk1", c("text")],
    ["lt1", c("bg")],
    ["dk2", c("muted")],
    ["lt2", c("surface")],
    ...[1, 2, 3, 4, 5, 6].map((n): [string, string] => [`accent${n}`, c(`accent${n}`, accent1)]),
    ["hlink", c("accent1")],
    ["folHlink", c("muted")],
  ];
  // a:ea: the font itself, or Pretendard for a bundled Latin-only one (as the app draws Hangul). No script="Hang"
  // entry: PowerPoint sets ko-KR text in it instead of a:ea, so a Malgun Gothic one replaced Pretendard even where
  // Pretendard is installed (PowerPoint 2016, Windows; spec v2 4.3.7 assumed it was a fallback).
  const font = (tag: string, face: string, ea = eaFont(face)) => el(tag, {}, [
    el("a:latin", { typeface: face }), el("a:ea", { typeface: ea }), el("a:cs", { typeface: face }),
  ]);
  const phFill = el("a:solidFill", {}, [el("a:schemeClr", { val: "phClr" })]);
  const three = (s: string) => [s, s, s];
  return (
    XML_DECL +
    el("a:theme", { "xmlns:a": NS.a, name: "Colabo" }, [
      el("a:themeElements", {}, [
        el("a:clrScheme", { name: "Colabo" }, slots.map(([slot, clr]) => el(`a:${slot}`, {}, [clr]))),
        el("a:fontScheme", { name: "Colabo" }, [font("a:majorFont", theme.fonts.heading, majorEa(theme)), font("a:minorFont", theme.fonts.body)]),
        el("a:fmtScheme", { name: "Colabo" }, [
          el("a:fillStyleLst", {}, three(phFill)),
          el("a:lnStyleLst", {}, three(el("a:ln", { w: 9525 }, [phFill]))),
          el("a:effectStyleLst", {}, three(el("a:effectStyle", {}, [el("a:effectLst")]))),
          el("a:bgFillStyleLst", {}, three(phFill)),
        ]),
      ]),
    ])
  );
}
