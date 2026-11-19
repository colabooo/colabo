import { t, type Key } from "../i18n";
import { gradientOf, type Gradient, type Paint, type Theme } from "../core/model";
import { ColorField } from "./ColorField";
import { Field, Select } from "./Field";
import { MIXED, mixed } from "./mixed";

const key = (p: Paint | undefined) => (p === undefined || typeof p === "string" ? p : JSON.stringify(p));
const pct = (v: number) => String(Math.round(v * 100));
/** A number field's entry as 0–1 from a percentage, or null. */
const frac = (s: string) => { const v = Number(s.replace("%", "")); return s.trim() && Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : null; };

/** A fill, background or text colour that may be a gradient: Solid shows the colour field; Gradient a theme gradient
 * or its own kind, angle and 2–3 stops (colour, position, opacity). Editing a theme gradient makes it the element's
 * own. `apply("")` means "remove", as in ColorField. */
export function PaintField({ label = "", name, values, theme, apply }: {
  label?: string;
  name: string;
  values: (Paint | undefined)[];
  theme: Theme;
  apply: (v: Paint | "") => boolean;
}) {
  const m = mixed(values.map(key));
  const value = m === MIXED ? undefined : values[0];
  const g = gradientOf(theme, value);
  const named = Object.keys(theme.gradients ?? {});
  const solid = (
    <ColorField name={name} theme={theme} values={values.map((v) => (v === undefined || typeof v === "string" && !v.startsWith("gradient.") ? v : JSON.stringify(v)))}
      apply={(v) => apply(v)} />
  );
  const mode = m === MIXED ? "" : g ? "gradient" : "solid";
  const toGradient = (): Paint => named.length ? `gradient.${named[0]}` : { kind: "linear", angle: 90, stops: [{ color: typeof value === "string" && value ? value : "accent1", pos: 0 }, { color: "bg", pos: 1 }] };
  const kindSelect = (
    <Select label={label} wide={!!g} name={t("paintKind", { name })} value={mode} placeholder={t("mixed")}
      options={{ solid: t("paint.solid"), gradient: t("paint.gradient") }}
      onChange={(k) => { if (k === "gradient") apply(toGradient()); else if (g) apply(g.stops[0].color); }} />
  );
  if (!g) return <div className="grid2">{kindSelect}{solid}</div>;
  const set = (next: Partial<Gradient>) => apply({ ...g, ...next });
  const stop = (i: number, s: Partial<Gradient["stops"][number]>) => set({ stops: g.stops.map((x, j) => (j === i ? { ...x, ...s } : x)) });
  const ref = typeof value === "string" ? value.slice(9) : "";
  return (
    <>
      <div className="grid2">
        {kindSelect}
        <Select label="" name={t("themeGradient", { name })} value={ref} placeholder={t("gradient.own")}
          options={Object.fromEntries(named.map((n) => [n, (t(`gradient.${n}` as Key) ?? n)]))} onChange={(n) => apply(`gradient.${n}`)} />
        <Select label="" name={t("gradientKind", { name })} value={g.kind} options={{ linear: t("gradient.linear"), radial: t("gradient.radial") }}
          onChange={(kind) => set({ kind, ...(kind === "linear" ? { angle: g.angle ?? 0 } : { angle: undefined }) })} />
        <Select label="" name={t("gradientStops", { name })} value={String(g.stops.length) as "2" | "3"} options={{ 2: t("gradient.stops", { n: 2 }), 3: t("gradient.stops", { n: 3 }) }}
          onChange={(n) => set({ stops: n === "3" ? [g.stops[0], { color: g.stops[0].color, pos: 0.5 }, g.stops[g.stops.length - 1]] : [g.stops[0], g.stops[g.stops.length - 1]] })} />
        {g.kind === "linear" && (
          <Field label="°" num step aria={t("gradientAngle", { name })} value={String(g.angle ?? 0)}
            apply={(s) => { const v = Number(s.startsWith("+") ? (g.angle ?? 0) + Number(s.slice(1)) : s); return Number.isFinite(v) && set({ angle: ((Math.round(v) % 360) + 360) % 360 }); }} />
        )}
      </div>
      {g.stops.map((s, i) => (
        <div key={i}>
          <ColorField name={t("gradientStop", { n: i + 1 })} theme={theme} values={[s.color]} apply={(c) => !!c && stop(i, { color: c })} />
          <div className="grid2">
            <Field label="@" num aria={t("gradientStopPos", { n: i + 1 })} value={pct(s.pos)} apply={(v) => { const f = frac(v); return f !== null && stop(i, { pos: f }); }} />
            <Field label="α" num aria={t("gradientStopAlpha", { n: i + 1 })} value={pct(s.alpha ?? 1)} apply={(v) => { const f = frac(v); return f !== null && stop(i, { alpha: f === 1 ? undefined : f }); }} />
          </div>
        </div>
      ))}
    </>
  );
}
