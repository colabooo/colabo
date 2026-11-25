import { flushSync } from "react-dom";
import { z } from "zod";
import { physicalGestureActive } from "../editor/gestures";
import { getState, select, setAi, setScope, setSlide } from "../editor/store";
import { lockedIn } from "../editor/policy";
import { chainOf, leaves, walk } from "../core/tree";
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
const MOVES = [point.extend({ action: z.literal("move") }), z.object({ action: z.literal("move"), target }).strict()] as const;
const CLICKS = [point.extend({ action: z.literal("click"), clicks }), z.object({ action: z.literal("click"), target, clicks }).strict()] as const;
const DRAG = z.object({ action: z.literal("drag"), from: point, to: point }).strict();
const TYPE = z.object({ action: z.literal("type"), text: z.string().max(MAX_REQUEST - 64) }).strict();
export const PointerSchema = z.union([MOVES[0], CLICKS[0], DRAG, TYPE, MOVES[1], CLICKS[1]]);
/** The request, or an error saying what is wrong with the shape it meant: the union's own lists every shape it is not. */
function parse(input: unknown): z.infer<typeof PointerSchema> {
  const { action, target } = (typeof input === "object" && input ? input : {}) as Record<string, unknown>;
  const shape = action === "move" ? MOVES[target === undefined ? 0 : 1] : action === "click" ? CLICKS[target === undefined ? 0 : 1] : action === "drag" ? DRAG : action === "type" ? TYPE : null;
  if (!shape) return fail(`invalid_request: pointer takes action "move", "click", "drag" or "type"${action === undefined ? "" : `, not ${JSON.stringify(action)}`}`);
  const parsed = shape.safeParse(input);
  if (parsed.success) return parsed.data;
  const why = parsed.error.issues.map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`).join("; ");
  return fail(`invalid_request: pointer ${action}: ${why}${target !== undefined ? " (a target goes without x and y)" : action === "move" || action === "click" ? " (it takes x and y, or target {element, anchor})" : ""}`);
}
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
const within = (node: Element, hit: Element | null) => !!hit && node.contains(hit);
const isHandle = (hit: Element | null) => !!hit?.closest(".handle, .rotate-zone");
/** Where `t`'s element is on screen now: its box's anchor (default the centre; a group whose centre is empty: the centre of
 * one of its parts), turned with it, where a press lands on it; else why it cannot be pointed at. `press`: for a click, which
 * the element's own selection handles must not take. */
export function targetPoint(t: Target, press = false): Point {
  const id = t.element, { deck } = getState();
  const on = deck.slides.findIndex((sl) => walk(sl.elements).some((n) => n.el.id === id));
  if (on < 0) fail(`element_not_found: no element ${id} in the deck; call outline for the current ids`);
  if (getState().mode !== "single") fail(`not_visible: ${id} is on slide ${on + 1} but the canvas shows the slide grid; open the slide (double-click its thumbnail) and retry`);
  if (on !== getState().slide) {
    // The slide list may be scrolled away from it: open the slide, as an apply there would, unless the user looks elsewhere.
    if (!getState().ai.follow) fail(`not_visible: ${id} is on slide ${on + 1}, and the user looks at slide ${getState().slide + 1} and is not following you; use apply and render there, or ask them`);
    flushSync(() => setSlide(on));
  }
  const slide = getState().deck.slides[on], view = document.querySelector(".canvas")?.getBoundingClientRect(), a = t.anchor ?? "center";
  const dom = (of: string) => document.querySelector<HTMLElement>(`.canvas .stage [data-el-id="${CSS.escape(of)}"]`);
  const node = dom(id), chain = chainOf(slide, id), el = chain[chain.length - 1];
  const box = node?.getBoundingClientRect();
  if (!node || !box || !view || (!box.width && !box.height)) fail(`not_visible: ${id} is not drawn on the canvas (hidden, or zero size)`);
  const centre = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  // The middle of a turned element's bounds is its own middle; its half sizes are the model's.
  const angle = (chain.reduce((sum, e) => sum + (e.rotation ?? 0), 0) * Math.PI) / 180, zoom = getState().view.zoom;
  const hw = angle ? (el.w * zoom) / 2 : box.width / 2, hh = angle ? (el.h * zoom) / 2 : box.height / 2;
  // A pixel inside the edge (a thin one: its middle), so an edge anchor still hits the element.
  const dx = (a.endsWith("left") ? -1 : a.endsWith("right") ? 1 : 0) * Math.max(0, hw - 1), dy = (a.startsWith("top") ? -1 : a.startsWith("bottom") ? 1 : 0) * Math.max(0, hh - 1);
  const mid = centre(box), at = { x: mid.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: mid.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
  const points = [at, ...(t.anchor === undefined && el.type === "group" ? leaves({ elements: [el] }).flatMap((l) => { const r = dom(l.id)?.getBoundingClientRect(); return r ? [centre(r)] : []; }) : [])];
  const inside = (p: Point) => p.x >= Math.max(0, view.left) && p.y >= Math.max(0, view.top) && p.x < Math.min(innerWidth, view.right) && p.y < Math.min(innerHeight, view.bottom);
  const lands = (p: Point) => { const hit = document.elementFromPoint(p.x, p.y); return within(node, hit) || (!press && isHandle(hit)); };
  let p = points.find((q) => inside(q) && lands(q));
  // Only the handles of what is selected are in the way: the click selects the element anyway.
  if (!p && press && points.some((q) => inside(q) && isHandle(document.elementFromPoint(q.x, q.y)))) {
    flushSync(() => select([]));
    p = points.find((q) => inside(q) && lands(q));
  }
  if (p) return p;
  if (!points.some(inside)) fail(`not_visible: ${id}'s ${a} is outside the visible canvas; fit the slide to the screen (the canvas' fit button) and retry`);
  const hit = document.elementFromPoint(at.x, at.y), over = hit?.closest<HTMLElement>("[data-el-id]")?.dataset.elId;
  if (over) fail(`not_visible: ${id}'s ${a} is covered by '${walk(slide.elements).find((n) => n.el.id === over)?.el.name ?? over}'; try another anchor`);
  if (hit && !hit.closest(".canvas .stage") && hit !== document.querySelector(".canvas")) fail(`not_visible: ${id}'s ${a} is under the app's own controls; try another anchor, or fit the slide to the screen (the canvas' fit button)`);
  return fail(`not_visible: nothing of ${id} is at its ${a} (${el.type === "group" ? "its parts lie elsewhere: point at one of them" : "a line or an outline may be elsewhere: try center"})`);
}
const cursor = (p: Point) => setAi({ cursor: { ...p, space: "viewport", slide: "", at: Date.now() } });

export async function pointer(input: unknown): Promise<void> {
  const raw = parse(input);
  // A target becomes the point it is at now and then takes the coordinate path, on the element named: its group entered, so
  // that a press selects it and not the group it is in.
  let named: string | undefined;
  let request: Exclude<typeof raw, { target: Target }>;
  if ("target" in raw) {
    available(); // pause and presenting say so before the canvas is looked at
    if (active || physicalGestureActive() || getState().interaction) fail("user_editing: another gesture is in progress");
    const { target: t, ...rest } = raw, click = raw.action === "click", id = t.element, s = getState();
    if (click && s.tool !== "V") fail("wrong_tool: the canvas has a drawing tool, so a click would draw; click the toolbar's select tool first");
    const p = targetPoint(t, click);
    if (click) {
      const slide = getState().deck.slides[getState().slide], chain = chainOf(slide, id), el = chain[chain.length - 1];
      if (raw.clicks === 2 && el.type !== "group" && lockedIn(slide, id)) fail(`locked: '${el.name}' is locked by the user; leave it as is or ask the user to unlock it`);
      named = raw.clicks === 2 && el.type === "group" ? undefined : id;
      if (getState().scope !== (chain[chain.length - 2]?.id ?? null)) flushSync(() => setScope(chain[chain.length - 2]?.id ?? null));
    }
    request = { ...rest, ...p } as typeof request;
  } else request = raw;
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
      if (named && !getState().selection.includes(named)) fail(`not_selected: the click on ${named} selected ${getState().selection.join(", ") || "nothing"}; point at another anchor of it, or use apply`);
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
