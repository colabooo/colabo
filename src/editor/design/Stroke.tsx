import type { Element, ShapeEl, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Num, updateEach } from "../Scrub";

// What SlideView draws without a stroke: lines get a 2px text-coloured one, other shapes none.
const current = (el: ShapeEl) => el.stroke ?? (el.geometry === "line" ? { color: "text", width: 2 } : undefined);

export function Stroke({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape")) return null;
  const shapes = els as ShapeEl[];
  return (
    <>
      <h3>Stroke</h3>
      <ColorField
        name="Stroke"
        theme={theme}
        values={shapes.map((el) => current(el)?.color)}
        // Empty removes the stroke; a colour on a shape without one starts it 1px wide.
        apply={(v) => updateEach(els, (el) => ({ stroke: v ? { width: 1, ...current(el as ShapeEl), color: v } : null }))}
      />
      <div className="grid2">
        <Num
          label="W"
          name="Stroke width"
          els={els}
          get={(el) => current(el as ShapeEl)?.width ?? 0}
          set={(el, f) => {
            const s = current(el as ShapeEl);
            return { stroke: { color: s?.color ?? "text", width: Math.max(0, Math.round(f(s?.width ?? 0) * 10) / 10) } };
          }}
        />
      </div>
    </>
  );
}
