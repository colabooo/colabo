import { t } from "../../i18n";
import type { Element, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { updateEach } from "../Scrub";

/** Shapes with an area (a line has no fill). */
export function Fill({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape" && el.geometry !== "line")) return null;
  return (
    <>
      <h3>{t("fill")}</h3>
      <ColorField name={t("fill")} theme={theme} values={els.map((el) => (el.type === "shape" ? el.fill : undefined))} apply={(v) => updateEach(els, () => ({ fill: v || null }))} />
    </>
  );
}
