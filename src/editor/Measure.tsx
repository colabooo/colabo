import { useEffect, useState, type RefObject } from "react";
import { SLIDE_H, SLIDE_W, type Element } from "../core/model";
import { aabb, unionBox } from "./geometry";
import { Guides } from "./Guides";
import { pickAt } from "./policy";
import { measure } from "./snap";
import { getState, useStore } from "./store";
import { toSlide, type View } from "./viewport";

const SLIDE = { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
const box = (el: Element) => aabb(el, el.rotation ?? 0);

// Alt held + hover: distances from the selection to the hovered element, or to the slide edges over empty slide
// or the selection itself. Its own state, so pointer moves do not re-render Canvas.
export function Measure({ wrap, elements, view }: { wrap: RefObject<HTMLDivElement | null>; elements: Element[]; view: View }) {
  const selection = useStore((s) => s.selection);
  const editing = useStore((s) => s.editing !== null); // Canvas unmounts this during gestures
  const [alt, setAlt] = useState(false);
  const [hover, setHover] = useState<string | null>(null); // element id, "" for the slide, null for nothing

  useEffect(() => {
    const el = wrap.current!;
    const key = (e: KeyboardEvent) => setAlt(e.altKey);
    const off = () => setAlt(false);
    const move = (e: PointerEvent) => {
      setAlt(e.altKey);
      const id = (e.target as HTMLElement).closest("[data-el-id]")?.getAttribute("data-el-id");
      // The element a click there would pick, so a selected group is measured against others, not its own child.
      const s = getState();
      if (id) return setHover(pickAt(s.deck.slides[s.slide], s.scope, id, false).id);
      const r = el.getBoundingClientRect();
      const p = toSlide(getState().view, e.clientX - r.left, e.clientY - r.top);
      setHover(p.x >= 0 && p.y >= 0 && p.x <= SLIDE_W && p.y <= SLIDE_H ? "" : null);
    };
    const leave = () => setHover(null);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", off);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", off);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  const picked = elements.filter((e) => selection.includes(e.id));
  if (!alt || editing || hover === null || !picked.length) return null;
  const target = selection.includes(hover) ? undefined : elements.find((e) => e.id === hover);
  return <Guides guides={measure(unionBox(picked.map(box)), target ? box(target) : SLIDE)} view={view} />;
}
