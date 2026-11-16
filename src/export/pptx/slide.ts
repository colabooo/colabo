import { tableXml } from "./table";
import { chartFrame } from "./chart";
import { imageContentBox, imageSourceRect } from "../../core/image";
import { getAsset } from "../../core/assets";
// Slide part: ECMA-376 Part 1, 19.3.1.38 (p:sld), shapes 19.3.1.43 (p:sp) and 19.3.1.19 (p:cxnSp),
// text body 21.1.2. Mirrors src/render/SlideView.tsx: 24px default runs, line-height 1.2, "text" colour,
// body font, shape text centred, CSS border-box strokes, line from top-left to bottom-right.
import type { Element, Paragraph, Run, Slide, Theme } from "../../core/model";
import { NS, XML_DECL, color, el, emu, esc, lnW, rot, solidFill, spcPts, sz } from "./xml";
import { timingXml, type Targets } from "./timing";
import { transitionXml } from "./transition";

const DEFAULT_SIZE = 24;
const ANCHOR = { top: "t", middle: "ctr", bottom: "b" } as const;
const ALGN = { left: "l", center: "ctr", right: "r" } as const;

export const lang = (s: string) => (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(s) ? "ko-KR" : "en-US");

function rPr(r: Run, theme: Theme, opacity: number, tag = "a:rPr") {
  // No run font: the theme's minor (body) font by reference, so PowerPoint's Design → Fonts applies.
  return el(tag, { lang: lang(r.text), sz: sz(r.size ?? DEFAULT_SIZE), b: r.bold ? 1 : undefined, i: r.italic ? 1 : undefined, u: r.underline ? "sng" : undefined }, [
    // Unknown tokens (legacy files only) fall back to the text colour, as the browser inherits it.
    solidFill(color(theme, r.color ?? "text", opacity) ?? color(theme, "text", opacity)),
    el("a:latin", { typeface: r.font ?? "+mn-lt" }),
    el("a:ea", { typeface: r.font ?? "+mn-ea" }),
  ]);
}

function paragraph(p: Paragraph, theme: Theme, opacity: number, align: "left" | "center") {
  // CSS line-height 1.2 is 1.2 × font size; PowerPoint's spcPct is relative to the font's own
  // line metrics, so exact points are the faithful mapping.
  // ponytail: ignores the CSS strut (the paragraph's inherited 12px × 1.2 minimum line box), so runs
  // under 12px export tighter than SlideView; take max(run sizes, strut) if tiny text ever matters.
  const lineH = 1.2 * Math.max(...p.runs.map((r) => r.size ?? DEFAULT_SIZE), p.runs.length ? 0 : DEFAULT_SIZE);
  const pPr = el("a:pPr", { algn: ALGN[p.align ?? align] }, [el("a:lnSpc", {}, [el("a:spcPts", { val: spcPts(lineH) })])]);
  const runs = p.runs
    .filter((r) => r.text)
    .flatMap((r) =>
      r.text
        .replace(/\r/g, "")
        .split("\n")
        .map((line, i) => [
          i > 0 && el("a:br", {}, [rPr(r, theme, opacity)]),
          line && el("a:r", {}, [rPr(r, theme, opacity), el("a:t", {}, [esc(line)])]),
        ]),
    )
    .flat();
  const first = p.runs[0] ?? { text: "" };
  const end = runs.some(Boolean) ? undefined : el("a:endParaRPr", { lang: lang(first.text), sz: sz(first.size ?? DEFAULT_SIZE) });
  return el("a:p", {}, [pPr, ...runs, end]);
}

export function txBody(ps: Paragraph[], theme: Theme, opacity: number, anchor: string, align: "left" | "center", tag = "p:txBody") {
  return el(tag, {}, [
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

// Outer shadow, ECMA-376 Part 1, 20.1.8.49 (a:outerShdw): blurRad and dist in EMU, dir in 1/60000°
// clockwise from +x with y down (as on screen); rotWithShape="0" keeps the offset fixed like CSS.
function effectLst(e: Element, theme: Theme, opacity: number) {
  if (e.type !== "shape" || !e.shadow) return undefined;
  const { color: c, blur, x, y } = e.shadow;
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dir = Math.round(deg * 60000) % 21600000;
  const clr = color(theme, c, opacity) ?? color(theme, "text", opacity);
  return el("a:effectLst", {}, [el("a:outerShdw", { blurRad: emu(blur), dist: emu(Math.hypot(x, y)), dir, algn: "ctr", rotWithShape: 0 }, [clr])]);
}

const geom = (prst: string, gd?: string) => el("a:prstGeom", { prst }, [el("a:avLst", {}, [gd])]);

const sp = (id: number, name: string, spPr: (string | undefined)[], body?: string, txBox?: boolean) =>
  el("p:sp", {}, [
    el("p:nvSpPr", {}, [el("p:cNvPr", { id, name }), el("p:cNvSpPr", { txBox: txBox ? 1 : undefined }), el("p:nvPr")]),
    el("p:spPr", {}, spPr),
    body,
  ]);

/** Whether a shape's text exports as a separate "<name> text" box (ellipse, triangle, line with text). */
export const splitsText = (e: Element) =>
  e.type === "shape" && ["ellipse", "triangle", "line"].includes(e.geometry) && (e.paragraphs ?? []).some((p) => p.runs.some((r) => r.text));

/** p:sp / p:cxnSp / p:grpSp parts for one element; `nextId` hands out shape ids in z-order and records which
 * shapes (and whether they hold text) the element became, for animation targets. `child` emits a group's
 * children (their own ids and targets) under the group's opacity, which DrawingML groups lack. */
function element(e: Element, nextId: (text: boolean) => number, theme: Theme, name: string, alpha: number, child: (c: Element, alpha: number) => string[], images: ReadonlyMap<string, string>, charts: ReadonlyMap<string, string>): string[] {
  const op = (e.opacity ?? 1) * alpha;
  if (e.type === "group") {
    // Children keep slide coordinates: the child space (chOff/chExt) is the group's own box.
    const off = { x: emu(e.x), y: emu(e.y) }, ext = { cx: emu(e.w), cy: emu(e.h) };
    const header = el("p:nvGrpSpPr", {}, [el("p:cNvPr", { id: nextId(false), name }), el("p:cNvGrpSpPr"), el("p:nvPr")]);
    const xf = el("a:xfrm", {}, [el("a:off", off), el("a:ext", ext), el("a:chOff", off), el("a:chExt", ext)]);
    return [el("p:grpSp", {}, [header, el("p:grpSpPr", {}, [xf]), ...e.children.flatMap((c) => child(c, op))])];
  }
  if (e.type === "text")
    return [sp(nextId(true), name, [xfrm(e), geom("rect"), el("a:noFill")], txBody(e.paragraphs, theme, op, ANCHOR[e.verticalAlign ?? "top"], "left"), true)];

  if (e.type === "image") {
    const asset = getAsset(e.assetId);
    if (!asset) throw new Error(`no image asset '${e.assetId}'`);
    const c = imageSourceRect(e, asset);
    const box = imageContentBox(e, asset);
    const picture = { ...e, x: e.x + box.x, y: e.y + box.y, w: box.w, h: box.h };
    const rect = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v * 100000)]));
    return [el("p:pic", {}, [
      el("p:nvPicPr", {}, [el("p:cNvPr", {id:nextId(false), name}),el("p:cNvPicPr", {}, [el("a:picLocks", {noChangeAspect:1})]),el("p:nvPr")]),
      el("p:blipFill", {}, [el("a:blip", {"r:embed":images.get(e.assetId)}, [op !== 1 && el("a:alphaModFix", {amt:Math.round(op*100000)})]),el("a:srcRect", rect),el("a:stretch", {}, [el("a:fillRect")])]),
      el("p:spPr", {}, [xfrm(picture),geom("rect")]),
    ])];
  }
  if (e.type === "table") return [tableXml(e, nextId(false), name, theme, op)];
  if (e.type === "chart") return [chartFrame(e, nextId(false), name, charts.get(e.id)!)];
  const ps = e.paragraphs ?? [];
  const centred = () => txBody(ps, theme, op, "ctr", "center");
  // PowerPoint lays ellipse/triangle text into the inscribed text rectangle, not the full box SlideView
  // uses, and a connector cannot hold text; so that text rides in its own box directly above the shape
  // (the element's box and rotation, so the label sits level in it as in SlideView).
  // A flat line (h = 0) still needs one line of height for its label, centred on the line.
  const lineH = 1.2 * Math.max(0, ...ps.flatMap((p) => p.runs.map((r) => r.size ?? DEFAULT_SIZE)));
  const boxEl = e.h >= lineH ? e : { ...e, y: e.y + (e.h - lineH) / 2, h: lineH };
  const textBox = () => sp(nextId(true), `${name} text`, [xfrm(boxEl), geom("rect"), el("a:noFill")], centred(), true);
  if (e.geometry === "line") {
    const s = e.stroke ?? { color: "text", width: 2 };
    const ln = s.width > 0 ? el("a:ln", { w: lnW(s.width) }, [solidFill(color(theme, s.color, op))]) : el("a:ln", {}, [el("a:noFill")]);
    const spPr = [xfrm(e), geom("line"), ln, effectLst(e, theme, op)];
    const cxn = el("p:cxnSp", {}, [el("p:nvCxnSpPr", {}, [el("p:cNvPr", { id: nextId(false), name }), el("p:cNvCxnSpPr"), el("p:nvPr")]), el("p:spPr", {}, spPr)]);
    return splitsText(e) ? [cxn, textBox()] : [cxn];
  }

  const stroke = e.stroke && e.stroke.width > 0 ? e.stroke : undefined;
  // CSS border-box: the stroke sits inside the box; DrawingML centres it on the path, so shrink the
  // path by half the stroke. The triangle is an SVG polygon in SlideView, centred like DrawingML.
  const inset = stroke && e.geometry !== "triangle" ? stroke.width / 2 : 0;
  const w = e.w - 2 * inset;
  const h = e.h - 2 * inset;
  const radius = Math.max(0, (e.radius ?? 16) - inset);
  const adj = Math.min(50000, Math.round((radius / Math.max(1e-9, Math.min(w, h))) * 100000));
  const gd = e.geometry === "roundRect" ? el("a:gd", { name: "adj", fmla: `val ${adj}` }) : undefined;
  // Unknown tokens (only possible in legacy files) export as noFill, matching the browser ignoring them.
  const fill = e.fill ? solidFill(color(theme, e.fill, op)) : el("a:noFill");
  const ln = stroke ? el("a:ln", { w: lnW(stroke.width) }, [solidFill(color(theme, stroke.color, op))]) : el("a:ln", {}, [el("a:noFill")]);
  const spPr = [xfrm(e, inset), geom(e.geometry, gd), fill, ln, effectLst(e, theme, op)];
  if (splitsText(e)) return [sp(nextId(false), name, spPr), textBox()];
  return [sp(nextId(true), name, spPr, centred())];
}

export const groupHeader = () => [
  el("p:nvGrpSpPr", {}, [el("p:cNvPr", { id: 1, name: "" }), el("p:cNvGrpSpPr"), el("p:nvPr")]),
  el("p:grpSpPr"),
];

/** `morph`: ids of elements paired across a morph transition, written as "!!name" so PowerPoint pairs them. */
export function slideXml(slide: Slide, theme: Theme, morph: ReadonlySet<string> = new Set(), images: ReadonlyMap<string, string> = new Map(), charts: ReadonlyMap<string, string> = new Map()): string {
  let id = 1;
  const targets: Targets = new Map();
  const emit = (e: Element, name: string, alpha: number): string[] => {
    const mine: { spid: number; text: boolean }[] = [];
    targets.set(e.id, mine);
    const nextId = (text: boolean) => (mine.push({ spid: ++id, text }), id);
    return element(e, nextId, theme, name, alpha, (c, a) => emit(c, c.name, a), images, charts);
  };
  const shapes = slide.elements.flatMap((e) => emit(e, morph.has(e.id) ? `!!${e.name}` : e.name, 1));
  const transition = transitionXml(slide.transition);
  // Schema order: cSld, clrMapOvr, transition, timing.
  return (
    XML_DECL +
    el("p:sld", { "xmlns:a": NS.a, "xmlns:r": NS.r, "xmlns:p": NS.p, ...(transition && EXT_NS) }, [
      el("p:cSld", {}, [
        el("p:bg", {}, [el("p:bgPr", {}, [solidFill(color(theme, slide.background)), el("a:effectLst")])]),
        el("p:spTree", {}, [...groupHeader(), ...shapes]),
      ]),
      el("p:clrMapOvr", {}, [el("a:masterClrMapping")]),
      transition,
      timingXml(slide.animations, targets),
    ])
  );
}

const EXT_NS = {
  "xmlns:mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
  "xmlns:p14": "http://schemas.microsoft.com/office/powerpoint/2010/main",
  "xmlns:p159": "http://schemas.microsoft.com/office/powerpoint/2015/09/main",
  "mc:Ignorable": "p14 p159",
};
