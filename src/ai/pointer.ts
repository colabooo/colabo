import { flushSync } from "react-dom";
import { z } from "zod";
import { physicalGestureActive } from "../editor/gestures";
import { getState, setAi } from "../editor/store";
import { walk } from "../core/tree";
import { typing } from "../env";
import contract from "../shared/contract.json";
import { PAUSED, PRESENTING, STEP_MS } from "./player";
import { pause } from "../render/offscreen";

export type Point = { x: number; y: number };
export type VirtualText = {
  node: HTMLElement;
  valid(): boolean;
  read(): string;
  replace(text: string, start: number, end: number): boolean;
};
export type VirtualGesture = { move(at: Point): void; end(): VirtualText | void; cancel(): void };
type VirtualTarget = {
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

const MAX_REQUEST = contract.maxRequestBytes; // bridge.rs refuses larger bodies
const coordinate = z.number().finite().nonnegative();
const point = z.object({ x: coordinate, y: coordinate }).strict();
export const ANCHORS = ["center", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"] as const;
// An element on the canvas instead of a point: the app finds where it is on screen now.
const target = z.object({ element: z.string().min(1), anchor: z.enum(ANCHORS).optional() }).strict();
const clicks = z.union([z.literal(1), z.literal(2)]).optional();
export const PointerSchema = z.union([
  point.extend({ action: z.literal("move") }),
  point.extend({ action: z.literal("click"), clicks }),
  z.object({ action: z.literal("drag"), from: point, to: point }).strict(),
  z.object({ action: z.literal("type"), text: z.string().max(MAX_REQUEST - 64) }).strict(),
  z.object({ action: z.literal("move"), target }).strict(),
  z.object({ action: z.literal("click"), target, clicks }).strict(),
]);
type Target = z.infer<typeof target>;
function fail(message: string): never { throw new Error(message); }
let caret: { target: VirtualText; text: string; start: number; end: number; generation: number; context: string; deck: ReturnType<typeof getState>["deck"] } | null = null;
type Active = { cancelled: boolean; gesture?: VirtualGesture };
let active: Active | null = null;
/** A virtual pointer action is running: UI it opens should not take physical focus (that reads as the user typing). */
export const virtualActionRunning = () => active !== null;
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
/** Where `t`'s element is on screen now (its box's anchor, default the centre), or why it cannot be pointed at. */
export function targetPoint(t: Target): Point {
  const s = getState(), id = t.element;
  const on = s.deck.slides.findIndex((sl) => walk(sl.elements).some((n) => n.el.id === id));
  if (on < 0) fail(`element_not_found: no element ${id} in the deck; call outline for the current ids`);
  if (s.mode !== "single") fail(`not_visible: ${id} is on slide ${on + 1} but the canvas shows the slide grid; open the slide (double-click its thumbnail) and retry`);
  if (on !== s.slide) fail(`not_visible: ${id} is on slide ${on + 1}, the canvas shows slide ${s.slide + 1}; click slide ${on + 1}'s thumbnail in the slide list, then retry`);
  const node = document.querySelector<HTMLElement>(`.canvas .stage [data-el-id="${CSS.escape(id)}"]`);
  const r = node?.getBoundingClientRect(), view = document.querySelector(".canvas")?.getBoundingClientRect();
  if (!node || !r || !view || !r.width || !r.height) fail(`not_visible: ${id} is not drawn on the canvas (hidden, or zero size)`);
  const a = t.anchor ?? "center";
  const v = a.startsWith("top") ? "top" : a.startsWith("bottom") ? "bottom" : "center";
  const h = a.endsWith("left") ? "left" : a.endsWith("right") ? "right" : "center";
  // A pixel inside the edge, so an edge anchor still hits the element.
  const x = h === "left" ? r.left + 1 : h === "right" ? r.right - 1 : r.left + r.width / 2;
  const y = v === "top" ? r.top + 1 : v === "bottom" ? r.bottom - 1 : r.top + r.height / 2;
  if (x < Math.max(0, view.left) || y < Math.max(0, view.top) || x >= Math.min(innerWidth, view.right) || y >= Math.min(innerHeight, view.bottom))
    fail(`not_visible: ${id}'s ${a} is outside the visible canvas; fit the slide to the screen (the canvas' fit button) and retry`);
  const over = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-el-id]");
  if (over && !node.contains(over) && !over.contains(node)) {
    const el = walk(s.deck.slides[on].elements).find((n) => n.el.id === over.dataset.elId)?.el;
    fail(`not_visible: ${id}'s ${a} is covered by '${el?.name ?? over.dataset.elId}'; try another anchor`);
  }
  return { x: Math.round(x), y: Math.round(y) };
}
const cursor = (p: Point) => setAi({ cursor: { ...p, space: "viewport", slide: "", at: Date.now() } });

export async function pointer(input: unknown): Promise<void> {
  const parsed = PointerSchema.safeParse(input);
  if (!parsed.success) fail(`invalid_request: ${parsed.error.message}`);
  const raw = parsed.data;
  // A target becomes the point it is at now and then takes the coordinate path.
  if ("target" in raw) available(); // pause and presenting say so before the canvas is looked at
  const request = "target" in raw ? (({ target: t, ...rest }) => ({ ...rest, ...targetPoint(t) }))(raw) : raw;
  const points = request.action === "type" ? [] : request.action === "drag" ? [request.from, request.to] : [request];
  if (points.some(p => p.x >= innerWidth || p.y >= innerHeight) || new TextEncoder().encode(JSON.stringify(request)).length > MAX_REQUEST)
    fail("invalid_request: coordinates must be inside the viewport and request must fit the bridge byte limit");
  listen(); available();
  if (active || physicalGestureActive() || getState().interaction) fail("user_editing: another gesture is in progress");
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
      if (ms) await pause(ms / steps);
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
