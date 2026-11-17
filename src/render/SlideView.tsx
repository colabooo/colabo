import { useEffect, useRef, type CSSProperties } from "react";
import { SLIDE_H, SLIDE_W, resolveColor, shapeStroke, type Element, type Paragraph, type Run, type Slide, type Theme } from "../core/model";
import { anchors } from "../core/table";
import { assetUrl, getAsset } from "../core/assets";
import { imageContentBox, imageSourceRect } from "../core/image";
import { fromDom } from "../editor/richtext";
import { toDom } from "./paragraphDom";
import { CELL_PAD, CELL_RUN_SIZE, LINE_HEIGHT, RUN_SIZE, paragraphSize } from "../core/textLayout";
import { notePendingEdit, registerPendingEdit } from "../editor/pending-edit";
import { Chart } from "./Chart";

type Props = {
  slide: Slide;
  theme: Theme;
  scale?: number;
  editingId?: string | null;
  cellEditing?: { id: string; row: number; col: number } | null;
  onCellCommit?: (id: string, row: number, col: number, ps: Paragraph[]) => void;
  onCellTab?: (back: boolean) => void;
  canCommit?: () => boolean;
  hidden?: Set<string>;
  onTextCommit?: (id: string, paragraphs: Paragraph[]) => void;
};

const justify = { top: "flex-start", middle: "center", bottom: "flex-end" } as const;

// Generic fallback so a missing font drops to sans, not the serif default.
const family = (name: string) => `${name}, sans-serif`;

const runStyle = (r: Run, theme: Theme, defaultSize: number): CSSProperties => ({
  fontWeight: r.bold ? 700 : undefined,
  fontStyle: r.italic ? "italic" : undefined,
  textDecoration: r.underline ? "underline" : undefined,
  color: r.color && resolveColor(theme, r.color),
  fontSize: r.size ?? defaultSize,
  fontFamily: family(r.font ?? theme.fonts.body),
});

// The paragraph's own size is its line strut: line-height 1.2 of the largest run (the default with no runs), as
// PPTX export spaces lines. Inherited from the container instead, small runs would get a taller line.

export function Paragraphs({ ps, theme, defaultSize = RUN_SIZE }: { ps: Paragraph[]; theme: Theme; defaultSize?: number }) {
  return ps.map((p, i) => (
    <p key={i} style={{ margin: 0, textAlign: p.align, fontSize: paragraphSize(p, defaultSize) }}>
      {p.runs.map((r, j) => (
        <span key={j} style={runStyle(r, theme, defaultSize)}>
          {r.text}
        </span>
      ))}
      {p.runs.every((r) => !r.text) && "​"}
    </p>
  ));
}

// Runs stay spans (not plaintext-only) so Cmd+B/I/U can style a range; richtext.ts maps DOM <-> paragraphs.
export function Editable({ id, ps, theme, onCommit, defaultSize = RUN_SIZE, onTab, canCommit }: { id: string; ps: Paragraph[]; theme: Theme; onCommit?: Props["onTextCommit"]; defaultSize?: number; onTab?: (back: boolean) => void; canCommit?: () => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  const finish = useRef(() => {});
  useEffect(() => {
    const el = ref.current!;
    el.replaceChildren(toDom(ps.length ? ps : [{ runs: [{ text: "" }] }], theme));
    const initial = JSON.stringify(fromDom(el));
    let done = false;
    // Once only: blur, Esc, or unmount (slide switch, AI follow) without a blur, whichever comes first.
    finish.current = () => {
      if (done) return;
      done = true;
      // Capture document ownership at mount: a replacement render must not authorize an old editor.
      if (canCommit && !canCommit()) return;
      const next = fromDom(el);
      latest.current?.(id, JSON.stringify(next) === initial ? ps : next);
    };
    // Crash recovery reads the uncommitted text; nothing is committed until the edit ends.
    const unregister = registerPendingEdit(() => {
      if (done || (canCommit && !canCommit())) return null;
      const next = fromDom(el);
      return JSON.stringify(next) === initial ? null : { id, paragraphs: next };
    });
    el.focus();
    getSelection()?.selectAllChildren(el);
    return () => { finish.current(); unregister(); };
  }, []);
  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      style={{ outline: "none", minHeight: `${LINE_HEIGHT}em`, fontSize: defaultSize }}
      onPointerDown={(e) => e.stopPropagation()}
      onInput={notePendingEdit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Tab" && onTab) { e.preventDefault(); finish.current(); onTab(e.shiftKey); return; }
        if (e.key === "Escape") e.currentTarget.blur();
        const cmd = { b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()];
        if (cmd && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          document.execCommand(cmd);
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
          if (i) document.execCommand("insertParagraph");
          if (line) document.execCommand("insertText", false, line);
        });
      }}
      onBlur={() => finish.current()}
    />
  );
}

function Geometry({ el, theme }: { el: Element & { type: "shape" }; theme: Theme }) {
  const fill = el.fill ? resolveColor(theme, el.fill) : "transparent";
  const stroke = el.stroke && { color: resolveColor(theme, el.stroke.color), width: el.stroke.width };
  const sh = el.shadow && `${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${resolveColor(theme, el.shadow.color)}`;
  // box-shadow would draw the box; SVG shapes cast their own outline.
  const svgShadow = sh ? { filter: `drop-shadow(${sh})` } : undefined;
  if (el.geometry === "line") {
    const line = shapeStroke(el)!;
    // Drawn in px with no viewBox: lines are often flat (h = 0), and a zero-height viewBox renders nothing.
    // The transparent wide stroke underneath is the hit area, so a 2px line can still be clicked.
    // min 1px: Chromium does not paint an outer <svg> whose used width or height is 0.
    return (
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible", minWidth: 1, minHeight: 1, ...svgShadow }}>
        <line x1={0} y1={0} x2={el.w} y2={el.h} stroke="transparent" strokeWidth={10} style={{ pointerEvents: "stroke" }} />
        <line x1={0} y1={0} x2={el.w} y2={el.h} stroke={resolveColor(theme, line.color)} strokeWidth={line.width} />
      </svg>
    );
  }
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

type ViewProps = Pick<Props, "theme" | "editingId" | "hidden" | "onTextCommit" | "cellEditing" | "onCellCommit" | "onCellTab" | "canCommit"> & { el: Element; origin?: { x: number; y: number } };

// Outer node: box, rotation, opacity, visibility. Inner node (data-anim-for): layout and content,
// so playback can animate transform/opacity/clip-path without clobbering the element's own.
// A group is a container at its box; its children (slide coordinates) are placed relative to it, so
// animating the group's inner node carries them. Only children take pointer events, so a press always
// lands on a leaf and the canvas picks the group from there.
function ElementView({ el, theme, editingId, hidden, onTextCommit, cellEditing, onCellCommit, onCellTab, canCommit, origin = { x: 0, y: 0 } }: ViewProps) {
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
            <ElementView key={c.id} el={c} theme={theme} editingId={editingId} hidden={hidden} onTextCommit={onTextCommit} cellEditing={cellEditing} onCellCommit={onCellCommit} onCellTab={onCellTab} canCommit={canCommit} origin={el} />
          ))}
        </div>
      </div>
    );
  if (el.type === "image") {
    const asset = getAsset(el.assetId)!;
    const box = imageContentBox(el, asset);
    const c = imageSourceRect(el, asset), sw = 1-c.l-c.r, sh = 1-c.t-c.b;
    return <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={{position:"absolute",left:box.x,top:box.y,width:box.w,height:box.h,overflow:"hidden"}}>
        <img data-asset-id={el.assetId} src={assetUrl(el.assetId)} alt={el.name} draggable={false} style={{position:"absolute",width:`${100/sw}%`,height:`${100/sh}%`,left:`${-c.l*100/sw}%`,top:`${-c.t*100/sh}%`,objectFit:el.fit}} />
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
  const typing = cellEditing?.id === el.id;
  if (el.type === "table") return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={{position:"absolute",left:0,top:0,right:0,bottom:typing?undefined:0,display:"grid",gridTemplateColumns:el.columns.map((v)=>`${v}px`).join(" "),gridTemplateRows:el.rows.map((v)=>typing?`minmax(${v}px, auto)`:`${v}px`).join(" "),whiteSpace:"pre-wrap",lineHeight:LINE_HEIGHT,color:resolveColor(theme,"text"),fontFamily:family(theme.fonts.body)}}>
        {anchors(el).map(({row,col,cell}) => {
          const key = `${el.id}:${row}:${col}`, stroke=el.stroke??{color:"muted",width:1};
          const edit = cellEditing?.id===el.id && cellEditing.row===row && cellEditing.col===col;
          return <div key={key} data-cell-row={row} data-cell-col={col} style={{gridRow:`${row+1} / span ${cell.rowSpan??1}`,gridColumn:`${col+1} / span ${cell.colSpan??1}`,minWidth:0,minHeight:0,padding:CELL_PAD,boxSizing:"border-box",outline:`${stroke.width}px solid ${resolveColor(theme,stroke.color)}`,outlineOffset:-stroke.width/2,background:cell.fill?resolveColor(theme,cell.fill):undefined,display:"flex",flexDirection:"column",justifyContent:justify[cell.verticalAlign??"top"]}}>
            <div data-text-for={key} style={{position:"relative",overflowWrap:"anywhere",fontSize:CELL_RUN_SIZE}}>
              {edit ? <Editable key={key} id={key} ps={cell.paragraphs} theme={theme} defaultSize={CELL_RUN_SIZE} onCommit={(_,ps)=>onCellCommit?.(el.id,row,col,ps)} onTab={onCellTab} canCommit={canCommit}/> : <Paragraphs ps={cell.paragraphs} theme={theme} defaultSize={CELL_RUN_SIZE}/>}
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
    justifyContent: isText ? justify[el.verticalAlign ?? "top"] : "center",
    textAlign: isText ? undefined : "center",
    whiteSpace: "pre-wrap",
    // A word wider than the box breaks inside it, as in PowerPoint and table cells (editor DOM inherits it).
    overflowWrap: "anywhere",
    lineHeight: LINE_HEIGHT,
    color: resolveColor(theme, "text"),
    fontFamily: family(theme.fonts.body),
  };
  return (
    <div data-el-id={el.id} style={outer}>
      <div data-anim-for={el.id} style={inner}>
        {el.type === "shape" && <Geometry el={el} theme={theme} />}
        <div data-text-for={ps.length ? el.id : undefined} style={{ position: "relative" }}>
          {el.id === editingId ? <Editable id={el.id} ps={ps} theme={theme} onCommit={onTextCommit} canCommit={canCommit} /> : <Paragraphs ps={ps} theme={theme} />}
        </div>
      </div>
    </div>
  );
}

export function SlideView({ slide, theme, scale = 1, editingId, hidden, onTextCommit, cellEditing, onCellCommit, onCellTab, canCommit }: Props) {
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
          background: resolveColor(theme, slide.background),
          "--slide-bg": resolveColor(theme, slide.background), // pie slice borders
        } as CSSProperties}
      >
        {slide.elements.map((el) => (
          <ElementView key={el.id} el={el} theme={theme} editingId={editingId} hidden={hidden} onTextCommit={onTextCommit} cellEditing={cellEditing} onCellCommit={onCellCommit} onCellTab={onCellTab} canCommit={canCommit} />
        ))}
      </div>
    </div>
  );
}
