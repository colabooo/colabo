import { t } from "../i18n";
import { ownPhysicalGesture } from "./gestures";
import { virtualRef } from "../ai/pointer";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Element } from "../core/model";
import { Field } from "./Field";
import { MIXED, evalExpr, mixed } from "./mixed";
import { BadEntry, live, mayUpdate, updateEach, type Props } from "./policy";
import { beginInteraction, commit, endInteraction, getState, interactionValid, placeOf, samePlace, setPreview, subscribe, type Interaction } from "./store";

/** Builds an element's new props from `f`, which maps a current number to the new one (and throws on a bad entry). */
export type SetNum = (el: Element, f: (cur: number) => number) => Props;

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
  const owner = placeOf(getState());
  const start = live(els);
  const ids = start.map((el) => el.id);
  let total = 0;
  let session: Interaction | null = null; // begun with the first preview
  let dead = false;
  let unsubscribe = () => {};
  const stop = () => {
    dead = true;
    unsubscribe();
    endInteraction(session);
    session = null;
  };
  // The slide or deck changed under us (the session was ended or replaced): give up, commit nothing.
  const alive = () => {
    if (!(session ? interactionValid(session) : samePlace(owner))) stop();
    return !dead;
  };
  unsubscribe = subscribe(alive);
  return {
    move(dx: number, shift: boolean): boolean {
      if (!alive()) return false;
      total += dx * (shift ? 10 : 1);
      const d = Math.round(total);
      if (!session && d === 0) return true;
      const next = start.flatMap((el) => {
        const p = set(el, (cur) => cur + d);
        return mayUpdate(el, p) ? [[el.id, p] as const] : [];
      });
      if (!next.length) { stop(); return false; }
      session ??= beginInteraction("scrub", ids);
      setPreview(Object.fromEntries(next));
      return true;
    },
    end() {
      const p = alive() ? session && getState().preview : null;
      stop();
      if (!p) return;
      // Targets deleted meanwhile (by the user; the AI is refused on dragged ids) are left out.
      const ops = live(start).flatMap((el) => p[el.id] && mayUpdate(el, p[el.id]) ? [{ op: "update", target: el.id, props: p[el.id], ...("paragraphs" in p[el.id] && { exact: true as const }) }] : []);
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
