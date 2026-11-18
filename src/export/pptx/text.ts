// Text body: ECMA-376 Part 1, 21.1.2. Mirrors src/render/SlideView.tsx: line-height 1.2 of the largest run,
// "text" colour, body font.
import type { Paragraph, Run, Theme } from "../../core/model";
import { lineBox, RUN_SIZE } from "../../core/textLayout";
import { color, el, emu, esc, solidFill, spcPts, sz } from "./xml";

export const ANCHOR = { top: "t", middle: "ctr", bottom: "b" } as const;
const ALGN = { left: "l", center: "ctr", right: "r" } as const;

export const lang = (s: string) => (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(s) ? "ko-KR" : "en-US");

function rPr(r: Run, theme: Theme, opacity: number, size: number, tag = "a:rPr") {
  // No run font: the theme's minor (body) font by reference, so PowerPoint's Design → Fonts applies.
  return el(tag, { lang: lang(r.text), sz: sz(r.size ?? size), b: r.bold ? 1 : undefined, i: r.italic ? 1 : undefined, u: r.underline ? "sng" : undefined }, [
    // Unknown tokens (legacy files only) fall back to the text colour, as the browser inherits it.
    solidFill(color(theme, r.color ?? "text", opacity) ?? color(theme, "text", opacity)),
    el("a:latin", { typeface: r.font ?? "+mn-lt" }),
    el("a:ea", { typeface: r.font ?? "+mn-ea" }),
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
          line && el("a:r", {}, [rPr(r, theme, opacity, size), el("a:t", {}, [esc(line)])]),
        ]),
    )
    .flat();
  const first = p.runs[0] ?? { text: "" };
  const end = runs.some(Boolean) ? undefined : el("a:endParaRPr", { lang: lang(first.text), sz: sz(first.size ?? size) });
  return el("a:p", {}, [pPr, ...runs, end]);
}

/** `size`: the size of runs without one (24px on slides, 18px in table cells); `inset`: body insets in px. */
export function txBody(ps: Paragraph[], theme: Theme, opacity: number, anchor: string, align: "left" | "center", tag = "p:txBody", size = RUN_SIZE, inset = { x: 0, y: 0 }) {
  const [x, y] = [emu(Math.max(0, inset.x)), emu(Math.max(0, inset.y))];
  return el(tag, {}, [
    el("a:bodyPr", { wrap: "square", lIns: x, tIns: y, rIns: x, bIns: y, anchor }, [el("a:noAutofit")]),
    el("a:lstStyle"),
    ...(ps.length ? ps : [{ runs: [] }]).map((p) => paragraph(p, theme, opacity, align, size)),
  ]);
}
