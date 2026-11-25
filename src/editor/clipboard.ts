// In-memory element clipboard plus the op builders for duplicate and arrange shortcuts.
// System image paste is handled by App before this internal element clipboard.
import type { Element, Slide } from "../core/model";
import { uniqueName } from "../core/names";
import { keepGrid } from "../core/table";
import { translate, walk } from "../core/tree";

export const OFFSET = 16;
type Clip = { slide: string; elements: Element[]; cut?: boolean };
let clip: Clip | null = null;
export const clipboardAssets = () => walk(clip?.elements ?? []).flatMap(({ el }) => el.type === "image" && el.assetId ? [el.assetId] : []);
let written: string | null = null; // what copy() put on the system clipboard, to recognise our own payload

/** Add ops for copies of `els` on `slide`, moved by (dx, dy) and named uniquely there; a copy of a group's
 * child goes into that group when it is on this slide. Group copies carry their children (core renames
 * those). Animations stay behind. */
export function copyOps(slide: Slide, els: Element[], dx: number, dy: number) {
  const all = walk(slide.elements);
  const names = all.map((n) => ({ name: n.el.name }));
  // Every name in a copied subtree is reserved before the next root is planned, so core keeps them as given.
  // A component's renamed part keeps the slot it is, so the copy re-runs (insertComponent replace) as its original does.
  const rename = (e: Element, part = false): Element => {
    const name = uniqueName({ elements: names }, e.name, e.type);
    names.push({ name });
    const as = { name, ...(part && name !== e.name && { slot: e.slot ?? e.name }) };
    return e.type === "group" ? { ...e, ...as, children: e.children.map((c) => rename(c, part || !!e.component)) } : keepGrid({ ...e, ...as });
  };
  return els.map((src) => {
    const { id: _id, ...el } = rename(translate(src, dx, dy));
    const parent = all.find((n) => n.el.id === src.id)?.parent;
    return { op: "add" as const, slide: slide.id, ...(parent && { parent: parent.id }), element: el };
  });
}

/** Clipboard type carrying copied elements next to the in-memory copy. */
export const MIME = "application/x-colabo+json";

/** Remember the slide's elements in `ids` (in z order) and return them serialized for MIME; null when none is there. */
export function copy(slide: Slide, ids: string[], cut = false): string | null {
  const elements = walk(slide.elements).map((n) => n.el).filter((e) => ids.includes(e.id));
  if (!elements.length) return null;
  clip = { slide: slide.id, elements: structuredClone(elements), cut };
  return (written = JSON.stringify(clip));
}

function parse(payload: string): Clip | null {
  try {
    const c = JSON.parse(payload);
    return Array.isArray(c?.elements) && typeof c.slide === "string" ? c : null;
  } catch {
    return null;
  }
}

/** Same slide: +16px from the last paste so copies cascade (after a cut, first in place). Another slide: same
 * place and name (a morph pair). A foreign `payload` (MIME from elsewhere) wins over the in-memory copy;
 * our own or a malformed one falls back to it. */
export function pasteOps(slide: Slide, payload?: string) {
  const c = (payload && payload !== written && parse(payload)) || clip;
  if (!c) return [];
  const d = c.slide === slide.id && !c.cut ? OFFSET : 0;
  const ops = copyOps(slide, c.elements, d, d);
  if (c === clip && c.slide === slide.id) {
    c.elements = c.elements.map((e) => translate(e, d, d));
    c.cut = false;
  }
  return ops;
}

/** Reorder ops moving `ids` one step / all the way to the front (top) or back, keeping their relative order. */
export function zOrderOps(elements: { id: string }[], ids: string[], dir: "forward" | "backward" | "front" | "back") {
  const cur = elements.map((e) => e.id);
  const sel = (id: string) => ids.includes(id);
  let next = [...cur];
  if (dir === "front") next = [...cur.filter((id) => !sel(id)), ...cur.filter(sel)];
  else if (dir === "back") next = [...cur.filter(sel), ...cur.filter((id) => !sel(id))];
  else if (dir === "forward") {
    for (let i = next.length - 2; i >= 0; i--)
      if (sel(next[i]) && !sel(next[i + 1])) [next[i], next[i + 1]] = [next[i + 1], next[i]];
  } else
    for (let i = 1; i < next.length; i++)
      if (sel(next[i]) && !sel(next[i - 1])) [next[i], next[i - 1]] = [next[i - 1], next[i]];
  const ops: { op: "reorder"; target: string; index: number }[] = [];
  next.forEach((id, index) => {
    if (cur[index] === id) return;
    cur.splice(index, 0, ...cur.splice(cur.indexOf(id), 1));
    ops.push({ op: "reorder", target: id, index });
  });
  return ops;
}
