import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { SLIDE_H, SLIDE_W, type Element } from "../core/model";
import { SlideView } from "../render/SlideView";
import { AiCursor } from "../ai/AiCursor";
import { playStep } from "../motion/play";
import { hiddenAt, stepCount } from "../motion/timeline";
import { paragraphsToText, textToParagraphs } from "../core/text";
import { resizeBox, type Box, type Corner } from "./geometry";
import { commit, getState, select, setDragging, setEditing, setPreviewing, useStore } from "./store";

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

// Dashed box around the element whose Animate row is hovered; its own subscription keeps hovering from re-rendering Canvas.
function HoverOutline({ elements, scale }: { elements: Element[]; scale: number }) {
  const id = useStore((s) => s.hoverTarget);
  const el = id && elements.find((e) => e.id === id);
  if (!el) return null;
  return <div className="hover-sel" style={{ left: el.x * scale, top: el.y * scale, width: el.w * scale, height: el.h * scale }} />;
}

export function Canvas() {
  const deck = useStore((s) => s.deck);
  const slideIndex = useStore((s) => s.slide);
  const selection = useStore((s) => s.selection);
  const editing = useStore((s) => s.editing);
  const aiSelection = useStore((s) => s.ai.selection);
  const previewing = useStore((s) => s.previewing);
  const slide = deck.slides[slideIndex];

  const wrap = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [scale, setScale] = useState(0.5);
  const [preview, setPreview] = useState<Record<string, Box> | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  // Bumped after an animation preview so the slide remounts without its playback styles.
  const [epoch, setEpoch] = useState(0);

  // Animation preview: hide entrance targets, then play step 0 and every click step in turn.
  useEffect(() => {
    if (!previewing) return;
    const ctrl = new AbortController();
    const root = stage.current!;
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

  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const s = Math.min((el.clientWidth - 80) / SLIDE_W, (el.clientHeight - 80) / SLIDE_H);
      setScale(Math.max(0.05, s));
    });
    ro.observe(el);
    return () => ro.disconnect();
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

  function onPointerMove(e: PointerEvent) {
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
    const dx = sx / scale, dy = sy / scale;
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
  return (
    <div
      ref={wrap}
      className="canvas"
      onPointerDownCapture={() => getState().previewing && setPreviewing(false)}
      onPointerDown={(e) => e.target === e.currentTarget && select([])}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div ref={stage} className="stage" onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
        <SlideView key={epoch} slide={shown} theme={deck.theme} scale={scale} editingId={editing} onTextCommit={onTextCommit} />
        <div className="overlay">
          {shown.elements
            .filter((el) => aiSelection.includes(el.id))
            .map((el) => (
              <div
                key={"ai" + el.id}
                className="ai-sel"
                style={{ left: el.x * scale, top: el.y * scale, width: el.w * scale, height: el.h * scale }}
              />
            ))}
          <HoverOutline elements={shown.elements} scale={scale} />
          {selected.map((el) => (
            <div
              key={el.id}
              className="sel"
              style={{ left: el.x * scale, top: el.y * scale, width: el.w * scale, height: el.h * scale }}
            >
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
          <AiCursor scale={scale} />
        </div>
      </div>
    </div>
  );
}
