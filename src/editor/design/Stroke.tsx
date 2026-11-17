import { t } from "../../i18n";
import { shapeStroke, type Element, type ShapeEl, type Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Num } from "../Scrub";
import { updateEach, type Props } from "../policy";
import { SectionHead } from "../SectionHead";

/** Props for a new stroke colour; "" clears it. A line with no stroke draws the default one, so a
 * cleared line keeps a 0-wide stroke (drawn and exported as no line). */
export function strokeColor(el: ShapeEl, v: string): Props {
  const s = shapeStroke(el);
  if (!v) return { stroke: el.geometry === "line" ? { color: s!.color, width: 0 } : null };
  return { stroke: { color: v, width: s && s.width > 0 ? s.width : el.geometry === "line" ? 2 : 1 } };
}

export function Stroke({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape")) return null;
  const shapes = els as ShapeEl[];
  const values = shapes.map((el) => {
    const s = shapeStroke(el);
    return s && s.width > 0 ? s.color : undefined;
  });
  const has = values.some(Boolean);
  const head = has
    ? { onRemove: () => updateEach(els, (el) => strokeColor(el as ShapeEl, "")), removeLabel: t("removeStroke") }
    : { onAdd: () => updateEach(els, (el) => ({ stroke: { color: "text", width: (el as ShapeEl).geometry === "line" ? 2 : 1 } })), addLabel: t("addStroke") };
  return (
    <>
      <SectionHead title={t("stroke")} {...head} />
      {has && <>
      <ColorField name={t("stroke")} theme={theme} values={values} apply={(v) => updateEach(els, (el) => strokeColor(el as ShapeEl, v))} />
      <div className="grid2">
        <Num
          label="W"
          name={t("strokeWidth")}
          els={els}
          get={(el) => shapeStroke(el as ShapeEl)?.width ?? 0}
          set={(el, f) => {
            const s = shapeStroke(el as ShapeEl);
            return { stroke: { color: s?.color ?? "text", width: Math.max(0, Math.round(f(s?.width ?? 0) * 10) / 10) } };
          }}
        />
      </div>
      </>}
    </>
  );
}
