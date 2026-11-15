import { flushSync } from "react-dom";
import { z } from "zod";
import { getState, setAi, subscribe } from "../editor/store";
import { typing } from "../env";
import { PAUSED, PRESENTING, STEP_MS } from "./player";

export type Point = { x: number; y: number };
export type PointerInput =
  | ({ action: "move" } & Point)
  | ({ action: "click"; clicks?: 1 | 2 } & Point)
  | { action: "drag"; from: Point; to: Point }
  | { action: "type"; text: string };
export type VirtualText = {
  node: HTMLElement;
  valid(): boolean;
  read(): string;
  replace(text: string, start: number, end: number): boolean;
};
export type VirtualGesture = { move(at: Point): void; end(): VirtualText | void; cancel(): void };
export type VirtualTarget = {
  click?(at: Point, clicks: 1 | 2, hit: HTMLElement): VirtualText | void;
  begin?(at: Point, hit: HTMLElement): VirtualGesture;
};
const targets = new WeakMap<HTMLElement, VirtualTarget>();
export function registerVirtualTarget(node: HTMLElement, target: VirtualTarget) {
  targets.set(node, target);
  return () => { if (targets.get(node) === target) targets.delete(node); };
}
// React callback refs keep actions current without creating synthetic captured pointers.
export const virtualRef = (target: VirtualTarget) => (node: HTMLElement | null) => node ? registerVirtualTarget(node, target) : undefined;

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

const MAX_REQUEST = 8 * 1024 * 1024; // same byte limit as bridge.rs
const coordinate = z.number().finite().nonnegative();
const point = z.object({ x: coordinate, y: coordinate }).strict();
const schema = z.discriminatedUnion("action", [
  point.extend({ action: z.literal("move") }),
  point.extend({ action: z.literal("click"), clicks: z.union([z.literal(1), z.literal(2)]).optional() }),
  z.object({ action: z.literal("drag"), from: point, to: point }).strict(),
  z.object({ action: z.literal("type"), text: z.string().max(MAX_REQUEST - 64) }).strict(),
]);
function fail(message: string): never { throw new Error(message); }
let caret: { target: VirtualText; text: string; start: number; end: number; generation: number; context: string; deck: ReturnType<typeof getState>["deck"] } | null = null;
type Active = { cancelled: boolean; gesture?: VirtualGesture };
let active: Active | null = null;
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  const interrupt = () => {
    caret = null;
    if (active) { active.cancelled = true; active.gesture?.cancel(); }
  };
  for (const name of ["pointerdown", "keydown", "beforeinput", "focusin", "wheel"]) document.addEventListener(name, interrupt, true);
}
function available() {
  const s = getState();
  if (s.ai.paused) fail(PAUSED);
  if (s.presenting) fail(PRESENTING);
  if (s.editing || s.imagesBusy || typing(document.activeElement)) fail("user_editing: the user is editing; retry after they finish");
}
function visible(node: HTMLElement) {
  if (!node.isConnected || !node.getClientRects().length) return false;
  for (let n: HTMLElement | null = node; n; n = n.parentElement) {
    const css = getComputedStyle(n);
    if (n.hidden || n.inert || css.display === "none" || css.visibility === "hidden" || css.visibility === "collapse" || css.opacity === "0") return false;
  }
  return !node.closest(':disabled,[aria-disabled="true"],[readonly]');
}
function at(p: Point) {
  const node = document.elementFromPoint(p.x, p.y);
  if (!(node instanceof HTMLElement) && !(node instanceof SVGElement)) return fail("unsupported_target: no editor control at this point");
  const hit = node instanceof HTMLElement ? node : node.parentElement!;
  if (!visible(hit)) fail("unsupported_target: target is hidden or disabled");
  return hit;
}
function adapter(hit: HTMLElement) {
  for (let node: HTMLElement | null = hit; node; node = node.parentElement) {
    const target = targets.get(node);
    if (target) return target;
    // Native controls must never fall through to a canvas/container adapter.
    if (node.matches("input,textarea,select,button,[contenteditable]")) break;
  }
}
const context = () => {
  const s = getState();
  return JSON.stringify([s.slide, s.mode, s.scope, s.selection, s.tableCell]);
};
function remember(target: VirtualText | void) {
  caret = target ? { target, text: target.read(), start: 0, end: target.read().length, generation: getState().documentGeneration, context: context(), deck: getState().deck } : null;
}
const cursor = (p: Point) => setAi({ cursor: { ...p, space: "viewport", slide: "", label: "", at: Date.now() } });
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function pointer(input: unknown): Promise<void> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) fail(`invalid_request: ${parsed.error.message}`);
  const request = parsed.data;
  const points = request.action === "type" ? [] : request.action === "drag" ? [request.from, request.to] : [request];
  if (points.some(p => p.x >= innerWidth || p.y >= innerHeight) || new TextEncoder().encode(JSON.stringify(request)).length > MAX_REQUEST)
    fail("invalid_request: coordinates must be inside the viewport and request must fit the bridge byte limit");
  listen(); available();
  if (active || physicalGestures.size || getState().dragging.length) fail("user_editing: another gesture is in progress");
  const owner = getState();
  const work: Active = { cancelled: false };
  active = work;
  const check = () => {
    available();
    if (work.cancelled || getState().documentGeneration !== owner.documentGeneration || getState().history !== owner.history)
      fail("interrupted: the user changed the editor during the gesture");
  };
  try {
    if (request.action === "move") { flushSync(() => cursor(request)); return; }
    if (request.action === "type") {
      const c = caret ?? fail("unsupported_target: activate a text field or text element first");
      if (c.context !== context() || c.generation !== owner.documentGeneration || c.deck !== owner.deck || !visible(c.target.node) || !c.target.valid() || c.target.read() !== c.text)
        fail("stale_target: activate the text target again");
      const text = request.text.replace(/\r\n?/g, "\n");
      if (!text && c.start === c.end) return;
      check();
      let accepted = false;
      flushSync(() => { accepted = c.target.replace(text, c.start, c.end); });
      if (!accepted) fail("invalid_value: the field rejected this value");
      c.text = c.target.read(); c.start = Math.min(c.text.length, c.start + text.length); c.end = c.start; c.deck = getState().deck;
      return;
    }
    caret = null;
    const start = request.action === "drag" ? request.from : request;
    flushSync(() => cursor(start));
    const hit = at(start), target = adapter(hit);
    if (request.action === "click") {
      if (target?.click) flushSync(() => remember(target.click!(start, request.clicks ?? 1, hit)));
      else {
        const button = hit.closest<HTMLElement>("button,[data-virtual-click]");
        if (!button || button.closest("[data-native-action]") || !visible(button)) fail("unsupported_target: this control needs a native dialog or has no virtual action");
        flushSync(() => button!.click());
      }
      return;
    }
    if (!target?.begin) fail("unsupported_target: this control cannot be dragged");
    flushSync(() => { work.gesture = target!.begin!(start, hit); });
    const ms = STEP_MS[getState().ai.speed], steps = ms ? Math.max(2, Math.ceil(ms / 16)) : 1;
    for (let i = 1; i <= steps; i++) {
      if (ms) await wait(ms / steps);
      check();
      if (!visible(hit)) fail("stale_target: drag target was removed");
      const p = { x: start.x + (request.to.x - start.x) * i / steps, y: start.y + (request.to.y - start.y) * i / steps };
      flushSync(() => { cursor(p); work.gesture!.move(p); });
    }
    check();
    flushSync(() => remember(work.gesture!.end()));
  } catch (error) {
    flushSync(() => work.gesture?.cancel());
    throw error;
  } finally { active = null; }
}

/** Physical adapter for panel reorders: native file-drop interception never sees an HTML drag. */
export function dragWithPointer(e: import("react").PointerEvent, begin: () => VirtualGesture) {
  if (e.button !== 0) return;
  const node = e.currentTarget as HTMLElement, id = e.pointerId, from = { x: e.clientX, y: e.clientY };
  const owner = getState();
  let gesture: VirtualGesture | undefined;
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
