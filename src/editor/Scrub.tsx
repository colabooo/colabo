import type { PointerEvent as ReactPointerEvent } from "react";
import type { Deck, Element } from "../core/model";
import { Field } from "./Field";
import { MIXED, evalExpr, mixed } from "./mixed";
import { cancelGesture, commit, getState, pushHistory, setDragging } from "./store";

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

/** One scrub gesture over `els`: every preview is the captured start value plus the distance so far
 * (1 per px, 10 with Shift). The first change records one undo step; `cancel` puts the start props back. */
export function startScrub(els: readonly Element[], set: SetNum) {
  const start = live(els);
  const ids = start.map((el) => el.id);
  const prev: Deck = getState().deck;
  let total = 0;
  let started = false;
  const ops = (d: number) => start.map((el) => ({ op: "update", target: el.id, props: set(el, (cur) => cur + d) }));
  // Exactly the start values of whatever keys the scrub writes (null: the key was absent).
  const restore = start.map((el) => {
    const keys = Object.keys(set(el, (cur) => cur));
    return { op: "update", target: el.id, props: Object.fromEntries(keys.map((k) => [k, (el as Record<string, unknown>)[k] ?? null])) };
  });
  const end = () => {
    if (started) setDragging([]);
    started = false;
  };
  return {
    move(dx: number, shift: boolean) {
      total += dx * (shift ? 10 : 1);
      const d = Math.round(total);
      if (!started && d === 0) return;
      if (!started) {
        pushHistory(prev);
        setDragging(ids);
        started = true;
      }
      const r = commit(ops(d), { history: false });
      if (!r.ok) console.error(r.message);
    },
    cancel() {
      if (started) cancelGesture(prev, restore);
      end();
    },
    end,
  };
}

function Scrub({ label, els, set }: { label: string; els: readonly Element[]; set: SetNum }) {
  function onPointerDown(e: ReactPointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const g = startScrub(els, set);
    let lastX = e.clientX;
    const move = (ev: PointerEvent) => {
      g.move(ev.clientX - lastX, ev.shiftKey);
      lastX = ev.clientX;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
    };
    const up = () => (stop(), g.end());
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      stop();
      g.cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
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
