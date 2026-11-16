import type { Element } from "../core/model";

/** Ops toggling the lock of `els`: any unlocked → lock them all, else unlock all (the key is removed). */
export function lockOps(els: Element[]) {
  const lock = els.some((e) => !e.locked);
  return els.filter((e) => !e.locked === lock).map((e) => ({ op: "update", target: e.id, props: { locked: lock || null } }));
}
