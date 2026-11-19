import { t } from "../../i18n";
import type { Element, Paint, Theme } from "../../core/model";
import { PaintField } from "../PaintField";
import { updateEach } from "../policy";
import { SectionHead } from "../SectionHead";

/** Shapes with an area (a line has no fill). No fill anywhere: only `+`; any fill: the field and `−` (clears all). */
export function Fill({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape" && el.geometry !== "line")) return null;
  const values = els.map((el) => (el.type === "shape" ? el.fill : undefined));
  const apply = (v: Paint | "") => updateEach(els, () => ({ fill: v || null }));
  const has = values.some(Boolean);
  return (
    <>
      <SectionHead title={t("fill")} {...(has ? { onRemove: () => apply(""), removeLabel: t("removeFill") } : { onAdd: () => apply("accent1"), addLabel: t("addFill") })} />
      {has && <PaintField name={t("fill")} theme={theme} values={values} apply={apply} />}
    </>
  );
}
