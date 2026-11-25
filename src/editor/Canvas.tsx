import { Icon } from "./Icon";
import { t } from "../i18n";
import { ownPhysicalGesture } from "./gestures";
import { registerVirtualTarget, virtualRef, type Point, type VirtualGesture, type VirtualText } from "../ai/pointer";
import { replaceTextRange } from "./richtext";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { inTauri } from "../env";
import { chooseImages, imageError, insertImageFiles, insertImagePaths } from "./images";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { resolveColor, SLIDE_H, SLIDE_W, type Deck, type Element, type Paragraph, type Slide } from "../core/model";
import { CELL_RUN_SIZE } from "../core/textLayout";
import { anchors, anchorAt, cellKey, insertRow, rowType, tableProps } from "../core/table";
import { TableEdit } from "./TableEdit";
import { findElement } from "../core/ops";
import { chainOf, getAt, normalize, translate, updated, walk } from "../core/tree";
import { lockedIn, nextSlot, pickAt, scopeAt, scopeList, selectSlot, updateEach } from "./policy";
import { SlideView, type SlideEdit } from "../render/SlideView";
import { Editable } from "./Editable";
import { AiCursor, markColor } from "../ai/AiCursor";
import { typing } from "../env";
import { playStep } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { paragraphsToText } from "../core/text";
import {
  HANDLES, aabb, angleAt, handleDir, intersects, lineBox, resizeBox, rotateBy, scaleBoxes, snap45, unionBox, type Box, type Handle, type Pt,
} from "./geometry";
import { copyOps } from "./clipboard";
import {
  beginInteraction, commit, dropCommit, endInteraction, getState, placeOf, samePlace, select, setAi, setEditing, setPreviewing, setScope, setTableCell, setTool, setView, subscribe, useStore, type Interaction, type Place, type Tool,
} from "./store";
import { GridView } from "./GridView";
import { Guides } from "./Guides";
import { Measure } from "./Measure";
import { snapMove, snapResize, trueGuides, type Guide, type Snap } from "./snap";
import { MIN_ZOOM, MAX_ZOOM, bounds, ensureVisible, fit, gridBounds, gridRect, toScreen, toSlide, zoomAt, type Rect, type View } from "./viewport";

type CanvasInput = Pick<PointerEvent, "clientX" | "clientY" | "button" | "target" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "type"> & { pointerId?: number };
const virtualInput = (at: Point, target: HTMLElement): CanvasInput => ({ clientX: at.x, clientY: at.y, target, button: 0, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, type: "virtual" });

type Shown = Box & { rotation?: number };
type Gesture = Place & {
  tool: Tool;
  kind: "move" | "resize" | "rotate" | "marquee" | "draw";
  handle: Handle; // resize
  ids: string[];
  start: Pt; // slide px, so a pan or zoom mid-drag keeps the element under the pointer
  client: Pt; // screen px, for the drag threshold
  boxes: Record<string, Shown>;
  angle: number; // rotate: rotateBy's startAngle
  base: string[]; // marquee: selection kept with Shift
  alt: boolean; // move: Alt duplicates
  moved: boolean;
  last: Record<string, Shown> | null;
  session?: Interaction; // from the first move
};

const boxOf = ({ x, y, w, h, rotation }: Element): Shown => ({ x, y, w, h, rotation });
const flat = (els: Element[]) => walk(els).map((n) => n.el);
const byId = (slide: Slide, id: string) => walk(slide.elements).find((n) => n.el.id === id)?.el;

/** `elements` with `patch` props shown on them as `update` would apply them (unvalidated: a preview shows
 * every intermediate box), and group boxes following patched children. */
function patched(elements: Element[], patch: Record<string, Record<string, unknown>>): Element[] {
  const map = (e: Element): Element => {
    const p = patch[e.id];
    const el = e.type === "group" ? { ...e, children: e.children.map(map) } : e;
    return p ? updated(el, p) : el;
  };
  return normalize(elements.map(map));
}
const isLine = (el: Element) => el.type === "shape" && el.geometry === "line";
const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
// Resize cursor for a handle on a box rotated by `rot`: the handle's direction snapped to 45°.
const handleCursor = (h: Handle, rot: number) => {
  const d = handleDir(h);
  const i = Math.round(((Math.atan2(d.y, d.x) * 180) / Math.PI + rot) / 45);
  return RESIZE_CURSORS[((i % 4) + 4) % 4];
};
const ROTATE_CORNERS: Handle[] = ["nw", "ne", "se", "sw"];
const LINE_HANDLES: Handle[] = ["nw", "se"]; // a line's two end points
const DEFAULT_SIZE = { T: [400, 80], R: [200, 200], O: [200, 200], L: [200, 0] } as const;
const newElement = (tool: Exclude<Tool, "V">) =>
  tool === "T"
    ? { type: "text", paragraphs: [{ runs: [{ text: "", size: 32 }] }] }
    : { type: "shape", geometry: tool === "R" ? "rect" : tool === "O" ? "ellipse" : "line" };
const rectFrom = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
const round = (b: Shown) => ({
  x: Math.round(b.x),
  y: Math.round(b.y),
  w: Math.round(b.w),
  h: Math.round(b.h),
  ...(b.rotation !== undefined && { rotation: Math.round(b.rotation * 100) / 100 }),
});
const STEP_PAUSE = 400;
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

// Overlay boxes are in screen px so outlines and handles keep their size at any zoom.
const boxStyle = (v: View, b: Shown) => {
  const p = toScreen(v, b.x, b.y);
  const r = b.rotation ? ` rotate(${b.rotation}deg)` : "";
  return { transform: `translate(${p.x}px, ${p.y}px)${r}`, width: b.w * v.zoom, height: b.h * v.zoom };
};
const SLIDE: Rect = { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
const SNAP_PX = 6; // screen px
const FOLLOW_MARGIN = 80; // room for the cursor's name tag and bubble
const SMOOTH_MS = 200;

// Explicit pan or zoom by the user stops following the AI (Figma convention); the avatar turns it back on.
function userView(v: View) {
  setView(v);
  if (getState().ai.follow) setAi({ follow: false });
}

// Dashed box around the element whose Animate or Layers row is hovered; its own subscription keeps hovering from re-rendering Canvas.
function HoverOutline({ elements, view }: { elements: Element[]; view: View }) {
  const id = useStore((s) => s.hoverTarget);
  const el = id && flat(elements).find((e) => e.id === id);
  if (!el) return null;
  return <div className="hover-sel" style={boxStyle(view, el)} />;
}

// Centred on an empty slide; clicks pass through to the canvas.
function EmptyHint({ view }: { view: View }) {
  const name = useStore((s) => s.ai.agent.name);
  // The hint sits on the slide, so it takes the deck's muted colour, not the app's.
  const color = useStore((s) => resolveColor(s.deck.theme, "muted"));
  const [before, after] = t("emptyHintInstall").split("colabo install");
  return (
    <div className="empty-hint" style={{ ...boxStyle(view, SLIDE), color }}>
      <p>{t("emptyHint")}</p>
      <p>{name ? t("emptyHintAgent", { name }) : <>{before}<code>colabo install</code>{after}</>}</p>
    </div>
  );
}

export function Canvas() {
  const deck = useStore((s) => s.deck);
  const documentGeneration = useStore((s) => s.documentGeneration);
  const slideIndex = useStore((s) => s.slide);
  const selection = useStore((s) => s.selection);
  const editing = useStore((s) => s.editing);
  const tableCell = useStore((s) => s.tableCell);
  const marks = useStore((s) => s.ai.marks);
  const previewing = useStore((s) => s.previewing);
  const presenting = useStore((s) => s.presenting);
  const view = useStore((s) => s.view);
  const mode = useStore((s) => s.mode);
  const cursor = useStore((s) => s.ai.cursor);
  const follow = useStore((s) => s.ai.follow);
  const slide = deck.slides[slideIndex];

  const wrap = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const releasePhysical = useRef(() => {});
  const pan = useRef<{ x: number; y: number; view: View } | null>(null);
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  // Bumped for a follow pan: the view eases for SMOOTH_MS, then user gestures move it directly again.
  const [smooth, setSmooth] = useState(0);
  const [preview, setPreview] = useState<{ boxes: Record<string, Shown>; dup: boolean } | null>(null);
  const [rubber, setRubber] = useState<Shown | null>(null); // marquee or the shape being drawn
  const [guides, setGuides] = useState<Guide[]>([]);
  const fresh = useRef<{ id: string; deck: Deck } | null>(null); // text just made with T, until its first edit ends
  useEffect(() => { fresh.current = null; }, [documentGeneration]);
  const tool = useStore((s) => s.tool);
  const stage = useRef<HTMLDivElement>(null);

  function owns(g: Gesture) {
    const s = getState(), current = s.deck.slides[s.slide];
    // Once the drag holds its elements, another interaction taking over ends it.
    return samePlace(g, s) && s.tool === g.tool && (!g.session || s.interaction === g.session)
      && g.ids.every((id) => byId(current, id) && !lockedIn(current, id));
  }
  function cancelGesture(g = gesture.current) {
    if (!g || gesture.current !== g) return;
    gesture.current = null;
    releasePhysical.current();
    setPreview(null); setRubber(null); setGuides([]);
    endInteraction(g.session);
  }
  useEffect(() => {
    const off = subscribe(() => { const g = gesture.current; if (g && !owns(g)) cancelGesture(g); });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") cancelGesture(); };
    window.addEventListener("keydown", key, true);
    return () => { off(); window.removeEventListener("keydown", key, true); cancelGesture(); pan.current = null; releasePhysical.current(); };
  }, []);

  // Bumped after an animation preview so the slide remounts without its playback styles.
  const [epoch, setEpoch] = useState(0);

  // Animation preview: hide entrance targets, then play step 0 and every click step in turn.
  useEffect(() => {
    if (!previewing) return;
    const ctrl = new AbortController();
    const root = stage.current;
    if (!root) return setPreviewing(false);
    const s = getState().deck.slides[getState().slide];
    for (const id of hiddenAt(s, -1)) {
      const n = root.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`);
      if (n) n.style.visibility = "hidden";
    }
    void (async () => {
      for (let k = 0; k <= stepCount(s) && !ctrl.signal.aborted; k++) {
        if (k) await pause(STEP_PAUSE, ctrl.signal);
        if (!ctrl.signal.aborted) await playStep(root, s, k, { signal: ctrl.signal });
      }
      if (!ctrl.signal.aborted) setPreviewing(false);
    })();
    return () => {
      ctrl.abort();
      setEpoch((e) => e + 1);
    };
  }, [previewing]);

  const size = () => ({ w: wrap.current!.clientWidth, h: wrap.current!.clientHeight });
  const whole = () => (getState().mode === "grid" ? gridBounds(getState().deck.slides.length) : SLIDE);
  const fitTo = (r: Rect, user = true) => {
    const { w, h } = size();
    (user ? userView : setView)(fit(r, w, h));
  };

  const zoomBy = (factor: number) => {
    const { w, h } = size();
    userView(zoomAt(getState().view, factor, w / 2, h / 2));
  };

  // Fit on start (first observed size), on mode change, and on slide change in single mode; never on plain resizes.
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => {
      fitTo(whole(), false);
      ro.disconnect();
    });
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => fitTo(whole(), false), [mode, mode === "single" ? slide.id : null]);

  // Following: keep the AI cursor (single) or the slide it is on (grid) in view with a short eased pan.
  useEffect(() => {
    if (!follow || !cursor || cursor.space === "viewport") return;
    const { deck, slide: si, mode, view } = getState();
    const i = deck.slides.findIndex((s) => s.id === cursor.slide);
    if (i < 0 || (mode === "single" && i !== si)) return;
    const r = mode === "grid" ? gridRect(i) : { x: cursor.x, y: cursor.y, w: 0, h: 0 };
    const { w, h } = size();
    const next = ensureVisible(view, r, w, h, mode === "grid" ? 40 : FOLLOW_MARGIN);
    if (next === view) return;
    setSmooth((n) => n + 1);
    setView(next);
  }, [cursor, follow, mode]);
  useEffect(() => {
    if (!smooth) return;
    const t = setTimeout(() => setSmooth(0), SMOOTH_MS);
    return () => clearTimeout(t);
  }, [smooth]);

  // Wheel pans; Cmd/Ctrl+wheel and trackpad pinch (ctrl+wheel, or WebKit gesture events) zoom at the pointer.
  useEffect(() => {
    const el = wrap.current!;
    let pinch: number | null = null;
    const at = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (pinch !== null) return;
      const v = getState().view;
      const k = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const d = Math.max(-50, Math.min(50, e.deltaY * k));
        userView(zoomAt(v, Math.exp(-d * 0.01), ...at(e)));
      } else userView({ ...v, x: v.x - e.deltaX * k, y: v.y - e.deltaY * k });
    };
    type Gesture = UIEvent & { scale: number; clientX: number; clientY: number };
    const onGesture = (e: Event) => {
      const g = e as Gesture;
      e.preventDefault();
      if (e.type === "gestureend") pinch = null;
      else if (e.type === "gesturestart") pinch = 1;
      else if (pinch !== null) {
        userView(zoomAt(getState().view, g.scale / pinch, ...at(g)));
        pinch = g.scale;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    for (const t of ["gesturestart", "gesturechange", "gestureend"]) el.addEventListener(t, onGesture);
    return () => {
      el.removeEventListener("wheel", onWheel);
      for (const t of ["gesturestart", "gesturechange", "gestureend"]) el.removeEventListener(t, onGesture);
    };
  }, []);

  // Space (held) for hand panning; Cmd+= / Cmd+- zoom at the centre; Shift+0 / 1 / 2 = 100% / fit / fit selection.
  useEffect(() => {
    let spaceHeld = false;
    function onKey(e: KeyboardEvent) {
      const s = getState();
      if (e.defaultPrevented || s.presenting || typing(e.target) || s.editing) return;
      if (e.code === "Space" && e.target instanceof HTMLElement && e.target.closest("button, a[href]")) return;
      const mod = e.metaKey || e.ctrlKey;
      const { w, h } = size();
      const v = s.view;
      if (e.code === "Space" && !mod) { spaceHeld = true; setSpace(true); }
      else if (mod && (e.key === "=" || e.key === "+")) zoomBy(2);
      else if (mod && e.key === "-") zoomBy(0.5);
      else if (mod || !e.shiftKey) return;
      else if (e.code === "Digit0") userView(zoomAt(v, 1 / v.zoom, w / 2, h / 2));
      else if (e.code === "Digit1") fitTo(whole());
      else if (e.code === "Digit2" && s.mode === "single") {
        const els = flat(s.deck.slides[s.slide].elements).filter((el) => s.selection.includes(el.id));
        if (!els.length) return;
        fitTo(bounds(els.map(boxOf)));
      } else return;
      e.preventDefault();
    }
    // Without preventDefault on keyup a focused button would be clicked by the Space used to pan.
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !spaceHeld) return;
      spaceHeld = false; setSpace(false);
      e.preventDefault();
    };
    const blur = () => { spaceHeld = false; setSpace(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // Wry sends physical client pixels on Windows, logical coordinates on macOS/GTK.
  useEffect(() => {
    if (!inTauri()) return;
    const off = getCurrentWebview().onDragDropEvent(({payload}) => {
      if (payload.type !== "drop") return;
      const s = getState();
      if (s.mode !== "single") return;
      const r = wrap.current!.getBoundingClientRect(), height = window.innerHeight;
      const ratio = /Win/.test(navigator.platform) ? window.devicePixelRatio || 1 : 1;
      const x = payload.position.x / ratio;
      let y = payload.position.y / ratio;
      void (async () => {
        if (/Mac/.test(navigator.platform)) {
          const [size, scale] = await Promise.all([getCurrentWebview().size(), getCurrentWindow().scaleFactor()]);
          // A full-size WKWebView includes the titlebar inset above the DOM viewport.
          y -= Math.max(0, size.height / scale - height);
        }
        const now = getState();
        if (now.documentGeneration !== s.documentGeneration || now.deck !== s.deck || now.slide !== s.slide || now.scope !== s.scope || now.mode !== "single") return;
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
        await insertImagePaths(payload.paths, toSlide(s.view, x-r.left, y-r.top));
      })().catch(imageError);
    });
    return () => void off.then(f => f());
  }, []);

  // The Inspector's scrub preview first, then this canvas's own gesture preview.
  const scrub = useStore((s) => s.preview);
  const base = scrub ? { ...slide, elements: patched(slide.elements, scrub) } : slide;
  const dups = (boxes: Record<string, Shown>) =>
    flat(base.elements)
      .filter((e) => boxes[e.id])
      .map((e) => ({ ...translate(e, boxes[e.id].x - e.x, boxes[e.id].y - e.y), id: "dup-" + e.id }));
  const shown = preview
    ? { ...base, elements: preview.dup ? [...base.elements, ...dups(preview.boxes)] : patched(base.elements, preview.boxes) }
    : base;

  const pt = (e: { clientX: number; clientY: number }): Pt => {
    const r = wrap.current!.getBoundingClientRect();
    return toSlide(getState().view, e.clientX - r.left, e.clientY - r.top);
  };

  function begin(e: CanvasInput, kind: Gesture["kind"], ids: string[], handle: Handle = "se") {
    const movable = flat(slide.elements).filter((el) => ids.includes(el.id) && !lockedIn(slide, el.id));
    if (!movable.length && (kind === "move" || kind === "resize" || kind === "rotate")) return;
    cancelGesture();
    const start = pt(e);
    const one = movable[0];
    const s = getState();
    gesture.current = {
      ...placeOf(s), tool: s.tool,
      kind,
      handle,
      ids: movable.map((el) => el.id),
      start,
      client: { x: e.clientX, y: e.clientY },
      boxes: Object.fromEntries(movable.map((el) => [el.id, boxOf(el)])),
      angle: one ? angleAt(one, start) - (one.rotation ?? 0) : 0,
      base: kind === "marquee" && e.shiftKey ? getState().selection : [],
      alt: false,
      moved: false,
      last: null,
    };
    if (e.pointerId !== undefined) releasePhysical.current = ownPhysicalGesture(e.pointerId, () => cancelGesture());
  }

  const pick = (leaf: string, deep: boolean) => pickAt(slide, getState().scope, leaf, deep);

  function onPointerDown(e: CanvasInput) {
    if (e.button !== 0) return;
    if (getState().tool !== "V") return begin(e, "draw", []);
    const leaf = (e.target as HTMLElement).closest("[data-el-id]")?.getAttribute("data-el-id");
    if (!leaf) {
      // Empty space inside the entered group keeps it (a marquee there selects its children); outside leaves it.
      const scope = scopeAt(slide, getState().scope, pt(e));
      const left = scope !== getState().scope;
      if (left) setScope(scope);
      if (!e.shiftKey || left) select([]);
      return begin(e, "marquee", []);
    }
    const { id, scope } = pick(leaf, e.metaKey || e.ctrlKey);
    if (scope !== getState().scope) {
      setScope(scope);
      select([]);
    }
    const active = getState().tableCell;
    const cellNode=(e.target as HTMLElement).closest<HTMLElement>("[data-cell-row]");
    if(active?.id===id && cellNode) {
      const row=Number(cellNode.dataset.cellRow),col=Number(cellNode.dataset.cellCol);
      setTableCell(e.shiftKey?{...active,endRow:row,endCol:col}:{id,row,col,endRow:row,endCol:col});
      if(getState().editing) setEditing(null);
      return;
    }
    const sel = getState().selection;
    if (e.shiftKey) {
      if (sel.includes(id)) return select(sel.filter((x) => x !== id));
      select([...sel, id]);
      return begin(e, "move", [...sel, id]);
    }
    const next = sel.includes(id) ? sel : [id];
    select(next);
    begin(e, "move", next);
  }

  // Capture phase: Space+drag and middle-button drag pan in both modes, before any element or slide sees the press.
  function onPanStart(e: PointerEvent) {
    if (getState().previewing) setPreviewing(false);
    if (!(e.button === 1 || (e.button === 0 && space))) return;
    e.preventDefault();
    e.stopPropagation();
    cancelGesture();
    releasePhysical.current();
    releasePhysical.current = ownPhysicalGesture(e.pointerId, () => { pan.current = null; setPanning(false); });
    wrap.current!.setPointerCapture(e.pointerId);
    pan.current = { x: e.clientX, y: e.clientY, view: getState().view };
    setPanning(true);
  }

  // Marquee / drawing rectangle from the press to `p`; Shift makes a square (drawing) or a 45° line.
  function dragRect(g: Gesture, p: Pt, shift: boolean): Shown {
    if (g.kind === "draw" && g.tool === "L") return lineBox(g.start, shift ? snap45(g.start, p) : p);
    if (g.kind === "draw" && shift) {
      const s = Math.max(Math.abs(p.x - g.start.x), Math.abs(p.y - g.start.y));
      p = { x: g.start.x + Math.sign(p.x - g.start.x || 1) * s, y: g.start.y + Math.sign(p.y - g.start.y || 1) * s };
    }
    return rectFrom(g.start, p);
  }

  // Snap `box` (moving whole, or only the edges `handle` drags) to the other elements and the slide.
  // ponytail: Cmd/Ctrl held skips snapping, matching Figma's hold-a-modifier-to-not-snap convention.
  function snapOf(g: Gesture, e: CanvasInput, box: Box, handle?: Handle): Snap | null {
    if (e.metaKey || e.ctrlKey) return null;
    // Alt+drag duplicates leave the originals in place, so they are targets too.
    const others = scopeList(slide, getState().scope).filter((el) => g.alt || !g.ids.includes(el.id)).map((el) => aabb(el, el.rotation ?? 0));
    const t = SNAP_PX / getState().view.zoom;
    return handle ? snapResize(box, handle, others, SLIDE, t) : snapMove(box, others, SLIDE, t);
  }

  // Drawing: the dragged corner (or line end) snaps like a resize corner of a zero-size box.
  function drawPoint(g: Gesture, e: CanvasInput): { p: Pt; guides: Guide[] } {
    const p = pt(e);
    const s = snapOf(g, e, { ...p, w: 0, h: 0 }, "se");
    return s ? { p: { x: p.x + s.dx, y: p.y + s.dy }, guides: s.guides } : { p, guides: [] };
  }

  // Proposed boxes adjusted by snapping. A rotated single element (not a line) resizes unsnapped: its AABB edges do not
  // map back onto its handles.
  // ponytail: a Shift (keep ratio) resize re-derives the other side, so the snapped edge can drift off by the ratio.
  function snapped(g: Gesture, at: Pt, e: CanvasInput): { boxes: Record<string, Shown>; guides: Guide[] } {
    const boxes = propose(g, at, e);
    const list = Object.values(boxes);
    if (g.kind === "move") {
      const s = snapOf(g, e, unionBox(list.map((b) => aabb(b, b.rotation ?? 0))));
      if (!s) return { boxes, guides: [] };
      return { boxes: Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id, { ...b, x: b.x + s.dx, y: b.y + s.dy }])), guides: s.guides };
    }
    const el = list.length === 1 && byId(slide, g.ids[0]);
    if (g.kind !== "resize" || (el && el.rotation && !isLine(el))) return { boxes, guides: [] };
    const b = list[0];
    const r = ((b.rotation ?? 0) * Math.PI) / 180, k = g.handle === "nw" ? -1 : 1;
    const s =
      el && isLine(el) // the dragged end point snaps like drawPoint's corner
        ? snapOf(g, e, { x: b.x + b.w / 2 + (k * b.w * Math.cos(r)) / 2, y: b.y + b.h / 2 + (k * b.w * Math.sin(r)) / 2, w: 0, h: 0 }, "se")
        : snapOf(g, e, unionBox(list), g.handle);
    if (!s || (!s.dx && !s.dy)) return { boxes, guides: s?.guides ?? [] };
    const next = propose(g, { x: at.x + s.dx, y: at.y + s.dy }, e);
    return { boxes: next, guides: trueGuides(s.guides, unionBox(Object.values(next).map((n) => aabb(n, n.rotation ?? 0)))) };
  }

  // Boxes the pointer asks for, before any adjustment.
  function propose(g: Gesture, p: Pt, e: CanvasInput): Record<string, Shown> {
    const dx = p.x - g.start.x, dy = p.y - g.start.y;
    const entries = g.ids.map((id) => [id, g.boxes[id]] as const);
    if (g.kind === "move") return Object.fromEntries(entries.map(([id, b]) => [id, { ...b, x: b.x + dx, y: b.y + dy }]));
    if (g.kind === "rotate") return Object.fromEntries(entries.map(([id, b]) => [id, { ...b, rotation: rotateBy(b, g.angle, p, e.shiftKey) }]));
    const opts = { keepRatio: e.shiftKey, fromCenter: e.altKey };
    if (entries.length === 1) {
      const [id, b] = entries[0];
      const el = byId(slide, id)!;
      return { [id]: { ...b, ...resizeBox(b, b.rotation ?? 0, g.handle, dx, dy, { ...opts, line: isLine(el) }) } };
    }
    const from = unionBox(entries.map(([, b]) => b));
    const to = resizeBox(from, 0, g.handle, dx, dy, opts);
    const scaled = scaleBoxes(entries.map(([, b]) => b), from, to);
    return Object.fromEntries(entries.map(([id, b], i) => [id, { ...b, ...scaled[i] }]));
  }

  function moveGesture(e: CanvasInput, capture?: () => void) {
    const p = pan.current;
    if (p) return userView({ ...p.view, x: p.view.x + e.clientX - p.x, y: p.view.y + e.clientY - p.y });
    const g = gesture.current;
    if (!g) return;
    if (!owns(g)) return cancelGesture(g);
    if (!g.moved && Math.hypot(e.clientX - g.client.x, e.clientY - g.client.y) < 2) return;
    if (!g.moved) {
      g.moved = true;
      // Capture only once dragging starts so plain clicks still produce dblclick on the element.
      capture?.();
      // A marquee or a drawing holds no elements, so it leaves the AI free.
      if (g.ids.length) g.session = beginInteraction("drag", g.ids);
    }
    if (g.kind === "marquee" || g.kind === "draw") {
      const d = g.kind === "draw" ? drawPoint(g, e) : { p: pt(e), guides: [] };
      const r = dragRect(g, d.p, e.shiftKey);
      setRubber(r);
      setGuides(trueGuides(d.guides, aabb(r, r.rotation ?? 0)));
      if (g.kind === "marquee") {
        const hits = scopeList(slide, getState().scope).filter((el) => intersects(r, el, el.rotation ?? 0)).map((el) => el.id);
        select([...g.base, ...hits.filter((id) => !g.base.includes(id))]);
      }
      return;
    }
    g.alt = g.kind === "move" && e.altKey;
    const s = snapped(g, pt(e), e);
    g.last = s.boxes;
    setGuides(s.guides);
    setPreview({ boxes: g.last, dup: g.alt });
  }

  function draw(g: Gesture, e: CanvasInput) {
    const tool = g.tool;
    if (tool === "V") return;
    const [w, h] = DEFAULT_SIZE[tool];
    const b = g.moved ? dragRect(g, drawPoint(g, e).p, e.shiftKey) : { ...g.start, w, h };
    // A drag shorter than a pixel still makes something visible.
    const box = tool === "L" ? b : { ...b, w: Math.max(1, b.w), h: Math.max(1, b.h) };
    const r = commit([{ op: "add", slide: slide.id, element: { ...newElement(tool), ...round(box) } }]);
    setTool("V");
    if (!r.ok) return console.error(r.message);
    select(r.created);
    if (tool === "T") {
      fresh.current = { id: r.created[0], deck: getState().deck };
      if (e.type !== "virtual") setEditing(r.created[0]);
    }
  }

  function onPointerUp(e: CanvasInput) {
    if (pan.current) {
      pan.current = null;
      releasePhysical.current();
      return setPanning(false);
    }
    const g = gesture.current;
    if (!g) return;
    if (!owns(g) || e.type === "pointercancel") return cancelGesture(g);
    gesture.current = null;
    releasePhysical.current();
    if (g.kind === "draw") draw(g, e);
    setRubber(null);
    setGuides([]);
    if (!g?.moved) return;
    const last = g.last;
    if (last) {
      const els = flat(slide.elements).filter((el) => last[el.id]);
      let r;
      if (g.alt) {
        const dx = Math.round(last[els[0].id].x - els[0].x), dy = Math.round(last[els[0].id].y - els[0].y);
        r = commit(copyOps(slide, els, dx, dy));
        if (r.ok) select(r.created);
      } else
        r = commit(
          els.map((el) => {
            const b = round(last[el.id]);
            const props = g.kind === "move" ? { x: b.x, y: b.y } : g.kind === "rotate" ? { rotation: b.rotation } : b;
            return { op: "update", target: el.id, props };
          }),
        );
      if (!r.ok) console.error(r.message);
    }
    setPreview(null);
    endInteraction(g.session);
  }

  function virtualText(id: string, cell?: { row: number; col: number }): VirtualText {
    const owner = getState(), node = wrap.current!;
    const selector = `[data-el-id="${CSS.escape(id)}"]`;
    let textNode = node.querySelector<HTMLElement>(selector);
    const element = () => byId(getState().deck.slides[getState().slide], id);
    const paragraphs = () => {
      const el = element();
      return cell && el?.type === "table" ? anchorAt(el, cell.row, cell.col)?.cell.paragraphs ?? [] : el?.paragraphs ?? [];
    };
    return {
      get node() { textNode ??= node.querySelector<HTMLElement>(selector); return textNode ?? node; },
      valid: () => getState().documentGeneration === owner.documentGeneration && getState().deck.slides[getState().slide].id === owner.deck.slides[owner.slide].id && getState().mode === "single" && !!textNode && node.querySelector(selector) === textNode && !!element() && !lockedIn(getState().deck.slides[getState().slide], id),
      read: () => paragraphsToText(paragraphs()),
      replace: (text, start, end) => {
        const next = replaceTextRange(paragraphs(), getState().deck.theme, start, end, text);
        return cell ? onCellCommit(id, cell.row, cell.col, next) : onTextCommit(id, next);
      },
    };
  }

  function virtualGesture(at: Point, hit: HTMLElement, kind?: Gesture["kind"], ids: string[] = [], handle?: Handle): VirtualGesture {
    let last = at;
    const text = getState().tool === "T";
    if (kind) begin(virtualInput(at, hit), kind, ids, handle);
    else onPointerDown(virtualInput(at, hit));
    setAi({ selection: getState().selection });
    const g = gesture.current;
    return {
      move: (p) => { last = p; if (gesture.current === g) moveGesture(virtualInput(p, hit)); },
      end: () => {
        if (gesture.current !== g) return;
        onPointerUp(virtualInput(last, hit));
        setAi({ selection: getState().selection });
        if (text && getState().selection.length === 1) return virtualText(getState().selection[0]);
      },
      cancel: () => { if (gesture.current === g) cancelGesture(g); },
    };
  }
  useLayoutEffect(() => registerVirtualTarget(wrap.current!, {
    begin: (at, hit) => {
      if (getState().mode !== "single") throw Error("unsupported_target: drag a slide to reorder it");
      return virtualGesture(at, hit);
    },
    click: (at, clicks, hit) => {
      if (getState().mode !== "single") return;
      if (clicks === 2) {
        const leaf = hit.closest<HTMLElement>("[data-el-id]")?.dataset.elId;
        const el = leaf && byId(slide, pick(leaf, false).id);
        if (el && !lockedIn(slide, el.id) && ["text", "shape", "table"].includes(el.type)) {
          select([el.id]); setAi({ selection: [el.id] });
          const node = hit.closest<HTMLElement>("[data-cell-row]");
          if (el.type === "table") {
            if (!node) throw Error("unsupported_target: click a table cell");
            const row = Number(node.dataset.cellRow), col = Number(node.dataset.cellCol);
            setTableCell({ id: el.id, row, col, endRow: row, endCol: col });
            return virtualText(el.id, { row, col });
          }
          return virtualText(el.id);
        }
        onDoubleClick({ target: hit }, false);
        return;
      }
      return virtualGesture(at, hit).end();
    },
  }));

  // On a group: enter it and select the child under the pointer. Otherwise edit the element's text, or choose the image
  // for an empty image slot (a native dialog, so not for the virtual pointer).
  function onDoubleClick(e: Pick<MouseEvent, "target">, physical = true) {
    const leaf = (e.target as HTMLElement).closest("[data-el-id]")?.getAttribute("data-el-id");
    if (!leaf) return;
    const { id } = pick(leaf, false);
    const el = byId(slide, id);
    // An empty image slot asks for its picture at once, even inside a group not yet entered: filling it is all it is for.
    const slot = byId(slide, leaf);
    if (slot?.type === "image" && !slot.assetId && id !== leaf && !lockedIn(slide, leaf)) {
      if (!physical) throw Error("unsupported_target: choosing an image opens a native dialog; fill the slot with apply (update props {\"path\":\"/absolute/photo.jpg\"})");
      selectSlot(slide, slot);
      void chooseImages([leaf]).catch(imageError);
      return;
    }
    if (el?.type !== "group") {
      if (lockedIn(slide,id)) return;
      if (el?.type === "table") {
        const cell=(e.target as HTMLElement).closest<HTMLElement>("[data-cell-row]");
        if(!cell) return;
        const row=Number(cell.dataset.cellRow),col=Number(cell.dataset.cellCol);
        select([id]);setTableCell({id,row,col,endRow:row,endCol:col});setEditing(id);
      } else if (el?.type === "text" || el?.type === "shape") setEditing(id);
      else if (el?.type === "image" && !el.assetId) {
        if (!physical) throw Error("unsupported_target: choosing an image opens a native dialog; fill the slot with apply (update props {\"path\":\"/absolute/photo.jpg\"})");
        select([id]);
        void chooseImages([id]).catch(imageError);
      }
      return;
    }
    const chain = chainOf(slide, leaf).map((x) => x.id);
    setScope(id);
    select([chain[chain.indexOf(id) + 1]]);
  }

  // Also called on unmount (slide switch, AI follow, deck replace), when the element may be on another slide or gone.
  // The text field for the element or table cell being typed in; it may commit only to the document it opened on.
  function slideEdit(): SlideEdit | null {
    if (!editing) return null;
    const canCommit = () => getState().documentGeneration === documentGeneration;
    const cell = tableCell?.id === editing ? tableCell : null;
    if (!cell) return { id: editing, field: (ps) => <Editable id={editing} ps={ps} theme={deck.theme} onCommit={onTextCommit} canCommit={canCommit} onTab={nextSlot(slide, editing, false) ? (back) => onSlotTab(editing, back) : undefined} /> };
    const key = cellKey(editing, cell.row, cell.col);
    // A header row's unsized runs are drawn at its label size, so they are typed at it too.
    const table = walk(slide.elements).find((n) => n.el.id === editing)?.el;
    const size = table?.type === "table" ? rowType(table, cell.row).size : CELL_RUN_SIZE;
    return { id: editing, cell, field: (ps) => <Editable key={key} id={key} ps={ps} theme={deck.theme} defaultSize={size} onCommit={(_, next) => onCellCommit(editing, cell.row, cell.col, next)} onTab={onCellTab} canCommit={canCommit} /> };
  }

  function onTextCommit(id: string, paragraphs: Paragraph[]) {
    const f = fresh.current;
    fresh.current = null;
    const end = () => getState().editing === id && setEditing(null);
    // A text made with T and left empty is taken back as if it was never made.
    if (f?.id === id && !paragraphsToText(paragraphs).trim()) {
      const ok = dropCommit(f.deck) || commit([{ op: "delete", target: id }]).ok;
      end();
      return ok;
    }
    const at = findElement(getState().deck, id);
    const el = typeof at === "string" ? null : getAt(getState().deck.slides[at.slideIndex], at.path);
    const ok = el?.id === id && (JSON.stringify(paragraphs) === JSON.stringify(el.paragraphs ?? []) || commit([{ op: "update", target: id, props: { paragraphs }, exact: true }]).ok);
    end();
    return ok;
  }

  function onCellCommit(id: string, row: number, col: number, paragraphs: Paragraph[]) {
    const at=findElement(getState().deck,id);
    const el=typeof at === "string" ? null : getAt(getState().deck.slides[at.slideIndex],at.path);
    const a=el?.type === "table" && anchorAt(el,row,col);
    const ok = !!a && a.row===row && a.col===col && (JSON.stringify(a.cell.paragraphs)===JSON.stringify(paragraphs) || commit([{op:"updateCell",target:id,row,col,props:{paragraphs},exact:true}]).ok);
    const cur=getState().tableCell;
    if(getState().editing===id && cur?.row===row && cur.col===col) setEditing(null);
    return ok;
  }
  // Tab while typing in a component's text slot: commit it and type in the next one (Shift: the previous).
  function onSlotTab(id: string, back: boolean) {
    const s = getState(), now = s.deck.slides[s.slide];
    const next = nextSlot(now, id, back);
    if (!next) return;
    selectSlot(now, next);
    setEditing(next.id);
  }
  function onCellTab(back: boolean) {
    const active=getState().tableCell;
    const el=active && byId(getState().deck.slides[getState().slide],active.id);
    if(!active || el?.type!=="table") return;
    const cells=anchors(el),i=cells.findIndex((a)=>a.row===active.row && a.col===active.col);
    // Tab past the last cell adds a row like the Inspector's Add row (one undo step, refused when locked).
    if(!back && i===cells.length-1 && updateEach([el],(e)=>e.type==="table"?tableProps(insertRow(e,e.rows.length)):null)) {
      setTableCell({id:el.id,row:el.rows.length,col:0,endRow:el.rows.length,endCol:0});setEditing(el.id);return;
    }
    const next=cells[(i+(back?-1:1)+cells.length)%cells.length];
    setTableCell({id:el.id,row:next.row,col:next.col,endRow:next.row,endCol:next.col});setEditing(el.id);
  }

  const shownAll = flat(shown.elements);
  const selected = shownAll.filter((el) => selection.includes(el.id));
  const single = mode === "single";
  const one = selected.length === 1 ? selected[0] : null;
  // Several: the union of the unlocked members, the same box the resize gesture scales.
  // ponytail: unrotated boxes, so rotated members can poke out and a non-uniform scale skews them;
  // unionBox over rotated AABBs fixes the enclosure if that matters.
  const unlocked = selected.filter((el) => !lockedIn(shown, el.id));
  const frame: Shown | null = one ?? (selected.length > 1 && unlocked.length ? unionBox(unlocked) : null);
  const transformable = one ? !lockedIn(shown, one.id) && editing !== one.id : unlocked.length > 0;
  return (
    <>
    <div
      ref={wrap}
      // Focusable so an insert can hand the keyboard to the canvas (focusCanvas); the selection frame shows the focus.
      tabIndex={-1}
      className={`canvas${space ? " grab" : ""}${panning ? " panning" : ""}${smooth ? " smooth" : ""}${single && tool !== "V" ? " draw" : ""}`}
      onDragOver={(e) => { if (single && e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect="copy"; } }}
      onDrop={(e) => {
        if (!single || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void insertImageFiles(Array.from(e.dataTransfer.files), pt(e)).catch(imageError);
      }}
      onPointerDownCapture={onPanStart}
      onPointerDown={single ? onPointerDown : undefined}
      onDoubleClick={single ? onDoubleClick : undefined}
      onPointerMove={(e) => moveGesture(e, () => wrap.current!.setPointerCapture(e.pointerId))}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={() => { cancelGesture(); pan.current = null; releasePhysical.current(); setPanning(false); }}
    >
      <div className="plane" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, "--zoom": view.zoom } as CSSProperties}>
        {single ? (
          <div ref={stage} className="stage">
            <SlideView key={`${documentGeneration}:${epoch}`} slide={shown} theme={deck.theme} edit={slideEdit()} />
            {tableCell && <TableEdit slide={shown} view={view} />}
          </div>
        ) : (
          <GridView fitTo={fitTo} />
        )}
      </div>
      <div className="overlay">
        {single && (
          <>
            {Object.entries(marks).flatMap(([k, m]) =>
              shownAll
                .filter((el) => m.selection.includes(el.id))
                .map((el) => <div key={`ai${k}:${el.id}`} className="ai-sel" style={{ ...boxStyle(view, el), outlineColor: markColor(m.color) }} />),
            )}
            <HoverOutline elements={shown.elements} view={view} />
            {selected.map((el) => (
              <div key={el.id} className="sel" style={boxStyle(view, el)} />
            ))}
            {frame && transformable && (
              // One element: its own rotated box. Several: their union, unrotated, with no rotation zones.
              <div className={one ? "frame" : "sel"} style={boxStyle(view, frame)}>
                {one && !isLine(one) && !["group", "table", "chart"].includes(one.type) &&
                  ROTATE_CORNERS.map((h) => {
                    const d = handleDir(h);
                    return (
                      <div
                        key={"r" + h}
                        className="rotate-zone"
                        ref={virtualRef({ begin: (at, hit) => virtualGesture(at, hit, "rotate", [one.id]) })}
                        style={{ left: d.x < 0 ? -12 : "calc(100% - 4px)", top: d.y < 0 ? -12 : "calc(100% - 4px)" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (e.button === 0) begin(e, "rotate", [one.id]);
                        }}
                      />
                    );
                  })}
                {(one && isLine(one) ? LINE_HANDLES : HANDLES).map((h) => {
                  const d = handleDir(h);
                  return (
                    <div
                      key={h}
                      className="handle"
                      ref={virtualRef({ begin: (at, hit) => virtualGesture(at, hit, "resize", selection, h) })}
                      style={{ left: `${(d.x + 1) * 50}%`, top: `${(d.y + 1) * 50}%`, cursor: handleCursor(h, frame.rotation ?? 0) }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (e.button === 0) begin(e, "resize", selection, h);
                      }}
                    />
                  );
                })}
              </div>
            )}
            {rubber && <div className={tool === "V" ? "marquee" : "sel"} style={boxStyle(view, rubber)} />}
            <Guides guides={guides} view={view} />
            {!preview && !rubber && <Measure wrap={wrap} elements={shownAll} view={view} />}
          </>
        )}
        {single && !presenting && tool === "V" && !slide.elements.length && <EmptyHint view={view} />}
        <AiCursor view={view} grid={!single} />
      </div>
    </div>
    <div className="canvas-meta">
      <span className="canvas-info">{single ? t("slideOf", { n: slideIndex + 1, total: deck.slides.length }) : t("slideCount", { n: deck.slides.length })}</span>
      <div className="zoom-controls" role="group" aria-label={t("canvasZoom")}>
        <button aria-label={t("zoomOut")} title={t("zoomOutTitle")} disabled={view.zoom <= MIN_ZOOM} onClick={() => zoomBy(0.5)}><Icon name="minus" /></button>
        <button className="zoom-level" aria-label={t("actualSize")} title={t("actualSizeTitle")} onClick={() => zoomBy(1 / view.zoom)}>{Math.round(view.zoom * 100)}%</button>
        <button aria-label={t("zoomIn")} title={t("zoomInTitle")} disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomBy(2)}><Icon name="plus" /></button>
        <button aria-label={t("fitToScreen")} title={t("fitToScreenTitle")} onClick={() => fitTo(whole())}><Icon name="fit" /></button>
      </div>
    </div>
    </>
  );
}
