import { getState, subscribe } from "./store";

// Physical (mouse/touch) gestures in progress; the AI pointer refuses to start one while any is held.
const physicalGestures = new Set<symbol>();
/** Claimed by physical begin handlers, including presses with no selected element IDs. */
export function ownPhysicalGesture(pointerId: number, cancel: () => void) {
  const token = Symbol(), owner = getState();
  let off = () => {};
  const release = () => {
    physicalGestures.delete(token); off(); window.removeEventListener("blur", abort);
    window.removeEventListener("pointerup", end, true); window.removeEventListener("pointercancel", end, true);
  };
  const abort = () => { release(); cancel(); };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    // Let the component finish normally; cancel only a release that never reached its handler.
    setTimeout(() => { if (physicalGestures.has(token)) abort(); }, 0);
  };
  physicalGestures.add(token);
  window.addEventListener("blur", abort);
  window.addEventListener("pointerup", end, true); window.addEventListener("pointercancel", end, true);
  off = subscribe(() => {
    const s = getState();
    if (s.documentGeneration !== owner.documentGeneration || s.mode !== owner.mode || s.slide !== owner.slide) abort();
  });
  return release;
}
export const physicalGestureActive = () => physicalGestures.size > 0;

/** Physical adapter for panel reorders: native file-drop interception never sees an HTML drag. */
type Drag = { move(at: { x: number; y: number }): void; end(): unknown; cancel(): void };
export function dragWithPointer(e: import("react").PointerEvent, begin: () => Drag) {
  if (e.button !== 0) return;
  const node = e.currentTarget as HTMLElement, id = e.pointerId, from = { x: e.clientX, y: e.clientY };
  const owner = getState();
  let gesture: Drag | undefined;
  let off = () => {}, release = () => {};
  const valid = () => node.isConnected && getState().documentGeneration === owner.documentGeneration && getState().deck === owner.deck && getState().slide === owner.slide && getState().mode === owner.mode;
  const stop = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel); window.removeEventListener("keydown", key, true);
    off(); release(); node.removeEventListener("lostpointercapture", cancel);
    if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (!valid()) return cancel();
    if (!gesture && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 4) return;
    if (!gesture) { gesture = begin(); node.setPointerCapture(id); }
    ev.preventDefault();
    gesture.move({ x: ev.clientX, y: ev.clientY });
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    stop();
    if (!gesture) return;
    if (!valid()) return gesture.cancel();
    gesture.end();
    const suppress = (click: Event) => { click.preventDefault(); click.stopImmediatePropagation(); };
    node.addEventListener("click", suppress, { capture: true, once: true });
    setTimeout(() => node.removeEventListener("click", suppress, true), 0);
  };
  const cancel = () => { stop(); gesture?.cancel(); };
  const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); cancel(); } };
  release = ownPhysicalGesture(id, cancel);
  off = subscribe(() => { if (!valid()) cancel(); });
  node.addEventListener("lostpointercapture", cancel);
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel); window.addEventListener("keydown", key, true);
  return cancel;
}
