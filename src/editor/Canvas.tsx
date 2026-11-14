import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { SLIDE_H, SLIDE_W, type Element } from "../core/model";
import { SlideView } from "../render/SlideView";
import { AiCursor } from "../ai/AiCursor";
import { typing } from "../env";
import { playStep } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { paragraphsToText, textToParagraphs } from "../core/text";
import { resizeBox, type Box, type Corner } from "./geometry";
import { commit, getState, select, setAi, setDragging, setEditing, setPreviewing, setView, useStore } from "./store";
import { GridView } from "./GridView";
import { bounds, ensureVisible, fit, gridBounds, gridRect, toScreen, zoomAt, type Rect, type View } from "./viewport";

type Gesture = {
  kind: "move" | Corner;
  ids: string[];
  start: { x: number; y: number };
  boxes: Record<string, Box>;
  moved: boolean;
  last: Record<string, Box> | null;
};

const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
const boxOf = ({ x, y, w, h }: Element): Box => ({ x, y, w, h });
const STEP_PAUSE = 400;
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

// Overlay boxes are in screen px so outlines and handles keep their size at any zoom.
const boxStyle = (v: View, b: Box) => {
  const p = toScreen(v, b.x, b.y);
  return { transform: `translate(${p.x}px, ${p.y}px)`, width: b.w * v.zoom, height: b.h * v.zoom };
};
const SLIDE: Rect = { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
const FOLLOW_MARGIN = 80; // room for the cursor's name tag and bubble
const SMOOTH_MS = 200;

// Explicit pan or zoom by the user stops following the AI (Figma convention); the avatar turns it back on.
function userView(v: View) {
  setView(v);
  if (getState().ai.follow) setAi({ follow: false });
}

// Dashed box around the element whose Animate row is hovered; its own subscription keeps hovering from re-rendering Canvas.
function HoverOutline({ elements, view }: { elements: Element[]; view: View }) {
  const id = useStore((s) => s.hoverTarget);
  const el = id && elements.find((e) => e.id === id);
  if (!el) return null;
  return <div className="hover-sel" style={boxStyle(view, el)} />;
}

export function Canvas() {
  const deck = useStore((s) => s.deck);
  const slideIndex = useStore((s) => s.slide);
  const selection = useStore((s) => s.selection);
  const editing = useStore((s) => s.editing);
  const aiSelection = useStore((s) => s.ai.selection);
  const previewing = useStore((s) => s.previewing);
  const view = useStore((s) => s.view);
  const mode = useStore((s) => s.mode);
  const cursor = useStore((s) => s.ai.cursor);
  const follow = useStore((s) => s.ai.follow);
  const slide = deck.slides[slideIndex];

  const wrap = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pan = useRef<{ x: number; y: number; view: View } | null>(null);
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  // Bumped for a follow pan: the view eases for SMOOTH_MS, then user gestures move it directly again.
  const [smooth, setSmooth] = useState(0);
  const [preview, setPreview] = useState<Record<string, Box> | null>(null);
  const stage = useRef<HTMLDivElement>(null);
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
    if (!follow || !cursor) return;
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
    function onKey(e: KeyboardEvent) {
      const s = getState();
      if (s.presenting || typing(e.target) || s.editing) return;
      const mod = e.metaKey || e.ctrlKey;
      const { w, h } = size();
      const v = s.view;
      if (e.code === "Space" && !mod) setSpace(true);
      else if (mod && (e.key === "=" || e.key === "+")) userView(zoomAt(v, 2, w / 2, h / 2));
      else if (mod && e.key === "-") userView(zoomAt(v, 0.5, w / 2, h / 2));
      else if (mod || !e.shiftKey) return;
      else if (e.code === "Digit0") userView(zoomAt(v, 1 / v.zoom, w / 2, h / 2));
      else if (e.code === "Digit1") fitTo(whole());
      else if (e.code === "Digit2" && s.mode === "single") {
        const els = s.deck.slides[s.slide].elements.filter((el) => s.selection.includes(el.id));
        if (!els.length) return;
        fitTo(bounds(els.map(boxOf)));
      } else return;
      e.preventDefault();
    }
    const up = (e: KeyboardEvent) => e.code === "Space" && setSpace(false);
    const blur = () => setSpace(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const shown = preview
    ? { ...slide, elements: slide.elements.map((e) => (preview[e.id] ? { ...e, ...preview[e.id] } : e)) }
    : slide;

  function begin(e: PointerEvent, kind: Gesture["kind"], ids: string[]) {
    const movable = slide.elements.filter((el) => ids.includes(el.id) && !el.locked);
    if (!movable.length) return;
    gesture.current = {
      kind,
      ids: movable.map((el) => el.id),
      start: { x: e.clientX, y: e.clientY },
      boxes: Object.fromEntries(movable.map((el) => [el.id, boxOf(el)])),
      moved: false,
      last: null,
    };
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const id = (e.target as HTMLElement).closest("[data-el-id]")?.getAttribute("data-el-id");
    if (!id) return select([]);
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
    wrap.current!.setPointerCapture(e.pointerId);
    pan.current = { x: e.clientX, y: e.clientY, view: getState().view };
    setPanning(true);
  }

  function onPointerMove(e: PointerEvent) {
    const p = pan.current;
    if (p) return userView({ ...p.view, x: p.view.x + e.clientX - p.x, y: p.view.y + e.clientY - p.y });
    const g = gesture.current;
    if (!g) return;
    const sx = e.clientX - g.start.x, sy = e.clientY - g.start.y;
    if (!g.moved && Math.hypot(sx, sy) < 2) return;
    if (!g.moved) {
      g.moved = true;
      // Capture only once dragging starts so plain clicks still produce dblclick on the element.
      wrap.current!.setPointerCapture(e.pointerId);
      setDragging(g.ids);
    }
    const zoom = getState().view.zoom;
    const dx = sx / zoom, dy = sy / zoom;
    const kind = g.kind;
    g.last = Object.fromEntries(
      g.ids.map((id) => {
        const b = g.boxes[id];
        return [id, kind === "move" ? { ...b, x: b.x + dx, y: b.y + dy } : resizeBox(b, kind, dx, dy, e.shiftKey)];
      }),
    );
    setPreview(g.last);
  }

  function onPointerUp() {
    if (pan.current) {
      pan.current = null;
      return setPanning(false);
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g?.moved) return;
    const last = g.last;
    if (last) {
      const r = commit(
        g.ids.map((id) => {
          const { x, y, w, h } = last[id];
          const pos = { x: Math.round(x), y: Math.round(y) };
          const props = g.kind === "move" ? pos : { ...pos, w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
          return { op: "update", target: id, props };
        }),
      );
      if (!r.ok) console.error(r.message);
    }
    setPreview(null);
    setDragging([]);
  }

  function onDoubleClick(e: MouseEvent) {
    const id = (e.target as HTMLElement).closest("[data-el-id]")?.getAttribute("data-el-id");
    if (id) setEditing(id);
  }

  function onTextCommit(id: string, text: string) {
    const el = getState().deck.slides[getState().slide]?.elements.find((x) => x.id === id);
    if (el && text !== paragraphsToText(el.paragraphs ?? []))
      commit([{ op: "update", target: id, props: { paragraphs: textToParagraphs(text, el.paragraphs ?? []) } }]);
    setEditing(null);
  }

  const selected = shown.elements.filter((el) => selection.includes(el.id));
  const single = mode === "single";
  return (
    <div
      ref={wrap}
      className={`canvas${space ? " grab" : ""}${panning ? " panning" : ""}${smooth ? " smooth" : ""}`}
      onPointerDownCapture={onPanStart}
      onPointerDown={single ? onPointerDown : undefined}
      onDoubleClick={single ? onDoubleClick : undefined}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div className="plane" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        {single ? (
          <div ref={stage} className="stage">
            <SlideView key={epoch} slide={shown} theme={deck.theme} editingId={editing} onTextCommit={onTextCommit} />
          </div>
        ) : (
          <GridView fitTo={fitTo} />
        )}
      </div>
      <div className="overlay">
        {single && (
          <>
            {shown.elements
              .filter((el) => aiSelection.includes(el.id))
              .map((el) => (
                <div key={"ai" + el.id} className="ai-sel" style={boxStyle(view, el)} />
              ))}
            <HoverOutline elements={shown.elements} view={view} />
            {selected.map((el) => (
              <div key={el.id} className="sel" style={boxStyle(view, el)}>
                {selected.length === 1 && !el.locked && editing !== el.id &&
                  CORNERS.map((c) => (
                    <div
                      key={c}
                      className={`handle ${c}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (e.button === 0) begin(e, c, [el.id]);
                      }}
                    />
                  ))}
              </div>
            ))}
          </>
        )}
        <AiCursor view={view} grid={!single} />
      </div>
    </div>
  );
}
