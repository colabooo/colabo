import { t } from "../../i18n";
import type { Element, ShapeEl, Theme } from "../../core/model";
import { ColorField } from "../ColorField";
import { Num } from "../Scrub";
import { updateEach } from "../policy";
import { SectionHead } from "../SectionHead";

const DEFAULT = { color: "#00000040", blur: 8, x: 0, y: 4 };
type Key = "x" | "y" | "blur";

/** Shape or picture shadow: `+` adds the default one, `−` removes it from every one. */
export function Effects({ els, theme }: { els: Element[]; theme: Theme }) {
  if (!els.every((el) => el.type === "shape") && !els.every((el) => el.type === "image" && el.assetId)) return null;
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
  const has = els.some((el) => shadow(el));
  const head = has
    ? { onRemove: () => updateEach(els, () => ({ shadow: null })), removeLabel: t("removeEffect") }
    : { onAdd: () => updateEach(els, () => ({ shadow: DEFAULT })), addLabel: t("addEffect") };
  return (
    <>
      <SectionHead title={t("effects")} {...head} />
      {has && <>
      <ColorField
        name={t("shadow")}
        theme={theme}
        values={els.map((el) => shadow(el)?.color)}
        apply={(v) => updateEach(els, (el) => ({ shadow: v ? { ...(shadow(el) ?? DEFAULT), color: v } : null }))}
      />
      <div className="grid2">
        {num("x", "X", t("shadowX"))}
        {num("y", "Y", t("shadowY"))}
        {num("blur", "B", t("shadowBlur"))}
      </div>
      </>}
    </>
  );
}
