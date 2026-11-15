import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import { SlideView } from "../render/SlideView";
import { shortcutKey, typing } from "../env";
import { commit, getState, setMode, setSlide, subscribe, useStore } from "./store";
import { bounds, gridIndexAt, gridRect, toSlide, type Rect } from "./viewport";

// Slides re-render only when they change, not on every pan/zoom frame.
const Slide = memo(SlideView);

const enter = (id: string) => {
  const i = getState().deck.slides.findIndex((s) => s.id === id);
  if (i < 0) return;
  setSlide(i);
  setMode("single");
};

// Every slide on the canvas plane (Canvas owns pan/zoom). Click / Shift+click picks slides, drag reorders,
// Delete / Cmd+D delete or duplicate, double-click or Enter opens one in single view.
// ponytail: no element editing here; editing in place like Figma Slides means running Canvas's gestures per slide.
export function GridView({ fitTo }: { fitTo: (r: Rect) => void }) {
  const deck = useStore((s) => s.deck);
  const documentGeneration = useStore((s) => s.documentGeneration);
  const zoom = useStore((s) => s.view.zoom);
  const [picked, setPicked] = useState<string[]>(() => [getState().deck.slides[getState().slide].id]);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const press = useRef<{ id: string; x: number; y: number; moved: boolean; generation: number; ids: string[] } | null>(null);
  const ids = deck.slides.map((s) => s.id);
  const owns = (p: NonNullable<typeof press.current>) => {
    const s = getState(), current = s.deck.slides.map((slide) => slide.id);
    return s.documentGeneration === p.generation && current.length === p.ids.length && current.every((id, i) => id === p.ids[i]);
  };
  useEffect(() => subscribe(() => {
    if (press.current && !owns(press.current)) { press.current = null; setDrag(null); }
  }), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const s = getState();
      if (s.presenting || typing(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const sel = s.deck.slides.filter((x) => picked.includes(x.id)).map((x) => x.id); // deck order
      if (!sel.length) return;
      let r;
      if (!mod && (e.key === "Delete" || e.key === "Backspace")) {
        r = commit(sel.map((slide) => ({ op: "deleteSlide", slide })));
        if (r.ok) setPicked([]);
      } else if (mod && shortcutKey(e) === "d") {
        r = commit(sel.map((slide) => ({ op: "duplicateSlide", slide })));
        if (r.ok) setPicked(r.created);
      } else if (!mod && e.key === "Enter") enter(sel[0]);
      else if (!mod && e.shiftKey && e.code === "Digit2")
        fitTo(bounds(sel.map((id) => gridRect(s.deck.slides.findIndex((x) => x.id === id)))));
      else return;
      if (r && !r.ok) console.error(r.message);
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked, fitTo]);

  // A press on the empty canvas clears the pick (slides stop their own presses; Space-pan stops it in capture).
  useEffect(() => {
    const clear = (e: globalThis.PointerEvent) => {
      const t = e.target as HTMLElement;
      if (e.button === 0 && t.closest?.(".canvas") && !t.closest(".grid-slide")) setPicked([]);
    };
    document.addEventListener("pointerdown", clear);
    return () => document.removeEventListener("pointerdown", clear);
  }, []);

  // A plain pick also makes it the current slide, so the slide list and single view follow.
  const pick = (id: string) => {
    setPicked([id]);
    setSlide(getState().deck.slides.findIndex((s) => s.id === id));
  };

  function onPointerDown(e: PointerEvent, id: string) {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (e.shiftKey) return setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
    if (!picked.includes(id)) pick(id);
    press.current = { id, x: e.clientX, y: e.clientY, moved: false, generation: documentGeneration, ids };
  }

  function onPointerMove(e: PointerEvent) {
    const p = press.current;
    if (p && !owns(p)) { press.current = null; setDrag(null); return; }
    if (!p || (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4)) return;
    if (!p.moved) {
      p.moved = true;
      // Capture only once dragging starts so a plain click still yields dblclick.
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const r = e.currentTarget.closest(".canvas")!.getBoundingClientRect();
    const at = toSlide(getState().view, e.clientX - r.left, e.clientY - r.top);
    setDrag({ id: p.id, to: gridIndexAt(at.x, at.y, ids.length) });
  }

  function onPointerUp() {
    const p = press.current;
    press.current = null;
    if (p && !owns(p)) return setDrag(null);
    if (p?.moved && drag && drag.to !== ids.indexOf(p.id)) {
      const r = commit([{ op: "moveSlide", slide: p.id, index: drag.to }]);
      if (!r.ok) console.error(r.message);
    } else if (p && !p.moved) pick(p.id);
    setDrag(null);
  }

  // While dragging, the slide already sits in the slot it would drop into.
  const active = drag && press.current && owns(press.current) && ids.includes(drag.id) ? drag : null;
  const order = active ? ids.filter((id) => id !== active.id) : ids;
  if (active) order.splice(active.to, 0, active.id);
  return order.map((id, i) => {
    const s = deck.slides.find((x) => x.id === id)!;
    const r = gridRect(i);
    return (
      <div
        key={id}
        className={`grid-slide${picked.includes(id) ? " picked" : ""}${active?.id === id ? " dragging" : ""}`}
        style={{ left: r.x, top: r.y, outlineWidth: 2 / zoom }}
        onPointerDown={(e) => onPointerDown(e, id)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { press.current = null; setDrag(null); }}
        onDoubleClick={() => enter(id)}
      >
        <Slide slide={s} theme={deck.theme} />
      </div>
    );
  });
}
