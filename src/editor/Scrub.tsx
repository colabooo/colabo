import { t } from "../i18n";
import { ownPhysicalGesture } from "./gestures";
import { virtualRef } from "../ai/pointer";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Element } from "../core/model";
import { chainOf, walk } from "../core/tree";
import { Field } from "./Field";
import { MIXED, evalExpr, mixed } from "./mixed";
import { commit, getState, setDragging, setPreview, subscribe } from "./store";

export type Props = Record<string, unknown>;
/** Builds an element's new props from `f`, which maps a current number to the new one (and throws on a bad entry). */
export type SetNum = (el: Element, f: (cur: number) => number) => Props;

class BadEntry extends Error {}

/** The given elements as they are in the store now (the AI may have changed them since render). */
export function live(els: readonly Element[]): Element[] {
  const all = new Map(getState().deck.slides.flatMap((s) => walk(s.elements).map((n) => [n.el.id, n.el] as const)));
  return els.flatMap((e) => all.get(e.id) ?? []);
}

// User transformations share Canvas's locked-ancestor policy; core operations remain unrestricted.
const transforms = (p: Props) => ["x", "y", "w", "h", "rotation", "columns", "rows"].some((k) => k in p);
const locked = (id: string) => {
  const slide = getState().deck.slides.find((s) => walk(s.elements).some((n) => n.el.id === id));
  return slide ? chainOf(slide, id).some((e) => e.locked) : false;
};
const editable = (el: Element, p: Props) => !transforms(p) || !locked(el.id);

/** One commit updating every element with `props(el)`; false if any element refuses or the commit fails. */
export function updateEach(els: readonly Element[], props: (el: Element) => Props | null, opts?: { history?: boolean }) {
  try {
    const ops = live(els).flatMap((el) => {
      const p = props(el);
      if (!p) throw new BadEntry();
      return editable(el, p) ? [{ op: "update", target: el.id, props: p }] : [];
    });
    if (!ops.length) return false;
    const r = commit(ops, opts);
    if (!r.ok) console.error(r.message);
    return r.ok;
  } catch (e) {
    if (e instanceof BadEntry) return false;
    throw e;
  }
}

const fmt = (v: number) => String(Math.round(v * 100) / 100);

/** Display value of a field over several elements: a number, blank (unset) or Mixed. */
export function shown(vs: (number | string | undefined | typeof MIXED)[]): { value: string; placeholder?: string } {
  const m = mixed(vs);
  return m === MIXED ? { value: "", placeholder: t("mixed") } : { value: m === undefined ? "" : typeof m === "number" ? fmt(m) : m };
}

/** One scrub gesture over `els`: each move previews the captured start value plus the distance so far
 * (1 per px, 10 with Shift) in the store's `preview` overlay; `end` commits the result once (one undo
 * step), `cancel` only drops the overlay. The deck is not touched during the drag. */
export function startScrub(els: readonly Element[], set: SetNum) {
  const owner = getState();
  const slide = owner.deck.slides[owner.slide].id;
  const start = live(els);
  const ids = start.map((el) => el.id);
  let total = 0;
  let props: Record<string, Props> | null = null; // the overlay we last set
  let dead = false;
  let unsubscribe = () => {};
  const stop = () => {
    dead = true;
    unsubscribe();
    if (props && getState().preview === props) setPreview(null);
    if (getState().dragging === ids) setDragging([]);
    props = null;
  };
  // The slide or deck changed under us (the overlay was cleared or replaced): give up, commit nothing.
  const alive = () => {
    const s = getState();
    if (s.documentGeneration !== owner.documentGeneration || s.deck.slides[s.slide]?.id !== slide || s.mode !== owner.mode || (props && s.preview !== props)) stop();
    return !dead;
  };
  unsubscribe = subscribe(alive);
  return {
    /** False once the scrub has ended or was aborted; the caller drops its listeners. */
    move(dx: number, shift: boolean): boolean {
      if (!alive()) return false;
      total += dx * (shift ? 10 : 1);
      const d = Math.round(total);
      if (!props && d === 0) return true;
      const next = start.flatMap((el) => {
        const p = set(el, (cur) => cur + d);
        return editable(el, p) ? [[el.id, p] as const] : [];
      });
      if (!next.length) { stop(); return false; }
      if (!props) setDragging(ids);
      props = Object.fromEntries(next);
      setPreview(props);
      return true;
    },
    end() {
      const p = alive() ? props : null;
      stop();
      if (!p) return;
      // Targets deleted meanwhile (by the user; the AI is refused on dragged ids) are left out.
      const ops = live(start).flatMap((el) => p[el.id] && editable(el, p[el.id]) ? [{ op: "update", target: el.id, props: p[el.id] }] : []);
      if (!ops.length) return;
      const r = commit(ops);
      if (!r.ok) console.error(r.message);
    },
    cancel: stop,
  };
}

function Scrub({ label, els, set }: { label: ReactNode; els: readonly Element[]; set: SetNum }) {
  const cancelPhysical = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelPhysical.current?.(), []);
  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    cancelPhysical.current?.();
    let release = () => {};
    const g = startScrub(els, set);
    let lastX = e.clientX;
    const move = (ev: PointerEvent) => {
      if (!g.move(ev.clientX - lastX, ev.shiftKey)) return cancel();
      lastX = ev.clientX;
    };
    const stop = () => {
      release();
      cancelPhysical.current = undefined;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
    };
    const up = () => (stop(), g.end());
    const cancel = () => (stop(), g.cancel());
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      cancel();
    };
    release = ownPhysicalGesture(e.pointerId, cancel);
    cancelPhysical.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  }
  return (
    <span ref={virtualRef({ begin: (at) => {
      const g = startScrub(els, set);
      let x = at.x;
      return { move: (p) => { g.move(p.x - x, false); x = p.x; }, end: () => g.end(), cancel: g.cancel };
    } })} className="scrub" aria-hidden="true" onPointerDown={onPointerDown} onClick={(e) => e.preventDefault()}>
      {label}
    </span>
  );
}

/** Number field over the selection: scrub label, expressions (`+10`, `*2`, `(640-20)/2`), ↑/↓, Mixed. */
export function Num({ label, name = typeof label === "string" ? label : "", els, get, set }: {
  label: ReactNode;
  name?: string; // accessible name when the label is a symbol or an icon
  els: readonly Element[];
  get: (el: Element) => number | undefined | typeof MIXED;
  set: SetNum;
}) {
  const s = shown(els.map(get));
  const apply = (input: string) =>
    updateEach(els, (el) =>
      set(el, (cur) => {
        const v = evalExpr(input, cur);
        if (v === null) throw new BadEntry();
        return v;
      }),
    );
  return <Field label={<Scrub label={label} els={els} set={set} />} aria={name} value={s.value} placeholder={s.placeholder} apply={apply} step num />;
}
