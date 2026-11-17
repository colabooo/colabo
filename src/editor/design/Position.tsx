import { t } from "../../i18n";
import type { Element } from "../../core/model";
import { shortcutLabel } from "../../env";
import { Icon } from "../Icon";
import { lockOps } from "../policy";
import { Num } from "../Scrub";
import { IconButton, SectionHead } from "../SectionHead";
import { commit } from "../store";

const isLine = (el: Element) => el.type === "shape" && el.geometry === "line";
/** Degrees in -180..180. */
const normDeg = (d: number) => d - 360 * Math.ceil((d - 180) / 360);

export function Position({ els }: { els: Element[] }) {
  const box = (k: "x" | "y" | "w" | "h") => (
    <Num
      key={k}
      label={k.toUpperCase()}
      els={els}
      get={(el) => el[k]}
      // A line may be flat (0 high or wide); other boxes keep at least 1px.
      set={(el, f) => ({ [k]: Math.max(k === "w" || k === "h" ? (isLine(el) ? 0 : 1) : -Infinity, Math.round(f(el[k]))) })}
    />
  );
  const round = els.every((el) => el.type === "shape" && el.geometry === "roundRect");
  return (
    <>
      <SectionHead title={t("position")} />
      <div className="grid2">
        {(["x", "y", "w", "h"] as const).map(box)}
        {els.every((el) => el.type !== "group") && <Num label="↻" name={t("rotation")} els={els} get={(el) => el.rotation ?? 0} set={(el, f) => ({ rotation: Math.round(normDeg(f(el.rotation ?? 0)) * 10) / 10 })} />}
        {round && (
          <Num
            label="◜"
            name={t("radius")}
            els={els}
            get={(el) => (el.type === "shape" ? (el.radius ?? 16) : undefined)}
            set={(el, f) => ({ radius: Math.max(0, Math.round(f(el.type === "shape" ? (el.radius ?? 16) : 16))) })}
          />
        )}
      </div>
    </>
  );
}

export function Layer({ els }: { els: Element[] }) {
  const locked = els.every((el) => el.locked);
  return (
    <>
      <SectionHead title={t("layer")}>
        <IconButton icon={locked ? "lock" : "unlock"} label={`${t(locked ? "unlock" : "lock")} (${shortcutLabel("L", true)})`} onClick={() => commit(lockOps(els))} />
      </SectionHead>
      <div className="grid2">
        <Num
          label={<Icon name="opacity" />}
          name={t("opacity")}
          els={els}
          get={(el) => Math.round((el.opacity ?? 1) * 100)}
          set={(el, f) => ({ opacity: Math.min(100, Math.max(0, Math.round(f((el.opacity ?? 1) * 100)))) / 100 })}
        />
      </div>
    </>
  );
}
