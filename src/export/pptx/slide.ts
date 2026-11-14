// Slide part: ECMA-376 Part 1, 19.3.1.38 (p:sld), shapes 19.3.1.43 (p:sp) and 19.3.1.19 (p:cxnSp),
// text body 21.1.2. Mirrors src/render/SlideView.tsx: 24px default runs, line-height 1.2, "text" colour,
// body font, shape text centred, CSS border-box strokes, line from top-left to bottom-right.
import type { Element, Paragraph, Run, Slide, Theme } from "../../core/model";
import { NS, XML_DECL, color, el, emu, esc, rot, solidFill, sz } from "./xml";

const DEFAULT_SIZE = 24;
const ANCHOR = { top: "t", middle: "ctr", bottom: "b" } as const;
const ALGN = { left: "l", center: "ctr", right: "r" } as const;

export const lang = (s: string) => (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(s) ? "ko-KR" : "en-US");

function rPr(r: Run, theme: Theme, opacity: number, tag = "a:rPr") {
  const face = r.font ?? theme.fonts.body;
  return el(tag, { lang: lang(r.text), sz: sz(r.size ?? DEFAULT_SIZE), b: r.bold ? 1 : undefined, i: r.italic ? 1 : undefined, u: r.underline ? "sng" : undefined }, [
    solidFill(color(theme, r.color ?? "text", opacity) ?? color(theme, "text", opacity)),
    el("a:latin", { typeface: face }),
    el("a:ea", { typeface: face }),
  ]);
}

function paragraph(p: Paragraph, theme: Theme, opacity: number, align: "left" | "center") {
  // CSS line-height 1.2 is 1.2 × font size; PowerPoint's spcPct is relative to the font's own
  // line metrics, so exact points are the faithful mapping.
  const lineH = 1.2 * Math.max(...p.runs.map((r) => r.size ?? DEFAULT_SIZE), p.runs.length ? 0 : DEFAULT_SIZE);
  const pPr = el("a:pPr", { algn: ALGN[p.align ?? align] }, [el("a:lnSpc", {}, [el("a:spcPts", { val: Math.round(lineH * 75) })])]);
  const runs = p.runs
    .filter((r) => r.text)
    .flatMap((r) =>
      r.text.split("\n").map((line, i) => [
        i > 0 && el("a:br", {}, [rPr(r, theme, opacity)]),
        line && el("a:r", {}, [rPr(r, theme, opacity), el("a:t", {}, [esc(line)])]),
      ]),
    )
    .flat();
  const first = p.runs[0] ?? { text: "" };
  const end = runs.some(Boolean) ? undefined : el("a:endParaRPr", { lang: lang(first.text), sz: sz(first.size ?? DEFAULT_SIZE) });
  return el("a:p", {}, [pPr, ...runs, end]);
}

export function txBody(ps: Paragraph[], theme: Theme, opacity: number, anchor: string, align: "left" | "center") {
  return el("p:txBody", {}, [
    el("a:bodyPr", { wrap: "square", lIns: 0, tIns: 0, rIns: 0, bIns: 0, anchor }, [el("a:noAutofit")]),
    el("a:lstStyle"),
    ...(ps.length ? ps : [{ runs: [] }]).map((p) => paragraph(p, theme, opacity, align)),
  ]);
}

const xfrm = (e: Element, inset = 0) =>
  el("a:xfrm", { rot: e.rotation ? rot(e.rotation) : undefined }, [
    el("a:off", { x: emu(e.x + inset), y: emu(e.y + inset) }),
    el("a:ext", { cx: emu(Math.max(0, e.w - 2 * inset)), cy: emu(Math.max(0, e.h - 2 * inset)) }),
  ]);

const geom = (prst: string, gd?: string) => el("a:prstGeom", { prst }, [el("a:avLst", {}, [gd])]);

function element(e: Element, id: number, theme: Theme): string {
  const op = e.opacity ?? 1;
  const cNvPr = el("p:cNvPr", { id, name: e.name });
  if (e.type === "text") {
    return el("p:sp", {}, [
      el("p:nvSpPr", {}, [cNvPr, el("p:cNvSpPr", { txBox: 1 }), el("p:nvPr")]),
      el("p:spPr", {}, [xfrm(e), geom("rect"), el("a:noFill")]),
      txBody(e.paragraphs, theme, op, ANCHOR[e.verticalAlign ?? "top"], "left"),
    ]);
  }
  const stroke = e.stroke && e.stroke.width > 0 ? e.stroke : undefined;
  if (e.geometry === "line") {
    const ln = el("a:ln", { w: emu(stroke?.width ?? 2) }, [solidFill(color(theme, stroke?.color ?? "text", op))]);
    return el("p:cxnSp", {}, [
      el("p:nvCxnSpPr", {}, [cNvPr, el("p:cNvCxnSpPr"), el("p:nvPr")]),
      el("p:spPr", {}, [xfrm(e), geom("line"), ln]),
    ]);
  }
  // CSS border-box: the stroke sits inside the box; DrawingML centres it on the path, so shrink the
  // path by half the stroke. The triangle is an SVG polygon in SlideView, centred like DrawingML.
  const inset = stroke && e.geometry !== "triangle" ? stroke.width / 2 : 0;
  const w = e.w - 2 * inset;
  const h = e.h - 2 * inset;
  const radius = Math.max(0, (e.radius ?? 16) - inset);
  const adj = Math.min(50000, Math.round((radius / Math.max(1e-9, Math.min(w, h))) * 100000));
  const gd = e.geometry === "roundRect" ? el("a:gd", { name: "adj", fmla: `val ${adj}` }) : undefined;
  const fill = e.fill ? solidFill(color(theme, e.fill, op)) : el("a:noFill");
  const ln = stroke ? el("a:ln", { w: emu(stroke.width) }, [solidFill(color(theme, stroke.color, op))]) : el("a:ln", {}, [el("a:noFill")]);
  return el("p:sp", {}, [
    el("p:nvSpPr", {}, [cNvPr, el("p:cNvSpPr"), el("p:nvPr")]),
    el("p:spPr", {}, [xfrm(e, inset), geom(e.geometry, gd), fill, ln]),
    txBody(e.paragraphs ?? [], theme, op, "ctr", "center"),
  ]);
}

export const groupHeader = () => [
  el("p:nvGrpSpPr", {}, [el("p:cNvPr", { id: 1, name: "" }), el("p:cNvGrpSpPr"), el("p:nvPr")]),
  el("p:grpSpPr"),
];

export function slideXml(slide: Slide, theme: Theme): string {
  return (
    XML_DECL +
    el("p:sld", { "xmlns:a": NS.a, "xmlns:r": NS.r, "xmlns:p": NS.p }, [
      el("p:cSld", {}, [
        el("p:bg", {}, [el("p:bgPr", {}, [solidFill(color(theme, slide.background)), el("a:effectLst")])]),
        el("p:spTree", {}, [...groupHeader(), ...slide.elements.map((e, i) => element(e, i + 2, theme))]),
      ]),
      el("p:clrMapOvr", {}, [el("a:masterClrMapping")]),
    ])
  );
}
