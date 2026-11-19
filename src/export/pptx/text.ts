// Text body: ECMA-376 Part 1, 21.1.2. Mirrors src/render/SlideView.tsx: the paragraph's line height (1.2 unless
// set) of the largest run, "text" colour, body font, the run's weight and letter spacing.
import type { Paragraph, Run, Theme } from "../../core/model";
import { lineBox, RUN_SIZE } from "../../core/textLayout";
import { eaFont, pptxFace, runType } from "../../fonts/registry";
import { color, el, emu, esc, solidFill, spcPts, sz } from "./xml";

export const ANCHOR = { top: "t", middle: "ctr", bottom: "b" } as const;
const ALGN = { left: "l", center: "ctr", right: "r" } as const;

// Any fixed GUID will do: PowerPoint reads the field by its type and renumbers it.
const FIELD_ID = "{5C7A2F1E-3B4D-4E8A-9C1F-6D2B8E0A4F73}";

export const lang = (s: string) => (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(s) ? "ko-KR" : "en-US");

export { eaFont };

/** The faces a run is written with (also what the export's font warning lists). A heading whose Hangul takes another
 * weight names both static faces; b="1" follows the Latin face (the theme pairs agree, themes.test.ts). */
/** The theme's major (heading) East Asian font, as theme.ts writes it. */
export const majorEa = (theme: Theme) => theme.fonts.headingEa ?? eaFont(theme.fonts.heading);

export function runFaces(r: Run, theme: Theme) {
  const t = runType(r, theme), italic = !!r.italic;
  const latin = pptxFace(t.font, t.weight, italic), ea = pptxFace(t.ea, t.eaWeight, italic);
  return { latin: latin.typeface, ea: ea.typeface, bold: latin.bold };
}

function rPr(r: Run, theme: Theme, opacity: number, size: number, tag = "a:rPr") {
  // Weights other than 400/700 are static family names ("Pretendard SemiBold"); bold is the family's bold style.
  // Without a run font and at the body font's own name: the theme's minor font by reference, so PowerPoint's
  // Design → Fonts applies.
  const f = runFaces(r, theme), body = theme.fonts.body, major = theme.fonts.heading;
  const px = r.size ?? size;
  // tracking is 1/1000 em; spc is 1/100 pt: tracking/1000 × size(pt) × 100.
  const spc = r.tracking ? Math.max(-400000, Math.min(400000, Math.round((r.tracking * px * 0.75) / 10))) : undefined;
  return el(tag, { lang: lang(r.text), sz: sz(px), b: f.bold ? 1 : undefined, i: r.italic ? 1 : undefined, u: r.underline ? "sng" : undefined, spc }, [
    // Unknown tokens (legacy files only) fall back to the text colour, as the browser inherits it.
    solidFill(color(theme, r.color ?? "text", opacity) ?? color(theme, "text", opacity)),
    el("a:latin", { typeface: !r.font && f.latin === body ? "+mn-lt" : r.font === "heading" && f.latin === major ? "+mj-lt" : f.latin }),
    el("a:ea", { typeface: !r.font && f.ea === eaFont(body) ? "+mn-ea" : r.font === "heading" && f.ea === majorEa(theme) ? "+mj-ea" : f.ea }),
  ]);
}

function paragraph(p: Paragraph, theme: Theme, opacity: number, align: "left" | "center", size: number) {
  // CSS line-height 1.2 is 1.2 × font size; PowerPoint's spcPct is relative to the font's own
  // line metrics, so exact points are the faithful mapping. SlideView sizes each paragraph to the
  // same largest run, so its line box matches.
  // latinLnBrk="0": words, Korean ones included (lang ko-KR), wrap whole, as SlideView's word-break: keep-all. Office's
  // default is 0 too, but Korean templates set 1 on their levels, and an explicit value survives pasting into them.
  const pPr = el("a:pPr", { algn: ALGN[p.align ?? align], latinLnBrk: 0 }, [el("a:lnSpc", {}, [el("a:spcPts", { val: spcPts(lineBox(p, size)) })])]);
  const runs = p.runs
    .filter((r) => r.text)
    .flatMap((r) =>
      r.text
        .replace(/\r/g, "")
        .split("\n")
        .map((line, i) => [
          i > 0 && el("a:br", {}, [rPr(r, theme, opacity, size)]),
          // A slide-number field stays live in PowerPoint (CT_TextField: rPr, pPr, t); its text is the number at export.
          line && (r.field ? el("a:fld", { id: FIELD_ID, type: "slidenum" }, [rPr(r, theme, opacity, size), el("a:t", {}, [esc(line)])])
            : el("a:r", {}, [rPr(r, theme, opacity, size), el("a:t", {}, [esc(line)])])),
        ]),
    )
    .flat();
  const first = p.runs[0] ?? { text: "" };
  const end = runs.some(Boolean) ? undefined : el("a:endParaRPr", { lang: lang(first.text), sz: sz(first.size ?? size) });
  return el("a:p", {}, [pPr, ...runs, end]);
}

/** `size`: the size of runs without one (24px on slides, 18px in table cells); `inset`: body insets in px. */
export function txBody(ps: Paragraph[], theme: Theme, opacity: number, anchor: string, align: "left" | "center", tag = "p:txBody", size = RUN_SIZE, inset = { x: 0, y: 0 }) {
  const [x, y] = [emu(inset.x), emu(inset.y)];
  return el(tag, {}, [
    el("a:bodyPr", { wrap: "square", lIns: x, tIns: y, rIns: x, bIns: y, anchor }, [el("a:noAutofit")]),
    el("a:lstStyle"),
    ...(ps.length ? ps : [{ runs: [] }]).map((p) => paragraph(p, theme, opacity, align, size)),
  ]);
}
