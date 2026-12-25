import type { CSSProperties, ReactNode } from "react";
import { SLIDE_H, SLIDE_W, cssGradient, cssPaint, gradientOf, paintColor, resolveColor, shapeStroke, textVAlign, type Element, type Paragraph, type Run, type Slide, type Theme } from "../core/model";
import { anchors, cellFill, cellKey, cellParagraphs, cellStyle, drawnColumns, hRule, styledTable, tableOutset, vRule } from "../core/table";
import { assetUrl, getAsset } from "../core/assets";
import { imageContentBox, imageSourceRect } from "../core/image";
import { CELL_PAD, CELL_RUN_SIZE, LINE_HEIGHT, RUN_SIZE, SHAPE_INSET, lineBox, linePx, listIndent, listMarkers, paragraphSize } from "../core/textLayout";
import { cssFamily, isFontToken, runCss, runType } from "../fonts/registry";
import { Chart } from "./Chart";

/** The element (or table cell) being typed in, and the editor's text field that replaces its paragraphs.
 * Only the editor passes one; passive renders and exports never load the editing code. */
export type SlideEdit = { id: string; cell?: { row: number; col: number }; field(ps: Paragraph[]): ReactNode };

type Props = {
  slide: Slide;
  theme: Theme;
  scale?: number;
  edit?: SlideEdit | null;
  hidden?: Set<string>;
};

const justify = { top: "flex-start", middle: "center", bottom: "flex-end" } as const;

// Generic fallback so a missing font drops to sans, not the serif default (bundled Latin fonts: Pretendard first).
const family = cssFamily;

// A theme-font run ("heading", "mono") takes the theme's family and, for headings, its weight.
// A gradient run paints its gradient through the glyphs (each line the whole gradient), as PPTX a:rPr/a:gradFill.
export const runPaint = (r: Run, theme: Theme): CSSProperties => {
  const g = gradientOf(theme, r.color);
  if (!g) return { color: r.color && paintColor(theme, r.color) };
  return { color: "transparent", WebkitTextFillColor: "transparent", backgroundImage: cssGradient(theme, g), WebkitBackgroundClip: "text", backgroundClip: "text", WebkitBoxDecorationBreak: "clone", boxDecorationBreak: "clone" };
};
const runStyle = (r: Run, theme: Theme, defaultSize: number): CSSProperties => ({
  fontWeight: isFontToken(r.font) ? runType(r, theme).weight : r.weight ?? (r.bold ? 700 : undefined),
  letterSpacing: r.tracking ? `${r.tracking / 1000}em` : undefined,
  fontStyle: r.italic ? "italic" : undefined,
  textDecoration: r.underline ? "underline" : undefined,
  ...runPaint(r, theme),
  fontSize: r.size ?? defaultSize,
  fontFamily: r.font ? runCss(r, theme) : family(theme.fonts.body),
});

// The paragraph's own size is its line strut: its line height (1.2 unless set) of the largest run (the default with no runs), as
// PPTX export spaces lines. Inherited from the container instead, small runs would get a taller line.

// The strut's font is the largest run's: in the body font a heading face (Black Han Sans, Geist) would sit on a
// different baseline and stretch the line past its line height. Undefined (inherit the body font) when that run has none.
export const strutFamily = (p: Paragraph, theme: Theme, defaultSize: number) => {
  const s = paragraphSize(p, defaultSize), r = p.runs.find((x) => (x.size ?? defaultSize) === s);
  return r?.font ? runCss(r, theme) : undefined;
};

function Paragraphs({ ps, theme, defaultSize = RUN_SIZE }: { ps: Paragraph[]; theme: Theme; defaultSize?: number }) {
  const markers = listMarkers(ps);
  return ps.map((p, i) => (
    // The strut and every run in whole px (lineBox, linePx): a run at the strut's size with a fractional line would
    // stretch the line in Chromium past what WebKit draws. A list item hangs its marker (the first run's style) in the
    // indent, at the first line.
    <p key={i} style={{ margin: 0, textAlign: p.align, fontSize: paragraphSize(p, defaultSize), lineHeight: `${lineBox(p, defaultSize)}px`, fontFamily: strutFamily(p, theme, defaultSize), ...(markers[i] && { position: "relative", paddingLeft: listIndent(p, defaultSize) }) }}>
      {markers[i] && <span aria-hidden="true" data-marker="" style={{ position: "absolute", left: 0, top: 0, lineHeight: `${lineBox(p, defaultSize)}px`, ...runStyle({ ...(p.runs[0] ?? { text: "" }), underline: false }, theme, defaultSize) }}>{markers[i]}</span>}
      {p.runs.map((r, j) => (
        <span key={j} style={{ lineHeight: `${linePx(p.lineHeight ?? LINE_HEIGHT, r.size ?? defaultSize)}px`, ...runStyle(r, theme, defaultSize) }}>
          {r.text}
        </span>
      ))}
      {p.runs.every((r) => !r.text) && "​"}
    </p>
  ));
}

/** A line's arrowheads (filled triangles 6 × the stroke long, 5 × it wide, the tip on the line's end) as SVG points, and
 * the line's ends, pulled back half a head inside each head so the stroke's butt end never pokes through the tip. */
export function arrowHeads(w: number, h: number, sw: number, arrow?: "start" | "end" | "both") {
  const len = Math.hypot(w, h), ux = len ? w / len : 0, uy = len ? h / len : 0, hl = 6 * sw, hb = 2.5 * sw;
  const at = (tx: number, ty: number, dx: number, dy: number) => { // tip, and the unit vector from the base toward it
    const bx = tx - dx * hl, by = ty - dy * hl, r = (v: number) => Math.round(v * 100) / 100;
    return `${r(tx)},${r(ty)} ${r(bx - dy * hb)},${r(by + dx * hb)} ${r(bx + dy * hb)},${r(by - dx * hb)}`;
  };
  const start = !!len && sw > 0 && (arrow === "start" || arrow === "both"), end = !!len && sw > 0 && (arrow === "end" || arrow === "both");
  return {
    x1: start ? (ux * hl) / 2 : 0, y1: start ? (uy * hl) / 2 : 0, x2: end ? w - (ux * hl) / 2 : w, y2: end ? h - (uy * hl) / 2 : h,
    heads: [...(start ? [at(0, 0, -ux, -uy)] : []), ...(end ? [at(w, h, ux, uy)] : [])],
  };
}

function Geometry({ el, theme }: { el: Element & { type: "shape" }; theme: Theme }) {
  const fill = el.fill ? cssPaint(theme, el.fill, el.geometry === "ellipse") : "transparent";
  const stroke = el.stroke && { color: resolveColor(theme, el.stroke.color), width: el.stroke.width };
  const sh = el.shadow && `${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${resolveColor(theme, el.shadow.color)}`;
  // box-shadow would draw the box; SVG shapes cast their own outline.
  const svgShadow = sh ? { filter: `drop-shadow(${sh})` } : undefined;
  if (el.geometry === "line") {
    const line = shapeStroke(el)!, a = arrowHeads(el.w, el.h, line.width, el.arrow);
    // Drawn in px with no viewBox: lines are often flat (h = 0), and a zero-height viewBox renders nothing.
    // The transparent wide stroke underneath is the hit area, so a 2px line can still be clicked.
    // min 1px: Chromium does not paint an outer <svg> whose used width or height is 0.
    return (
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible", minWidth: 1, minHeight: 1, ...svgShadow }}>
        <line x1={0} y1={0} x2={el.w} y2={el.h} stroke="transparent" strokeWidth={10} style={{ pointerEvents: "stroke" }} />
        <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke={resolveColor(theme, line.color)} strokeWidth={line.width} />
        {a.heads.map((pts, i) => <polygon key={i} points={pts} fill={resolveColor(theme, line.color)} />)}
      </svg>
    );
  }
  // A gradient triangle: the box's background clipped to the triangle (SVG fill takes no CSS gradient).
  if (el.geometry === "triangle" && el.fill && gradientOf(theme, el.fill))
    return <div style={{ position: "absolute", inset: 0, background: fill, clipPath: "polygon(50% 0, 100% 100%, 0 100%)" }} />;
  if (el.geometry === "triangle") {
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${el.w} ${el.h}`} style={{ position: "absolute", inset: 0, overflow: "visible", ...svgShadow }}>
        <polygon points={`${el.w / 2},0 ${el.w},${el.h} 0,${el.h}`} fill={fill} stroke={stroke?.color} strokeWidth={stroke?.width} />
      </svg>
    );
  }
  const radius = el.geometry === "ellipse" ? "50%" : el.geometry === "roundRect" ? (el.radius ?? 16) : 0;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: fill,
        borderRadius: radius,
        border: stroke ? `${stroke.width}px solid ${stroke.color}` : undefined,
        boxSizing: "border-box",
        boxShadow: sh,
      }}
    />
  );
}

type ViewProps = Pick<Props, "theme" | "edit" | "hidden"> & { el: Element; origin?: { x: number; y: number } };

// Outer node: box, rotation, opacity, visibility. Inner node (data-anim-for): layout and content,
// so playback can animate transform/opacity/clip-path without clobbering the element's own.
// A group is a container at its box; its children (slide coordinates) are placed relative to it, so
// animating the group's inner node carries them. Only children take pointer events, so a press always
// lands on a leaf and the canvas picks the group from there.
function ElementView({ el, theme, edit, hidden, origin = { x: 0, y: 0 } }: ViewProps) {
  const ps = el.paragraphs ?? [];
  const isText = el.type === "text";
  const outer: CSSProperties = {
    position: "absolute",
    left: el.x - origin.x,
    top: el.y - origin.y,
    width: el.w,
    height: el.h,
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
    opacity: el.opacity,
    visibility: hidden?.has(el.id) ? "hidden" : undefined,
    pointerEvents: el.type === "group" ? "none" : "auto",
  };
  if (el.type === "group")
    return (
      <div data-el-id={el.id} style={outer}>
        <div data-anim-for={el.id} style={{ position: "absolute", inset: 0 }}>
          {el.children.map((c) => (
            <ElementView key={c.id} el={c} theme={theme} edit={edit} hidden={hidden} origin={el} />
          ))}
        </div>
      </div>
    );
  if (el.type === "image") {
    const asset = el.assetId ? getAsset(el.assetId) : undefined;
    const box = asset ? imageContentBox(el, asset) : { x: 0, y: 0, w: el.w, h: el.h };
    // Radius and mask clip the picture box (PPTX: the picture's own prstGeom); an empty slot is a surface panel.
    const corner = el.mask === "ellipse" ? "50%" : el.radius || undefined;
    const clip: CSSProperties = { overflow: "hidden", borderRadius: corner };
    let content: ReactNode;
    if (asset) {
      const c = imageSourceRect(el, asset), sw = 1-c.l-c.r, sh = 1-c.t-c.b;
      content = <img data-asset-id={el.assetId} src={assetUrl(el.assetId!)} alt={el.name} draggable={false} style={{position:"absolute",width:`${100/sw}%`,height:`${100/sh}%`,left:`${-c.l*100/sw}%`,top:`${-c.t*100/sh}%`,objectFit:el.fit,filter:el.grayscale?"grayscale(1)":undefined}} />;
    }
    // The shadow follows the picture's shape (its clip and stroke), as PPTX outerShdw on the picture.
    const sh = asset && el.shadow && `drop-shadow(${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${resolveColor(theme, el.shadow.color)})`;
    const at: CSSProperties = { position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, filter: sh || undefined };
    const stroke = el.stroke && el.stroke.width > 0 ? el.stroke : asset ? undefined : { color: "muted", width: 1 };
    if (!stroke) return <div data-el-id={el.id} style={outer}><div data-anim-for={el.id} style={{ ...at, ...clip }}>{content}</div></div>;
    // Centred on the picture's edge as DrawingML draws a picture's line (half inside, half outside), over the picture.
    const w = stroke.width;
    return <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={at}>
        <div data-image-slot={asset ? undefined : ""} style={{ position: "absolute", inset: 0, ...clip, background: asset ? undefined : resolveColor(theme, "surface") }}>{content}</div>
        <div style={{ position: "absolute", inset: -w / 2, border: `${w}px ${asset ? "solid" : "dashed"} ${resolveColor(theme, stroke.color)}`, borderRadius: typeof corner === "number" ? corner + w / 2 : corner, pointerEvents: "none" }} />
      </div>
    </div>;
  }
  if (el.type === "chart") return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={{ position: "absolute", inset: 0 }}><Chart el={el} theme={theme} /></div>
    </div>
  );
  // While a cell is typed in, its rows grow with the text (rows are minimums, as in PowerPoint) and the grid's height
  // follows them (a fixed height leaves no free space to grow into); the commit then fits the model.
  const typed = edit?.id === el.id ? edit.cell : undefined, typing = !!typed;
  const out = el.type === "table" ? tableOutset(el) : undefined;
  if (el.type === "table" && out && styledTable(el)) return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={{position:"absolute",left:-out.l,top:0,right:-out.r,bottom:typing?undefined:0,display:"grid",gridTemplateColumns:drawnColumns(el,out).map((v)=>`${v}px`).join(" "),gridTemplateRows:el.rows.map((v)=>typing?`minmax(${v}px, auto)`:`${v}px`).join(" "),whiteSpace:"pre-wrap",lineHeight:LINE_HEIGHT,color:resolveColor(theme,"text"),fontFamily:family(theme.fonts.body)}}>
        {anchors(el).map(({row,col,cell}) => {
          const key = cellKey(el.id, row, col), s = cellStyle(el, row, col);
          const editing = typed?.row===row && typed.col===col;
          const lastRow = row+(cell.rowSpan??1), lastCol = col+(cell.colSpan??1);
          // Rules centred on the grid lines, as PowerPoint draws cell borders: each cell draws its top and left line
          // (and the bottom and right ones on the table's edge), so every line is drawn once.
          const rule = (side: "t"|"b"|"l"|"r", st: { color: string; width: number } | null) => st && <span key={side} style={{position:"absolute",background:resolveColor(theme,st.color),pointerEvents:"none",
            ...(side==="t"||side==="b" ? {left:0,right:0,height:st.width,[side==="t"?"top":"bottom"]:-st.width/2} : {top:0,bottom:0,width:st.width,[side==="l"?"left":"right"]:-st.width/2})}} />;
          return <div key={key} data-cell-row={row} data-cell-col={col} style={{position:"relative",gridRow:`${row+1} / span ${cell.rowSpan??1}`,gridColumn:`${col+1} / span ${cell.colSpan??1}`,minWidth:0,minHeight:0,padding:`${s.pad.t}px ${s.pad.r+(lastCol===el.columns.length?out.r:0)}px ${s.pad.b}px ${s.pad.l+(col===0?out.l:0)}px`,boxSizing:"border-box",background:cellFill(el,cell,col)?resolveColor(theme,cellFill(el,cell,col)!):undefined,display:"flex",flexDirection:"column",justifyContent:justify[cell.verticalAlign??"top"]}}>
            <div data-text-for={key} style={{position:"relative",overflowWrap:"anywhere",wordBreak:"keep-all",fontSize:s.size,fontWeight:s.weight,color:s.color&&resolveColor(theme,s.color),textAlign:s.align,fontVariantNumeric:s.tabular?"tabular-nums":undefined}}>
              {editing ? edit?.field(cell.paragraphs) : <Paragraphs ps={cellParagraphs(el,row,col)} theme={theme} defaultSize={s.size}/>}
            </div>
            {rule("t",hRule(el,row,col))}{rule("l",vRule(el,col))}
            {lastRow===el.rows.length && rule("b",hRule(el,lastRow,col))}{lastCol===el.columns.length && rule("r",vRule(el,lastCol))}
          </div>;
        })}
      </div>
    </div>
  );
  if (el.type === "table") return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={{position:"absolute",left:0,top:0,right:0,bottom:typing?undefined:0,display:"grid",gridTemplateColumns:el.columns.map((v)=>`${v}px`).join(" "),gridTemplateRows:el.rows.map((v)=>typing?`minmax(${v}px, auto)`:`${v}px`).join(" "),whiteSpace:"pre-wrap",lineHeight:LINE_HEIGHT,color:resolveColor(theme,"text"),fontFamily:family(theme.fonts.body)}}>
        {anchors(el).map(({row,col,cell}) => {
          const key = cellKey(el.id, row, col), stroke=el.stroke??{color:"muted",width:1};
          const editing = typed?.row===row && typed.col===col;
          return <div key={key} data-cell-row={row} data-cell-col={col} style={{gridRow:`${row+1} / span ${cell.rowSpan??1}`,gridColumn:`${col+1} / span ${cell.colSpan??1}`,minWidth:0,minHeight:0,padding:CELL_PAD,boxSizing:"border-box",outline:`${stroke.width}px solid ${resolveColor(theme,stroke.color)}`,outlineOffset:-stroke.width/2,background:cell.fill?resolveColor(theme,cell.fill):undefined,display:"flex",flexDirection:"column",justifyContent:justify[cell.verticalAlign??"top"]}}>
            <div data-text-for={key} style={{position:"relative",overflowWrap:"anywhere",wordBreak:"keep-all",fontSize:CELL_RUN_SIZE}}>
              {editing ? edit?.field(cell.paragraphs) : <Paragraphs ps={cell.paragraphs} theme={theme} defaultSize={CELL_RUN_SIZE}/>}
            </div>
          </div>;
        })}
      </div>
    </div>
  );
  const inner: CSSProperties = {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    justifyContent: justify[textVAlign(el)],
    textAlign: isText ? undefined : "center",
    // Never more than the box: padding past it would grow the shape drawn in it (a 5×5 dot came out 19×10).
    ...(el.type === "shape" && el.geometry !== "line" && { padding: `${Math.min(SHAPE_INSET.y, el.h / 2)}px ${Math.min(SHAPE_INSET.x, el.w / 2)}px`, boxSizing: "border-box" }),
    whiteSpace: "pre-wrap",
    // Words (Korean ones too: PowerPoint keeps them whole, latinLnBrk="0") wrap whole; a word wider than the box
    // breaks inside it, as in PowerPoint and table cells (editor DOM inherits both).
    overflowWrap: "anywhere",
    wordBreak: "keep-all",
    lineHeight: LINE_HEIGHT,
    color: resolveColor(theme, "text"),
    fontFamily: family(theme.fonts.body),
  };
  return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={inner}>
        {el.type === "shape" && <Geometry el={el} theme={theme} />}
        <div data-text-for={ps.length ? el.id : undefined} style={{ position: "relative" }}>
          {edit?.id === el.id ? edit.field(ps) : <Paragraphs ps={ps} theme={theme} />}
        </div>
      </div>
    </div>
  );
}

export function SlideView({ slide, theme, scale = 1, edit, hidden }: Props) {
  return (
    <div style={{ width: SLIDE_W * scale, height: SLIDE_H * scale, overflow: "hidden" }}>
      <div
        style={{
          position: "relative",
          overflow: "hidden",
          width: SLIDE_W,
          height: SLIDE_H,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          background: cssPaint(theme, slide.background),
          "--slide-bg": paintColor(theme, slide.background), // pie slice borders
        } as CSSProperties}
      >
        {slide.elements.map((el) => (
          <ElementView key={el.id} el={el} theme={theme} edit={edit} hidden={hidden} />
        ))}
      </div>
    </div>
  );
}
