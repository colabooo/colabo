import type { PointerEvent as ReactPointerEvent } from "react";
import type { Deck, Element } from "../core/model";
import { Field } from "./Field";
import { MIXED, evalExpr, mixed } from "./mixed";
import { commit, dropCommit, getState, pushHistory, setDragging } from "./store";

export type Props = Record<string, unknown>;
/** Builds an element's new props from `f`, which maps a current number to the new one (and throws on a bad entry). */
export type SetNum = (el: Element, f: (cur: number) => number) => Props;

class BadEntry extends Error {}

/** The given elements as they are in the store now (the AI may have changed them since render). */
export function live(els: readonly Element[]): Element[] {
  const all = new Map(getState().deck.slides.flatMap((s) => s.elements.map((e) => [e.id, e] as const)));
  return els.flatMap((e) => all.get(e.id) ?? []);
}

/** One commit updating every element with `props(el)`; false if any element refuses or the commit fails. */
export function updateEach(els: readonly Element[], props: (el: Element) => Props | null, opts?: { history?: boolean }) {
  try {
    const ops = live(els).map((el) => {
      const p = props(el);
      if (!p) throw new BadEntry();
      return { op: "update", target: el.id, props: p };
    });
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
  return m === MIXED ? { value: "", placeholder: "Mixed" } : { value: m === undefined ? "" : typeof m === "number" ? fmt(m) : m };
}

/** Number label dragged left/right: 1 per px, 10 with Shift. The drag is one undo step and Esc puts the
 * start values back. */
function Scrub({ label, els, set }: { label: string; els: readonly Element[]; set: SetNum }) {
  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = live(els);
    const ids = start.map((el) => el.id);
    const prev: Deck = getState().deck;
    let lastX = e.clientX;
    let total = 0;
    let last: Deck | null = null; // the deck our latest commit made
    const to = (d: number) =>
      updateEach(start, (el) => set(el, (cur) => cur + d), { history: false }) && (last = getState().deck);
    const move = (ev: PointerEvent) => {
      total += Math.round(ev.clientX - lastX) * (ev.shiftKey ? 10 : 1);
      lastX = ev.clientX;
      if (!last && total === 0) return;
      if (!last) {
        pushHistory(prev);
        setDragging(ids);
      }
      to(total);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      if (last) setDragging([]);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      // Take the drag back with its history entry; if something else was committed since, put the start values back.
      if (last && !dropCommit(last)) to(0);
      end();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
  }
  return (
    <span className="scrub" onPointerDown={onPointerDown} onClick={(e) => e.preventDefault()}>
      {label}
    </span>
  );
}

/** Number field over the selection: scrub label, expressions (`+10`, `*2`, `(640-20)/2`), ↑/↓, Mixed. */
export function Num({ label, name = label, els, get, set }: {
  label: string;
  name?: string; // accessible name when the label is a symbol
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
  return <Field label={<Scrub label={label} els={els} set={set} />} aria={name} value={s.value} placeholder={s.placeholder} apply={apply} step />;
}
