import type { Element, ShapeEl, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Num, updateEach } from "../Scrub";

const DEFAULT = { color: "#00000040", blur: 8, x: 0, y: 4 };
type Key = "x" | "y" | "blur";

/** Shape shadow. Blank fields mean no shadow; entering any value adds one with the defaults for the rest. */
export function Effects({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape")) return null;
  const shadow = (el: Element) => (el as ShapeEl).shadow;
  const num = (k: Key, label: string, name: string) => (
    <Num
      label={label}
      name={name}
      els={els}
      get={(el) => shadow(el)?.[k]}
      set={(el, f) => {
        const s = shadow(el) ?? DEFAULT;
        const v = Math.round(f(s[k]));
        return { shadow: { ...s, [k]: k === "blur" ? Math.max(0, v) : v } };
      }}
    />
  );
  return (
    <>
      <h3>Effects</h3>
      <ColorField
        name="Shadow"
        theme={theme}
        values={els.map((el) => shadow(el)?.color)}
        apply={(v) => updateEach(els, (el) => ({ shadow: v ? { ...(shadow(el) ?? DEFAULT), color: v } : null }))}
      />
      <div className="grid2">
        {num("x", "X", "Shadow x")}
        {num("y", "Y", "Shadow y")}
        {num("blur", "B", "Shadow blur")}
      </div>
    </>
  );
}
