// In-memory element clipboard plus the op builders for duplicate and arrange shortcuts.
// ponytail: app-internal only; system clipboard text/image paste arrives in Task 8.
import type { Element, Slide } from "../core/model";
import { uniqueName } from "../core/names";

export const OFFSET = 16;
let clip: { slide: string; elements: Element[] } | null = null;

/** Add ops for copies of `els` on `slide`, moved by (dx, dy) and named uniquely there. Animations stay behind. */
export function copyOps(slide: Slide, els: Element[], dx: number, dy: number) {
  const names = slide.elements.map((e) => ({ name: e.name }));
  return els.map(({ id: _id, ...el }) => {
    const name = uniqueName({ elements: names }, el.name);
    names.push({ name });
    return { op: "add" as const, slide: slide.id, element: { ...el, name, x: el.x + dx, y: el.y + dy } };
  });
}

/** Clipboard type carrying copied elements next to the in-memory copy. */
export const MIME = "application/x-colabo+json";

/** Remember the slide's elements in `ids` (in z order) and return them serialized for MIME; null when none is there. */
export function copy(slide: Slide, ids: string[]): string | null {
  const elements = slide.elements.filter((e) => ids.includes(e.id));
  if (!elements.length) return null;
  clip = { slide: slide.id, elements: structuredClone(elements) };
  return JSON.stringify(clip);
}

/** Same slide: +16px so the copy is visible. Another slide: same place and name (a morph pair).
 * `payload` (from the MIME type) wins over the in-memory copy when given. */
export function pasteOps(slide: Slide, payload?: string) {
  const c: typeof clip = payload ? JSON.parse(payload) : clip;
  if (!c) return [];
  const d = c.slide === slide.id ? OFFSET : 0;
  return copyOps(slide, c.elements, d, d);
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
